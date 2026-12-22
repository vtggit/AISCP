"""Issue #2166 proof: the first month counts the days still to come.

The projection's first bucket starts on its start date, so the
projection rolls forward from the stock on hand on that date and only
the demand from that day on can leave it.  The days to come of each
month of the horizon are every day of the month, and in the first
month the days from the start date on, the start day itself counting;
a projection that starts on the first of a month answers what it
answers today, and so does every month after the first.

The projected on-hand subtracts the demand of the days to come — the
group's members' rates times those days, plus their signal units,
rounded up once for the group — while the read
``projected_demand_units``, ``projected_demand_value`` and their
rounding stay the whole month's, so the figures of two reviews in one
month stay comparable.  The review's order-up-to level, its extra
safety stock and the units a month consumes count the days to come,
and an order placed in the first month is dated from the start date,
so it arrives its lead time after that day; later orders stay dated
from the first of their month.  A demand signal keeps its own rule:
it already counts only its days after the start date.

Proven below with the projection's reads replaced, so no stored data
is needed: one item-site selling 10 a day with a reorder point of 100
and a unit cost of 2.0, over a horizon of three months of 31, 31 and
28 days (December 2025, then January and February 2026):

  * start 2025-12-17, 200 on hand, a lead time of 5 days — the
    demand is 310, 310 and 280 units and $620, $620 and $560; the
    projected on-hand is 50, -260 and -540, with a shortfall in the
    last two months only; the orders are 50, 310 and 280 units, the
    stock after them 100 each month, and
    ``GET /api/aggregate/projection`` gives the same December
    figures;
  * a lead time of 20 days — the December order is dated from the
    start date and arrives in January, so the receipts are 0, 360
    and 280 units;
  * extra safety stock — with a deviation of 40 a day and nothing on
    hand, the December order is the reorder point, the 150 units of
    the 15 days to come and the extra safety stock of those 15 days;
  * a demand signal of 60 units over 12 to 31 December — December
    shows 352 units of demand, and 8 are left on hand;
  * two item-sites of 1.1 a day — their 16.5 units each are rounded
    up once, to 33;
  * start 2025-12-01 — the whole month is still to come: -110, -420
    and -700 on hand, and an order of 210 units;
  * start 2025-12-31 — one day is still to come: 190 on hand, and no
    order in December.
"""

import math
import statistics
from datetime import date

from app.aggregate import projection
from app.aggregate.projection import aggregate_projection, planned_orders
from app.recommend.reorder import METHOD

ITEM = "I2166-1"
ITEM_B = "I2166-2"
SITE = "S1"
URL = "/api/aggregate/projection"
MONTHS = 3
START = date(2025, 12, 17)
Z = statistics.NormalDist().inv_cdf(0.95)
ON_HAND_200 = [{"item_code": ITEM, "site_code": SITE, "quantity_on_hand": 200}]
ON_HAND_0 = [{"item_code": ITEM, "site_code": SITE, "quantity_on_hand": 0}]


def _rec(item, d, sd_d=0.0, lt=5.0):
    """One recommendable recommendation row as the projection sees it:
    a reorder point of 100, unit cost 2.0, the service-level method
    at 0.95, no lead-time variability."""
    return {
        "status": "ok",
        "item_code": item,
        "site_code": SITE,
        "reorder_point_units": 100,
        "unit_cost": 2.0,
        "method": METHOD,
        "inputs": {
            "d": d,
            "sd_d": sd_d,
            "lt": lt,
            "sd_lt": 0.0,
            "z": Z,
            "service_level": 0.95,
        },
    }


def _install(monkeypatch, recs, on_hand, signals=(), overrides=()):
    """Replace the projection's reads (no stored data needed)."""
    signals = dict(signals)
    overrides = dict(overrides)

    def fake_recommendations(as_of=None):
        return list(recs)

    def fake_list_rows(limit, offset, **filters):
        return list(on_hand)

    def fake_signals(pairs):
        return {key: list(value) for key, value in signals.items()}

    monkeypatch.setattr(projection, "recommendations_for_all", fake_recommendations)
    monkeypatch.setattr(projection, "counted_signals", fake_signals)
    monkeypatch.setattr(projection, "counted_overrides", lambda pairs: dict(overrides))
    monkeypatch.setattr(projection._on_hand_repo, "list_rows", fake_list_rows)
    monkeypatch.setattr(projection._open_po_repo, "list_latest", lambda: [])
    monkeypatch.setattr(projection, "_in_flight_release_lines", lambda as_of=None: [])
    monkeypatch.setattr(projection, "_in_flight_transfer_units_by_key", lambda: {})


def _buckets(as_of, months=MONTHS):
    response_groups = aggregate_projection(as_of=as_of, months=months)
    assert [group["group"]["code"] for group in response_groups] == [SITE]
    return response_groups[0]["buckets"]


