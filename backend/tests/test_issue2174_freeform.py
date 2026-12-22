"""Issue #2174 proof: a stockout row's released order that still
waits for approval in the ERP.

A released order the ERP has not approved yet is a candidate for a
stockout row's expedite remedy: the expedite read of
``app.api.stockout`` is the expedite list with the answer of
``app.recommend.waiting_orders.waiting_orders`` under the key
``waiting``, and a row whose item has no open line to expedite names
the oldest of the item's waiting orders — ``kind`` expedite, the
order's ``order_nbr``, ``units``, ``supplier_code`` and
``supplier_name``, every other key null, and a note when more orders
of the item wait at the site.  A released order does not wait once
the ERP approved it (``Open``) or canceled it, once the newest
purchase-feed snapshot still carries its number, once its release
never created one, for another site, or when the item's units read
no positive quantity.  ``StockoutRemedy`` gains no field; the remedy
stored beside a decision (``proposed_remedy``) follows by itself.

Against the test database, with the ranking, the expedite list, the
transfer suggestions and the order plan as stand-ins in
``app.api.stockout``, every item but two given a transfer suggestion
(so a row whose order does not wait reads transfer) and the two
suppliers, the one open purchase line and the release rows — through
``tests.factories.insert_plan_release`` — as real rows under the
proof's own codes, removed afterwards:

* the orders that wait: 273 units on hold; the older of two and the
  oldest of three, with the sentence about the others, whatever the
  order they were stored in; an order not read back yet; one in
  Pending Approval; one the ERP shows as changed (90 ordered and 20
  received, and 30 more: 100 units); one order number stored twice,
  named once with its first date; one of a supplier without a name;
  and one with a quantity written as a text;
* the orders that do not wait leave the row its transfer: approved
  (``Open``), ``Canceled``, in the purchase feed, never created, for
  another site, an item whose line was cancelled in the ERP, and an
  item with no readable quantity;
* an item with an open line as well as a waiting order keeps the
  open line; an item with nothing has no remedy;
* ``proposed_remedy`` answers the same remedy for the first row;
* with transfers first in the remedy order, a row with a transfer
  reads ``transfer``, and the one without it still names its order;
* with ``waiting_orders`` raising, the list answers 200 and every
  remedy is null; without ``include_remedy`` it answers every row,
  without the key.
"""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from fastapi.testclient import TestClient

import app.api.stockout as stockout_api
from app.db.connection import get_connection
from app.main import app
from app.recommend import reorder
from tests.factories import (
    delete_release_rows,
    delete_seeded,
    insert_open_purchase_line,
    insert_plan_release,
    insert_supplier,
)

TAG = "2174"
ORIGIN = "issue-2174"
SITE = "ST-2174"
OTHER_SITE = "ST-2174-b"
DONOR_SITE = "ST-2174-c"
SUPPLIER_A = "SUP-2174-a"  # the supplier the read model names
SUPPLIER_A_NAME = "Alpha Vendor 2174"
SUPPLIER_B = "SUP-2174-b"  # the supplier it holds without a name
MONTH = "2026-12"
AS_OF = date(2026, 12, 20)
FEED_AS_OF = datetime(2026, 12, 20, 12, 0, 0, tzinfo=UTC)
FIRST = datetime(2026, 11, 1, 12, 0, 0, tzinfo=UTC)
SECOND = datetime(2026, 11, 2, 12, 0, 0, tzinfo=UTC)
THIRD = datetime(2026, 11, 3, 12, 0, 0, tzinfo=UTC)

ADMIN_TOKEN = "dev-secret-token:admin"
SETTINGS_URL = "/api/settings"
REMEDY_ORDER_KEY = "decisions.remedy_order"
OTHER_ORDER = "transfer,expedite,raise_order"

