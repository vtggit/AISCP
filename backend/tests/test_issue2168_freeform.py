"""Issue #2168 proof: the run-out of one item-site, and the expedite
list that reads it.

The proof replaces the list's reads, so it needs no stored data: the
open purchase lines, the on-hand quantities, the item-site unit
costs, the "ok" recommendations, the supplier performance, the
suppliers read and the inventory items read all come from fixed
rows, and the server's "today" is pinned to the as-of.

Every item sells 10 a day, the as-of is 2026-11-10 and 20 are on
hand, so the stock alone lasts until 2026-11-12.

  * the rule on its own (``app.recommend.run_out.run_out``): no
    arrivals; half a day of cover; nothing on hand; arrivals out of
    order; an overdue arrival; an exact whole number of days with
    decimals (0.3 at 0.1 a day is 3); a quotient that overflows;
  * the list, checked line by line for its reasons, days of cover
    and run-out date: the example above, with its lines out of date
    order and the first one dated by its supplier's average lead
    time — only a third line, expected on the 30th, is listed, with
    12.0 days and the 22nd; two lines that both come after the
    12th — both listed, with the 12th; an overdue line beside one
    expected on the 14th — both listed, with the 12th; a line
    expected on the run-out day itself — in time; nothing on hand
    and 30 expected today — the next line is listed with 3.0 days
    and the 13th; the same item at another site, which the first
    site's orders do not cover; a line promised more than 90 days
    ago — stale, so it covers nothing; an item without a
    recommendation — only its overdue line is listed, without a
    date.

Stale lines are excluded from the list and from the run-out cover;
overdue lines remain listed as late but do not extend the run-out
cover.
"""

from datetime import date, timedelta

import app.recommend.expedite as expedite_module
from app.recommend.expedite import arrivals_by_key, expedite_list
from app.recommend.run_out import STALE_WINDOW_DAYS, floor_days, run_out
from app.repositories.inventory_items_postgres_repository import (
    InventoryItemPostgresRepository,
)
from app.repositories.item_sites_postgres_repository import (
    ItemSitePostgresRepository,
)
from app.repositories.on_hand_postgres_repository import OnHandPostgresRepository
from app.repositories.open_purchase_lines_postgres_repository import (
    OpenPurchaseLinePostgresRepository,
)
from app.repositories.suppliers_postgres_repository import (
    SupplierPostgresRepository,
)

AS_OF = date(2026, 11, 10)
STOCK_ALONE_RUNS_OUT = date(2026, 11, 12)  # 20 on hand at 10 a day

SITE = "S1"
SUPPLIER = "SUP-2168"


def _line(business_key, item, ordered, promised, open_units, site=SITE):
    """One open purchase line row, shaped like the repository's."""
    return {
        "business_key": business_key,
        "item_code": item,
        "site_code": site,
        "supplier_code": SUPPLIER,
        "order_type": "RO",
        "open_units": open_units,
        "promised_on": promised,
        "ordered_on": ordered,
        "as_of": AS_OF,
        "source_system": "test",
    }


# Item A, the example: 20 on hand, lines out of date order, the first
# dated by the supplier's average lead time (ordered 11-05, promised
# 11-05 — the ERP default — lead time 7, so expected 11-12).
ITEM_A = "I-2168-A"
LINE_A1 = _line("RO-2168:101:1", ITEM_A, date(2026, 11, 5), date(2026, 11, 5), 20)
LINE_A2 = _line("RO-2168:102:1", ITEM_A, date(2026, 11, 2), date(2026, 11, 11), 80)
LINE_A3 = _line("RO-2168:103:1", ITEM_A, date(2026, 11, 8), date(2026, 11, 30), 50)

# Item B: two lines that both come after the 12th.
ITEM_B = "I-2168-B"
LINE_B1 = _line("RO-2168:201:1", ITEM_B, date(2026, 11, 5), date(2026, 11, 15), 40)
LINE_B2 = _line("RO-2168:202:1", ITEM_B, date(2026, 11, 6), date(2026, 11, 20), 60)

