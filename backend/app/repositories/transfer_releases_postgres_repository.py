"""PostgreSQL repository for transfer_releases — the transfer release audit.

Every confirmed release inserts one row per (from_site, to_site)
group, written ``pending`` before the Acumatica batch call, then
updates each row to the batch's per-group outcome.  Rows are never
deleted; ``list_newest`` lists them newest first for the audit route.

The release confirm additionally serializes on a transaction-level
PostgreSQL advisory lock (``pg_advisory_xact_lock`` on the fixed key
``TRANSFER_RELEASE_LOCK_KEY``) taken on its own connection and held
for the duration of the release: a second confirm waits for the lock
up to ``TRANSFER_RELEASE_LOCK_TIMEOUT_MS`` milliseconds, and one that
cannot take it in time is refused 409 by the route — so the "one
confirm at a time" guarantee holds across several API worker
processes, not just one.  The lock is transaction-level: it is held
by the lock's implicit transaction and released when that
transaction ends, so the caller holds it for the whole release by
keeping the lock's connection open and passing it back to
:func:`release_transfer_release_lock` in a ``finally``.
"""

import json
from collections.abc import Iterable
from datetime import date, datetime

import psycopg2
import psycopg2.errors

from app.db.connection import get_connection, get_cursor

# The fixed advisory-lock key the transfer release confirm serializes on.
TRANSFER_RELEASE_LOCK_KEY = 539

# The erp_status stored when a successful read leaves out a
# reference number that was asked for: the transfer order is no
# longer in Acumatica.  A row carrying it is still asked for on
# the next read, so an order that returns gets its status again.
MISSING_ERP_STATUS = "Missing"

# The erp statuses after which a transfer release row stops
# counting as in flight: once the ERP reads the order in one of
# these, the on-hand sync shows the moved stock, so the row stops
# counting and stops awaiting release.
TRANSFER_RELEASED_ERP_STATUSES = (
    "Released",
    "Completed",
    "Canceled",
    MISSING_ERP_STATUS,
)

# The erp statuses of a transfer order the ERP is done with: a read
# that leaves such a row's number out leaves the row as it is.  A row
# stored ``Missing`` is not one of them, so a transfer that stays
# missing gets the time of each read that leaves it out.
_FINISHED_TRANSFER_ERP_STATUSES = ("Released", "Completed", "Canceled")

# How long (in milliseconds) a confirm waits for the transfer release
# lock before the route refuses it with a 409.
TRANSFER_RELEASE_LOCK_TIMEOUT_MS = 5000

# The outcomes whose rows tie a stored line snapshot to a transfer
# order that exists in Acumatica under the row's origin: created (the
# write landed), exists (an order carried the origin then) or aborted
# (a mid-batch auth or transport failure after the write landed).
_SNAPSHOT_OUTCOMES = ("created", "exists", "aborted")


def _row_to_dict(row) -> dict:
    d = dict(row)
    for key in ("created_at", "updated_at", "erp_status_checked_at"):
        value = d.get(key)
        if isinstance(value, datetime):
            d[key] = value.isoformat()
    return d


def acquire_transfer_release_lock():
    """Take the transfer release advisory lock on its own connection.

    On a fresh connection sets the session's ``lock_timeout`` to
    ``TRANSFER_RELEASE_LOCK_TIMEOUT_MS`` milliseconds and runs the
    blocking ``SELECT pg_advisory_xact_lock(TRANSFER_RELEASE_LOCK_KEY)``
    — a second confirm waits for the first confirm's lock instead of
    failing at once.  Returns the connection when the lock was taken
    (the transaction-level lock is released when its implicit
    transaction ends, so the caller must hold it for the whole release
    and pass the connection back to :func:`release_transfer_release_lock`
    in a ``finally``).  A wait that outlives the timeout — or any other
    acquisition failure — returns ``None`` with the connection closed.
    """
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute("SET lock_timeout = %s", (TRANSFER_RELEASE_LOCK_TIMEOUT_MS,))
            cur.execute(
                "SELECT pg_advisory_xact_lock(%s)",
                (TRANSFER_RELEASE_LOCK_KEY,),
            )
        return conn
    except psycopg2.errors.LockNotAvailable:
        conn.close()
        return None
    except Exception:
        conn.close()
        raise


def release_transfer_release_lock(conn) -> None:
    """End the transaction that holds the transfer release advisory lock.

    The lock is transaction-level, so rolling back the lock's implicit
    transaction releases it (closing the connection would end it with
    the session either way).  Best effort: a rollback failure never
    replaces the caller's exception, and the connection is closed
    either way.
    """
    if conn is None:
        return
    try:
        conn.rollback()
    except Exception:
        pass
    finally:
        conn.close()


