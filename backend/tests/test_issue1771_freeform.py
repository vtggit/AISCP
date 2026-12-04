"""Issue #1771 proof: the shared finite-number coercions.

``app.numeric`` holds the two coercions the app used to keep as one
copy per module: ``finite_number`` (an int, float or Decimal, never
a bool, as a finite float, else None) and ``parsed_finite_number``
(anything ``float()`` turns into a number, numeric strings included,
never None or a bool, as a finite float, else None).  The ten
modules that carried a copy bind that copy to the shared function
under its own name, so every call site is unchanged — and the two
``_positive_finite_number`` helpers build on the parsed one.  No
database.
"""

import math
from decimal import Decimal

import app.api.exceptions as api_exceptions
import app.api.excess as api_excess
import app.api.forecast as api_forecast
import app.api.supply_plan as api_supply_plan
import app.feed.odoo_client as odoo_client
import app.recommend.abc as recommend_abc
import app.recommend.excess as recommend_excess
import app.recommend.expedite as recommend_expedite
import app.recommend.order_quantity as order_quantity
import app.recommend.second_source as second_source
import app.supply.terms as terms
import app.supply.transfers as transfers
from app import numeric


def _assert_finite_float(result, expected) -> None:
    """The result is a float, of the expected value."""
    assert isinstance(result, float), result
    assert result == expected, (result, expected)


def test_issue1771_freeform() -> None:
    for value, expected in (
        (3, 3.0),
        (2.5, 2.5),
        (Decimal("2.5"), 2.5),
        (0, 0.0),
        (-1, -1.0),
    ):
        _assert_finite_float(numeric.finite_number(value), expected)

    for value in (
        True,
        None,
        "3",
        math.nan,
        math.inf,
        10**400,
        Decimal("NaN"),
        Decimal("sNaN"),
        [],
    ):
        assert numeric.finite_number(value) is None

    for value, expected in (
        (3, 3.0),
        (2.5, 2.5),
        (Decimal("2.5"), 2.5),
        ("3", 3.0),
        (" 4.5 ", 4.5),
    ):
        _assert_finite_float(numeric.parsed_finite_number(value), expected)

    for value in (
        True,
        None,
        "",
        "abc",
        "nan",
        "inf",
        math.nan,
        10**400,
        [],
    ):
        assert numeric.parsed_finite_number(value) is None

    for bound, shared in (
        (api_supply_plan._number, numeric.finite_number),
        (terms._number, numeric.finite_number),
        (transfers._number, numeric.finite_number),
        (second_source._number, numeric.finite_number),
        (api_exceptions._finite_number, numeric.finite_number),
        (api_forecast._finite, numeric.finite_number),
        (odoo_client._finite_float, numeric.finite_number),
        (api_excess._finite_number, numeric.parsed_finite_number),
        (recommend_excess._as_float, numeric.parsed_finite_number),
        (recommend_expedite._finite_float, numeric.parsed_finite_number),
    ):
        assert bound is shared

    for helper in (
        recommend_abc._positive_finite_number,
        order_quantity._positive_finite_number,
    ):
        _assert_finite_float(helper(3), 3.0)
        _assert_finite_float(helper("2.5"), 2.5)
        for value in (0, -1, 10**400, True, "x"):
            assert helper(value) is None
