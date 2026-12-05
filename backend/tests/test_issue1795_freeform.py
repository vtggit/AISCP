"""Issue #1795 proof: the supply plan's line builders.

The nine line builders of ``app.api.supply_plan`` — the line's number
formatting and arithmetic, the top-up's holding cost, the lower-risk
terms-row pick and its reason, the buffer-signal line, the
reorder-point line, and the supplier group — live in
``app.supply.plan_lines`` under their public names, the router imports
the five it still calls back under its own names and keeps no copy of
the rest, and the builders build their lines from in-memory input
without touching the database.
"""

from datetime import date, timedelta
from decimal import Decimal

import psycopg2
import pytest

from app.api import supply_plan
from app.supply import plan_lines

# The builders, by their public names in the module.
_BUILDER_NAMES = (
    "format_number",
    "arithmetic",
    "top_up_holding_cost",
    "lower_risk_terms_row",
    "lower_risk_reason",
    "buffer_plan_line",
    "plan_line",
    "group_value",
    "supplier_group",
)

# The names the router imports back from the module, by its own name.
_ROUTER_ALIASES = {
    "RISK_RANK": "_RISK_RANK",
    "plan_line": "_plan_line",
    "supplier_group": "_supplier_group",
    "group_value": "_group_value",
    "top_up_holding_cost": "_top_up_holding_cost",
}

# The moved names the router keeps no copy of.
_ROUTER_NO_COPIES = (
    "_format_number",
    "_arithmetic",
    "_lower_risk_terms_row",
    "_lower_risk_reason",
    "_buffer_plan_line",
    "_BASIS_LABELS",
)


def _fail_connect(*args, **kwargs):
    """A psycopg2.connect that fails the test: the builders must never call it."""
    pytest.fail("the line builders read the database")


def test_issue1795_freeform(monkeypatch) -> None:
    # Where the builders live.
    for name in _BUILDER_NAMES:
        assert getattr(plan_lines, name).__module__ == "app.supply.plan_lines", name

    assert plan_lines.RISK_RANK == {"low": 0, "medium": 1, "high": 2}
    assert plan_lines.BASIS_LABELS == {
        "eoq": "EOQ",
        "assumed_30_days": "assumed 30 days",
    }

    # The router uses them.
    for public, alias in _ROUTER_ALIASES.items():
        assert getattr(supply_plan, alias) is getattr(plan_lines, public), alias

    # The router keeps no copy.
    for name in _ROUTER_NO_COPIES:
        assert not hasattr(supply_plan, name), name

    # The builders work without the database: any connection attempt
    # fails the test.
    monkeypatch.setattr(psycopg2, "connect", _fail_connect)

    as_of = date(2026, 12, 5)
    recommendation = {
        "status": "ok",
        "item_code": "ITEM-1795",
        "site_code": "SITE-1795",
        "on_hand_units": 10,
        "on_order_units": 0,
        "reorder_point_units": 40,
        "inputs": {"d": 5},
        "order_quantity": {"order_quantity_units": 246, "basis": "eoq"},
        "suggested_order_quantity": None,
        "unit_cost": 2.5,
    }
    source_system_by_pair = {("ITEM-1795", "SITE-1795"): "acumatica"}
    high_row = {
        "item_code": "ITEM-1795",
        "supplier_code": "SUP-HIGH",
        "source_system": "acumatica",
        "is_default": True,
        "min_order_qty": 300,
        "lot_size": 25,
        "max_order_qty": None,
        "lead_time_days": 7,
    }
    low_row = {
        "item_code": "ITEM-1795",
        "supplier_code": "SUP-LOW",
        "source_system": "acumatica",
        "is_default": False,
        "min_order_qty": None,
        "lot_size": 10,
        "max_order_qty": None,
        "lead_time_days": 9,
    }
    terms_by_item = {"ITEM-1795": [high_row, low_row]}
    suppliers_by_code = {
        "SUP-HIGH": {
            "supplier_code": "SUP-HIGH",
            "name": "High Supply",
            "vendor_code": "VEND-HIGH",
        },
        "SUP-LOW": {
            "supplier_code": "SUP-LOW",
            "name": "Low Supply",
            "vendor_code": "VEND-LOW",
        },
    }

    # Without a risk rating the line buys from the default supplier.
    line = plan_lines.plan_line(
        recommendation,
        as_of,
        7,
        source_system_by_pair,
        terms_by_item,
        None,
        suppliers_by_code,
    )
    assert line is not None
    assert line["supplier_code"] == "SUP-HIGH"
    assert line["quantity"] == 300
    assert line["due_in_days"] == 0
    assert line["order_by"] == as_of
    assert line["arrives_on"] == as_of + timedelta(days=7)
    assert line["value"] == Decimal("750.00")
    assert line["arithmetic"] == (
        "raw 246 (EOQ) → raised to minimum 300 → rounded to lot 25: 300"
    )
    assert line["supplier_reason"] is None

    # A rating that rates the default supplier high and the other low
    # switches the line to the lower-risk supplier.
    risk_by_code = {
        "SUP-HIGH": {
            "supplier_code": "SUP-HIGH",
            "risk": "high",
            "late": True,
            "variable": False,
        },
        "SUP-LOW": {
            "supplier_code": "SUP-LOW",
            "risk": "low",
            "late": False,
            "variable": False,
        },
    }
    switched = plan_lines.plan_line(
        recommendation,
        as_of,
        7,
        source_system_by_pair,
        terms_by_item,
        risk_by_code,
        suppliers_by_code,
    )
    assert switched is not None
    assert switched["supplier_code"] == "SUP-LOW"
    assert switched["quantity"] == 250
    assert switched["arrives_on"] == date(2026, 12, 14)
    assert switched["value"] == Decimal("625.00")
    assert switched["arithmetic"] == "raw 246 (EOQ) → rounded to lot 10: 250"
    assert switched["supplier_reason"] == (
        "Chosen over High Supply (High risk: late deliveries)"
    )

    # The supplier group of the switched line, with a stored minimum
    # of 1000 for its supplier.
    group = plan_lines.supplier_group(
        ("SUP-LOW", "acumatica"),
        [switched],
        suppliers_by_code,
        {("acumatica", "SUP-LOW"): 1000},
    )
    assert group["name"] == "Low Supply"
    assert group["vendor_code"] == "VEND-LOW"
    assert group["line_count"] == 1
    assert group["lines"][0]["supplier_reason"] == (
        "Chosen over High Supply (High risk: late deliveries)"
    )
    assert group["total_value"] == Decimal("625.00")
    assert group["minimum"] == Decimal("1000.00")
    assert group["shortfall"] == Decimal("375.00")

    assert plan_lines.top_up_holding_cost(Decimal("625.00"), 0.25, 73) == Decimal(
        "31.25"
    )

    assert plan_lines.format_number(25.0) == "25"
    assert plan_lines.format_number(2.5) == "2.5"
    assert plan_lines.format_number(None) == "0"
