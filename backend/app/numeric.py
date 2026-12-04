"""The shared finite-number coercions.

``finite_number`` takes an int, float or Decimal — never a bool — and
returns the value as a float when it is finite, and None for anything
else: a string, NaN, an infinity and an int too large for a float
included.  ``parsed_finite_number`` takes anything ``float()`` turns
into a number, numeric strings included — never None or a bool — and
returns the value as a float when it is finite, and None for anything
else, an int too large for a float included.  Neither ever raises.
"""

from __future__ import annotations

import math
from decimal import Decimal, InvalidOperation


def finite_number(value) -> float | None:
    """An int, float or Decimal as a finite float, else None — never
    a bool, never non-finite, never a raise."""
    if isinstance(value, bool) or not isinstance(value, (int, float, Decimal)):
        return None
    try:
        number = float(value)
    except (ValueError, OverflowError, InvalidOperation):
        return None
    return number if math.isfinite(number) else None


def parsed_finite_number(value) -> float | None:
    """Anything ``float()`` accepts as a finite float, else None —
    never None or a bool, never non-finite, never a raise."""
    if value is None or isinstance(value, bool):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError, OverflowError, InvalidOperation):
        return None
    return number if math.isfinite(number) else None
