"""The planned adjustment factor of one DDMRP buffer row.

No database access: ``planned_factor`` works from the stored
adjustment rows the caller has already read, grouped by scope with
``adjustments_by_scope``.

The factor is the average of the factors of the days of the coming
lead time, because the buffer's zones scale its average daily usage
for exactly those days: a stored adjustment covers the days of the
lead time it spans, so the usage the buffer will actually face over
the lead time is lifted on the days it covers and unchanged on the
rest, and the one factor that scales the ADU for all of the days is
the average over the window — an event that covers three of the ten
days scales the ADU by three tenths of the way to the event's
factor, never by the factor itself.  The window's first day is the
day after the as-of date; it holds as many days as the lead time has
— a part of a day counts as a day, and at least one, one day for a
row without a lead time at all.  A day's factor is the item-site's
own adjustment factor covering the day, else the all-buffer
adjustment factor covering it, else 1.0: the stored windows of one
scope never overlap, so a scope covers a day with at most one row.
"""

import math
from datetime import date, timedelta

#: The scope of the all-buffer adjustments (both stored codes null).
ALL_BUFFER_SCOPE = (None, None)


def adjustments_by_scope(adjustments: list[dict]) -> dict:
    """The stored adjustment rows grouped by their two codes.

    From the first argument — stored ``ddmrp_adjustments`` rows — a
    mapping of each row's (item_code, site_code) scope to that
    scope's rows, in the order the first argument holds them: the
    all-buffer rows (both codes null) key on (None, None), an
    item-site row on its pair, and an empty-string code, should one
    ever be stored straight in the database, on its own scope, never
    colliding with the all-buffer one.
    """
    scopes: dict = {}
    for adjustment in adjustments:
        key = (adjustment["item_code"], adjustment["site_code"])
        scopes.setdefault(key, []).append(adjustment)
    return scopes


def planned_factor(
    scopes: dict,
    item_code: str,
    site_code: str,
    as_of: date,
    dlt_days: float | None,
) -> float:
    """The average of the factors of the days of the coming lead time.

    ``scopes`` maps a scope (item_code, site_code) to its stored
    adjustment rows — ``adjustments_by_scope`` of the stored rows.
    The window's first day is the day after ``as_of``; it holds as
    many days as the lead time ``dlt_days`` has, a part of a day
    counted as a day and at least one, and one day with no lead time
    at all (``dlt_days`` None).  A day's factor is the item-site's
    own row covering the day first, else the all-buffer row covering
    it, else 1.0.  The average is exact: a factor of 0.7 on every
    day comes back as 0.7, and a row that ends after ``as_of`` but
    begins after the window covers no day of it.
    """
    window_days = 1 if dlt_days is None else max(1, math.ceil(dlt_days))

    own_rows = scopes.get((item_code, site_code), [])
    all_buffer_rows = scopes.get(ALL_BUFFER_SCOPE, [])
    counts: dict[float, int] = {}
    for offset in range(window_days):
        try:
            day = as_of + timedelta(days=offset + 1)
        except OverflowError:
            # An as-of date at the edge of the calendar: the day is
            # past the last calendar day and no stored window covers
            # it, so it counts at the unchanged factor.
            counts[1.0] = counts.get(1.0, 0) + 1
            continue
        factor = _covering_factor(own_rows, day)
        if factor is None:
            factor = _covering_factor(all_buffer_rows, day)
        if factor is None:
            factor = 1.0
        counts[factor] = counts.get(factor, 0) + 1

    if len(counts) == 1:
        return next(iter(counts))
    return sum(count * factor for factor, count in counts.items()) / window_days


def _covering_factor(rows: list[dict], day: date) -> float | None:
    """The factor of the row of one scope covering ``day``.

    The stored windows of one scope never overlap, so a scope covers
    a day with at most one row; the factor is None when no row
    covers the day.
    """
    for row in rows:
        if row["start_on"] <= day <= row["end_on"]:
            return float(row["factor"])
    return None