# Item C: an overdue line beside one expected on the 14th.
ITEM_C = "I-2168-C"
LINE_C1 = _line("RO-2168:301:1", ITEM_C, date(2026, 11, 1), date(2026, 11, 5), 30)
LINE_C2 = _line("RO-2168:302:1", ITEM_C, date(2026, 11, 6), date(2026, 11, 14), 20)

# Item D: a line expected on the run-out day itself (the 12th); the
# second line, expected the 13th, would be listed if the first did
# not count.
ITEM_D = "I-2168-D"
LINE_D1 = _line("RO-2168:401:1", ITEM_D, date(2026, 11, 5), date(2026, 11, 12), 20)
LINE_D2 = _line("RO-2168:402:1", ITEM_D, date(2026, 11, 6), date(2026, 11, 13), 10)

# Item E: nothing on hand, 30 expected today; the same item at site
# S2, which the S1 orders do not cover.
ITEM_E = "I-2168-E"
LINE_E1 = _line("RO-2168:501:1", ITEM_E, date(2026, 11, 9), date(2026, 11, 10), 30)
LINE_E2 = _line("RO-2168:502:1", ITEM_E, date(2026, 11, 9), date(2026, 11, 15), 20)
LINE_E3 = _line(
    "RO-2168:503:1",
    ITEM_E,
    date(2026, 11, 6),
    date(2026, 11, 13),
    25,
    site="S2",
)

# Item G: a line promised more than 90 days before the as-of (stale)
# beside one expected on the 13th.
ITEM_G = "I-2168-G"
LINE_G1 = _line("RO-2168:701:1", ITEM_G, date(2026, 7, 1), date(2026, 8, 1), 100)
LINE_G2 = _line("RO-2168:702:1", ITEM_G, date(2026, 11, 6), date(2026, 11, 13), 15)

# Item H: no recommendation; one overdue line and one that is not
# late.
ITEM_H = "I-2168-H"
LINE_H1 = _line("RO-2168:801:1", ITEM_H, date(2026, 11, 1), date(2026, 11, 8), 10)
LINE_H2 = _line("RO-2168:802:1", ITEM_H, date(2026, 11, 6), date(2026, 11, 13), 20)

OPEN_LINES = [
    LINE_A1,
    LINE_A2,
    LINE_A3,
    LINE_B1,
    LINE_B2,
    LINE_C1,
    LINE_C2,
    LINE_D1,
    LINE_D2,
    LINE_E1,
    LINE_E2,
    LINE_E3,
    LINE_G1,
    LINE_G2,
    LINE_H1,
    LINE_H2,
]

# (item, site) -> quantity on hand; item E at S1 and item H have no
# on-hand record.
ON_HAND = {
    (ITEM_A, SITE): 20.0,
    (ITEM_B, SITE): 20.0,
    (ITEM_C, SITE): 20.0,
    (ITEM_D, SITE): 20.0,
    (ITEM_E, "S2"): 20.0,
    (ITEM_G, SITE): 20.0,
}

# The "ok" recommendations: every item sells 10 a day, except item H,
# which has none.
RECOMMENDED = (ITEM_A, ITEM_B, ITEM_C, ITEM_D, ITEM_G)


def _ok_recommendation(item, site):
    return {
        "item_code": item,
        "site_code": site,
        "status": "ok",
        "inputs": {
            "d": 10.0,
            "sd_d": 0.0,
            "lt": 7.0,
            "sd_lt": 0.0,
            "z": 1.645,
            "service_level": 0.95,
        },
    }


# order_nbr -> (reasons, days_late, days_of_cover, run-out date,
# on_hand_units, d) for every line the list carries, in the order the
# list ranks them.
EXPECTED_ROWS = {
    "301": (["late"], 5, 2.0, STOCK_ALONE_RUNS_OUT, 20.0, 10.0),
    "202": (["after_stockout"], None, 2.0, STOCK_ALONE_RUNS_OUT, 20.0, 10.0),
    "201": (["after_stockout"], None, 2.0, STOCK_ALONE_RUNS_OUT, 20.0, 10.0),
    "503": (["after_stockout"], None, 2.0, STOCK_ALONE_RUNS_OUT, 20.0, 10.0),
    "302": (["after_stockout"], None, 2.0, STOCK_ALONE_RUNS_OUT, 20.0, 10.0),
    "702": (["after_stockout"], None, 2.0, STOCK_ALONE_RUNS_OUT, 20.0, 10.0),
    "502": (["after_stockout"], None, 3.0, date(2026, 11, 13), 0.0, 10.0),
    "103": (["after_stockout"], None, 12.0, date(2026, 11, 22), 20.0, 10.0),
    "801": (["late"], 2, None, None, 0.0, None),
}
EXPECTED_ORDER = [
    "301",
    "202",
    "201",
    "503",
    "302",
    "702",
    "502",
    "103",
    "801",
]