W1, W2, W3, W4, W5, W6, W7, W8, W9 = (f"I-2174-w{n}" for n in range(1, 10))
N1, N2, N3, N4, N5, N6, N7 = (f"I-2174-n{n}" for n in range(1, 8))
O1, Z = "I-2174-o1", "I-2174-z"
ORDER_W1, ORDER_W2_A, ORDER_W2_B = (f"PO-2174-w{p}" for p in ("1", "2a", "2b"))
ORDER_W3_A, ORDER_W3_B, ORDER_W3_C = (f"PO-2174-w{p}" for p in ("3a", "3b", "3c"))
ORDER_W4, ORDER_W5, ORDER_W6, ORDER_W7, ORDER_W8, ORDER_W9 = (
    f"PO-2174-w{n}" for n in range(4, 10)
)
ORDER_N1, ORDER_N2, ORDER_N3, ORDER_N4, ORDER_N5, ORDER_N6, ORDER_N7 = (
    f"PO-2174-n{n}" for n in range(1, 8)
)
ORDER_O1 = "PO-2174-o1"

ITEMS = [W1, W2, W3, W4, W5, W6, W7, W8, W9, N1, N2, N3, N4, N5, N6, N7, O1, Z]


def _line(item, quantity):
    return {"item_code": item, "quantity": quantity, "unit_cost": 1.0}


def _release(
    cur,
    order_nbr,
    item,
    quantity,
    *,
    erp_status=None,
    erp_lines=None,
    created_at=FIRST,
    outcome="created",
    supplier=SUPPLIER_A,
    site=SITE,
) -> None:
    insert_plan_release(
        cur,
        MONTH,
        site,
        supplier,
        [_line(item, quantity)],
        origin=ORIGIN,
        order_nbr=order_nbr,
        outcome=outcome,
        erp_status=erp_status,
        erp_lines=erp_lines,
        created_at=created_at,
    )


def _seed(cur) -> None:
    """The proof's real rows: two suppliers, one open purchase line
    and the release rows."""
    insert_supplier(
        cur,
        SUPPLIER_A,
        tag=TAG,
        vendor_code="V-2174-a",
        name=SUPPLIER_A_NAME,
    )
    insert_supplier(cur, SUPPLIER_B, tag=TAG, vendor_code="V-2174-b", name=None)
    # The one open purchase line: its business key's order number is
    # in the newest feed snapshot, so the release of that number does
    # not wait.
    insert_open_purchase_line(
        cur,
        N3,
        SITE,
        f"RO:{ORDER_N3}",
        tag=TAG,
        supplier_code=SUPPLIER_A,
        open_units=70.0,
        promised_on=date(2026, 12, 25),
        ordered_on=date(2026, 11, 30),
        as_of=FEED_AS_OF,
    )
    # -- The orders that wait. -------------------------------------------
    # w1: 273 units, on hold.
    _release(cur, ORDER_W1, W1, 273, erp_status="On Hold")
    # w2: two orders; the younger stored first, the older named.
    _release(cur, ORDER_W2_B, W2, 10, erp_status="On Hold", created_at=SECOND)
    _release(cur, ORDER_W2_A, W2, 10, erp_status="On Hold", created_at=FIRST)
    # w3: three orders, stored newest, oldest, and a third sharing
    # the oldest's release date; the oldest named.
    _release(
        cur,
        ORDER_W3_C,
        W3,
        5,
        erp_status="Pending Approval",
        created_at=THIRD,
    )
    _release(cur, ORDER_W3_A, W3, 5, erp_status="On Hold", created_at=FIRST)
    # The third order shares the oldest's release date: the id
    # tie-break of the ordering keeps the oldest of the three the
    # one named.
    _release(cur, ORDER_W3_B, W3, 5, erp_status=None, created_at=FIRST)
    # w4: not read back yet.
    _release(cur, ORDER_W4, W4, 40)
    # w5: in Pending Approval.
    _release(
        cur,
        ORDER_W5,
        W5,
        33,
        erp_status="Pending Approval",
        created_at=SECOND,
    )
    # w6: the ERP shows it changed — 90 ordered and 20 received, and
    # 30 more: 100 units.
    _release(
        cur,
        ORDER_W6,
        W6,
        120,
        erp_status="On Hold",
        erp_lines=[
            {"item_code": W6, "order_qty": 90, "received_qty": 20},
            {"item_code": W6, "order_qty": 30, "received_qty": 0},
        ],
        created_at=THIRD,
    )
    # w7: one order number stored twice, the younger first; named
    # once, with its first date.
    _release(
        cur,
        ORDER_W7,
        W7,
        60,
        erp_status="On Hold",
        created_at=SECOND,
    )
    _release(cur, ORDER_W7, W7, 50, erp_status="On Hold", created_at=FIRST)
    # w8: a supplier the read model holds without a name.
    _release(cur, ORDER_W8, W8, 25, erp_status="On Hold", supplier=SUPPLIER_B)
    # w9: a quantity written as a text.
    _release(cur, ORDER_W9, W9, "45", created_at=SECOND)
    # -- The orders that do not wait: the row keeps its transfer. --------
    # n1: approved by the ERP.
    _release(cur, ORDER_N1, N1, 70, erp_status="Open")
    # n2: canceled by the ERP.
    _release(cur, ORDER_N2, N2, 70, erp_status="Canceled")
    # n3: the newest feed snapshot still carries its number.
    _release(cur, ORDER_N3, N3, 70)
    # n4: its release never created one.
    _release(cur, ORDER_N4, N4, 70, outcome="error")
    # n5: for another site.
    _release(
        cur,
        ORDER_N5,
        N5,
        70,
        erp_status="On Hold",
        site=OTHER_SITE,
    )
    # n6: the line cancelled in the ERP.
    _release(
        cur,
        ORDER_N6,
        N6,
        40,
        erp_status="On Hold",
        erp_lines=[
            {
                "item_code": N6,
                "order_qty": 40,
                "received_qty": 0,
                "cancelled": True,
            }
        ],
    )
    # n7: no readable quantity.
    _release(cur, ORDER_N7, N7, "seventy")
    # o1: a waiting order as well as an open line; the line wins.
    _release(cur, ORDER_O1, O1, 15, erp_status="On Hold", created_at=SECOND)