class TransferReleasePostgresRepository:
    """PostgreSQL repository for the transfer_releases table."""

    def insert_pending(
        self,
        *,
        origin: str,
        from_site_code: str,
        to_site_code: str,
        lines: list[dict],
        actor: str,
        actor_name: str | None = None,
    ) -> int:
        """Insert one ``pending`` release row and return its id.

        The row stores the group's identity (origin tag, the two site
        codes), the exact line snapshot sent to Acumatica (jsonb), its
        line count, and the confirming actor.  It is committed on its
        own, so the row is visible to other sessions — including the
        Acumatica batch call — while the release is in flight.
        """
        conn = get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "INSERT INTO transfer_releases "
                    "(origin, from_site_code, to_site_code, outcome, "
                    "line_count, lines, actor, actor_name) "
                    "VALUES (%s, %s, %s, 'pending', %s, %s::jsonb, %s, %s) "
                    "RETURNING id",
                    (
                        origin,
                        from_site_code,
                        to_site_code,
                        len(lines),
                        json.dumps(lines),
                        actor,
                        actor_name,
                    ),
                )
                row = cur.fetchone()
            conn.commit()
            return row[0]
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def update_outcome(
        self,
        release_id: int,
        *,
        outcome: str,
        reference_nbr: str | None = None,
        from_warehouse_code: str | None = None,
        to_warehouse_code: str | None = None,
        error: str | None = None,
    ) -> bool:
        """Set one row's outcome, reference number, codes and error by id.

        Bumps ``updated_at`` to now.  Returns True when a row was
        updated.
        """
        conn = get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE transfer_releases SET outcome = %s, "
                    "reference_nbr = %s, from_warehouse_code = %s, "
                    "to_warehouse_code = %s, error = %s, "
                    "updated_at = now() WHERE id = %s",
                    (
                        outcome,
                        reference_nbr,
                        from_warehouse_code,
                        to_warehouse_code,
                        error,
                        release_id,
                    ),
                )
                updated = cur.rowcount > 0
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()
        return updated

    def list_snapshots_for_origins(self, origins: list[str]) -> dict[str, list]:
        """The stored line snapshots of the rows that tie an origin to a
        transfer order that exists in Acumatica.

        For each origin in ``origins`` (an empty list returns ``{}``),
        the ``lines`` snapshot of every stored row with that origin and
        an outcome in ``created``, ``exists`` or ``aborted`` — the
        outcomes that leave an order carrying the origin behind — in
        id order.  A confirm that is answered ``exists`` by Acumatica
        must not inherit the existing order's reference number when
        the current plan's snapshot differs from any of them.
        """
        if not origins:
            return {}
        with get_cursor() as cur:
            cur.execute(
                "SELECT origin, lines FROM transfer_releases "
                "WHERE origin = ANY(%s) AND outcome = ANY(%s) "
                "ORDER BY id",
                (origins, list(_SNAPSHOT_OUTCOMES)),
            )
            rows = cur.fetchall()
        result: dict[str, list] = {}
        for row in rows:
            result.setdefault(row["origin"], []).append(row["lines"])
        return result

    def list_status_refresh_reference_nbrs(self) -> list[str]:
        """The distinct reference numbers the status refresh must read.

        Every stored row whose outcome is ``created`` or ``exists``,
        whose ``reference_nbr`` is non-null, and whose ``erp_status``
        is null or neither ``Released`` nor ``Canceled`` — the rows
        whose order may have moved on in Acumatica since it was last
        checked (a released or canceled order needs no more reads).
        A row stored ``Missing`` is named again, so an order that
        is back in the ERP gets its status again.
        Distinct, in reference-number order.
        """
        with get_cursor() as cur:
            cur.execute(
                "SELECT DISTINCT reference_nbr FROM transfer_releases "
                "WHERE outcome IN ('created', 'exists') "
                "AND reference_nbr IS NOT NULL "
                "AND (erp_status IS NULL "
                "OR erp_status NOT IN ('Released', 'Canceled')) "
                "ORDER BY 1"
            )
            return [row["reference_nbr"] for row in cur.fetchall()]

    def mark_erp_statuses(
        self, statuses: dict[str, str], requested: Iterable[str] | None = None
    ) -> int:
        """Store the read-back statuses; the number of rows updated.

        For every reference number in ``statuses`` (an empty mapping
        updates nothing) sets ``erp_status`` to its read-back status
        and ``erp_status_checked_at`` to now on every row carrying
        that reference number.  One transaction, committed together.

        When ``requested`` is given — the reference numbers the read
        asked for — every requested number the answer leaves out
        gets ``MISSING_ERP_STATUS`` and ``erp_status_checked_at``
        now on every row carrying it, a row already stored
        ``Missing`` included; a row already ``Released``,
        ``Completed`` or ``Canceled`` stays as it is, and a number
        outside ``requested`` is never marked.  The missing numbers
        are stored in the same transaction, and in the same
        ascending walk, as the found ones.  Without ``requested``
        no number is marked.
        """
        missing = (
            sorted(set(requested) - set(statuses)) if requested is not None else []
        )
        if not statuses and not missing:
            return 0
        conn = get_connection()
        try:
            updated = 0
            with conn.cursor() as cur:
                # One walk over the found and the missing numbers
                # together, in ascending order, so two calls at once take
                # the rows' locks in the same order.
                for reference_nbr in sorted(set(statuses) | set(missing)):
                    if reference_nbr in statuses:
                        cur.execute(
                            "UPDATE transfer_releases SET erp_status = %s, "
                            "erp_status_checked_at = now() "
                            "WHERE reference_nbr = %s",
                            (statuses[reference_nbr], reference_nbr),
                        )
                    else:
                        cur.execute(
                            "UPDATE transfer_releases SET erp_status = %s, "
                            "erp_status_checked_at = now() "
                            "WHERE reference_nbr = %s "
                            "AND (erp_status IS NULL "
                            "OR erp_status NOT IN %s)",
                            (
                                MISSING_ERP_STATUS,
                                reference_nbr,
                                _FINISHED_TRANSFER_ERP_STATUSES,
                            ),
                        )
                    updated += cur.rowcount
            conn.commit()
            return updated
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def list_in_flight(self) -> list[dict]:
        """Every row that can carry in-flight transfer units, one read.

        Every stored row whose ``outcome`` is ``created`` or ``exists``
        and whose ``reference_nbr`` is non-null — the rows that tie a
        stored line snapshot to a transfer order written to Acumatica
        — in id order, in one SELECT with no limit.  The caller decides
        which of the rows are still in flight (an ``erp_status`` of
        ``Released``, ``Completed``, ``Canceled`` or ``Missing``
        stops the row counting, the on-hand sync then showing the
        moved stock) and
        how their lines count; ``list_newest`` keeps its 50-row audit
        default and is not used for this.  Every column of the row
        comes back (``created_at`` and ``updated_at`` as ISO-8601
        strings, ``lines`` the stored snapshot with its quantities as
        the whole numbers the jsonb column stores).

        The read runs through ``get_cursor``, as the repository's
        other reads do: inside a ``one_connection()`` block it shares
        the block's connection, and in a request the connection pool
        bounds it.  It issues one read and writes nothing.
        """
        with get_cursor() as cur:
            cur.execute(
                "SELECT * FROM transfer_releases "
                "WHERE outcome IN ('created', 'exists') "
                "AND reference_nbr IS NOT NULL "
                "ORDER BY id"
            )
            return [_row_to_dict(r) for r in cur.fetchall()]

    def list_newest(self, limit: int = 50) -> list[dict]:
        """The newest stored release rows, at most ``limit`` of them.

        Ordered by ``created_at DESC, id DESC`` so equal timestamps
        list deterministically (insertion order reversed); every
        column of the row comes back (``created_at`` and ``updated_at``
        as ISO-8601 strings, ``lines`` the stored snapshot with its
        quantities as the whole numbers the jsonb column stores).
        """
        with get_cursor() as cur:
            cur.execute(
                "SELECT * FROM transfer_releases "
                "ORDER BY created_at DESC, id DESC LIMIT %s",
                (limit,),
            )
            return [_row_to_dict(r) for r in cur.fetchall()]

    def orders_by_origin(self, as_of) -> dict[str, str]:
        """The origin tags of ``as_of`` that a transfer in the ERP holds.

        The tags that start with ``AIERP transfer <as_of> `` — the
        plain tag and each counted one.  The newest row of each tag
        speaks for it: a tag is held, mapping to its transfer's
        reference number, when that newest row has outcome
        ``created`` or ``exists``, carries a reference number and
        its ``erp_status`` is not ``Missing`` — a released,
        completed or canceled transfer still holds its tag, because
        the ERP still has it under it.  A newest row without a
        reference number (``pending``, ``aborted`` or ``error``) or
        stored ``Missing`` leaves the tag free.
        """
        if isinstance(as_of, datetime):
            day = as_of.date().isoformat()
        elif isinstance(as_of, date):
            day = as_of.isoformat()
        else:
            day = str(as_of)
        prefix = f"AIERP transfer {day} "
        with get_cursor() as cur:
            cur.execute(
                "SELECT origin, reference_nbr, outcome, erp_status "
                "FROM transfer_releases WHERE starts_with(origin, %s) "
                "ORDER BY created_at DESC, id DESC",
                (prefix,),
            )
            rows = cur.fetchall()
        taken: dict[str, str] = {}
        seen: set[str] = set()
        for row in rows:
            origin = row["origin"]
            if origin in seen:
                continue
            seen.add(origin)
            if (
                row["outcome"] in ("created", "exists")
                and row["reference_nbr"]
                and row["erp_status"] != MISSING_ERP_STATUS
            ):
                taken[origin] = row["reference_nbr"]
        return taken
