"""PostgreSQL repository for plan_releases — the release audit.

Every confirmed release inserts one row per (site, supplier) group,
written ``pending`` before the Acumatica batch call, then updates each
row to the batch's per-group outcome.  Rows are never deleted;
``list_newest`` lists them newest first for the audit route.

Every row carries ``source_system`` — ``'acumatica'`` or ``'odoo'``,
the ERP holding its order — defaulting to ``'acumatica'`` for rows
stored without naming one.  The Acumatica readback and reconciliation
queries (``list_readback_order_nbrs``, ``mark_erp_readbacks``,
``list_unanswered``, ``stored_order_nbrs``, ``list_snapshots_for_origins``
and ``orders_by_origin``) filter on ``source_system = 'acumatica'``
in SQL, so an order number held by both ERPs is never asked about or
stored on the other ERP's row.

The release confirm additionally serializes on a session-level
PostgreSQL advisory lock (``pg_try_advisory_lock`` on the fixed key
``RELEASE_LOCK_KEY``) taken on its own connection and held for the
duration of the release — so the "one confirm at a time" guarantee
holds across several API worker processes, not just one: a second
confirm that cannot take the lock is refused 409 by the route.
"""

import json
from collections.abc import Iterable
from datetime import datetime
from decimal import Decimal

from app.db.connection import get_connection, get_cursor

# The fixed advisory-lock key the release confirm serializes on.
RELEASE_LOCK_KEY = 538

# The source systems a plan_releases row may name: the ERP holding
# its order.  ``insert_pending`` defaults to Acumatica, the ERP every
# release stored before the discriminator existed went to.
SOURCE_SYSTEMS = ("acumatica", "odoo")
DEFAULT_SOURCE_SYSTEM = "acumatica"

# The erp_status stored when a successful read leaves out an order
# number that was asked for: the order is no longer in Acumatica.
# A row carrying it keeps its last-read ``erp_lines`` and is still
# asked for on the next read, so an order that returns gets its
# status again; it is not in flight, unlike a status the ERP
# returned.
MISSING_ERP_STATUS = "Missing"

# The outcomes whose rows tie a stored line snapshot to a PO that
# exists in Acumatica under the row's origin: created (the write
# landed), exists (an order carried the origin then) or aborted (a
# mid-batch auth or transport failure after the write landed).
_SNAPSHOT_OUTCOMES = ("created", "exists", "aborted")


def _json_default(obj: object) -> str:
    """The exact decimal spelling of a Decimal in the line snapshot.

    The snapshot is the exact record of what was sent, so its
    monetary fields are stored as exact decimal strings — never
    floating-point numbers — and any other non-serializable shape
    fails the insert instead of being silently re-shaped.
    """
    if isinstance(obj, Decimal):
        return str(obj)
    raise TypeError(f"not JSON serializable: {type(obj).__name__}")


def _row_to_dict(row) -> dict:
    d = dict(row)
    for key in ("created_at", "updated_at"):
        value = d.get(key)
        if isinstance(value, datetime):
            d[key] = value.isoformat()
    return d


def acquire_release_lock():
    """Try to take the release advisory lock on its own connection.

    Runs ``pg_try_advisory_lock(RELEASE_LOCK_KEY)`` on a fresh
    connection and returns that connection — the lock is held by the
    session until the connection is closed or unlocked, so the caller
    must hold it for the whole release and pass it back to
    :func:`release_lock` in a ``finally``.  Returns ``None`` when
    another session already holds the lock; nothing is acquired.
    """
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT pg_try_advisory_lock(%s)", (RELEASE_LOCK_KEY,))
            acquired = bool(cur.fetchone()[0])
        if not acquired:
            conn.close()
            return None
        return conn
    except Exception:
        conn.close()
        raise


def release_lock(conn) -> None:
    """Unlock the release advisory lock and close its connection.

    Best effort: an unlock failure never replaces the caller's
    exception, and the connection is closed either way — the session
    end would release the lock with it.
    """
    if conn is None:
        return
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT pg_advisory_unlock(%s)", (RELEASE_LOCK_KEY,))
            conn.commit()
    except Exception:
        pass
    finally:
        conn.close()


