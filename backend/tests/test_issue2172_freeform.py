"""Issue #2172 proof: run-out dates move with arrivals in time.

Every read of both modules is replaced, so no stored data is needed:
repository reads are replaced on their classes and the module-level
reads (recommendations, supplier performance, the as-of resolution)
are replaced in the module's place. Each item-site holds 80 units,
sells 10 a day and has a lead time of 10 days, so the stock alone
lasts from the as-of 2026-11-10 until 2026-11-18.

The assessment: 20 open units expected on the 20th leave 8.0 days
and the 18th, while expected on the 15th they give 10.0 days and the
20th; P(stockout) is 0.5 either way, because the probability stays
on the whole position. Without demand both figures are None.

The ranked rows, each with days of cover, run-out date, open supply,
P(stockout), units short and money at risk: 20 units expected on
the 20th and on the 15th, 20 units on the ERP's default promise
of the 5th, dated on the 15th by the supplier's average lead time
(dated by the promise they would be overdue and move nothing), and
20 overdue units; plus a stale line and no line at all, whose
P(stockout) of 0.7836 comes from the stock alone. The stale line
is on the ERP's default promise of 8-01 with a slow supplier, whose
average lead time would date it on the 14th: it would move the
date if the stale window did not leave it out.

The suppliers: the rows with no as-of and the rows at the newest
data's date both ask ``supplier_performance`` with no argument, the
day before asks it with that day, and a future as-of asks it with
today passed explicitly. ``expedite_list`` on the same reads lists
the 20th and the overdue line with the same date and days of cover
as their stockout rows.
"""

from contextlib import contextmanager
from datetime import date

import app.recommend.expedite as expedite_module
import app.recommend.stockout as stockout_module
from app.recommend.expedite import expedite_list
from app.recommend.stockout import assess_stockout, stockout_ranked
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
DAY_BEFORE = date(2026, 11, 9)
FUTURE = date(2026, 11, 20)
FIXED_TODAY = date(2026, 11, 12)
SITE = "SITE-1"
SUPPLIER = "SUP-2172"
SLOW_SUPPLIER = "SUP-2172-SLOW"
ON_HAND = 80.0
UNIT_COST = 2.0
D, SD_D, LT, SD_LT = 10.0, 5.0, 10.0, 2.0
SERVICE_LEVEL = 0.95
RPP_UNITS = 130

ITEMS = [
    "LATE-2172",
    "INTIME-2172",
    "DEFAULT-2172",
    "OVERDUE-2172",
    "STALE-2172",
    "NONE-2172",
]

LINES = [
    {
        "business_key": "RO:2172:1",
        "item_code": "LATE-2172",
        "site_code": SITE,
        "supplier_code": SUPPLIER,
        "ordered_on": date(2026, 11, 5),
        "promised_on": date(2026, 11, 20),
        "open_units": 20.0,
    },
    {
        "business_key": "RO:2172:2",
        "item_code": "INTIME-2172",
        "site_code": SITE,
        "supplier_code": SUPPLIER,
        "ordered_on": date(2026, 11, 5),
        "promised_on": date(2026, 11, 15),
        "open_units": 20.0,
    },
    {
        "business_key": "RO:2172:3",
        "item_code": "DEFAULT-2172",
        "site_code": SITE,
        "supplier_code": SUPPLIER,
        "ordered_on": date(2026, 11, 5),
        "promised_on": date(2026, 11, 5),
        "open_units": 20.0,
    },
    {
        "business_key": "RO:2172:4",
        "item_code": "OVERDUE-2172",
        "site_code": SITE,
        "supplier_code": SUPPLIER,
        "ordered_on": date(2026, 11, 1),
        "promised_on": date(2026, 11, 5),
        "open_units": 20.0,
    },
    {
        "business_key": "RO:2172:5",
        "item_code": "STALE-2172",
        "site_code": SITE,
        "supplier_code": SLOW_SUPPLIER,
        "ordered_on": date(2026, 8, 1),
        "promised_on": date(2026, 8, 1),
        "open_units": 20.0,
    },
]


