"""Issue #2391 proof: hand-over is per ERP, by (source_system, order_nbr).

A released order counts as still on its way, and as waiting for
approval, only until the feed of its own ERP carries it: the same
order number in Acumatica and in Odoo is two orders, and one feed
never hands the other over.  A null source_system reads as
Acumatica's.  Proved through GET /api/recommendations (the
in-flight supply), GET /api/exceptions (awaiting approval),
``waiting_orders`` and ``release_awaiting_rows``, with rows seeded
through ``tests.factories``.
"""

from datetime import UTC, date, datetime, timedelta

from app.db.connection import get_connection
from app.inbox import execution
from app.recommend.waiting_orders import waiting_orders
from tests.factories import (
    insert_demand_events,
    insert_item_site,
    insert_lead_times,
    insert_on_hand,
    insert_open_purchase_line,
    insert_plan_release,
)

TAG = "2391"
ORIGIN = "issue-2391"
SITE = "154"
ITEM = "A2391"
SUPPLIER = "SUP-2391"
ORDER = "PO-2391-1"
AS_OF = date(2026, 9, 30)
AS_OF_STR = AS_OF.isoformat()
FIRST_DAY = AS_OF - timedelta(days=359)
FEED_DT = datetime(2026, 9, 30, 0, 0, 0, tzinfo=UTC)
NOW = datetime.now(UTC)


def _seed_base(cur) -> None:
    insert_demand_events(
        cur,
        ITEM,
        SITE,
        {FIRST_DAY + timedelta(days=i): 30.0 for i in range(360)},
        tag=TAG,
    )
    insert_lead_times(
        cur,
        ITEM,
        [
            (
                date(2026, 8, 20) + timedelta(days=i),
                date(2026, 8, 20) + timedelta(days=i + 10),
            )
            for i in range(3)
        ],
        tag=TAG,
        supplier_code=SUPPLIER,
    )
    insert_item_site(
        cur, ITEM, SITE, tag=TAG, unit_cost=2.0, reorder_point=300.0, safety_stock=0.0
    )
    insert_on_hand(cur, ITEM, SITE, 40.0, FEED_DT, tag=TAG)


def _release(cur, source_system, quantity, *, vendor_code, stamp):
    insert_plan_release(
        cur,
        "2026-10",
        SITE,
        SUPPLIER,
        [
            {
                "item_code": ITEM,
                "quantity": quantity,
                "unit_cost": 2.0,
                "value": quantity * 2.0,
            }
        ],
        origin=ORIGIN,
        order_nbr=ORDER,
        outcome="created",
        erp_status="On Hold",
        vendor_code=vendor_code,
        source_system=source_system,
        created_at=stamp,
        updated_at=stamp,
    )


def _seed_releases(cur) -> None:
    _release(cur, "acumatica", 100, vendor_code="V-ACU", stamp=NOW - timedelta(days=5))
    _release(cur, "odoo", 60, vendor_code="V-ODOO", stamp=NOW - timedelta(days=4))


def _feed(cur, *, source_system, order_nbr, open_units, business_key):
    insert_open_purchase_line(
        cur,
        ITEM,
        SITE,
        business_key,
        tag=TAG,
        supplier_code=SUPPLIER,
        order_type="po",
        open_units=open_units,
        promised_on=date(2026, 10, 5),
        ordered_on=date(2026, 9, 20),
        as_of=FEED_DT,
        source_system=source_system,
        order_nbr=order_nbr,
    )


def _run(cur) -> None:
    conn = get_connection()
    try:
        with conn.cursor() as cursor:
            cur(cursor)
        conn.commit()
    finally:
        conn.close()


def _clear_feed() -> None:
    _run(lambda cur: cur.execute("DELETE FROM open_purchase_lines"))


def _clear_releases() -> None:
    _run(lambda cur: cur.execute("DELETE FROM plan_releases"))


def _on_order(client) -> float:
    response = client.get("/api/recommendations", params={"as_of": AS_OF_STR})
    assert response.status_code == 200, response.text
    rows = {(row["item_code"], row["site_code"]): row for row in response.json()}
    row = rows[(ITEM, SITE)]
    assert row["status"] == "ok", row
    return row["on_order_units"]


def _awaiting_details(client) -> list[str]:
    response = client.get("/api/exceptions")
    assert response.status_code == 200, response.text
    return [
        row["detail"]
        for row in response.json()["rows"]
        if row["kind"] == "release_awaiting_approval"
        and row["detail"].startswith(f"{ORDER} to ")
    ]