def test_issue2166_freeform(client, monkeypatch):
    # --- start 2025-12-17: 15 days to come in the first month ------------
    _install(monkeypatch, [_rec(ITEM, 10.0)], ON_HAND_200)
    buckets = _buckets(START)
    assert [bucket["month"] for bucket in buckets] == [
        "2025-12",
        "2026-01",
        "2026-02",
    ]
    # The reads stay the whole month's: 10 x 31, 10 x 31 and 10 x 28,
    # at 2.0 a unit.
    assert [bucket["projected_demand_units"] for bucket in buckets] == [
        310,
        310,
        280,
    ]
    assert [bucket["projected_demand_value"] for bucket in buckets] == [
        620.0,
        620.0,
        560.0,
    ]
    # The projected on-hand counts the days to come: 200 - 10 x 15 in
    # the first month, then the whole months.
    assert [bucket["projected_on_hand_units"] for bucket in buckets] == [
        50.0,
        -260.0,
        -540.0,
    ]
    assert [bucket["projected_shortfall"] for bucket in buckets] == [
        False,
        True,
        True,
    ]
    # The orders: 50 (250 - 200) dated from the start date, then 310
    # and 280 dated from the first of their month; the stock after
    # them is 100 each month.
    orders = planned_orders(as_of=START, months=MONTHS)
    assert [
        (order["placed_month"], order["arrival_month"], order["quantity"])
        for order in orders
    ] == [
        ("2025-12", "2025-12", 50),
        ("2026-01", "2026-01", 310),
        ("2026-02", "2026-02", 280),
    ]
    assert [bucket["planned_on_hand_units"] for bucket in buckets] == [
        100.0,
        100.0,
        100.0,
    ]
    # The route gives the same December figures.
    response = client.get(URL, params={"as_of": START.isoformat(), "months": MONTHS})
    assert response.status_code == 200, response.text
    december = response.json()[0]["buckets"][0]
    assert december["projected_demand_units"] == 310
    assert december["projected_demand_value"] == 620.0
    assert december["projected_on_hand_units"] == 50.0
    assert december["projected_shortfall"] is False

    # --- a lead time of 20 days: the December order arrives in January ----
    _install(monkeypatch, [_rec(ITEM, 10.0, lt=20.0)], ON_HAND_200)
    buckets = _buckets(START)
    orders = planned_orders(as_of=START, months=MONTHS)
    # Dated from the start date, 17 + 20 lands on 6 January: no
    # December receipt, the December and January orders both arrive in
    # January.
    assert orders[0]["arrival_month"] == "2026-01"
    assert [bucket["planned_receipts_units"] for bucket in buckets] == [
        0,
        360,
        280,
    ]

    # --- extra safety stock: the review month's extra takes the 15 days ---
    _install(monkeypatch, [_rec(ITEM, 10.0, sd_d=40.0)], ON_HAND_0)
    orders = planned_orders(as_of=START, months=MONTHS)
    assert orders[0]["placed_month"] == "2025-12"
    # Nothing on hand: the order is the reorder point, the 150 units
    # of the 15 days to come and the extra safety stock of those 15
    # days (the formula of the review month's extra safety stock, with
    # no lead-time variability).
    d, sd_d, sd_lt, lt, days = 10.0, 40.0, 0.0, 5.0, 15
    extra = Z * (
        math.sqrt((lt + days) * sd_d * sd_d + d * d * sd_lt * sd_lt)
        - math.sqrt(lt * sd_d * sd_d + d * d * sd_lt * sd_lt)
    )
    assert orders[0]["quantity"] == math.ceil(100 + d * days + extra)

    # --- a demand signal keeps its own rule --------------------------------
    _install(
        monkeypatch,
        [_rec(ITEM, 10.0)],
        ON_HAND_200,
        signals={(ITEM, SITE): [(1, date(2025, 12, 12), date(2025, 12, 31), 60.0)]},
    )
    buckets = _buckets(START)
    # 60 over the 20 days of its window is 3 a day; the signal counts
    # only its days after the start date — the 14 days from the 18th
    # on, 42 units.  December shows the whole month's read, 310 + 42.
    assert buckets[0]["signal_units"] == 42.0
    assert buckets[0]["projected_demand_units"] == 352
    # The on-hand counts the days to come: 200 - ceil(150 + 42).
    assert buckets[0]["projected_on_hand_units"] == 8.0

    # --- two item-sites: the group's rounding happens once -----------------
    _install(
        monkeypatch,
        [_rec(ITEM, 1.1), _rec(ITEM_B, 1.1)],
        [
            {"item_code": ITEM, "site_code": SITE, "quantity_on_hand": 100},
            {"item_code": ITEM_B, "site_code": SITE, "quantity_on_hand": 100},
        ],
    )
    buckets = _buckets(START)
    # 1.1 a day over the 15 days to come is 16.5 a site: 33.0 for the
    # group, rounded up once — 200 - 33 on hand, not 200 - 34.
    assert buckets[0]["projected_on_hand_units"] == 200.0 - 33.0
    # The read stays the whole month's: ceil(2 x 1.1 x 31).
    assert buckets[0]["projected_demand_units"] == 69

    # --- start on the first: the whole month is still to come ----------------
    first = date(2025, 12, 1)
    _install(monkeypatch, [_rec(ITEM, 10.0)], ON_HAND_200)
    buckets = _buckets(first)
    orders = planned_orders(as_of=first, months=MONTHS)
    assert [bucket["projected_on_hand_units"] for bucket in buckets] == [
        -110.0,
        -420.0,
        -700.0,
    ]
    assert orders[0]["placed_month"] == "2025-12"
    assert orders[0]["quantity"] == 210

    # --- start on the last day: one day is still to come ----------------------
    last_day = date(2025, 12, 31)
    _install(monkeypatch, [_rec(ITEM, 10.0)], ON_HAND_200)
    buckets = _buckets(last_day)
    orders = planned_orders(as_of=last_day, months=MONTHS)
    assert buckets[0]["projected_on_hand_units"] == 190.0
    # The position 200 is above the order-up-to level 100 + 10: no
    # order in December, the first order is placed in January.
    assert buckets[0]["planned_receipts_units"] == 0
    assert orders[0]["placed_month"] == "2026-01"