def _recommendations() -> list[dict]:
    return [
        {
            "item_code": item_code,
            "site_code": SITE,
            "status": "ok",
            "reorder_point_units": RPP_UNITS,
            "inputs": {
                "d": D,
                "sd_d": SD_D,
                "lt": LT,
                "sd_lt": SD_LT,
                "service_level": SERVICE_LEVEL,
            },
            "notes": [],
        }
        for item_code in ITEMS
    ]


def _performance() -> dict:
    return {
        "as_of": AS_OF.isoformat(),
        "window_days": 365,
        "suppliers": [
            {
                "supplier_code": SUPPLIER,
                "avg_lead_time_days": 10.0,
                "on_time_rate": 1.0,
            },
            {
                "supplier_code": SLOW_SUPPLIER,
                "avg_lead_time_days": 105.0,
                "on_time_rate": 1.0,
            },
        ],
    }


def test_issue2172_freeform(monkeypatch):
    # --- the assessment ---------------------------------------------------
    row = assess_stockout(
        ON_HAND,
        UNIT_COST,
        D,
        SD_D,
        LT,
        SD_LT,
        RPP_UNITS,
        SERVICE_LEVEL,
        AS_OF,
        open_supply_units=20.0,
        arrivals=[(date(2026, 11, 20), 20.0)],
    )
    assert row is not None
    assert row["days_of_cover"] == 8.0
    assert row["projected_stockout_on"] == date(2026, 11, 18)
    assert row["p_stockout"] == 0.5

    row = assess_stockout(
        ON_HAND,
        UNIT_COST,
        D,
        SD_D,
        LT,
        SD_LT,
        RPP_UNITS,
        SERVICE_LEVEL,
        AS_OF,
        open_supply_units=20.0,
        arrivals=[(date(2026, 11, 15), 20.0)],
    )
    assert row is not None
    assert row["days_of_cover"] == 10.0
    assert row["projected_stockout_on"] == date(2026, 11, 20)
    assert row["p_stockout"] == 0.5

    row = assess_stockout(
        0.0,
        UNIT_COST,
        0.0,
        SD_D,
        LT,
        SD_LT,
        RPP_UNITS,
        SERVICE_LEVEL,
        AS_OF,
        arrivals=[(date(2026, 11, 15), 20.0)],
    )
    assert row is not None
    assert row["days_of_cover"] is None
    assert row["projected_stockout_on"] is None

    # --- replace the reads of both modules, on their classes ------------
    def fake_on_hand_list_rows(self, limit, offset, **filters):
        return [
            {
                "item_code": item_code,
                "site_code": SITE,
                "quantity_on_hand": ON_HAND,
            }
            for item_code in ITEMS
        ]

    def fake_item_site_list_rows(self, limit, offset, **filters):
        return [
            {"item_code": item_code, "site_code": SITE, "unit_cost": UNIT_COST}
            for item_code in ITEMS
        ]

    def fake_open_list_latest(self, pairs=None):
        return [dict(line) for line in LINES]

    monkeypatch.setattr(OnHandPostgresRepository, "list_rows", fake_on_hand_list_rows)
    monkeypatch.setattr(
        ItemSitePostgresRepository, "list_rows", fake_item_site_list_rows
    )
    monkeypatch.setattr(
        OpenPurchaseLinePostgresRepository, "list_latest", fake_open_list_latest
    )
    monkeypatch.setattr(SupplierPostgresRepository, "list_all", lambda self: [])
    monkeypatch.setattr(InventoryItemPostgresRepository, "list_all", lambda self: [])

    def fake_recommendations(as_of=None):
        return _recommendations()

    monkeypatch.setattr(
        stockout_module, "recommendations_for_all", fake_recommendations
    )
    monkeypatch.setattr(
        expedite_module, "recommendations_for_all", fake_recommendations
    )

    stockout_performance_calls: list[tuple[tuple, dict]] = []
    expedite_performance_calls: list[tuple[tuple, dict]] = []

    def fake_stockout_performance(*args, **kwargs):
        stockout_performance_calls.append((args, kwargs))
        return _performance()

    def fake_expedite_performance(*args, **kwargs):
        expedite_performance_calls.append((args, kwargs))
        return _performance()

    monkeypatch.setattr(
        stockout_module, "supplier_performance", fake_stockout_performance
    )
    monkeypatch.setattr(
        expedite_module, "supplier_performance", fake_expedite_performance
    )
    monkeypatch.setattr(stockout_module, "_today", lambda: FIXED_TODAY)
    monkeypatch.setattr(expedite_module, "_today", lambda: FIXED_TODAY)

    get_cursor_calls: list[int] = []
    default_as_of_calls: list[object] = []

    @contextmanager
    def fake_get_cursor():
        get_cursor_calls.append(1)
        yield object()

    def fake_default_as_of(cur):
        default_as_of_calls.append(cur)
        return AS_OF

    monkeypatch.setattr(stockout_module, "get_cursor", fake_get_cursor)
    monkeypatch.setattr(stockout_module, "default_as_of", fake_default_as_of)

    # --- the ranked rows, no as-of and at the newest data's date --------
    rows_no_as_of = stockout_ranked()
    # Resolved through get_cursor() + default_as_of, and the suppliers
    # asked with no argument.
    assert get_cursor_calls
    assert default_as_of_calls
    assert stockout_performance_calls == [((), {})]

    get_cursor_calls.clear()
    default_as_of_calls.clear()
    stockout_performance_calls.clear()
    rows_at_default = stockout_ranked(AS_OF)
    assert rows_no_as_of == rows_at_default
    assert get_cursor_calls
    assert default_as_of_calls
    assert stockout_performance_calls == [((), {})]

    rows_by_item = {row["item_code"]: row for row in rows_at_default}
    assert set(rows_by_item) == set(ITEMS)
    assert len(rows_at_default) == len(ITEMS)

    def _check(item_code, days_of_cover, projected, open_supply, p, short, money):
        row = rows_by_item[item_code]
        assert row["days_of_cover"] == days_of_cover, item_code
        assert row["projected_stockout_on"] == projected, item_code
        assert row["open_supply_units"] == open_supply, item_code
        assert row["p_stockout"] == p, item_code
        assert row["expected_units_short"] == short, item_code
        assert row["money_at_risk"] == money, item_code

    _check("LATE-2172", 8.0, date(2026, 11, 18), 20.0, 0.5, 10.17, 20.34)
    _check("INTIME-2172", 10.0, date(2026, 11, 20), 20.0, 0.5, 10.17, 20.34)
    _check("DEFAULT-2172", 10.0, date(2026, 11, 20), 20.0, 0.5, 10.17, 20.34)
    _check("OVERDUE-2172", 8.0, date(2026, 11, 18), 20.0, 0.5, 10.17, 20.34)
    _check("STALE-2172", 8.0, date(2026, 11, 18), 0.0, 0.7836, 23.15, 46.3)
    _check("NONE-2172", 8.0, date(2026, 11, 18), 0.0, 0.7836, 23.15, 46.3)

    # --- the suppliers for other as-of dates ------------------------------
    stockout_performance_calls.clear()
    stockout_ranked(DAY_BEFORE)
    assert stockout_performance_calls == [((), {"as_of": DAY_BEFORE})]

    stockout_performance_calls.clear()
    stockout_ranked(FUTURE)
    assert stockout_performance_calls == [((), {"as_of": FIXED_TODAY})]

    # --- expedite on the same reads, one date -----------------------------
    expedite = expedite_list(as_of=AS_OF)
    lines_by_item = {line["item_code"]: line for line in expedite["lines"]}
    assert set(lines_by_item) == {"LATE-2172", "OVERDUE-2172"}
    for item_code in ("LATE-2172", "OVERDUE-2172"):
        assert (
            lines_by_item[item_code]["days_of_cover"]
            == rows_by_item[item_code]["days_of_cover"]
        )
        assert (
            lines_by_item[item_code]["projected_stockout_on"]
            == rows_by_item[item_code]["projected_stockout_on"]
        )
    assert lines_by_item["LATE-2172"]["reasons"] == ["after_stockout"]
    assert lines_by_item["OVERDUE-2172"]["reasons"] == ["late"]
