"""Issue #2186 proof: the backtest's unseen error and the forecast basis' spread.

One test, against the test database (item-site rows and one demand
event per history bucket inserted for the test), proving through the
public routes and the public ``explain_*`` functions of
``app.forecast.methods``:

* the rule — a second calculation, written here, of the backtest's
  figures from the ``explain_*`` twins (the same candidates the
  selection takes, the same one-bucket-ahead prefixes, the same tie
  order) agrees with ``choose_forecast``'s method, params, ``mae`` and
  ``unseen_mae`` on regular histories of 13, 24 and 36 periods (the
  last with a season), an erratic, an intermittent and a lumpy one;
  ``unseen_mae`` is never below ``mae`` and is more than 2 percent
  above it in four of the six (with #2222's fade, not on the lumpy
  one); on
  ``[46, 43, 32, 46, 56, 30, 42, 52, 60, 47, 70, 63, 55]`` the winner
  is ``ses`` with alpha 0.3, ``mae`` 9.92 and ``unseen_mae`` 12.798;
  on ten periods of 4, then 8 and 4, every candidate ties on the last
  period's other five, so the tie goes to the mean;
* the truth — 1,200 made-up histories of 24 periods of drifting
  demand, drawn from ``random.Random(7)``, whose next period is known:
  on average ``mae`` is at least 13 percent below the error that came,
  and ``unseen_mae`` is within 7 percent of it;
* the reorder point — both forecast routes show the two errors beside
  each other, and in ``GET /api/recommendations/by-key`` the forecast
  basis' ``sd_d`` is 1.2533 x ``unseen_mae`` / sqrt(30), both while
  the history basis is active — standing in ``other_basis`` beside the
  history basis, which keeps its own spread — and while the
  ``replenishment.demand_basis`` setting makes the forecast basis
  active, where the safety stock follows from it; an item-site with
  five periods of history has no backtest, so its forecast basis keeps
  the historical spread, too.
"""

import math
import random
from datetime import date, timedelta

import pytest

from app.db.connection import get_connection
from app.forecast import methods
from app.forecast.basis import MAE_TO_STD
from app.forecast.select import choose_forecast
from app.stats.demand import demand_stats_for_pair
from tests.factories import (
    delete_seeded,
    insert_demand_events,
    insert_item_site,
)

AS_OF = date(2026, 11, 30)
AS_OF_STR = AS_OF.isoformat()
SITE = "SITE-2186"
ITEM_A = "ITEM-2186-A"
ITEM_B = "ITEM-2186-B"
BASIS_KEY = "replenishment.demand_basis"
TAG = "2186"

# Item A's 13 history buckets, oldest first — the worked backtest
# history; item B's five, oldest first — no backtest.
QUANTITIES_A = [46, 43, 32, 46, 56, 30, 42, 52, 60, 47, 70, 63, 55]
QUANTITIES_B = [10, 20, 10, 30, 20]

SES_ALPHAS = (0.1, 0.2, 0.3, 0.4, 0.5)
TREND_ALPHAS = (0.2, 0.4, 0.6)
TREND_BETAS = (0.1, 0.3)
SEASON = 12
BACKTEST_PERIODS = 6
SEASON_PATTERN = [10, 3, 6, 2, 8, 1, 7, 6, 9, 4, 2, 2]

# The six rule-check histories: regular ones of 13, 24 and 36 periods
# (the last a 12-bucket season with a mild drift), an erratic, an
# intermittent and a lumpy one.  In four of the six the winner's unseen
# error is more than 2 percent above its own; on the intermittent one,
# and with #2222's fade on the lumpy one, the winner (sba) is the best
# candidate on every period's other five, so the unseen error is its
# own.
RULE_HISTORIES = [
    ([46, 43, 32, 46, 56, 30, 42, 52, 60, 47, 70, 63, 55], "smooth"),
    (
        [
            30,
            34,
            33,
            38,
            41,
            40,
            44,
            43,
            47,
            45,
            49,
            48,
            52,
            51,
            55,
            53,
            57,
            56,
            60,
            58,
            61,
            59,
            63,
            62,
        ],
        "smooth",
    ),
    (
        [value + 0.15 * position for position, value in enumerate(SEASON_PATTERN * 3)],
        "smooth",
    ),
    (
        [5, 80, 12, 64, 9, 71, 15, 58, 7, 66, 11, 74, 8, 69, 13, 61, 6, 77, 10, 55],
        "erratic",
    ),
    (
        [
            0,
            0,
            6,
            0,
            0,
            0,
            4,
            0,
            9,
            0,
            0,
            0,
            0,
            7,
            0,
            0,
            5,
            0,
            0,
            11,
            0,
            0,
            3,
            0,
            0,
            0,
            8,
            0,
            0,
            0,
            6,
            0,
        ],
        "intermittent",
    ),
    (
        [
            2,
            0,
            0,
            2,
            0,
            0,
            1,
            0,
            0,
            2,
            0,
            0,
            2,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            20,
            0,
            0,
        ],
        "lumpy",
    ),
]


