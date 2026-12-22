"""Issue #2176 proof: the exceptions rows name each other's risk.

The release and transfer rows still awaiting the ERP name the
item of the stockout ranking they hold at their site, and the
stockout rows name the oldest released order still waiting for
approval in the ERP for their item-site.  Against the test
database, with the releases and transfers real rows through
``tests.factories`` under the proof's own codes (made some days
old and removed afterwards) and ``stockout_ranked`` a stand-in
in ``app.api.exceptions``, read as a non-admin user: the listed
awaiting rows name their at-risk item, the unlisted statuses
and the one-day order do not appear as awaiting rows, every
stockout row names its oldest waiting order or none, and the
list still answers when the waiting read or the stockout source
is down.
"""

from datetime import UTC, date, datetime, timedelta

from fastapi.testclient import TestClient

import app.api.exceptions as exceptions
from app.db.connection import get_connection
from app.inbox import execution, planning
from app.main import app
from tests.factories import (
    delete_release_rows,
    insert_plan_release,
    insert_transfer_release,
)

ORIGIN = "issue-2176"
MAIN = "ST-2176"
OTHER = "ST-2176-other"
FROM = "ST-2176-from"
TO = "ST-2176-to"
TO2 = "ST-2176-to2"
SUPPLIER = "SUP-2176"

ONE = "I-2176-one"
THREE_A = "I-2176-three-a"
THREE_B = "I-2176-three-b"
THREE_C = "I-2176-three-c"
NODATE = "I-2176-nodate"
UNREAD = "I-2176-unread"
SHARED = "I-2176-shared"
NOSUP = "I-2176-nosup"
OTHER_ITEM = "I-2176-othersite"
CANCELLED = "I-2176-cancelled"
TRANSFER_TO_ITEM = "I-2176-transfer-to"
TRANSFER_FROM_ITEM = "I-2176-transfer-from"
OPEN_ITEM = "I-2176-open"
CANCELED_ITEM = "I-2176-canceled"
CLOSED_ITEM = "I-2176-closed"
COMPLETED_ITEM = "I-2176-completed"
YOUNG_ITEM = "I-2176-young"

PO_ONE = "PO-2176-one"
PO_THREE = "PO-2176-three"
PO_NODATE = "PO-2176-nodate"
PO_UNREAD = "PO-2176-unread"
PO_SHARED_A = "PO-2176-shared-a"
PO_SHARED_B = "PO-2176-shared-b"
PO_NOSUP = "PO-2176-nosup"
PO_OTHER = "PO-2176-othersite"
PO_CANCELLED = "PO-2176-cancelled-line"
PO_OPEN = "PO-2176-open"
PO_CANCELED = "PO-2176-canceled"
PO_CLOSED = "PO-2176-closed"
PO_COMPLETED = "PO-2176-completed"
PO_YOUNG = "PO-2176-young"
TR_TO = "TR-2176-to"
TR_FROM = "TR-2176-from"


def _line(item, quantity):
    return {"item_code": item, "quantity": quantity, "unit_cost": 1.0}


def _release(
    cur, order, *, site, supplier, lines, erp_status, erp_lines=None, age_days=5, now
):
    stamp = now - timedelta(days=age_days)
    insert_plan_release(
        cur,
        f"{stamp:%Y-%m}",
        site,
        supplier,
        lines,
        origin=ORIGIN,
        order_nbr=order,
        outcome="created",
        erp_status=erp_status,
        erp_lines=erp_lines,
        created_at=stamp,
    )
    cur.execute(
        "UPDATE plan_releases SET updated_at = %s WHERE order_nbr = %s AND origin = %s",
        (stamp, order, ORIGIN),
    )


def _transfer(cur, reference, *, from_site, to_site, lines, age_days=5, now):
    stamp = now - timedelta(days=age_days)
    insert_transfer_release(
        cur,
        from_site,
        to_site,
        lines,
        origin=ORIGIN,
        reference_nbr=reference,
        outcome="created",
        erp_status=None,
    )
    cur.execute(
        "UPDATE transfer_releases SET updated_at = %s WHERE reference_nbr = %s AND origin = %s",
        (stamp, reference, ORIGIN),
    )


