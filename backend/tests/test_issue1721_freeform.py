"""Issue #1721 proof: one helper visits only the days held.

The inputs cover the as-of dates 2026-11-30, 2025-02-28 and 0001-03-15
(near ``date.min``). Each case has a first-seen date 20, 75, 400 or
2,000 days back (clamped to ``date.min``) and 60 seeded random days
from 1,300 days before the as-of date through 5 days after it, with
quantities drawn from 0.0, 0.1, 2.5, 7.3, 13.0, 1e-9 and 1234.567.
``_buckets_for``'s quantities, oldest first, equal the day-by-day
walk: every day from the oldest bucket's start through the as-of date
adds ``daily.get(day, 0.0)`` to bucket ``(as_of - day).days // 30``.
``compute_demand_stats`` (no first-seen date) gives the same dict for
the sparse totals as for a dense copy holding every window day,
absent days as 0.0.

The totals of three days sit in a dict subclass that counts its
``get``, ``__getitem__`` and ``__contains__`` calls. With them,
``_buckets_for`` with a first-seen date nearly four years back and
``compute_demand_stats`` each make at most 3 such calls where the
day-by-day loop made 1,080 and 360.
"""

import random
from datetime import date, timedelta

from app.forecast.history import HISTORY_N_BUCKETS, _buckets_for
from app.stats.demand import (
    BUCKET_DAYS,
    DEFAULT_N_BUCKETS,
    _shift_back,
    compute_demand_stats,
)

AS_OF_DATES = (date(2026, 11, 30), date(2025, 2, 28), date(1, 3, 15))
FIRST_SEEN_BACK = (20, 75, 400, 2000)
QUANTITIES = (0.0, 0.1, 2.5, 7.3, 13.0, 1e-9, 1234.567)


def _shift(as_of: date, days: int) -> date:
    """``as_of + days``, clamped to ``date.min`` when not representable."""
    try:
        return as_of + timedelta(days=days)
    except OverflowError:
        return date.min


def _n_buckets(as_of: date, first_seen: date | None, cap: int) -> int:
    n_buckets = cap
    if first_seen is not None:
        n_buckets = min(n_buckets, ((as_of - first_seen).days + 1) // BUCKET_DAYS)
    n_buckets = min(n_buckets, ((as_of - date.min).days + 1) // BUCKET_DAYS)
    return max(1, n_buckets)


def _window_start(as_of: date, n_buckets: int) -> date:
    return _shift_back(as_of, BUCKET_DAYS * (n_buckets - 1) + BUCKET_DAYS - 1)


def _seeded_totals(as_of: date, seed: int) -> dict[date, float]:
    """Sixty seeded random days from 1,300 days before to 5 days after
    the as-of date, quantities drawn from ``QUANTITIES``."""
    rng = random.Random(seed)
    return {
        _shift(as_of, offset): rng.choice(QUANTITIES)
        for offset in rng.sample(range(-1300, 6), 60)
    }


def _day_walk(daily: dict[date, float], as_of: date, n_buckets: int) -> list[float]:
    """Every day from the oldest bucket's start through the as-of date
    adds ``daily.get(day, 0.0)`` to bucket ``(as_of - day).days // 30``."""
    quantities = [0.0] * n_buckets
    day = _window_start(as_of, n_buckets)
    while day <= as_of:
        quantities[(as_of - day).days // BUCKET_DAYS] += float(daily.get(day, 0.0))
        day += timedelta(days=1)
    return quantities


def test_issue1721_freeform() -> None:
    for index, (as_of, first_seen_back) in enumerate(
        (as_of, back) for as_of in AS_OF_DATES for back in FIRST_SEEN_BACK
    ):
        daily = _seeded_totals(as_of, 172100 + index)
        first_seen = _shift(as_of, -first_seen_back)

        n_history = _n_buckets(as_of, first_seen, HISTORY_N_BUCKETS)
        expected = _day_walk(daily, as_of, n_history)
        buckets = _buckets_for(daily, first_seen, as_of)
        assert buckets is not None
        assert [bucket["quantity"] for bucket in buckets] == expected[
            n_history - 1 :: -1
        ]

        # No first-seen date: the window is the full 12 buckets (clamped
        # near date.min), and the sparse totals answer as the dense copy
        # holding every window day with absent days as 0.0.
        n_stats = _n_buckets(as_of, None, DEFAULT_N_BUCKETS)
        dense: dict[date, float] = {}
        day = _window_start(as_of, n_stats)
        while day <= as_of:
            dense[day] = float(daily.get(day, 0.0))
            day += timedelta(days=1)
        assert compute_demand_stats(daily, as_of) == compute_demand_stats(dense, as_of)

    cost_as_of = date(2026, 11, 30)
    cost_totals = {
        cost_as_of - timedelta(days=1): 1.0,
        cost_as_of - timedelta(days=45): 2.0,
        cost_as_of - timedelta(days=310): 3.0,
    }

    class _CountingDict(dict):
        def __init__(self) -> None:
            super().__init__()
            self.calls = 0

        def get(self, key, default=None):
            self.calls += 1
            return super().get(key, default)

        def __getitem__(self, key):
            self.calls += 1
            return super().__getitem__(key)

        def __contains__(self, key):
            self.calls += 1
            return super().__contains__(key)

    def _counting_totals() -> _CountingDict:
        counting = _CountingDict()
        for day, quantity in cost_totals.items():
            counting[day] = quantity
        return counting

    counting = _counting_totals()
    assert _buckets_for(counting, _shift(cost_as_of, -1461), cost_as_of)
    assert counting.calls <= 3

    counting = _counting_totals()
    assert compute_demand_stats(counting, cost_as_of)
    assert counting.calls <= 3