def _candidates(history, demand_class):
    """The candidate pairs in the selection's tie-break order.

    Each is (name, params, the public explain function, its extra
    arguments, the candidate's minimum backtest-prefix length): the
    demand class limits the methods, seasonal only with 24+ buckets,
    parameters smallest first.
    """
    if demand_class in ("smooth", "erratic"):
        pairs = [("mean", {}, methods.explain_mean, (), 1)]
        for alpha in SES_ALPHAS:
            pairs.append(("ses", {"alpha": alpha}, methods.explain_ses, (alpha,), 1))
        for alpha in TREND_ALPHAS:
            for beta in TREND_BETAS:
                pairs.append(
                    (
                        "damped_trend",
                        {"alpha": alpha, "beta": beta},
                        methods.explain_damped_trend,
                        (alpha, beta, 0.9),
                        2,
                    )
                )
        if len(history) >= 2 * SEASON:
            pairs.append(("seasonal", {}, methods.explain_seasonal, (), 2 * SEASON))
        return pairs
    return [
        ("mean", {}, methods.explain_mean, (), 1),
        ("sba", {}, methods.explain_sba, (0.1,), 1),
    ]


def _faded(forecast, prefix):
    """#2222's fade, recomputed for an intermittent or lumpy forecast.

    Halved once for every empty bucket after the last non-zero one
    beyond the longest gap between two non-zero buckets; empty
    buckets before the first non-zero one are no gap.
    """
    non_zero = [index for index, quantity in enumerate(prefix) if quantity != 0]
    if not non_zero:
        return forecast
    gaps = [later - earlier - 1 for earlier, later in zip(non_zero, non_zero[1:])]
    excess = max(0, len(prefix) - 1 - non_zero[-1] - max(gaps, default=0))
    return forecast * 0.5**excess if excess else forecast


def _backtest_errors(history, explain, args, min_prefix, fades=False):
    """One candidate's absolute errors over the last 6 buckets.

    None when a backtest prefix is too short for the candidate — the
    same ineligibility the selection applies. ``fades``: the
    candidate's forecasts take #2222's fade, as an intermittent or
    lumpy history's do.
    """
    errors = []
    for index in range(len(history) - BACKTEST_PERIODS, len(history)):
        prefix = history[:index]
        if len(prefix) < min_prefix:
            return None
        forecast = explain(prefix, 1, *args)["result"][0]
        if fades:
            forecast = _faded(forecast, prefix)
        errors.append(abs(forecast - history[index]))
    return errors


def _reference_backtest(history, demand_class):
    """The backtest's figures, recomputed from the explain_* twins.

    The lowest mean error wins (a tie to the earlier candidate), and
    ``unseen_mae`` is the mean of, per backtest period, the error of
    the candidate with the lowest total error on the other five
    periods (a tie to the earlier one).
    """
    fades = demand_class in ("intermittent", "lumpy")
    scored = []
    for name, params, explain, args, min_prefix in _candidates(history, demand_class):
        errors = _backtest_errors(history, explain, args, min_prefix, fades)
        if errors is None:
            continue
        scored.append((name, params, errors))
    winner = min(scored, key=lambda pair: sum(pair[2]))
    unseen = []
    for period in range(BACKTEST_PERIODS):
        chooser = min(scored, key=lambda pair: sum(pair[2]) - pair[2][period])
        unseen.append(chooser[2][period])
    return {
        "method": winner[0],
        "params": winner[1],
        "mae": sum(winner[2]) / BACKTEST_PERIODS,
        "unseen_mae": sum(unseen) / BACKTEST_PERIODS,
    }