def test_issue2168_freeform(monkeypatch):
    # -- The rule on its own ----------------------------------------
    # The moved constants: the stale window and the decimal floor.
    assert STALE_WINDOW_DAYS == 90
    assert floor_days(0.3, 0.1) == 3

    # No arrivals: 20 at 10 a day is 2.0 days, the 12th.
    assert run_out(20, 10, [], AS_OF) == (2.0, STOCK_ALONE_RUNS_OUT)
    # Half a day of cover runs out on the as-of itself.
    assert run_out(5, 10, [], AS_OF) == (0.5, AS_OF)
    # Nothing on hand runs out on the as-of itself.
    assert run_out(0, 10, [], AS_OF) == (0.0, AS_OF)
    # Arrivals in any order: taken in date order, the 11th joins the
    # stock (20 + 10 = 3.0 days, the 13th) and the 15th is then too
    # late, so is nothing after it.
    assert run_out(
        20, 10, [(date(2026, 11, 15), 20), (date(2026, 11, 11), 10)], AS_OF
    ) == (3.0, date(2026, 11, 13))
    # An overdue arrival does not count — nobody can say when it
    # arrives — but a later line in time still joins the stock.
    assert run_out(
        20,
        10,
        [(date(2026, 11, 5), 100), (date(2026, 11, 11), 10)],
        AS_OF,
    ) == (3.0, date(2026, 11, 13))
    # An exact whole number of days with decimals: 0.3 at 0.1 a day
    # is 3, not 2.999...
    assert run_out(0.3, 0.1, [], AS_OF) == (3.0, date(2026, 11, 13))
    # A quotient that overflows: the cover reads null, the run-out
    # date lands on date.max.
    assert run_out(1e308, 0.1, [], AS_OF) == (None, date.max)

    # -- The helper: the arrivals of every line the list considers --
    lower = AS_OF - timedelta(days=STALE_WINDOW_DAYS)
    suppliers = {
        SUPPLIER: {
            "supplier_code": SUPPLIER,
            "on_time_rate": 0.9,
            "avg_lead_time_days": 7.0,
        }
    }
    helper_lines = [
        # The ERP-default promise stands for the supplier's average
        # lead time: expected 11-12, not the 11-05 promise.
        _line("HX:1:1", "X", date(2026, 11, 5), date(2026, 11, 5), 20),
        # The supplier's own promise stands.
        _line("HX:2:1", "X", date(2026, 11, 2), date(2026, 11, 11), 80),
        # No open units: not considered.
        _line("HX:3:1", "X", date(2026, 11, 6), date(2026, 11, 13), 0),
        # Undated: not considered.
        _line("HX:4:1", "X", date(2026, 11, 6), None, 30),
        # Promised before the start of the stale window: not
        # considered.
        _line("HX:5:1", "X", date(2026, 7, 1), date(2026, 8, 1), 100),
        # Another site: its own arrivals.
        _line("HY:1:1", "Y", date(2026, 11, 6), date(2026, 11, 13), 25, site="S2"),
    ]
    assert arrivals_by_key(helper_lines, lower, suppliers) == {
        ("X", SITE): [
            (date(2026, 11, 12), 20.0),
            (date(2026, 11, 11), 80.0),
        ],
        ("Y", "S2"): [(date(2026, 11, 13), 25.0)],
    }

    # -- The list ----------------------------------------------------
    calls = {
        "open_lines": 0,
        "on_hand": 0,
        "item_sites": 0,
        "recommendations": 0,
        "supplier_performance": 0,
        "suppliers": 0,
        "inventory_items": 0,
    }

    def fake_open_lines(self):
        calls["open_lines"] += 1
        return [dict(row) for row in OPEN_LINES]

    def fake_on_hand_list_rows(self, limit, offset, **filters):
        calls["on_hand"] += 1
        return [
            {
                "item_code": item,
                "site_code": site,
                "quantity_on_hand": quantity,
                "as_of": "2026-11-10T00:00:00+00:00",
            }
            for (item, site), quantity in sorted(ON_HAND.items())
        ]

    def fake_item_site_list_rows(self, limit, offset, **filters):
        calls["item_sites"] += 1
        rows = []
        for row in OPEN_LINES:
            if (row["item_code"], row["site_code"]) in {
                (r["item_code"], r["site_code"]) for r in rows
            }:
                continue
            rows.append(
                {
                    "item_code": row["item_code"],
                    "site_code": row["site_code"],
                    "unit_cost": 2.0,
                }
            )
        return rows

    def fake_recommendations_for_all(as_of=None):
        calls["recommendations"] += 1
        return [
            _ok_recommendation(item, site) for item in RECOMMENDED for site in (SITE,)
        ] + [_ok_recommendation(ITEM_E, SITE), _ok_recommendation(ITEM_E, "S2")]

    def fake_supplier_performance(as_of=None, window_days=365):
        calls["supplier_performance"] += 1
        return {
            "as_of": as_of.isoformat(),
            "window_days": window_days,
            "suppliers": [dict(entry) for entry in suppliers.values()],
        }

    def fake_suppliers_list_all(self):
        calls["suppliers"] += 1
        return []

    def fake_inventory_items_list_all(self):
        calls["inventory_items"] += 1
        return []

    monkeypatch.setattr(
        OpenPurchaseLinePostgresRepository, "list_latest", fake_open_lines
    )
    monkeypatch.setattr(OnHandPostgresRepository, "list_rows", fake_on_hand_list_rows)
    monkeypatch.setattr(
        ItemSitePostgresRepository, "list_rows", fake_item_site_list_rows
    )
    monkeypatch.setattr(
        expedite_module, "recommendations_for_all", fake_recommendations_for_all
    )
    monkeypatch.setattr(
        expedite_module, "supplier_performance", fake_supplier_performance
    )
    monkeypatch.setattr(SupplierPostgresRepository, "list_all", fake_suppliers_list_all)
    monkeypatch.setattr(
        InventoryItemPostgresRepository, "list_all", fake_inventory_items_list_all
    )
    monkeypatch.setattr(expedite_module, "_today", lambda: AS_OF)

    result = expedite_list(as_of=AS_OF)

    # The reads each happen exactly once, the open lines among them.
    assert calls == {
        "open_lines": 1,
        "on_hand": 1,
        "item_sites": 1,
        "recommendations": 1,
        "supplier_performance": 1,
        "suppliers": 1,
        "inventory_items": 1,
    }
    assert result["as_of"] == AS_OF.isoformat()

    # The stale line (promised before the window) is excluded from
    # the list; nothing else is.
    assert result["stale_excluded"] == 1

    # The ranked lines: the reasons, days of cover and run-out date
    # of every line, line by line.
    listed = result["lines"]
    assert [row["order_nbr"] for row in listed] == EXPECTED_ORDER
    for row in listed:
        reasons, days_late, cover, run_out_on, on_hand_units, d = EXPECTED_ROWS[
            row["order_nbr"]
        ]
        assert row["reasons"] == reasons
        assert row["days_late"] == days_late
        assert row["days_of_cover"] == cover
        assert row["projected_stockout_on"] == run_out_on
        assert row["on_hand_units"] == on_hand_units
        assert row["d"] == d

    # The lines the list leaves out: A1 and A2 (in time), D1 (expected
    # on the run-out day itself — in time, so D2 after it is as well),
    # E1 (expected today), H2 (not late, no date) and G1 (stale).
    unlisted = {row["business_key"].split(":")[1] for row in OPEN_LINES} - {
        row["order_nbr"] for row in listed
    }
    assert unlisted == {
        "101",
        "102",
        "401",
        "402",
        "501",
        "701",
        "802",
    }
