"""The order plan's arithmetic names the limit that set the EOQ (#2393)."""

from datetime import date

import pytest

from app.recommend.order_quantity import recommend_order_quantity
from app.supply.plan_lines import plan_line


def _line(daily, unit_cost, suggested=0):
    recommendation = {
        "status": "ok",
        "item_code": "ITEM-1",
        "site_code": "MAIN",
        "on_hand_units": 0,
        "on_order_units": 0,
        "reorder_point_units": 10,
        "inputs": {"d": daily, "lt": 5},
        "order_quantity": recommend_order_quantity(daily, unit_cost, 50.0, 0.25),
        "suggested_order_quantity": suggested,
        "unit_cost": unit_cost,
    }
    return plan_line(recommendation, date(2026, 12, 25), 7, {}, {}, None, {})


@pytest.mark.parametrize(
    ("daily", "unit_cost", "raw", "label"),
    [
        (10.0, 5.0, 541, "EOQ"),
        (1.0, 0.18, 365, "EOQ, held at the 365-day maximum"),
        (500.0, 412.0, 3500, "EOQ, held at the 7-day minimum"),
        (2.0, None, 60, "assumed 30 days"),
    ],
)
def test_the_label_names_the_limit(daily, unit_cost, raw, label):
    line = _line(daily, unit_cost)
    assert line["raw_quantity"] == raw
    assert line["arithmetic"] == f"raw {raw} ({label}): {raw}"


def test_a_shortfall_names_no_limit():
    line = _line(1.0, 0.18, suggested=5000)
    assert line["arithmetic"] == "raw 5000 (shortfall below reorder point): 5000"
