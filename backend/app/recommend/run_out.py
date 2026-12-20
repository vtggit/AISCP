"""The run-out of one item-site: its days of cover and run-out date.

``run_out`` answers how far one item-site's stock reaches against its
mean daily demand: the stock on hand lasts until the as-of plus the
whole days in the on hand over the demand, and nothing on hand runs
out on the as-of itself. The item-site's open lines — (expected date,
units), in any order — are taken in date order: a line expected on or
before the run-out date so far joins the stock and moves the date on,
a line expected after it is too late, and so is every line after it,
and a line expected before the as-of is overdue — nobody can say when
it arrives — and does not count. The days of cover are the stock with
the arrivals in time divided by the demand, to one decimal (``None``
when that is not finite); a date past the calendar is ``date.max``.

``floor_days`` and ``STALE_WINDOW_DAYS`` serve the reads that build
such arrivals: ``STALE_WINDOW_DAYS`` is how many days before the
as-of a promised delivery is still current — a line promised beyond
the window is stale.
"""

from __future__ import annotations

import math
from datetime import date, timedelta
from decimal import ROUND_FLOOR, Decimal, InvalidOperation, localcontext

#: Open purchase lines promised more than this many days before the
#: as-of are stale.
STALE_WINDOW_DAYS = 90


def floor_days(on_hand_units: float, d: float) -> int:
    """floor(on_hand_units / d) taken over the decimal values.

    Binary float division can land a last-ulp below an exact whole
    number of days (0.3 / 0.1 is 2.9999999999999996), which would pull
    the projected stockout date one day early; dividing the decimal
    representations at high precision keeps the floor exact (3).
    """
    with localcontext() as ctx:
        ctx.prec = 60
        quotient = Decimal(str(on_hand_units)) / Decimal(str(d))
    return int(quotient.to_integral_value(rounding=ROUND_FLOOR))


def _stock_date(stock: float, d: float, start: date) -> date:
    """The day ``stock`` at ``d`` a day runs out, counting from
    ``start``.

    Nothing on hand runs out on ``start`` itself; a date past the
    calendar is ``date.max``.
    """
    if stock <= 0:
        return start
    try:
        return start + timedelta(days=floor_days(stock, d))
    except (OverflowError, InvalidOperation, ValueError):
        return date.max


def run_out(on_hand_units, d, arrivals, start: date) -> tuple[float | None, date]:
    """The days of cover and the run-out date of one item-site.

    ``on_hand_units`` is the stock on hand, ``d`` the mean daily
    demand (above 0) and ``start`` the as-of; ``arrivals`` are the
    item-site's open lines as (expected date, units), in any order.
    The on hand lasts until ``start`` plus ``floor_days(on_hand_units,
    d)`` days — ``start`` itself when the on hand is at or below 0.
    The arrivals are taken in date order: a line expected on or before
    the run-out date so far joins the stock and moves the date on; a
    line expected after it is too late, and so is every line after
    it; a line expected before ``start`` is overdue and does not
    count.

    Returns the days of cover — the stock with the arrivals in time
    divided by ``d``, to one decimal, ``None`` when that is not
    finite — and the run-out date, ``date.max`` when it is past the
    calendar.
    """
    stock = float(on_hand_units)
    run_out_on = _stock_date(stock, d, start)
    for expected_on, units in sorted(arrivals, key=lambda arrival: arrival[0]):
        if expected_on < start:
            continue
        if expected_on > run_out_on:
            break
        stock += float(units)
        run_out_on = _stock_date(stock, d, start)
    cover = stock / d
    days_of_cover = round(cover, 1) if math.isfinite(cover) else None
    return days_of_cover, run_out_on
