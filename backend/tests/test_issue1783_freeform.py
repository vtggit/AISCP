"""Issue #1783 proof: the planning and forecast rows moved out of
the router.

``app.inbox.planning`` holds the planning rows: the DDMRP buffers,
the ranked stockout risks and the expedite lines, with the
source's as-of date.  ``app.inbox.forecast`` holds the forecast
rows: the item-sites whose bias is at or above the threshold over
enough compared periods, the one demand-basis-switch row and the
six system settings those rows apply.  ``app.api.exceptions``
gathers the rows and answers them, binding every moved name under
the name it used to have, so the router and its consumers see the
same objects.  No database.
"""

from datetime import date
from decimal import Decimal

from app.api import exceptions as api_exceptions
from app.api import forecast as api_forecast
from app.inbox import forecast, planning

AS_OF = date(2026, 12, 5)


def test_issue1783_freeform() -> None:
    # Where the code lives.
    for name in ("ddmrp_rows", "stockout_rows", "expedite_rows"):
        module = getattr(planning, name).__module__
        assert module == "app.inbox.planning", name
    for name in ("forecast_bias", "forecast_rows", "basis_switch_rows"):
        module = getattr(forecast, name).__module__
        assert module == "app.inbox.forecast", name
    for key_name, key_value in (
        ("FORECAST_BIAS_PERIODS_KEY", "exceptions.forecast_bias_periods"),
        ("FORECAST_BIAS_THRESHOLD_KEY", "exceptions.forecast_bias_threshold"),
        ("FORECAST_BIAS_MIN_PERIODS_KEY", "exceptions.forecast_bias_min_periods"),
        ("BASIS_SWITCH_MARGIN_KEY", "exceptions.basis_switch_margin"),
        ("BASIS_SWITCH_MIN_PERIODS_KEY", "exceptions.basis_switch_min_periods"),
        ("DEMAND_BASIS_KEY", "replenishment.demand_basis"),
    ):
        assert getattr(forecast, key_name) == key_value, key_name

    # The router uses it.
    assert api_exceptions._ddmrp_rows is planning.ddmrp_rows
    assert api_exceptions._stockout_rows is planning.stockout_rows
    assert api_exceptions._expedite_rows is planning.expedite_rows
    assert api_exceptions._forecast_rows is forecast.forecast_rows
    assert api_exceptions._basis_switch_rows is forecast.basis_switch_rows
    assert api_exceptions._forecast_bias is forecast.forecast_bias
    assert (
        api_exceptions.FORECAST_BIAS_PERIODS_KEY == forecast.FORECAST_BIAS_PERIODS_KEY
    )
    assert (
        api_exceptions.FORECAST_BIAS_THRESHOLD_KEY
        == forecast.FORECAST_BIAS_THRESHOLD_KEY
    )
    assert (
        api_exceptions.FORECAST_BIAS_MIN_PERIODS_KEY
        == forecast.FORECAST_BIAS_MIN_PERIODS_KEY
    )
    # app.api.forecast keeps importing what it imports from the
    # router today.
    assert (
        api_forecast._forecast_bias_accuracy is api_exceptions._forecast_bias_accuracy
    )
    assert api_forecast._forecast_rows is api_exceptions._forecast_rows

    # The planning rows.
    # Buffers: the healthy buffer gives nothing.
    buffer_rows = planning.ddmrp_rows(
        AS_OF,
        [
            {
                "item_code": "ITM-1",
                "site_code": "SITE-A",
                "on_hand_status": "stocked_out",
                "on_hand": 0,
                "on_hand_pct_of_red": None,
            },
            {
                "item_code": "ITM-2",
                "site_code": "SITE-B",
                "on_hand_status": "critical",
                "on_hand": 12.5,
                "on_hand_pct_of_red": 41.7,
            },
            {
                "item_code": "ITM-3",
                "site_code": "SITE-C",
                "on_hand_status": "adequate",
                "on_hand": 100,
                "on_hand_pct_of_red": 90.0,
            },
        ],
    )
    assert [row.kind for row in buffer_rows] == [
        "buffer_stocked_out",
        "buffer_critical",
    ]
    stocked_out, critical = buffer_rows
    assert stocked_out.severity == "high"
    assert stocked_out.key == "buffer_stocked_out:ITM-1/SITE-A"
    assert stocked_out.item_code == "ITM-1"
    assert stocked_out.site_code == "SITE-A"
    assert stocked_out.detail == "on hand 0"
    assert stocked_out.view == "#/buffers"
    assert stocked_out.detected_on == AS_OF
    assert critical.severity == "medium"
    assert critical.key == "buffer_critical:ITM-2/SITE-B"
    assert critical.detail == "on hand 12.5 (41.7% of top of red)"
    assert critical.view == "#/buffers"
    assert critical.detected_on == AS_OF

    # Stockout risks: the watch category gives nothing.
    risk_rows = planning.stockout_rows(
        [
            {
                "item_code": "ITM-1",
                "site_code": "SITE-A",
                "category": "likely",
                "projected_stockout_on": date(2026, 12, 9),
                "p_stockout": 0.83,
                "as_of": AS_OF,
            },
            {
                "item_code": "ITM-2",
                "site_code": "SITE-B",
                "category": "at_risk",
                "projected_stockout_on": None,
                "p_stockout": None,
                "as_of": AS_OF,
            },
            {
                "item_code": "ITM-3",
                "site_code": "SITE-C",
                "category": "at_risk",
                "projected_stockout_on": None,
                "p_stockout": "0.4",
                "as_of": date(2026, 12, 6),
            },
            {
                "item_code": "ITM-4",
                "site_code": "SITE-D",
                "category": "at_risk",
                "projected_stockout_on": "2026-12-20",
                "p_stockout": "soon",
                "as_of": date(2026, 12, 6),
            },
            {
                "item_code": "ITM-5",
                "site_code": "SITE-E",
                "category": "watch",
                "projected_stockout_on": None,
                "p_stockout": None,
                "as_of": AS_OF,
            },
        ]
    )
    assert [row.kind for row in risk_rows] == [
        "stockout_likely",
        "stockout_at_risk",
        "stockout_at_risk",
        "stockout_at_risk",
    ]
    for row in risk_rows[1:]:
        assert row.severity == "medium"
    assert risk_rows[0].severity == "high"
    assert risk_rows[0].key == "stockout_likely:ITM-1/SITE-A"
    assert risk_rows[0].detail == "projected stockout 2026-12-09, 83% chance"
    assert risk_rows[0].view == "#/queue?kind=stockout"
    assert risk_rows[0].detected_on == AS_OF
    assert risk_rows[1].key == "stockout_at_risk:ITM-2/SITE-B"
    assert risk_rows[1].detail == "no projected stockout date"
    assert risk_rows[1].detected_on == AS_OF
    assert risk_rows[2].key == "stockout_at_risk:ITM-3/SITE-C"
    assert risk_rows[2].detail == "no projected stockout date, 40% chance"
    assert risk_rows[2].detected_on == date(2026, 12, 6)
    assert risk_rows[3].key == "stockout_at_risk:ITM-4/SITE-D"
    assert risk_rows[3].detail == "projected stockout 2026-12-20"
    assert risk_rows[3].detected_on == date(2026, 12, 6)
    for row in risk_rows[1:]:
        assert row.view == "#/queue?kind=stockout"

    # Expedite lines: they come with the payload's date, and the
    # other reasons and no reasons give nothing.
    expedite_as_of, expedite_rows = planning.expedite_rows(
        {
            "as_of": AS_OF,
            "lines": [
                {
                    "order_nbr": 5001,
                    "line_nbr": 1,
                    "item_code": "ITM-1",
                    "site_code": "SITE-A",
                    "open_units": 40,
                    "days_late": 3,
                    "reasons": ["after_stockout", "late"],
                },
                {
                    "order_nbr": 5002,
                    "line_nbr": 2,
                    "item_code": "ITM-2",
                    "site_code": "SITE-B",
                    "open_units": 12.5,
                    "days_late": None,
                    "reasons": ["late"],
                },
                {
                    "order_nbr": 5003,
                    "line_nbr": 3,
                    "item_code": "ITM-3",
                    "site_code": "SITE-C",
                    "open_units": 7,
                    "days_late": 1,
                    "reasons": ["risk"],
                },
                {
                    "order_nbr": 5004,
                    "line_nbr": 4,
                    "item_code": "ITM-4",
                    "site_code": "SITE-D",
                    "open_units": 9,
                    "days_late": None,
                    "reasons": [],
                },
            ],
        }
    )
    assert expedite_as_of == AS_OF
    assert [row.kind for row in expedite_rows] == [
        "expedite_after_stockout",
        "expedite_late",
    ]
    after_stockout, late = expedite_rows
    assert after_stockout.severity == "high"
    assert after_stockout.key == "expedite_after_stockout:5001/1"
    assert after_stockout.detail == "40 units, 3 days late"
    assert after_stockout.view == "#/expedite"
    assert after_stockout.detected_on == AS_OF
    assert late.severity == "medium"
    assert late.key == "expedite_late:5002/2"
    assert late.detail == "12.5 units"
    assert late.view == "#/expedite"
    assert late.detected_on == AS_OF

    # A payload with no date and no lines answers no date and no
    # rows.
    assert planning.expedite_rows({}) == (None, [])

    # The forecast rows.
    # The bias reading.
    assert forecast.forecast_bias(0.84) == 0.84
    assert forecast.forecast_bias("-0.3") == -0.3
    for value in (None, True, False, "nan", float("inf"), float("-inf"), "soon"):
        assert forecast.forecast_bias(value) is None, value

    # Forecast bias: with a threshold of 0.5 and at least 3
    # periods, the three sites give medium rows.
    bias_rows = forecast.forecast_rows(
        {
            "as_of": AS_OF,
            "item_sites": [
                {
                    "item_code": "ITM-1",
                    "site_code": "SITE-A",
                    "compared_buckets": 6,
                    "effective_bias": 0.62,
                },
                {
                    "item_code": "ITM-2",
                    "site_code": "SITE-B",
                    "compared_buckets": 4,
                    "effective_bias": -0.5,
                },
                {
                    "item_code": "ITM-3",
                    "site_code": "SITE-C",
                    "compared_buckets": 5,
                    "effective_bias": 1e308,
                },
            ],
        },
        0.5,
        3,
    )
    assert [row.kind for row in bias_rows] == ["forecast_bias"] * 3
    for row in bias_rows:
        assert row.severity == "medium"
        assert row.view == "#/demand"
        assert row.detected_on == AS_OF
    assert bias_rows[0].key == "forecast_bias:ITM-1/SITE-A"
    assert bias_rows[0].detail == "forecast over actual by 62% across 6 periods"
    assert bias_rows[1].key == "forecast_bias:ITM-2/SITE-B"
    assert bias_rows[1].detail == "forecast under actual by 50% across 4 periods"
    assert bias_rows[2].key == "forecast_bias:ITM-3/SITE-C"
    assert bias_rows[2].detail == (
        f"forecast over actual by {int(round(Decimal(1e308) * 100))}%"
        " across 5 periods"
    )

    # Too few periods, a smaller bias, a count that is a bool, a
    # bias that is not finite and a value that is not a site give
    # nothing.
    assert (
        forecast.forecast_rows(
            {
                "as_of": AS_OF,
                "item_sites": [
                    {
                        "item_code": "ITM-1",
                        "site_code": "SITE-A",
                        "compared_buckets": 2,
                        "effective_bias": 0.62,
                    },
                    {
                        "item_code": "ITM-2",
                        "site_code": "SITE-B",
                        "compared_buckets": 6,
                        "effective_bias": 0.4,
                    },
                    {
                        "item_code": "ITM-3",
                        "site_code": "SITE-C",
                        "compared_buckets": True,
                        "effective_bias": 0.62,
                    },
                    {
                        "item_code": "ITM-4",
                        "site_code": "SITE-D",
                        "compared_buckets": 6,
                        "effective_bias": "nan",
                    },
                    {
                        "item_code": "ITM-5",
                        "site_code": "SITE-E",
                        "compared_buckets": 6,
                        "effective_bias": float("inf"),
                    },
                    "not a site",
                ],
            },
            0.5,
            3,
        )
        == []
    )
    # So do a value that is not a measure and a measure with no
    # sites.
    assert forecast.forecast_rows("not a measure", 0.5, 3) == []
    assert forecast.forecast_rows(None, 0.5, 3) == []
    assert forecast.forecast_rows({"as_of": AS_OF}, 0.5, 3) == []
    assert forecast.forecast_rows({"as_of": AS_OF, "item_sites": None}, 0.5, 3) == []

    # The demand-basis switch: the defaults (history in use, 60
    # periods, a margin of 5 points).
    answer = {"compared_buckets": 1250, "value_added": 0.0734, "as_of": AS_OF}
    switch_rows = forecast.basis_switch_rows(answer, {})
    assert len(switch_rows) == 1
    switch_row = switch_rows[0]
    assert switch_row.kind == "demand_basis_switch"
    assert switch_row.severity == "medium"
    assert switch_row.key == "demand_basis_switch:forecast"
    assert switch_row.item_code is None
    assert switch_row.site_code is None
    assert switch_row.detail == (
        "One period ahead over 1,250 periods, the forecast was 7.3 points "
        "nearer what sold than the history, which reorder points use. "
        "An admin may switch the demand basis to the forecast in Settings."
    )
    assert switch_row.view == "#/settings"
    assert switch_row.detected_on == AS_OF

    # With the forecast in use.
    history_rows = forecast.basis_switch_rows(
        {"compared_buckets": 1250, "value_added": -0.0612, "as_of": AS_OF},
        {forecast.DEMAND_BASIS_KEY: "forecast"},
    )
    assert len(history_rows) == 1
    assert history_rows[0].key == "demand_basis_switch:history"
    assert history_rows[0].detail == (
        "One period ahead over 1,250 periods, the history was 6.1 points "
        "nearer what sold than the forecast, which reorder points use. "
        "An admin may switch the demand basis to the history in Settings."
    )

    # A stored basis the setting cannot hold reads as history.
    assert [
        row.key
        for row in forecast.basis_switch_rows(
            answer,
            {forecast.DEMAND_BASIS_KEY: "moving_average"},
        )
    ] == ["demand_basis_switch:forecast"]

    # 59 periods, or 4 points, give nothing under the defaults; a
    # row with a stored 50 periods or a 3-point margin.
    assert (
        forecast.basis_switch_rows(
            {"compared_buckets": 59, "value_added": 0.0734, "as_of": AS_OF}, {}
        )
        == []
    )
    assert (
        forecast.basis_switch_rows(
            {"compared_buckets": 1250, "value_added": 0.04, "as_of": AS_OF}, {}
        )
        == []
    )
    assert (
        len(
            forecast.basis_switch_rows(
                answer,
                {forecast.BASIS_SWITCH_MIN_PERIODS_KEY: 50},
            )
        )
        == 1
    )
    assert (
        len(forecast.basis_switch_rows(answer, {forecast.BASIS_SWITCH_MARGIN_KEY: 3}))
        == 1
    )

    # A margin outside the setting's bounds reads as the default.
    assert (
        len(
            forecast.basis_switch_rows(
                {"compared_buckets": 1250, "value_added": 0.07, "as_of": AS_OF},
                {forecast.BASIS_SWITCH_MARGIN_KEY: 100},
            )
        )
        == 1
    )

    # The basis in use being nearer, no value added and a value
    # that is not an answer give nothing.
    assert (
        forecast.basis_switch_rows(
            answer,
            {forecast.DEMAND_BASIS_KEY: "forecast"},
        )
        == []
    )
    assert (
        forecast.basis_switch_rows(
            {"compared_buckets": 1250, "value_added": None, "as_of": AS_OF}, {}
        )
        == []
    )
    assert forecast.basis_switch_rows(["not", "an", "answer"], {}) == []
    assert forecast.basis_switch_rows(None, {}) == []