def _row(item, rank) -> dict:
    """One stand-in stockout row: every field filled, at the fixed
    as-of, at the proof's site."""
    return {
        "rank": rank,
        "category": "likely" if rank <= 9 else "at_risk",
        "item_code": item,
        "site_code": SITE,
        "on_hand_units": float(rank),
        "open_supply_units": 10.0 + rank,
        "open_supply_due_by": AS_OF + timedelta(days=rank),
        "unit_cost": 1.5,
        "lead_time_days": 10.0,
        "lead_time_demand": 20.0,
        "p_stockout": round(0.99 - rank / 100, 2),
        "days_of_cover": 3.5,
        "projected_stockout_on": AS_OF + timedelta(days=3 + rank),
        "recommended_reorder_point_units": 40,
        "expected_units_short": 5.0 + rank,
        "money_at_risk": 7.5 + rank,
        "as_of": AS_OF,
        "notes": [f"note {item}"],
        "arithmetic": f"{item} arithmetic",
    }


ROWS = {item: _row(item, rank) for rank, item in enumerate(ITEMS, start=1)}

# The one open line of the expedite list: O1's.
EXPEDITE_ANSWER = {
    "as_of": "2026-12-20",
    "lines": [
        {
            "order_type": "RO",
            "order_nbr": "PO-2174-open",
            "line_nbr": "1",
            "item_code": O1,
            "site_code": SITE,
            "supplier_code": SUPPLIER_A,
            "ordered_on": date(2026, 11, 30),
            "promised_on": date(2026, 12, 10),
            "expected_on": date(2026, 12, 10),
            "promise_is_default": False,
            "open_units": 55.0,
            "open_value": 82.5,
            "days_late": None,
            "on_hand_units": 2.0,
            "d": 1.0,
            "days_of_cover": 1.5,
            "projected_stockout_on": date(2026, 12, 5),
            "reasons": ["after_stockout"],
            "supplier_on_time_rate": 0.9,
            "vendor_code": "V-2174-a",
            "supplier_name": SUPPLIER_A_NAME,
        }
    ],
    "stale_excluded": 0,
}


def _suggestion(item):
    return {
        "item_code": item,
        "source_system": "test",
        "from_site": DONOR_SITE,
        "to_site": SITE,
        "quantity": 20.0,
        "unit_cost": 1.5,
        "value": Decimal("30.0"),
        "to_site_need": 30,
        "from_site_surplus": 25,
        "arithmetic": f"move 20 of {item}",
    }


