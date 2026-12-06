"""Issue #1818 proof: the plan amounts and the bias both read
through the shared finite-number coercions.

``app.inbox.supplier`` builds the order-minimum rows with no
plan-money helper of its own: each supplier group's ``total_value``,
``minimum`` and ``shortfall`` and each line's ``due_in_days`` read
through ``finite_number``, and the plan's int, float and Decimal
amounts give the same rows.  ``app.inbox.forecast``'s
``forecast_bias`` answers the ``parsed_finite_number`` read, so an
int too large for a float reads as None instead of raising, and
``app.api.exceptions`` binds it as ``_forecast_bias``.  No database.
"""

from datetime import date
from decimal import Decimal

import app.api.exceptions as exceptions
from app.inbox import forecast, supplier
from app.settings.registry import get_setting


def _order_plan(total_value, minimum, shortfall, due_in_days):
    """The one-group plan: S1, "Acme Fasteners" of the odoo source,
    with the one BOLT-8 line at WH1 to order by 2026-12-03."""
    return {
        "as_of": date(2026, 12, 1),
        "suppliers": [
            {
                "supplier_code": "S1",
                "source_system": "odoo",
                "name": "Acme Fasteners",
                "total_value": total_value,
                "minimum": minimum,
                "shortfall": shortfall,
                "lines": [
                    {
                        "item_code": "BOLT-8",
                        "site_code": "WH1",
                        "order_by": "2026-12-03",
                        "due_in_days": due_in_days,
                    },
                ],
            },
        ],
    }


def test_issue1818_freeform(monkeypatch) -> None:
    # The plan-money helper is gone.
    assert not hasattr(supplier, "_plan_money")

    detail = (
        "The order to Acme Fasteners comes to $1,250.00, $250.00 "
        "below its minimum of $1,500.00; BOLT-8 at WH1 must be "
        "ordered by 2026-12-03."
    )
    # The plan's own money types give the one high row, with no
    # stored settings.
    for total, minimum, shortfall in (
        (Decimal("1250"), Decimal("1500"), Decimal("250")),
        (1250.0, 1500.0, 250.0),
        (1250, 1500, 250),
    ):
        rows = supplier.order_below_minimum_rows(
            None, _order_plan(total, minimum, shortfall, 0)
        )
        assert len(rows) == 1, (total, minimum, shortfall)
        row = rows[0]
        assert row.kind == "order_below_minimum"
        assert row.severity == "high"
        assert row.key == "order_below_minimum:odoo:S1"
        assert row.item_code is None
        assert row.site_code is None
        assert row.detail == detail
        assert row.view == "#/orders"
        assert row.detected_on == date(2026, 12, 1)

    # The due-days setting at its default of 2: a line due in 1 day
    # gives the same row at medium, one due in 3 days gives nothing.
    default = get_setting(supplier.ORDER_MINIMUM_DUE_DAYS_KEY).default
    assert default == 2
    rows = supplier.order_below_minimum_rows(
        None, _order_plan(Decimal("1250"), Decimal("1500"), Decimal("250"), 1)
    )
    assert len(rows) == 1
    assert rows[0].severity == "medium"
    assert rows[0].key == "order_below_minimum:odoo:S1"
    assert rows[0].detail == detail
    assert rows[0].detected_on == date(2026, 12, 1)
    assert (
        supplier.order_below_minimum_rows(
            None, _order_plan(Decimal("1250"), Decimal("1500"), Decimal("250"), 3)
        )
        == []
    )

    # A total the shared read does not take gives nothing.
    for total in (None, True, "1250", float("nan"), Decimal("Infinity"), 10**400):
        assert (
            supplier.order_below_minimum_rows(
                None, _order_plan(total, Decimal("1500"), Decimal("250"), 0)
            )
            == []
        ), total

    # The three amounts and the line's due days each read through
    # finite_number.
    reads = []
    finite_number = supplier.finite_number

    def reading(value):
        reads.append(value)
        return finite_number(value)

    monkeypatch.setattr(supplier, "finite_number", reading)
    assert (
        len(
            supplier.order_below_minimum_rows(
                None, _order_plan(Decimal("1250"), Decimal("1500"), Decimal("250"), 0)
            )
        )
        == 1
    )
    assert reads == [Decimal("1250"), Decimal("1500"), Decimal("250"), 0]

    # The bias reading: its name, module and the router's binding of
    # it, on top of the shared read.
    assert forecast.forecast_bias.__module__ == "app.inbox.forecast"
    assert exceptions._forecast_bias is forecast.forecast_bias
    assert forecast.forecast_bias(0.84) == 0.84
    assert forecast.forecast_bias("-0.3") == -0.3
    assert forecast.forecast_bias(Decimal("0.25")) == 0.25
    for value in (None, True, False, "nan", "inf", "-inf", "soon", 10**400):
        assert forecast.forecast_bias(value) is None, value

    # The read goes through parsed_finite_number.
    bias_reads = []
    parsed_finite_number = forecast.parsed_finite_number

    def bias_reading(value):
        bias_reads.append(value)
        return parsed_finite_number(value)

    monkeypatch.setattr(forecast, "parsed_finite_number", bias_reading)
    assert forecast.forecast_bias("0.5") == 0.5
    assert bias_reads == ["0.5"]
