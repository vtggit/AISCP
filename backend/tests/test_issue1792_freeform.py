"""Issue #1792 proof: the in-flight reads ride the normal connection
path.

The in-flight plan-release read
(``app.aggregate.projection._in_flight_release_lines``) and the
in-flight transfer-release read
(``TransferReleasePostgresRepository.list_in_flight``) read through
``get_cursor`` like the setup's other reads: outside a
``one_connection()`` block each read opens exactly one connection of
its own, and inside a block a ``get_cursor()`` read and the two reads
share the block's one connection — proved here, with every
``psycopg2.connect`` counted, under an origin only this proof uses:
the proof's in-flight plan release (outcome "created", an order
number, no ERP status) and its in-flight transfer release (outcome
"created", a reference number, no ERP status) come back in each
read's rows, each standalone read opens exactly one connection, and
the reads inside the block still return the proof's rows.  The proof
deletes its rows at the end, even when an assertion fails.
"""

import psycopg2

from app.aggregate import projection
from app.db.connection import get_connection, get_cursor, one_connection
from app.repositories.transfer_releases_postgres_repository import (
    TransferReleasePostgresRepository,
)
from tests.factories import (
    delete_release_rows,
    insert_plan_release,
    insert_transfer_release,
)

# The origin only this proof's rows carry.
ORIGIN = "AIERP issue 1792 proof origin"
SITE = "1792"
ITEM = "A1792"
SUPPLIER = "SUP-1792"
MONTH = "2026-12"
ORDER_NBR = "PO-1792-1"
REFERENCE_NBR = "TR-1792-1"
LINE = {"item_code": ITEM, "quantity": 100, "unit_cost": 2.0, "value": 200.0}


def test_issue1792_freeform(monkeypatch) -> None:
    # Count every psycopg2.connect of the test, the counting wrapper
    # around the real one.
    connects = [0]
    real_connect = psycopg2.connect

    def counting_connect(*args, **kwargs):
        connects[0] += 1
        return real_connect(*args, **kwargs)

    monkeypatch.setattr(psycopg2, "connect", counting_connect)

    conn = get_connection()
    try:
        with conn.cursor() as cur:
            # Rows a failed earlier run left behind carry the proof's
            # own origin only.
            delete_release_rows(cur, origin=ORIGIN)
            insert_plan_release(
                cur,
                MONTH,
                SITE,
                SUPPLIER,
                [LINE],
                origin=ORIGIN,
                order_nbr=ORDER_NBR,
            )
            insert_transfer_release(
                cur,
                SITE,
                SITE + "B",
                [LINE],
                origin=ORIGIN,
                reference_nbr=REFERENCE_NBR,
            )
        conn.commit()

        # Outside a block: the plan-release read opens exactly one
        # connection of its own, and its rows include the proof's
        # plan release.
        connects[0] = 0
        plan_rows = projection._in_flight_release_lines(None)
        assert connects[0] == 1
        proof_plan_rows = [row for row in plan_rows if row["origin"] == ORIGIN]
        assert [
            (row["order_nbr"], row["outcome"], row["erp_status"])
            for row in proof_plan_rows
        ] == [(ORDER_NBR, "created", None)], proof_plan_rows

        # Outside a block: the transfer-release read opens exactly
        # one connection of its own, and its rows include the
        # proof's transfer release.
        connects[0] = 0
        transfer_rows = TransferReleasePostgresRepository().list_in_flight()
        assert connects[0] == 1
        proof_transfer_rows = [row for row in transfer_rows if row["origin"] == ORIGIN]
        assert [
            (row["reference_nbr"], row["outcome"], row["erp_status"])
            for row in proof_transfer_rows
        ] == [(REFERENCE_NBR, "created", None)], proof_transfer_rows

        # Inside a one_connection() block: a get_cursor() read and
        # the two reads open one connection between them, and the
        # two reads still return the proof's rows.
        connects[0] = 0
        with one_connection():
            with get_cursor() as cur:
                cur.execute("SELECT 1")
            plan_rows = projection._in_flight_release_lines(None)
            transfer_rows = TransferReleasePostgresRepository().list_in_flight()
        assert connects[0] == 1
        assert [
            (row["order_nbr"], row["outcome"], row["erp_status"])
            for row in plan_rows
            if row["origin"] == ORIGIN
        ] == [(ORDER_NBR, "created", None)], plan_rows
        assert [
            (row["reference_nbr"], row["outcome"], row["erp_status"])
            for row in transfer_rows
            if row["origin"] == ORIGIN
        ] == [(REFERENCE_NBR, "created", None)], transfer_rows
    finally:
        with conn.cursor() as cur:
            delete_release_rows(cur, origin=ORIGIN)
        conn.commit()
        conn.close()