# Every item but two has a transfer suggestion: W4 (the waiting item
# the transfer-first check names its order for) and Z (the item with
# nothing).
SUGGESTED_ITEMS = [item for item in ITEMS if item not in (W4, Z)]
TRANSFER_ANSWER = {
    "as_of": AS_OF,
    "suggestion_count": len(SUGGESTED_ITEMS),
    "total_value": sum((Decimal("30.0") for _ in SUGGESTED_ITEMS), Decimal(0)),
    "suggestions": [_suggestion(item) for item in SUGGESTED_ITEMS],
}

PLAN_ANSWER = {
    "as_of": AS_OF,
    "horizon_days": 7,
    "line_count": 0,
    "total_value": Decimal(0),
    "suppliers": [],
}


def _order_remedy(
    order_nbr,
    units,
    released_on,
    supplier_code=SUPPLIER_A,
    supplier_name=SUPPLIER_A_NAME,
    suffix="",
):
    return {
        "kind": "expedite",
        "order_type": None,
        "order_nbr": order_nbr,
        "line_nbr": None,
        "expected_on": None,
        "from_site": None,
        "supplier_code": supplier_code,
        "supplier_name": supplier_name,
        "order_by": None,
        "units": units,
        "reason": (
            f"Released {released_on} and still waiting for approval in "
            f"the ERP, so no supplier has it yet.{suffix}"
        ),
    }


def _transfer_remedy(item):
    return {
        "kind": "transfer",
        "order_type": None,
        "order_nbr": None,
        "line_nbr": None,
        "expected_on": None,
        "from_site": DONOR_SITE,
        "supplier_code": None,
        "supplier_name": None,
        "order_by": None,
        "units": 20,
        "reason": (
            f"No open order to expedite; site {DONOR_SITE} holds 25 units "
            "beyond its reorder point plus one order quantity, and this "
            "site is 30 units below its reorder point."
        ),
    }


REMEDIES = {
    W1: _order_remedy(ORDER_W1, 273, "2026-11-01"),
    W2: _order_remedy(
        ORDER_W2_A,
        10,
        "2026-11-01",
        suffix=" 1 more released order for this item waits here too.",
    ),
    W3: _order_remedy(
        ORDER_W3_A,
        5,
        "2026-11-01",
        suffix=" 2 more released orders for this item wait here too.",
    ),
    W4: _order_remedy(ORDER_W4, 40, "2026-11-01"),
    W5: _order_remedy(ORDER_W5, 33, "2026-11-02"),
    W6: _order_remedy(ORDER_W6, 100, "2026-11-03"),
    W7: _order_remedy(ORDER_W7, 50, "2026-11-01"),
    W8: _order_remedy(
        ORDER_W8, 25, "2026-11-01", supplier_code=SUPPLIER_B, supplier_name=None
    ),
    W9: _order_remedy(ORDER_W9, 45, "2026-11-02"),
    O1: {
        "kind": "expedite",
        "order_type": "RO",
        "order_nbr": "PO-2174-open",
        "line_nbr": "1",
        "expected_on": "2026-12-10",
        "from_site": None,
        "supplier_code": SUPPLIER_A,
        "supplier_name": SUPPLIER_A_NAME,
        "order_by": None,
        "units": 55,
        "reason": (
            "The open order is expected 2026-12-10, after the projected "
            "stockout on 2026-12-05."
        ),
    },
    # The orders that do not wait leave their rows the transfer.
    **{item: _transfer_remedy(item) for item in (N1, N2, N3, N4, N5, N6, N7)},
    # The item with nothing has no remedy.
    Z: None,
}
TRANSFER_REMEDIES = {item: _transfer_remedy(item) for item in SUGGESTED_ITEMS}


class _Ranked:
    """The stand-in ranking: the proof's fixed rows, in order."""

    def __init__(self, items):
        self.items = items
        self.calls = []

    def __call__(self, as_of=None):
        self.calls.append(as_of)
        return [ROWS[item] for item in self.items]


class _Read:
    """The stand-in for one remedy read: a fixed payload (or a
    raised failure), every call recorded."""

    def __init__(self, answer, raises=None):
        self.answer = answer
        self.raises = raises
        self.calls = []

    def __call__(self, *args, **kwargs):
        self.calls.append((args, kwargs))
        if self.raises is not None:
            raise self.raises
        return self.answer