def _stockout_row(item, site, category, projected, today):
    return {
        "category": category,
        "item_code": item,
        "site_code": site,
        "p_stockout": 0.9 if category == "likely" else 0.6,
        "projected_stockout_on": projected,
        "as_of": today,
    }


def test_issue2176_freeform(client, monkeypatch, user_headers):
    now = datetime.now(UTC)
    today = now.date()

    d_one = today + timedelta(days=3)
    d_three_a = today + timedelta(days=3)
    d_three_b = today + timedelta(days=10)
    d_three_c = today + timedelta(days=5)
    d_unread = today + timedelta(days=4)
    d_shared = today + timedelta(days=6)
    d_nosup = today + timedelta(days=7)
    d_transfer_to = today + timedelta(days=4)
    d_late = today + timedelta(days=5)

    stockout_data = [
        _stockout_row(ONE, MAIN, "likely", d_one, today),
        _stockout_row(THREE_B, MAIN, "likely", d_three_b, today),
        _stockout_row(THREE_A, MAIN, "likely", d_three_a, today),
        _stockout_row(THREE_C, MAIN, "likely", d_three_c, today),
        _stockout_row(NODATE, MAIN, "likely", None, today),
        _stockout_row(UNREAD, MAIN, "likely", d_unread, today),
        _stockout_row(SHARED, MAIN, "likely", d_shared, today),
        _stockout_row(NOSUP, MAIN, "likely", d_nosup, today),
        _stockout_row(OTHER_ITEM, OTHER, "at_risk", d_late, today),
        _stockout_row(CANCELLED, MAIN, "at_risk", d_late, today),
        _stockout_row(TRANSFER_TO_ITEM, TO, "at_risk", d_transfer_to, today),
        _stockout_row(TRANSFER_FROM_ITEM, FROM, "at_risk", d_late, today),
        _stockout_row(OPEN_ITEM, MAIN, "at_risk", d_late, today),
        _stockout_row(CANCELED_ITEM, MAIN, "at_risk", d_late, today),
        _stockout_row(CLOSED_ITEM, MAIN, "at_risk", d_late, today),
        _stockout_row(COMPLETED_ITEM, MAIN, "at_risk", d_late, today),
        _stockout_row(YOUNG_ITEM, MAIN, "likely", d_late, today),
    ]

    def _seed(cur) -> None:
        _release(
            cur,
            PO_ONE,
            site=MAIN,
            supplier=SUPPLIER,
            lines=[_line(ONE, 10)],
            erp_status="On Hold",
            now=now,
        )
        # The lines are stored out of projected-date order: the
        # earliest-running-out item is not the first line.
        _release(
            cur,
            PO_THREE,
            site=MAIN,
            supplier=SUPPLIER,
            lines=[_line(THREE_B, 10), _line(THREE_A, 10), _line(THREE_C, 10)],
            erp_status="On Hold",
            now=now,
        )
        _release(
            cur,
            PO_NODATE,
            site=MAIN,
            supplier=SUPPLIER,
            lines=[_line(NODATE, 10)],
            erp_status="Pending Approval",
            now=now,
        )
        _release(
            cur,
            PO_UNREAD,
            site=MAIN,
            supplier=SUPPLIER,
            lines=[_line(UNREAD, 10)],
            erp_status=None,
            now=now,
        )
        _release(
            cur,
            PO_SHARED_A,
            site=MAIN,
            supplier=SUPPLIER,
            lines=[_line(SHARED, 10)],
            erp_status="On Hold",
            age_days=6,
            now=now,
        )
        _release(
            cur,
            PO_SHARED_B,
            site=MAIN,
            supplier=SUPPLIER,
            lines=[_line(SHARED, 10)],
            erp_status="On Hold",
            age_days=5,
            now=now,
        )
        _release(
            cur,
            PO_NOSUP,
            site=MAIN,
            supplier="",
            lines=[_line(NOSUP, 10)],
            erp_status="On Hold",
            now=now,
        )
        _release(
            cur,
            PO_OTHER,
            site=MAIN,
            supplier=SUPPLIER,
            lines=[_line(OTHER_ITEM, 10)],
            erp_status="On Hold",
            now=now,
        )
        _release(
            cur,
            PO_CANCELLED,
            site=MAIN,
            supplier=SUPPLIER,
            lines=[_line(CANCELLED, 10)],
            erp_status="On Hold",
            erp_lines=[
                {
                    "item_code": CANCELLED,
                    "order_qty": 10,
                    "received_qty": 0,
                    "cancelled": True,
                }
            ],
            now=now,
        )
        _release(
            cur,
            PO_OPEN,
            site=MAIN,
            supplier=SUPPLIER,
            lines=[_line(OPEN_ITEM, 10)],
            erp_status="Open",
            now=now,
        )
        _release(
            cur,
            PO_CANCELED,
            site=MAIN,
            supplier=SUPPLIER,
            lines=[_line(CANCELED_ITEM, 10)],
            erp_status="Canceled",
            now=now,
        )
        _release(
            cur,
            PO_CLOSED,
            site=MAIN,
            supplier=SUPPLIER,
            lines=[_line(CLOSED_ITEM, 10)],
            erp_status="Closed",
            now=now,
        )
        _release(
            cur,
            PO_COMPLETED,
            site=MAIN,
            supplier=SUPPLIER,
            lines=[_line(COMPLETED_ITEM, 10)],
            erp_status="Completed",
            now=now,
        )
        _release(
            cur,
            PO_YOUNG,
            site=MAIN,
            supplier=SUPPLIER,
            lines=[_line(YOUNG_ITEM, 10)],
            erp_status="On Hold",
            age_days=1,
            now=now,
        )
        _transfer(
            cur,
            TR_TO,
            from_site=FROM,
            to_site=TO,
            lines=[_line(TRANSFER_TO_ITEM, 20)],
            now=now,
        )
        _transfer(
            cur,
            TR_FROM,
            from_site=FROM,
            to_site=TO2,
            lines=[_line(TRANSFER_FROM_ITEM, 20)],
            now=now,
        )

    conn = get_connection()
    try:
        with conn.cursor() as cur:
            _seed(cur)
        conn.commit()
    finally:
        conn.close()

    try:

        def fake_ranked(as_of=None):
            return [dict(row) for row in stockout_data]

        monkeypatch.setattr(exceptions, "stockout_ranked", fake_ranked)
        real_waiting = exceptions.waiting_orders
        waiting_calls = []

        def counting_waiting():
            waiting_calls.append(1)
            return real_waiting()

        monkeypatch.setattr(exceptions, "waiting_orders", counting_waiting)

        user_client = TestClient(app, headers=user_headers)

        def get_list():
            response = user_client.get("/api/exceptions")
            assert response.status_code == 200, response.text
            return response.json()

        def release_row(rows, order):
            return next(
                row
                for row in rows
                if row["kind"] == "release_awaiting_approval"
                and row["detail"].startswith(f"{order} to ")
            )

        def transfer_row(rows, reference):
            return next(
                row
                for row in rows
                if row["kind"] == "transfer_awaiting_release"
                and row["detail"].startswith(f"transfer {reference} ")
            )

        def stockout_row(rows, item, site):
            return next(
                row
                for row in rows
                if row["kind"] in ("stockout_likely", "stockout_at_risk")
                and row["item_code"] == item
                and row["site_code"] == site
            )

        # -- The list, as a non-admin user. ------------------------------
        body = get_list()
        assert body["sources_failed"] == []
        assert waiting_calls == [1]
        rows = body["rows"]

        release_orders = [
            row["detail"].split(" to ", 1)[0]
            for row in rows
            if row["kind"] == "release_awaiting_approval"
        ]
        assert set(release_orders) == {
            PO_ONE,
            PO_THREE,
            PO_NODATE,
            PO_UNREAD,
            PO_SHARED_A,
            PO_SHARED_B,
            PO_NOSUP,
            PO_OTHER,
            PO_CANCELLED,
        }
        for order in (PO_OPEN, PO_CANCELED, PO_CLOSED, PO_COMPLETED, PO_YOUNG):
            assert order not in release_orders
        for row in rows:
            if row["kind"] == "release_awaiting_approval":
                assert row["severity"] == "medium" and row["view"] == "#/releases"
            if row["kind"] == "transfer_awaiting_release":
                assert row["severity"] == "medium" and row["view"] == "#/orders"

        assert release_row(rows, PO_ONE)["detail"].endswith(
            f"; holds {ONE} at {MAIN} (projected stockout {d_one.isoformat()})"
        )
        assert release_row(rows, PO_THREE)["detail"].endswith(
            f"; holds {THREE_A} at {MAIN} (projected stockout {d_three_a.isoformat()})"
            " and 2 more at risk"
        )
        assert release_row(rows, PO_NODATE)["detail"].endswith(
            f"; holds {NODATE} at {MAIN} (no projected stockout date)"
        )
        assert release_row(rows, PO_UNREAD)["detail"].endswith(
            f"; holds {UNREAD} at {MAIN} (projected stockout {d_unread.isoformat()})"
        )
        for order in (PO_SHARED_A, PO_SHARED_B):
            assert release_row(rows, order)["detail"].endswith(
                f"; holds {SHARED} at {MAIN} (projected stockout {d_shared.isoformat()})"
            )
        assert release_row(rows, PO_NOSUP)["detail"].endswith(
            f"; holds {NOSUP} at {MAIN} (projected stockout {d_nosup.isoformat()})"
        )
        assert "; holds" not in release_row(rows, PO_OTHER)["detail"]
        assert "; holds" not in release_row(rows, PO_CANCELLED)["detail"]

        assert transfer_row(rows, TR_TO)["detail"].endswith(
            f"; holds {TRANSFER_TO_ITEM} at {TO} (projected stockout {d_transfer_to.isoformat()})"
        )
        assert "; holds" not in transfer_row(rows, TR_FROM)["detail"]

        # Every stockout row names its oldest waiting order, or none.
        named = {
            (ONE, MAIN): PO_ONE,
            (THREE_A, MAIN): PO_THREE,
            (THREE_B, MAIN): PO_THREE,
            (THREE_C, MAIN): PO_THREE,
            (NODATE, MAIN): PO_NODATE,
            (UNREAD, MAIN): PO_UNREAD,
            (SHARED, MAIN): PO_SHARED_A,
            (YOUNG_ITEM, MAIN): PO_YOUNG,
        }
        for (item, site), order in named.items():
            assert stockout_row(rows, item, site)["detail"].endswith(
                f"; order {order} waits for approval in the ERP"
            ), (item, site)
        for item, site in (
            (NOSUP, MAIN),
            (OTHER_ITEM, OTHER),
            (CANCELLED, MAIN),
            (TRANSFER_TO_ITEM, TO),
            (TRANSFER_FROM_ITEM, FROM),
            (OPEN_ITEM, MAIN),
            (CANCELED_ITEM, MAIN),
            (CLOSED_ITEM, MAIN),
            (COMPLETED_ITEM, MAIN),
        ):
            assert (
                "waits for approval" not in stockout_row(rows, item, site)["detail"]
            ), (item, site)

        # -- The waiting orders' read down: stockout rows as before. ----
        def down_waiting():
            raise RuntimeError("the waiting read is down")

        monkeypatch.setattr(exceptions, "waiting_orders", down_waiting)
        body = get_list()
        assert body["sources_failed"] == []
        rows = body["rows"]
        assert all(
            "waits for approval" not in row["detail"]
            for row in rows
            if row["kind"] in ("stockout_likely", "stockout_at_risk")
        )
        assert release_row(rows, PO_ONE)["detail"].endswith(
            f"; holds {ONE} at {MAIN} (projected stockout {d_one.isoformat()})"
        )
        assert transfer_row(rows, TR_TO)["detail"].endswith(
            f"; holds {TRANSFER_TO_ITEM} at {TO} (projected stockout {d_transfer_to.isoformat()})"
        )

        # -- The stockout source down: awaiting rows name no item. ------
        monkeypatch.setattr(exceptions, "waiting_orders", counting_waiting)

        def down_ranked(as_of=None):
            raise RuntimeError("the stockout source is down")

        monkeypatch.setattr(exceptions, "stockout_ranked", down_ranked)
        body = get_list()
        assert body["sources_failed"] == ["stockout"]
        rows = body["rows"]
        assert not any(
            row["kind"] in ("stockout_likely", "stockout_at_risk") for row in rows
        )
        assert set(
            row["detail"].split(" to ", 1)[0]
            for row in rows
            if row["kind"] == "release_awaiting_approval"
        ) == {
            PO_ONE,
            PO_THREE,
            PO_NODATE,
            PO_UNREAD,
            PO_SHARED_A,
            PO_SHARED_B,
            PO_NOSUP,
            PO_OTHER,
            PO_CANCELLED,
        }
        assert all(
            "; holds" not in row["detail"]
            for row in rows
            if row["kind"] in ("release_awaiting_approval", "transfer_awaiting_release")
        )
        assert (
            len([row for row in rows if row["kind"] == "transfer_awaiting_release"])
            == 2
        )

        # -- Malformed rows raise nothing. --------------------------------
        malformed_now = datetime.now(UTC)
        old = malformed_now - timedelta(days=5)
        at_risk = {
            (ONE, MAIN): {"projected_stockout_on": d_one},
            (42, MAIN): {"projected_stockout_on": d_one},
        }
        release_rows = execution.release_awaiting_rows(
            [
                {
                    "id": "M-1",
                    "outcome": "created",
                    "order_nbr": "PO-M1",
                    "site_code": 42,
                    "lines": [{"item_code": 42, "quantity": "lots"}],
                    "erp_status": None,
                    "updated_at": old,
                },
                {
                    "id": "M-2",
                    "outcome": "created",
                    "order_nbr": "PO-M2",
                    "site_code": MAIN,
                    "lines": "not a list",
                    "erp_status": "On Hold",
                    "updated_at": old,
                },
                {
                    "id": "M-3",
                    "outcome": "created",
                    "order_nbr": "PO-M3",
                    "site_code": MAIN,
                    "lines": [_line(ONE, "lots")],
                    "erp_status": "On Hold",
                    "updated_at": old,
                },
            ],
            set(),
            3.0,
            now=malformed_now,
            at_risk=at_risk,
        )
        assert len(release_rows) == 3
        assert all("; holds" not in row.detail for row in release_rows)
        transfer_rows = execution.transfer_awaiting_rows(
            [
                {
                    "id": "T-M1",
                    "reference_nbr": "TR-M1",
                    "from_site_code": FROM,
                    "to_site_code": 42,
                    "lines": [{"item_code": 42, "quantity": "lots"}],
                    "erp_status": None,
                    "updated_at": old,
                },
                {
                    "id": "T-M2",
                    "reference_nbr": "TR-M2",
                    "from_site_code": FROM,
                    "to_site_code": TO,
                    "lines": "not a list",
                    "erp_status": None,
                    "updated_at": old,
                },
            ],
            3.0,
            now=malformed_now,
            at_risk=at_risk,
        )
        assert len(transfer_rows) == 2
        assert all("; holds" not in row.detail for row in transfer_rows)
        # A malformed waiting answer names no order, and the oldest
        # order is the one from its first day, in either order given.
        plain = {
            "category": "likely",
            "item_code": ONE,
            "site_code": MAIN,
            "projected_stockout_on": d_one,
            "p_stockout": 0.9,
            "as_of": today,
        }
        malformed = planning.stockout_rows(
            [dict(plain)], waiting={(ONE, MAIN): "not a list"}
        )
        assert len(malformed) == 1 and "waits for approval" not in malformed[0].detail
        oldest = planning.stockout_rows(
            [dict(plain)],
            waiting={
                (ONE, MAIN): [
                    {"order_nbr": "PO-LATER", "released_on": today},
                    {
                        "order_nbr": "PO-EARLIER",
                        "released_on": today - timedelta(days=2),
                    },
                ]
            },
        )
        assert oldest[0].detail.endswith(
            "; order PO-EARLIER waits for approval in the ERP"
        )
    finally:
        conn = get_connection()
        try:
            with conn.cursor() as cur:
                delete_release_rows(cur, origin=ORIGIN)
            conn.commit()
        finally:
            conn.close()