def test_issue2391_freeform(client) -> None:
    # --- Baseline and both ERPs in flight: no feed yet. -------------------
    _run(_seed_base)
    assert _on_order(client) == 0
    _run(_seed_releases)
    assert _on_order(client) == 160

    # --- Acumatica's feed hands over only Acumatica's order. --------------
    _run(
        lambda cur: _feed(
            cur,
            source_system="acumatica",
            order_nbr=ORDER,
            open_units=50.0,
            business_key=f"PO:{ORDER}:1",
        )
    )
    # Feed 50 plus the Odoo release's 60; Acumatica's 100 is gone.
    assert _on_order(client) == 110

    # --- Odoo's feed hands over only Odoo's order. ------------------------
    _run(
        lambda cur: _feed(
            cur,
            source_system="odoo",
            order_nbr=ORDER,
            open_units=20.0,
            business_key="odoo:db2391:purchase.order.line:99",
        )
    )
    # Both feeds only: 50 + 20, neither release counted again.
    assert _on_order(client) == 70
    assert _awaiting_details(client) == []

    # --- A null feed stamp is Acumatica's. --------------------------------
    _clear_feed()
    _run(
        lambda cur: _feed(
            cur,
            source_system=None,
            order_nbr=ORDER,
            open_units=50.0,
            business_key=f"PO:{ORDER}:2",
        )
    )
    assert _on_order(client) == 110
    details = _awaiting_details(client)
    assert any(" to V-ODOO " in detail for detail in details), details
    assert not any(" to V-ACU " in detail for detail in details), details

    # --- Acumatica exactly as before: a legacy key, no stored number. ----
    _clear_feed()
    _run(
        lambda cur: _feed(
            cur,
            source_system="acumatica",
            order_nbr=None,
            open_units=50.0,
            business_key=f"PO:{ORDER}:1",
        )
    )
    assert _on_order(client) == 110

    # --- An Odoo key names no order number, so it hands nothing over. ---
    _clear_feed()
    _run(
        lambda cur: _feed(
            cur,
            source_system="odoo",
            order_nbr=None,
            open_units=20.0,
            business_key="odoo:db2391:purchase.order.line:99",
        )
    )
    assert _on_order(client) == 180

    # --- Waiting dedupes by tuple, not by bare number. -------------------
    _clear_feed()
    _clear_releases()
    _run(
        lambda cur: (
            _release(
                cur, "acumatica", 10, vendor_code="V-ACU", stamp=NOW - timedelta(days=5)
            ),
            _release(
                cur, "odoo", 20, vendor_code="V-ODOO", stamp=NOW - timedelta(days=4)
            ),
            _release(
                cur, "acumatica", 99, vendor_code="V-ACU", stamp=NOW - timedelta(days=1)
            ),
        )
    )
    entries = waiting_orders().get((ITEM, SITE), [])
    # The oldest Acumatica row (10) and the Odoo row (20): the newer
    # Acumatica duplicate (99) does not replace the oldest.
    assert [entry["units"] for entry in entries] == [10.0, 20.0], entries
    assert [entry["order_nbr"] for entry in entries] == [ORDER, ORDER]

    _run(
        lambda cur: _feed(
            cur,
            source_system="acumatica",
            order_nbr=ORDER,
            open_units=50.0,
            business_key=f"PO:{ORDER}:1",
        )
    )
    entries = waiting_orders().get((ITEM, SITE), [])
    assert [entry["units"] for entry in entries] == [20.0], entries

    _clear_feed()
    _run(
        lambda cur: _feed(
            cur,
            source_system="odoo",
            order_nbr=ORDER,
            open_units=20.0,
            business_key="odoo:db2391:purchase.order.line:99",
        )
    )
    # Only Odoo's feed is present now: Odoo's order is handed over
    # and Acumatica's oldest row waits again.
    entries = waiting_orders().get((ITEM, SITE), [])
    assert [entry["units"] for entry in entries] == [10.0], entries

    # --- Null release stamps read as Acumatica in the awaiting rule. -----
    def awaiting_row(source_system, vendor_code):
        return {
            "id": f"R-{vendor_code}",
            "outcome": "created",
            "order_nbr": ORDER,
            "vendor_code": vendor_code,
            "updated_at": NOW - timedelta(days=5),
            "erp_status": "On Hold",
            "source_system": source_system,
        }

    rows = [
        awaiting_row("acumatica", "V-ACU"),
        awaiting_row("odoo", "V-ODOO"),
        awaiting_row(None, "V-NULL"),
    ]

    def keys(feed):
        return [
            row.key for row in execution.release_awaiting_rows(rows, feed, 3.0, now=NOW)
        ]

    assert keys({("acumatica", ORDER)}) == ["release_awaiting_approval:R-V-ODOO"]
    assert sorted(keys({("odoo", ORDER)})) == [
        "release_awaiting_approval:R-V-ACU",
        "release_awaiting_approval:R-V-NULL",
    ]
    assert keys({("acumatica", ORDER), ("odoo", ORDER)}) == []
    assert len(keys({("acumatica", "PO-OTHER")})) == 3