def test_issue2174_freeform(client, monkeypatch):
    # -- The real rows: two suppliers, one open purchase line and the
    #    release rows, under the proof's own codes. ----------------------
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            _seed(cur)
        conn.commit()
    finally:
        conn.close()
    try:
        ranked = _Ranked(ITEMS)
        expedite = _Read(EXPEDITE_ANSWER)
        transfers = _Read(TRANSFER_ANSWER)
        plan = _Read(PLAN_ANSWER)
        monkeypatch.setattr(stockout_api, "stockout_ranked", ranked)
        monkeypatch.setattr(stockout_api, "expedite_list", expedite)
        monkeypatch.setattr(stockout_api, "build_transfer_suggestions", transfers)
        monkeypatch.setattr(stockout_api, "build_supply_plan", plan)

        params = {
            "limit": 100,
            "include_decided": "true",
            "include_remedy": "true",
        }
        response = client.get("/api/stockout", params=params)
        assert response.status_code == 200, response.text
        body = response.json()
        assert [row["item_code"] for row in body] == ITEMS
        remedies = {row["item_code"]: row["remedy"] for row in body}
        # Every remedy the proof names, key for key: the waiting
        # orders named with the oldest release first, the open line
        # kept over its waiting order, the non-waiting orders left
        # their transfer, and the item with nothing no remedy.
        assert remedies == REMEDIES
        # The reads: the ranking at the route's as-of, the expedite
        # read once with no as-of, the others at the rows' as-of.
        assert ranked.calls == [None]
        assert expedite.calls == [((), {})]
        assert transfers.calls == [((AS_OF,), {})]
        assert plan.calls == [((7, AS_OF), {})]

        # -- The remedy stored beside a decision: the first row's. --------
        with reorder.recommendations_memo():
            proposed = stockout_api.proposed_remedy(ROWS[W1])
        assert proposed == REMEDIES[W1]

        # -- Transfers first in the remedy order. --------------------------
        admin = TestClient(app, headers={"Authorization": f"Bearer {ADMIN_TOKEN}"})
        put = admin.put(
            f"{SETTINGS_URL}/{REMEDY_ORDER_KEY}", json={"value": OTHER_ORDER}
        )
        assert put.status_code == 200, put.text
        response = client.get("/api/stockout", params=params)
        assert response.status_code == 200, response.text
        transfer_first = {row["item_code"]: row["remedy"] for row in response.json()}
        # A row with a transfer reads the transfer — the waiting rows
        # among them as well as the open line's row...
        assert transfer_first == {
            item: (REMEDIES[item] if item in (W4, Z) else TRANSFER_REMEDIES[item])
            for item in ITEMS
        }
        # ...and the one without it still names its order.
        assert transfer_first[W4] == REMEDIES[W4]
        assert transfer_first[W4]["order_nbr"] == ORDER_W4
        assert transfer_first[Z] is None
        # With the default restored, the first answer is back.
        deleted = admin.delete(f"{SETTINGS_URL}/{REMEDY_ORDER_KEY}")
        assert deleted.status_code == 200, deleted.text
        response = client.get("/api/stockout", params=params)
        assert response.status_code == 200, response.text
        assert {row["item_code"]: row["remedy"] for row in response.json()} == REMEDIES

        # -- The waiting read down: the expedite kind has failed. -----------
        monkeypatch.setattr(
            stockout_api,
            "waiting_orders",
            _Read(None, raises=RuntimeError("the waiting read is down")),
        )
        response = client.get("/api/stockout", params=params)
        assert response.status_code == 200, response.text
        assert [row["remedy"] for row in response.json()] == [None] * len(ITEMS)

        # -- Without include_remedy: every row, without the key. ------------
        response = client.get(
            "/api/stockout", params={"limit": 100, "include_decided": "true"}
        )
        assert response.status_code == 200, response.text
        body = response.json()
        assert len(body) == len(ITEMS)
        assert all("remedy" not in row for row in body)
    finally:
        conn = get_connection()
        try:
            with conn.cursor() as cur:
                delete_seeded(cur, tag=TAG)
                delete_release_rows(cur, origin=ORIGIN)
            conn.commit()
        finally:
            conn.close()
