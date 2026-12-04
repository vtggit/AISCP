"""Issue #1758 proof: the in-flight read lists the rows that can be in flight.

``app.aggregate.projection._in_flight_release_lines`` keeps its name,
signature, connection and row shape — every column, as dicts, newest
first (``created_at DESC, id DESC``) — and its SELECT now keeps only
the stored rows that can be in flight: ``outcome`` in
``projection._IN_FLIGHT_OUTCOMES``, a non-null ``order_nbr`` and an
``erp_status`` that is null or none of
``projection.FINAL_ERP_STATUSES`` — the two tuples bound as query
parameters, never written into the SQL.  ``_in_flight_supply_lines``
is unchanged: it still applies its rules, and the feed's order
numbers, to every row it is handed.

Proved here, under an origin only this proof uses, with the proof's
rows' ``created_at`` set one second apart, oldest first: one stored
``plan_releases`` row of each kind — "created" with an order number
and no ``erp_status``, "exists" with an order number and "created"
with ``erp_status`` "Open" (the three that can be in flight);
"created" with ``erp_status`` "Completed", "Closed" or "Canceled"
(finished); "created" with no order number (never released); and
"error", "pending" and "aborted" with an order number.  Among the
proof's rows, ``_in_flight_release_lines(None)`` returns exactly the
three that can be in flight, newest first, with their stored columns,
and a stand-in connection that records the read's executed statement
and hands back no rows proves the two tuples are bound as query
parameters, never written into the SQL; the proof deletes its rows at
the end, even when an assertion fails.
"""

import json
from datetime import UTC, datetime, timedelta, timezone

import psycopg2.extras

from app.aggregate import projection
from app.db.connection import get_connection

# The origin only this proof's rows carry.
ORIGIN = "AIERP issue 1758 proof origin"
SITE = "1758"
ITEM = "A1758"
SUPPLIER = "SUP-1758"
# The proof's rows' month, single release line and first created_at.
MONTH = "2026-12"
LINE = {"item_code": ITEM, "quantity": 100, "unit_cost": 2.0, "value": 200.0}
FIRST_CREATED_AT = datetime(2026, 12, 1, 12, 0, 0, tzinfo=UTC)

# (order_nbr, outcome, erp_status) of each stored row, oldest first.
KINDS = [
    # finished: a "created" row carrying a final erp status.
    ("PO-1758-1", "created", "Completed"),
    ("PO-1758-2", "created", "Closed"),
    ("PO-1758-3", "created", "Canceled"),
    # never released: a "created" row with no order number.
    (None, "created", None),
    # outcomes that never carry a live order.
    ("PO-1758-4", "error", None),
    ("PO-1758-5", "pending", None),
    ("PO-1758-6", "aborted", None),
    # the three that can be in flight, newest last.
    ("PO-1758-7", "created", None),
    ("PO-1758-8", "exists", None),
    ("PO-1758-9", "created", "Open"),
]
# The read's expected answer: the three that can be in flight, newest
# first.
EXPECTED_KINDS = [
    ("PO-1758-9", "created", "Open"),
    ("PO-1758-8", "exists", None),
    ("PO-1758-7", "created", None),
]

RELEASE_SQL = (
    "INSERT INTO plan_releases (month, site_code, supplier_code, origin, "
    "order_nbr, outcome, line_count, value, lines, actor, erp_status, "
    "created_at, updated_at) "
    "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)"
)


def _store_proof_rows(cur) -> None:
    """The proof's one plan_releases row of each kind, under the
    proof's own origin, oldest first (created_at one second apart)."""
    for position, (order_nbr, outcome, erp_status) in enumerate(KINDS):
        created_at = FIRST_CREATED_AT + timedelta(seconds=position)
        cur.execute(
            RELEASE_SQL,
            (
                MONTH,
                SITE,
                SUPPLIER,
                ORIGIN,
                order_nbr,
                outcome,
                1,
                200.0,
                json.dumps([LINE]),
                "test",
                erp_status,
                created_at,
                created_at,
            ),
        )


def _stored_proof_rows(conn) -> list[dict]:
    """The proof's stored rows, every column, newest first — the row
    shape the read passes on."""
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute(
            "SELECT * FROM plan_releases WHERE origin = %s "
            "ORDER BY created_at DESC, id DESC",
            (ORIGIN,),
        )
        return [dict(row) for row in cur.fetchall()]


def _recorded_execute(monkeypatch) -> list:
    """A recording stand-in for the read's own ``psycopg2.connect``.

    Bound to the import-time binding ``projection._psycopg2_connect``,
    it answers the read's one cursor with a recorder that stores each
    executed statement with its bound parameters and hands back no
    rows: the parameter passing is proven without touching the
    database.
    """
    recorded = []

    class _Cursor:
        def __enter__(self):
            return self

        def __exit__(self, *exc_info):
            return False

        def execute(self, sql, params=None):
            recorded.append((sql, params))

        def fetchall(self):
            return []

    class _Connection:
        def cursor(self, cursor_factory=None):
            return _Cursor()

        def close(self):
            pass

    monkeypatch.setattr(
        projection, "_psycopg2_connect", lambda **_kwargs: _Connection()
    )
    return recorded


def test_issue1758_freeform(monkeypatch) -> None:
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            # Rows a failed earlier run left behind carry the proof's
            # own origin only.
            cur.execute("DELETE FROM plan_releases WHERE origin = %s", (ORIGIN,))
            _store_proof_rows(cur)
        conn.commit()

        rows = projection._in_flight_release_lines(None)

        # Other in-flight rows may sit in the database beside the
        # proof's; only the proof's own rows are asserted on.
        proof_rows = [row for row in rows if row["origin"] == ORIGIN]

        # Exactly the three that can be in flight, newest first.
        assert [
            (row["order_nbr"], row["outcome"], row["erp_status"]) for row in proof_rows
        ] == EXPECTED_KINDS, proof_rows

        # With their stored columns, as the stored rows pass them on.
        stored = _stored_proof_rows(conn)
        assert len(stored) == len(KINDS), stored
        assert [
            (row["order_nbr"], row["outcome"], row["erp_status"]) for row in stored
        ] == [kind for kind in reversed(KINDS)], stored
        expected_rows = [
            row
            for row in stored
            if (row["order_nbr"], row["outcome"], row["erp_status"]) in EXPECTED_KINDS
        ]
        assert proof_rows == expected_rows, proof_rows

        # The two tuples bound as query parameters, never written into
        # the SQL.
        recorded = _recorded_execute(monkeypatch)
        assert projection._in_flight_release_lines(None) == []
        sql, params = recorded[0]
        assert params == (
            projection._IN_FLIGHT_OUTCOMES,
            projection.FINAL_ERP_STATUSES,
        ), params
        assert all(isinstance(param, tuple) for param in params), params
        for literal in (
            *projection._IN_FLIGHT_OUTCOMES,
            *projection.FINAL_ERP_STATUSES,
        ):
            assert f"'{literal}'" not in sql, sql
    finally:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM plan_releases WHERE origin = %s", (ORIGIN,))
        conn.commit()
        conn.close()