def _seed_bucket_events(cur, item: str, quantities: list[int]) -> None:
    """One demand event of the bucket's quantity on each bucket's first
    day, so the pair's history buckets are exactly ``quantities``,
    oldest first."""
    for oldest, quantity in enumerate(quantities):
        position = len(quantities) - 1 - oldest
        day = AS_OF - timedelta(days=30 * position + 29)
        insert_demand_events(cur, item, SITE, {day: float(quantity)}, tag=TAG)


def test_issue2186_freeform(client, admin_headers, monkeypatch):
    approx = pytest.approx
    monkeypatch.delenv("AIERP_SERVICE_LEVEL", raising=False)

    # ------------------------------------------------------------------
    # The rule, against a second calculation on the explain_* twins.
    # ------------------------------------------------------------------
    assert len(RULE_HISTORIES[0][0]) == 13
    assert len(RULE_HISTORIES[1][0]) == 24
    assert len(RULE_HISTORIES[2][0]) == 36
    # The 36-period history is a season: the seasonal method is
    # eligible and wins it.
    assert choose_forecast(RULE_HISTORIES[2][0], "smooth")["method"] == "seasonal"

    for history, demand_class in RULE_HISTORIES:
        reference = _reference_backtest(history, demand_class)
        answer = choose_forecast(history, demand_class)
        assert answer["method"] == reference["method"]
        assert answer["params"] == reference["params"]
        assert answer["backtest"]["mae"] == reference["mae"]
        assert answer["backtest"]["unseen_mae"] == reference["unseen_mae"]

    pairs = []
    for history, demand_class in RULE_HISTORIES:
        backtest = choose_forecast(history, demand_class)["backtest"]
        pairs.append((backtest["mae"], backtest["unseen_mae"]))
    assert all(unseen >= mae for mae, unseen in pairs)
    # Four of the six: with #2222's fade the lumpy history's sba fades
    # through its long silence and is the best candidate on every
    # period's other five, so its unseen error is its own (3.700).
    assert sum(1 for mae, unseen in pairs if unseen > 1.02 * mae) == 4

    # The 13-period worked history: ses with alpha 0.3 wins.
    exact = choose_forecast(RULE_HISTORIES[0][0], "smooth")
    assert exact["method"] == "ses"
    assert exact["params"] == {"alpha": 0.3}
    assert exact["backtest"]["mae"] == approx(9.92, rel=1e-4)
    assert exact["backtest"]["unseen_mae"] == approx(12.798, rel=1e-4)

    # Ten periods of 4, then 8 and 4: the last backtest period's other
    # five hold exactly one error, the 4 against the 8, for every
    # candidate, so the tie goes to the earlier candidate, the mean —
    # its 4/11 error on the last period counts, and the unseen error
    # is the mean's own.
    tie = choose_forecast([4] * 10 + [8, 4], "smooth")
    assert tie["method"] == "mean"
    assert tie["backtest"]["mae"] == approx(8 / 11)
    assert tie["backtest"]["unseen_mae"] == approx(8 / 11)

    # ------------------------------------------------------------------
    # The truth: the backtest's mae against the error that came.
    # ------------------------------------------------------------------
    rng = random.Random(7)
    total_mae = 0.0
    total_unseen = 0.0
    total_truth = 0.0
    for _ in range(1200):
        level = rng.uniform(20.0, 60.0)
        history = []
        for _ in range(24):
            level += rng.uniform(-1.0, 1.6)
            history.append(max(0.0, level + rng.gauss(0.0, 4.0)))
        level += rng.uniform(-1.0, 1.6)
        truth = max(0.0, level + rng.gauss(0.0, 4.0))
        answer = choose_forecast(history, "smooth")
        backtest = answer["backtest"]
        total_mae += backtest["mae"]
        total_unseen += backtest["unseen_mae"]
        total_truth += abs(answer["forecast"][0] - truth)
    assert total_mae <= 0.87 * total_truth
    assert abs(total_unseen - total_truth) <= 0.07 * total_truth

    # ------------------------------------------------------------------
    # The reorder point: the two errors on the forecast routes and the
    # forecast basis' sd_d.
    # ------------------------------------------------------------------
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            for item, quantities in (
                (ITEM_A, QUANTITIES_A),
                (ITEM_B, QUANTITIES_B),
            ):
                insert_item_site(cur, item, SITE, tag=TAG, master_lead_time_days=10.0)
                _seed_bucket_events(cur, item, quantities)
        conn.commit()
    finally:
        conn.close()
    try:
        # Both forecast routes show the two errors beside each other.
        response = client.get("/api/forecast", params={"as_of": AS_OF_STR})
        assert response.status_code == 200, response.text
        rows = {(row["item_code"], row["site_code"]): row for row in response.json()}
        backtest_a = rows[(ITEM_A, SITE)]["backtest"]
        assert backtest_a is not None
        assert "mae" in backtest_a and "unseen_mae" in backtest_a
        assert backtest_a["mae"] == approx(9.92, rel=1e-4)
        assert backtest_a["unseen_mae"] == approx(12.798, rel=1e-4)

        response = client.get(
            "/api/forecast/by-key",
            params={"item_code": ITEM_A, "site_code": SITE, "as_of": AS_OF_STR},
        )
        assert response.status_code == 200, response.text
        detail = response.json()
        assert detail["backtest"]["mae"] == backtest_a["mae"]
        assert detail["backtest"]["unseen_mae"] == backtest_a["unseen_mae"]

        stats_a = demand_stats_for_pair(ITEM_A, SITE, AS_OF)
        assert stats_a is not None
        stats_b = demand_stats_for_pair(ITEM_B, SITE, AS_OF)
        assert stats_b is not None
        unseen_sd = MAE_TO_STD * backtest_a["unseen_mae"] / math.sqrt(30)

        # Default setting: the history basis is active and keeps its
        # own spread; the forecast basis stands beside it on the
        # unseen error — not the in-sample one.
        response = client.get(
            "/api/recommendations/by-key",
            params={"item_code": ITEM_A, "site_code": SITE, "as_of": AS_OF_STR},
        )
        assert response.status_code == 200, response.text
        rec = response.json()
        assert rec["status"] == "ok"
        assert rec["demand_basis"] == "history"
        assert rec["inputs"]["sd_d"] == approx(stats_a["std_daily"])
        assert rec["other_basis"]["basis"] == "forecast"
        assert rec["other_basis"]["inputs"]["sd_d"] == approx(unseen_sd)
        assert rec["other_basis"]["inputs"]["sd_d"] != approx(
            MAE_TO_STD * backtest_a["mae"] / math.sqrt(30)
        )

        # Five periods of history: no backtest, so the forecast basis
        # keeps the historical spread.
        response = client.get(
            "/api/recommendations/by-key",
            params={"item_code": ITEM_B, "site_code": SITE, "as_of": AS_OF_STR},
        )
        assert response.status_code == 200, response.text
        rec_b = response.json()
        assert rec_b["status"] == "ok"
        assert rec_b["other_basis"]["basis"] == "forecast"
        assert rec_b["other_basis"]["inputs"]["sd_d"] == approx(stats_b["std_daily"])

        # The setting makes the forecast basis active: its sd_d is the
        # unseen figure and the safety stock follows from it, while the
        # history basis — now the other one — keeps its own spread.
        response = client.put(
            f"/api/settings/{BASIS_KEY}",
            json={"value": "forecast"},
            headers=admin_headers,
        )
        assert response.status_code == 200, response.text
        try:
            rec = client.get(
                "/api/recommendations/by-key",
                params={"item_code": ITEM_A, "site_code": SITE, "as_of": AS_OF_STR},
            ).json()
            assert rec["status"] == "ok"
            assert rec["demand_basis"] == "forecast"
            assert rec["inputs"]["sd_d"] == approx(unseen_sd)
            inputs = rec["inputs"]
            expected_safety = inputs["z"] * math.sqrt(
                inputs["lt"] * inputs["sd_d"] ** 2
                + inputs["d"] ** 2 * inputs["sd_lt"] ** 2
            )
            assert rec["safety_stock"] == approx(expected_safety)
            assert rec["other_basis"]["basis"] == "history"
            assert rec["other_basis"]["inputs"]["sd_d"] == approx(stats_a["std_daily"])

            rec_b = client.get(
                "/api/recommendations/by-key",
                params={"item_code": ITEM_B, "site_code": SITE, "as_of": AS_OF_STR},
            ).json()
            assert rec_b["demand_basis"] == "forecast"
            assert rec_b["inputs"]["sd_d"] == approx(stats_b["std_daily"])
            assert "no backtest: historical variability used" in rec_b["notes"]
        finally:
            reset = client.delete(f"/api/settings/{BASIS_KEY}", headers=admin_headers)
            assert reset.status_code == 200, reset.text
    finally:
        conn = get_connection()
        try:
            with conn.cursor() as cur:
                delete_seeded(cur, tag=TAG)
            conn.commit()
        finally:
            conn.close()