class PlanReleasePostgresRepository:
    """PostgreSQL repository for the plan_releases table."""

    def insert_pending(
        self,
        *,
        month: str,
        site_code: str,
        supplier_code: str,
        origin: str,
        lines: list[dict],
        value: Decimal,
        actor: str,
        source_system: str = DEFAULT_SOURCE_SYSTEM,
    ) -> int:
        """Insert one ``pending`` release row and return its id.

        The row stores the group's identity (month, site, supplier,
        origin tag), the exact line snapshot sent to Acumatica (jsonb),
        its line count and value, the confirming actor, and the ERP
        holding the order (``source_system``: ``'acumatica'`` by
        default, or ``'odoo'``).  It is
        committed on its own, so the row is visible to other sessions
        — including the Acumatica batch call — while the release is in
        flight.
        """
        if source_system not in SOURCE_SYSTEMS:
            raise ValueError(
                f"source_system must be one of {SOURCE_SYSTEMS}, "
                f"not {source_system!r}"
            )
        conn = get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "INSERT INTO plan_releases "
                    "(month, site_code, supplier_code, origin, outcome, "
                    "line_count, value, lines, actor, source_system) "
                    "VALUES (%s, %s, %s, %s, 'pending', %s, %s, %s::jsonb, %s, %s) "
                    "RETURNING id",
                    (
                        month,
                        site_code,
                        supplier_code,
                        origin,
                        len(lines),
                        value,
                        json.dumps(lines, default=_json_default),
                        actor,
                        source_system,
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
        order_nbr: str | None = None,
        warehouse_code: str | None = None,
        vendor_code: str | None = None,
        error: str | None = None,
    ) -> bool:
        """Set one row's outcome, order number, codes and error by id.

        Bumps ``updated_at`` to now and clears ``erp_checked_at``, so
        a later lookup asks for the row again even when the batch ran
        past the ten-minute mark.  Returns True when a row was
        updated.
        """
        conn = get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE plan_releases SET outcome = %s, order_nbr = %s, "
                    "warehouse_code = %s, vendor_code = %s, error = %s, "
                    "erp_checked_at = NULL, updated_at = now() WHERE id = %s",
                    (
                        outcome,
                        order_nbr,
                        warehouse_code,
                        vendor_code,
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

    def list_unanswered(self) -> list[dict]:
        """The release attempts with no order number, oldest first.

        Every row without an ``order_nbr`` whose outcome is
        ``pending``, ``error`` or ``aborted`` and that has not been
        looked up yet (no ``erp_checked_at``) and whose
        ``source_system`` is ``'acumatica'``: an attempt whose
        answer may have been lost in Acumatica.  Ordered by
        ``created_at`` then ``id``, oldest first.
        """
        with get_cursor() as cur:
            cur.execute(
                "SELECT * FROM plan_releases "
                "WHERE order_nbr IS NULL "
                "AND outcome IN ('pending', 'error', 'aborted') "
                "AND erp_checked_at IS NULL "
                "AND source_system = 'acumatica' "
                "ORDER BY created_at ASC, id ASC"
            )
            return [_row_to_dict(row) for row in cur.fetchall()]

    def stored_order_nbrs(self, order_nbrs) -> set[str]:
        """The given order numbers that a stored row names.

        The subset of ``order_nbrs`` carried by any stored row's
        ``order_nbr`` among Acumatica's rows (``source_system =
        'acumatica'``), so an Odoo row naming a number never masks
        an Acumatica order of the same number; an empty input
        answers the empty set without a query.
        """
        numbers = [number for number in order_nbrs if number]
        if not numbers:
            return set()
        with get_cursor() as cur:
            cur.execute(
                "SELECT DISTINCT order_nbr FROM plan_releases "
                "WHERE order_nbr = ANY(%s) AND source_system = 'acumatica'",
                (numbers,),
            )
            return {row["order_nbr"] for row in cur.fetchall()}

    @staticmethod
    def _found_warehouse_code(order: dict):
        """The first line's warehouse code of a found order, or None."""
        lines = order.get("lines") if isinstance(order, dict) else None
        if isinstance(lines, list) and lines and isinstance(lines[0], dict):
            return lines[0].get("warehouse_code")
        return None

    @staticmethod
    def _mark_found_on(cur, release_id: int, order: dict) -> bool:
        """Store one found order on its attempt row; a row was updated.

        The row becomes ``created`` with the order's number (a number
        the row already carries is kept), the order's ``vendor_code``,
        the first line's warehouse code and no error, with
        ``erp_status``, ``erp_lines`` and ``erp_checked_at`` set as a
        read-back sets them.  ``updated_at`` is left as it is: the
        order has been in the ERP since the attempt.
        """
        lines = order.get("lines") if isinstance(order, dict) else None
        if not isinstance(lines, list):
            lines = []
        cur.execute(
            "UPDATE plan_releases SET outcome = 'created', "
            "order_nbr = COALESCE(order_nbr, %s), warehouse_code = %s, "
            "vendor_code = %s, error = NULL, erp_status = %s, "
            "erp_lines = %s::jsonb, erp_checked_at = now() WHERE id = %s "
            "AND source_system = 'acumatica'",
            (
                order.get("order_nbr"),
                PlanReleasePostgresRepository._found_warehouse_code(order),
                order.get("vendor_code"),
                order.get("status"),
                json.dumps(lines),
                release_id,
            ),
        )
        return cur.rowcount > 0

    @staticmethod
    def _mark_looked_up_on(cur, release_ids) -> int:
        """Stamp ``erp_checked_at`` on the given rows; rows updated.

        Only rows without an order number whose ``updated_at`` is
        more than ten minutes old are stamped: at a younger attempt
        the ERP may still be at work, so the next look asks again.
        """
        ids = list(release_ids)
        if not ids:
            return 0
        cur.execute(
            "UPDATE plan_releases SET erp_checked_at = now() "
            "WHERE id = ANY(%s) AND order_nbr IS NULL "
            "AND updated_at < now() - INTERVAL '10 minutes' "
            "AND source_system = 'acumatica'",
            (ids,),
        )
        return cur.rowcount

    def mark_found(self, release_id: int, order: dict) -> bool:
        """Store one found order on its attempt row.

        See ``_mark_found_on``: the row becomes ``created`` with the
        order's number, codes, status and lines, and ``updated_at``
        stays as it is.  Returns True when a row was updated.
        """
        conn = get_connection()
        try:
            with conn.cursor() as cur:
                updated = self._mark_found_on(cur, release_id, order)
            conn.commit()
            return updated
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def mark_looked_up(self, release_ids) -> int:
        """Stamp ``erp_checked_at`` on the given rows; rows updated.

        See ``_mark_looked_up_on``: only rows without an order number
        whose ``updated_at`` is more than ten minutes old are
        stamped.
        """
        conn = get_connection()
        try:
            with conn.cursor() as cur:
                updated = self._mark_looked_up_on(cur, release_ids)
            conn.commit()
            return updated
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def store_found_orders(self, assignments, looked_up_ids=()) -> int:
        """Store found orders and looked-up attempts in one transaction.

        ``assignments`` is a list of ``(release_id, order)`` pairs,
        each stored exactly as ``mark_found`` stores it, and
        ``looked_up_ids`` are stamped exactly as ``mark_looked_up``
        stamps them.  Everything commits together or not at all.
        Returns how many assignment rows were updated.
        """
        assignments = list(assignments)
        conn = get_connection()
        try:
            updated = 0
            with conn.cursor() as cur:
                for release_id, order in assignments:
                    if self._mark_found_on(cur, release_id, order):
                        updated += 1
                self._mark_looked_up_on(cur, looked_up_ids)
            conn.commit()
            return updated
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def list_snapshots_for_origins(self, origins: list[str]) -> dict[str, list]:
        """The stored line snapshots of the rows that tie an origin to a
        PO that exists in Acumatica.

        For each origin in ``origins`` (an empty list returns ``{}``),
        the ``lines`` snapshot of every stored row with that origin and
        an outcome in ``created``, ``exists`` or ``aborted`` — the
        outcomes that leave an order carrying the origin behind — in
        id order.  A confirm that is answered ``exists`` by Acumatica
        must not accept it when the current plan's snapshot differs
        from any of them.
        """
        if not origins:
            return {}
        with get_cursor() as cur:
            cur.execute(
                "SELECT origin, lines FROM plan_releases "
                "WHERE origin = ANY(%s) AND outcome = ANY(%s) "
                "AND source_system = 'acumatica' "
                "ORDER BY id",
                (origins, list(_SNAPSHOT_OUTCOMES)),
            )
            rows = cur.fetchall()
        result: dict[str, list] = {}
        for row in rows:
            result.setdefault(row["origin"], []).append(row["lines"])
        return result

    def orders_by_origin(self, month: str) -> dict[str, str]:
        """The origin tags of ``month`` that an order in Acumatica holds.

        The newest row of each origin speaks for it: an origin is
        held, mapping to its order number, when that newest row has
        outcome ``created`` or ``exists``, carries an order number
        and its ``erp_status`` is not ``Missing`` — a completed,
        closed or canceled order still holds its tag, because the
        ERP still has it under it.  A newest row without an order
        number (``pending``, ``aborted`` or ``error``) or stored
        ``Missing`` leaves the tag free.
        Only Acumatica's rows speak: an Odoo release under the same
        origin does not hold the tag in Acumatica.
        """
        with get_cursor() as cur:
            cur.execute(
                "SELECT origin, order_nbr, outcome, erp_status "
                "FROM plan_releases WHERE month = %s "
                "AND source_system = 'acumatica' "
                "ORDER BY created_at DESC, id DESC",
                (month,),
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
                and row["order_nbr"]
                and row["erp_status"] != MISSING_ERP_STATUS
            ):
                taken[origin] = row["order_nbr"]
        return taken

    def list_readback_order_nbrs(self) -> list[str]:
        """The distinct order numbers the readback must read.

        Every stored row whose outcome is ``created`` or ``exists``,
        whose ``order_nbr`` is non-null, and whose ``erp_status`` is
        null or neither ``Completed``, ``Closed`` nor ``Canceled``
        — the rows whose order may have moved on in Acumatica since
        it was last read (a completed, closed or canceled order
        needs no more reads).  A row stored ``Missing`` is named
        again, so an order that is back in the ERP gets its status
        again.  Distinct, in ascending order-number order.

        Only Acumatica's rows (``source_system = 'acumatica'``)
        contribute a number: an Odoo row of the same number never
        asks Acumatica about it.
        """
        with get_cursor() as cur:
            cur.execute(
                "SELECT DISTINCT order_nbr FROM plan_releases "
                "WHERE outcome IN ('created', 'exists') "
                "AND order_nbr IS NOT NULL "
                "AND source_system = 'acumatica' "
                "AND (erp_status IS NULL "
                "OR erp_status NOT IN ('Completed', 'Closed', 'Canceled')) "
                "ORDER BY 1"
            )
            return [row["order_nbr"] for row in cur.fetchall()]

    def mark_erp_readbacks(
        self, found: dict[str, dict], requested: Iterable[str] | None = None
    ) -> int:
        """Store the read-back purchase-order records; rows updated.

        For every order number in ``found`` (an empty mapping updates
        nothing) sets ``erp_status`` to the record's ``status``,
        ``erp_lines`` to the record's ``lines`` — exactly as returned
        — and ``erp_checked_at`` to now on every Acumatica row
        carrying that order number (``source_system = 'acumatica'``),
        so an Odoo row of the same number is never changed by
        Acumatica's answer.  One transaction, committed together.  The
        order numbers are walked in ascending order, so two calls at
        once take the same rows' locks in the same order: the second
        waits for the first to commit, and the two never deadlock.

        When ``requested`` is given — the order numbers the read
        asked for — every requested number the answer leaves out
        gets ``MISSING_ERP_STATUS`` and ``erp_checked_at`` now on
        every Acumatica row carrying it, keeping its last-read
        ``erp_lines``;
        a row already ``Completed``, ``Closed`` or ``Canceled``
        stays as it is, and a number outside ``requested`` is never
        marked.  The missing numbers are stored in the same
        transaction, and in the same ascending walk, as the found
        ones.  Without ``requested`` no number is marked.
        """
        missing = sorted(set(requested) - set(found)) if requested is not None else []
        if not found and not missing:
            return 0
        conn = get_connection()
        try:
            updated = 0
            with conn.cursor() as cur:
                # One walk over the found and the missing numbers
                # together, in ascending order, so two calls at once take
                # the rows' locks in the same order.
                for order_nbr in sorted(set(found) | set(missing)):
                    if order_nbr in found:
                        record = found[order_nbr]
                        cur.execute(
                            "UPDATE plan_releases SET erp_status = %s, "
                            "erp_lines = %s::jsonb, erp_checked_at = now() "
                            "WHERE order_nbr = %s "
                            "AND source_system = 'acumatica'",
                            (
                                record["status"],
                                json.dumps(record["lines"]),
                                order_nbr,
                            ),
                        )
                    else:
                        cur.execute(
                            "UPDATE plan_releases SET erp_status = %s, "
                            "erp_checked_at = now() WHERE order_nbr = %s "
                            "AND source_system = 'acumatica' "
                            "AND (erp_status IS NULL "
                            "OR erp_status NOT IN "
                            "('Completed', 'Closed', 'Canceled'))",
                            (MISSING_ERP_STATUS, order_nbr),
                        )
                    updated += cur.rowcount
            conn.commit()
            return updated
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def list_odoo_readback_releases(self) -> list[dict]:
        """The Odoo release rows the Odoo readback must read.

        Every stored row whose ``source_system`` is ``'odoo'``,
        whose outcome is ``created`` or ``exists``, and whose
        ``order_nbr`` is non-null, oldest first by id.  No stored
        ``erp_status`` excludes a row: a row stored ``Canceled``
        may have been merged into an order that now carries its
        lines, and a row stored ``Missing`` may be back in Odoo.
        """
        with get_cursor() as cur:
            cur.execute(
                "SELECT * FROM plan_releases "
                "WHERE source_system = 'odoo' "
                "AND outcome IN ('created', 'exists') "
                "AND order_nbr IS NOT NULL "
                "ORDER BY id ASC"
            )
            return [_row_to_dict(row) for row in cur.fetchall()]

    def mark_odoo_readback(
        self,
        release_id: int,
        *,
        status: str | None,
        lines: list[dict],
        erp_order_nbr: str | None,
    ) -> bool:
        """Store one Odoo readback on its release row; updated?

        Sets ``erp_status`` to the state Odoo holds now, ``erp_lines``
        to the lines stored for this release, ``erp_order_nbr`` to
        the number of the order that currently carries them, and
        ``erp_checked_at`` to now.  ``order_nbr`` is not changed: it
        stays the number the release was first created with.  Only
        an Odoo row of a ``created`` or ``exists`` outcome is
        updated.  Returns True when a row was updated.
        """
        conn = get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE plan_releases SET erp_status = %s, "
                    "erp_lines = %s::jsonb, erp_order_nbr = %s, "
                    "erp_checked_at = now() WHERE id = %s "
                    "AND source_system = 'odoo' "
                    "AND outcome IN ('created', 'exists')",
                    (
                        status,
                        json.dumps(lines),
                        erp_order_nbr,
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

    def mark_odoo_readback_missing(self, release_id: int) -> bool:
        """Store ``Missing`` on one Odoo release row; updated?

        Sets ``erp_status`` to ``MISSING_ERP_STATUS``,
        ``erp_order_nbr`` to null and ``erp_checked_at`` to now,
        keeping the row's last-read ``erp_lines``.  Only an Odoo
        row of a ``created`` or ``exists`` outcome is updated.
        Returns True when a row was updated.
        """
        conn = get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE plan_releases SET erp_status = %s, "
                    "erp_order_nbr = NULL, erp_checked_at = now() "
                    "WHERE id = %s AND source_system = 'odoo' "
                    "AND outcome IN ('created', 'exists')",
                    (MISSING_ERP_STATUS, release_id),
                )
                updated = cur.rowcount > 0
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()
        return updated

    def list_newest(self, source_system: str | None = None) -> list[dict]:
        """Every stored release row, newest first.

        Ordered by ``created_at DESC, id DESC`` so equal timestamps
        list deterministically (insertion order reversed); every
        column of the row comes back (``created_at`` and ``updated_at``
        as ISO-8601 strings, ``value`` the exact ``Decimal`` the
        ``NUMERIC`` column stores, ``lines`` the stored snapshot with
        its monetary fields as exact decimal strings).

        With ``source_system`` given, only rows of that ERP are
        returned — the filter runs in SQL, so a caller collapsing
        rows by order number afterwards never sees the other ERP's
        row of the same number.  Without it, every row comes back.
        """
        with get_cursor() as cur:
            if source_system is None:
                cur.execute(
                    "SELECT * FROM plan_releases ORDER BY created_at DESC, id DESC"
                )
            else:
                cur.execute(
                    "SELECT * FROM plan_releases WHERE source_system = %s "
                    "ORDER BY created_at DESC, id DESC",
                    (source_system,),
                )
            return [_row_to_dict(r) for r in cur.fetchall()]
