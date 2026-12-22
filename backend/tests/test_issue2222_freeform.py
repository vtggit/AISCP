"""Issue #2222 proof: intermittent and lumpy forecasts fade after a
silence longer than the longest gap between sales.

The rule is proven through ``choose_forecast`` and the
``GET /api/forecast/by-key`` route, with figures worked out by hand:
halving below 12 buckets, the backtest halving at 12 and above,
``sba`` halving, a season whose long empty stretch costs nothing
until it is exceeded, the other demand classes keeping the plain
mean, and three item-sites seeded as demand events.
"""

from datetime import date, timedelta

import pytest

from app.db.connection import get_connection
from app.forecast.select import choose_forecast
from tests.factories import insert_demand_events

AS_OF = date(2026, 8, 31)
AS_OF_STR = AS_OF.isoformat()
FADE_CLAUSE = (
    "halved once for every empty bucket after the last non-zero quantity "
    "beyond the longest gap between two non-zero quantities"
)
MEAN_FORMULA = (
    "mean: forecast = (sum of the last 12 buckets, or of all of them when "
    "fewer) / (number of buckets used), repeated for each of the h buckets"
)


def test_issue2222_freeform(client):
    approx = pytest.approx

    two_empty = choose_forecast([6, 0, 0, 6, 0, 0, 6, 0, 0], "intermittent")
    assert two_empty["method"] == "mean"
    assert two_empty["backtest"] is None
    assert two_empty["forecast"] == approx([18 / 9] * 12)
    assert FADE_CLAUSE in two_empty["arithmetic"]
    assert "longest_gap=2" in two_empty["arithmetic"]
    assert "empty_buckets=2" in two_empty["arithmetic"]
    assert two_empty["arithmetic"] == (
        MEAN_FORMULA
        + "; "
        + FADE_CLAUSE
        + "; horizon=12; window=[6, 0, 0, 6, 0, 0, 6, 0, 0]; mean=2; "
        "longest_gap=2; empty_buckets=2; "
        "forecast=[2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2]"
    )

    three_empty = choose_forecast([6, 0, 0, 6, 0, 0, 6, 0, 0, 0], "intermittent")
    assert three_empty["forecast"] == approx([(18 / 10) / 2] * 12)
    assert FADE_CLAUSE in three_empty["arithmetic"]
    assert "longest_gap=2" in three_empty["arithmetic"]
    assert "empty_buckets=3" in three_empty["arithmetic"]
    assert three_empty["arithmetic"] == (
        MEAN_FORMULA
        + "; "
        + FADE_CLAUSE
        + "; horizon=12; window=[6, 0, 0, 6, 0, 0, 6, 0, 0, 0]; mean=1.8; "
        "longest_gap=2; empty_buckets=3; "
        "forecast=[0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9]"
    )

    four_empty = choose_forecast([6, 0, 0, 6, 0, 0, 6, 0, 0, 0, 0], "intermittent")
    assert four_empty["forecast"] == approx([(18 / 11) / 4] * 12)
    assert "longest_gap=2" in four_empty["arithmetic"]
    assert "empty_buckets=4" in four_empty["arithmetic"]
    assert FADE_CLAUSE in four_empty["arithmetic"]

    resumed = choose_forecast([6, 0, 0, 6, 0, 0, 6, 0, 0, 0, 6], "intermittent")
    assert resumed["forecast"] == approx([24 / 11] * 12)
    assert "longest_gap=3" in resumed["arithmetic"]
    assert "empty_buckets=0" in resumed["arithmetic"]
    assert FADE_CLAUSE in resumed["arithmetic"]

    gap_three = choose_forecast([6, 0, 0, 0, 6, 0, 6, 0, 0, 0], "intermittent")
    assert gap_three["forecast"] == approx([18 / 10] * 12)
    assert "longest_gap=3" in gap_three["arithmetic"]
    assert "empty_buckets=3" in gap_three["arithmetic"]
    assert FADE_CLAUSE in gap_three["arithmetic"]
    gap_four = choose_forecast([6, 0, 0, 0, 6, 0, 6, 0, 0, 0, 0], "intermittent")
    assert gap_four["forecast"] == approx([(18 / 11) / 2] * 12)
    assert "longest_gap=3" in gap_four["arithmetic"]
    assert "empty_buckets=4" in gap_four["arithmetic"]
    assert FADE_CLAUSE in gap_four["arithmetic"]

    single = choose_forecast([8, 0, 0], "intermittent")
    assert single["forecast"] == approx([(8 / 3) / 4] * 12)
    assert "longest_gap=0" in single["arithmetic"]
    assert "empty_buckets=2" in single["arithmetic"]
    assert FADE_CLAUSE in single["arithmetic"]

    leading = choose_forecast([0, 0, 0, 8, 0], "intermittent")
    assert leading["forecast"] == approx([(8 / 5) / 2] * 12)
    assert "longest_gap=0" in leading["arithmetic"]
    assert "empty_buckets=1" in leading["arithmetic"]
    assert FADE_CLAUSE in leading["arithmetic"]

    no_sale = choose_forecast([0, 0, 0, 0], "intermittent")
    assert no_sale["forecast"] == [0.0] * 12
    assert "longest_gap=None" in no_sale["arithmetic"]
    assert "empty_buckets=None" in no_sale["arithmetic"]
    assert FADE_CLAUSE in no_sale["arithmetic"]
    # Twelve buckets and more: three sales of 12 every second bucket,
    # then seven empty ones. The last-12 mean is 36/12 = 3, the
    # longest gap is 1, so seven empty buckets halve it six times.
    # The six backtest prefixes give the halved means 6, 18/7, 9/8,
    # 1/2, 9/40 and 9/88 against six actual zeros.
    faded = choose_forecast([12, 0, 12, 0, 12] + [0] * 7, "intermittent")
    assert faded["method"] == "mean"
    assert faded["forecast"] == approx([3 / 64] * 12)
    assert faded["backtest"]["mae"] == approx(
        (6 + 18 / 7 + 9 / 8 + 1 / 2 + 9 / 40 + 9 / 88) / 6
    )
    assert faded["backtest"]["baseline_mae"] == approx(
        (6 + 18 / 7 + 9 / 8 + 1 / 2 + 9 / 40 + 9 / 88) / 6
    )
    assert faded["backtest"]["wape"] is None
    assert faded["backtest"]["bias"] is None
    assert faded["arithmetic"] == (
        MEAN_FORMULA
        + "; "
        + FADE_CLAUSE
        + "; horizon=12; window=[12, 0, 12, 0, 12, 0, 0, 0, 0, 0, 0, 0]; "
        "mean=3; longest_gap=1; empty_buckets=7; "
        "forecast=[0.046875, 0.046875, 0.046875, 0.046875, 0.046875, "
        "0.046875, 0.046875, 0.046875, 0.046875, 0.046875, 0.046875, 0.046875]"
    )

    # ``sba`` wins and is halved three times: sales of 4, 5, 30 and
    # 40 at buckets 1, 4, 5 and 7 give size 4 -> 4.1 -> 6.69 ->
    # 10.021 and interval 2 -> 2.1 -> 1.99 -> 1.991, so the unfaded
    # forecast is 0.95 * 10.021 / 1.991. Five empty buckets beyond
    # the longest gap of two halve it three times.
    sba = choose_forecast([0, 4, 0, 0, 5, 30, 0, 40] + [0] * 5, "intermittent")
    assert sba["method"] == "sba"
    assert sba["forecast"] == approx([(0.95 * 10.021 / 1.991) / 8] * 12)
    assert sba["backtest"]["mae"] < sba["backtest"]["baseline_mae"]
    assert "longest_gap=2" in sba["arithmetic"]
    assert "empty_buckets=5" in sba["arithmetic"]
    assert sba["arithmetic"] == (
        "sba: starting from the first non-zero quantity, the demand size "
        "and the interval between non-zero quantities are each smoothed "
        "with alpha (the interval starts at the first non-zero "
        "quantity's position, counted from 1) at every non-zero "
        "quantity; forecast = (1 - alpha / 2) * size / interval, "
        "repeated; a history with no non-zero quantity gives zeros; "
        + FADE_CLAUSE
        + "; horizon=12; alpha=0.1; first_non_zero_index=1; "
        "final_size=10.021; final_interval=1.991; longest_gap=2; "
        "empty_buckets=5; forecast=[0.5976864641, 0.5976864641, "
        "0.5976864641, 0.5976864641, 0.5976864641, 0.5976864641, "
        "0.5976864641, 0.5976864641, 0.5976864641, 0.5976864641, "
        "0.5976864641, 0.5976864641]"
    )

    # A season of four buckets of 20 a year: two years give a longest
    # gap of eight, so the last empty bucket before the next season
    # still forecasts the mean of the year, 80/12. One bucket later
    # the last-12 mean is 60/12 = 5 and one halving applies.
    season = choose_forecast([20] * 4 + [0] * 8 + [20] * 4 + [0] * 8, "intermittent")
    assert season["method"] == "mean"
    assert season["forecast"] == approx([80 / 12] * 12)
    assert "longest_gap=8" in season["arithmetic"]
    assert "empty_buckets=8" in season["arithmetic"]
    assert FADE_CLAUSE in season["arithmetic"]
    season_later = choose_forecast(
        [20] * 4 + [0] * 8 + [20] * 4 + [0] * 9, "intermittent"
    )
    assert season_later["forecast"] == approx([(60 / 12) / 2] * 12)
    assert "longest_gap=8" in season_later["arithmetic"]
    assert "empty_buckets=9" in season_later["arithmetic"]
    # The classes: lumpy fades like intermittent; with the same
    # history smooth and erratic keep the plain mean, with neither
    # the rule's words nor its numbers in their arithmetic.
    lumpy = choose_forecast([6, 0, 0, 6, 0, 0, 6, 0, 0, 0], "lumpy")
    assert lumpy["forecast"] == approx([(18 / 10) / 2] * 12)
    assert FADE_CLAUSE in lumpy["arithmetic"]
    assert "longest_gap=2" in lumpy["arithmetic"]
    assert "empty_buckets=3" in lumpy["arithmetic"]
    for demand_class in ("smooth", "erratic"):
        plain = choose_forecast([6, 0, 0, 6, 0, 0, 6, 0, 0, 0], demand_class)
        assert plain["method"] == "mean"
        assert plain["forecast"] == approx([18 / 10] * 12)
        assert FADE_CLAUSE not in plain["arithmetic"]
        assert "longest_gap" not in plain["arithmetic"]
        assert "empty_buckets" not in plain["arithmetic"]
    assert choose_forecast([6, 0, 0, 6, 0, 0, 6, 0, 0, 0], "smooth")["arithmetic"] == (
        MEAN_FORMULA + "; horizon=12; window=[6, 0, 0, 6, 0, 0, 6, 0, 0, 0]; mean=1.8; "
        "forecast=[1.8, 1.8, 1.8, 1.8, 1.8, 1.8, 1.8, 1.8, 1.8, 1.8, 1.8, 1.8]"
    )

    # The route, with demand events in the database. One event at
    # the start of each sale bucket, so the history is exactly the
    # buckets built from those starts.
    def bucket_start(n_buckets: int, position: int) -> date:
        oldest_start = AS_OF - timedelta(days=29 + 30 * (n_buckets - 1))
        return oldest_start + timedelta(days=30 * position)

    conn = get_connection()
    try:
        with conn.cursor() as cur:
            insert_demand_events(
                cur,
                "ITEM-2222-A",
                "SITE-2222-A",
                {bucket_start(18, position): 40.0 for position in (0, 2, 4, 6, 8, 10)},
                tag="2222",
            )
            insert_demand_events(
                cur,
                "ITEM-2222-B",
                "SITE-2222-B",
                {bucket_start(8, 0): 40.0, bucket_start(8, 2): 40.0},
                tag="2222",
            )
            insert_demand_events(
                cur,
                "ITEM-2222-C",
                "SITE-2222-C",
                {bucket_start(12, position): 20.0 for position in range(12)},
                tag="2222",
            )
        conn.commit()
    finally:
        conn.close()

    def by_key(item_code: str, site_code: str) -> dict:
        resp = client.get(
            "/api/forecast/by-key",
            params={
                "item_code": item_code,
                "site_code": site_code,
                "as_of": AS_OF_STR,
            },
        )
        assert resp.status_code == 200, resp.text
        return resp.json()

    silent = by_key("ITEM-2222-A", "SITE-2222-A")
    assert (silent["demand_class"], silent["method"], silent["history_buckets"]) == (
        "intermittent",
        "mean",
        18,
    )
    assert [entry["quantity"] for entry in silent["forecast"]] == approx([10 / 64] * 12)
    assert silent["total_forecast"] == approx(12 * 10 / 64)
    assert FADE_CLAUSE in silent["arithmetic"]
    assert "longest_gap=1" in silent["arithmetic"]
    assert "empty_buckets=7" in silent["arithmetic"]

    young = by_key("ITEM-2222-B", "SITE-2222-B")
    assert (young["demand_class"], young["method"], young["history_buckets"]) == (
        "intermittent",
        "mean",
        8,
    )
    assert young["backtest"] is None
    assert [entry["quantity"] for entry in young["forecast"]] == approx([10 / 16] * 12)
    assert "longest_gap=1" in young["arithmetic"]
    assert "empty_buckets=5" in young["arithmetic"]
    assert FADE_CLAUSE in young["arithmetic"]

    selling = by_key("ITEM-2222-C", "SITE-2222-C")
    assert selling["history_buckets"] == 12
    assert all(entry["quantity"] > 15 for entry in selling["forecast"])
