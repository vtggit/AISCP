"""Choosing a forecast method for one item-site's 30-day buckets (issue #308).

``choose_forecast(history, demand_class, horizon=12)`` picks the method
an item-site gets, the documented way: the demand class limits the
candidates (smooth/erratic: mean, ses, damped_trend and seasonal — the
last only with 24+ buckets; intermittent/lumpy: mean and sba), each
candidate is scored by a backtest (one-bucket-ahead forecasts over the
last 6 buckets, each made from the history before it, scored by mean
absolute error), and the lowest score wins. A tie goes to the earlier
method in the order above, then to the smaller parameters. A candidate
that cannot be run on every backtest prefix (seasonal with a prefix
shorter than its 24 buckets) is excluded for that prefix — and so from
selection — rather than raising. Fewer than 12 buckets of history gets
``mean`` with no backtest; ``no_demand`` gets no forecast (None).

For ``intermittent`` and ``lumpy`` item-sites the forecast of
whichever method is used (``mean`` or ``sba``) is halved once for
every empty bucket after the last non-zero bucket beyond the longest
gap between successive non-zero buckets, in the final forecast and
in every backtest forecast alike, and with fewer than 12 buckets of
history too; a history with no non-zero bucket keeps its zeros.

The result is a dict with exactly the keys method, params, forecast
(the ``horizon`` quantities), history_buckets, arithmetic (a string
writing out the winning method's formula with its values) and backtest
(mae, unseen_mae, baseline_mae — the mean method's score — wape and
bias, or None when no backtest ran).  unseen_mae is the mean of, over
the six backtest periods, the absolute error of the candidate with the
lowest total error on the other five periods (a tie goes to the earlier
candidate in the tie-break order): the error the backtest expects on a
period it did not choose the winner on.  It is made of the errors the
backtest already computed, so no method runs more often than in the
selection itself.
"""

from __future__ import annotations

from app.forecast import methods

DEMAND_CLASSES = ("no_demand", "smooth", "erratic", "intermittent", "lumpy")
FADE_DEMAND_CLASSES = ("intermittent", "lumpy")
FADE_CLAUSE = (
    "halved once for every empty bucket after the last non-zero quantity "
    "beyond the longest gap between two non-zero quantities"
)
MEAN_MIN_BUCKETS = 12
SEASONAL_MIN_BUCKETS = 24
BACKTEST_BUCKETS = 6

SES_ALPHAS = (0.1, 0.2, 0.3, 0.4, 0.5)
DAMPED_TREND_ALPHAS = (0.2, 0.4, 0.6)
DAMPED_TREND_BETAS = (0.1, 0.3)

# Minimum bucket counts for a backtest prefix a method can run on.
_MIN_PREFIX_BUCKETS = {
    "mean": 1,
    "ses": 1,
    "damped_trend": 2,
    "seasonal": methods.SEASON * 2,
    "sba": 1,
}


def _fade_stats(values: list[float]) -> tuple[int | None, int | None]:
    """The longest non-zero gap and trailing empty buckets of ``values``.

    Both are None when there is no non-zero bucket. The longest gap
    counts empty buckets between successive non-zero buckets (0 with a
    single non-zero bucket); empty buckets before the first non-zero
    bucket are not a gap.
    """
    non_zero = [index for index, quantity in enumerate(values) if quantity != 0]
    if not non_zero:
        return None, None
    longest_gap = max(
        (later - earlier - 1 for earlier, later in zip(non_zero, non_zero[1:])),
        default=0,
    )
    return longest_gap, len(values) - 1 - non_zero[-1]


def _apply_fade(rep: dict, values: list[float]) -> dict:
    """Halve ``rep``'s result for a trailing silence beyond the longest gap.

    Every bucket is halved alike, once for each trailing empty bucket
    beyond the longest gap between successive non-zero buckets. The
    arithmetic gains the rule's words after the formula and the two
    numbers after the method's own intermediates.
    """
    longest_gap, empty_buckets = _fade_stats(values)
    if longest_gap is not None and empty_buckets is not None:
        excess = max(0, empty_buckets - longest_gap)
        if excess:
            factor = 0.5**excess
            rep["result"] = [value * factor for value in rep["result"]]
    rep["formula"] = f"{rep['formula']}; {FADE_CLAUSE}"
    rep["intermediates"]["longest_gap"] = longest_gap
    rep["intermediates"]["empty_buckets"] = empty_buckets
    return rep


def _run(
    method: str,
    params: dict,
    values: list[float],
    horizon: int,
    demand_class: str | None = None,
) -> dict:
    """The arithmetic representation for one method on one history.

    Only ever called with ``choose_forecast``'s validated history (or a
    prefix of it) and its validated horizon, so it runs each method's
    unvalidated core, passing the parameters the explainers would have
    taken: phi 0.9 for the damped trend, season ``methods.SEASON`` and
    SBA alpha 0.1.
    """
    if method == "mean":
        rep = methods._explain_mean(values, horizon)
    elif method == "ses":
        rep = methods._explain_ses(values, horizon, float(params["alpha"]))
    elif method == "damped_trend":
        rep = methods._explain_damped_trend(
            values, horizon, float(params["alpha"]), float(params["beta"]), 0.9
        )
    elif method == "seasonal":
        rep = methods._explain_seasonal(values, horizon, methods.SEASON)
    else:
        rep = methods._explain_sba(values, horizon, 0.1)
    if demand_class in FADE_DEMAND_CLASSES and method in ("mean", "sba"):
        return _apply_fade(rep, values)
    return rep


def _candidates(demand_class: str, n_buckets: int) -> list[tuple[str, dict]]:
    """The candidate (method, params) pairs, in tie-break order.

    Methods first (mean, ses, damped_trend, seasonal / sba), parameters
    smallest first, so the earlier pair wins an exact score tie.
    """
    if demand_class in ("smooth", "erratic"):
        candidates: list[tuple[str, dict]] = [("mean", {})]
        for alpha in SES_ALPHAS:
            candidates.append(("ses", {"alpha": alpha}))
        for alpha in DAMPED_TREND_ALPHAS:
            for beta in DAMPED_TREND_BETAS:
                candidates.append(("damped_trend", {"alpha": alpha, "beta": beta}))
        if n_buckets >= SEASONAL_MIN_BUCKETS:
            candidates.append(("seasonal", {}))
        return candidates
    return [("mean", {}), ("sba", {})]


def _backtest_forecasts(
    method: str, params: dict, history: list[float], demand_class: str | None = None
) -> list[float] | None:
    """The candidate's one-bucket-ahead forecasts over the last 6 buckets.

    None when the candidate is not eligible for this history: it cannot
    be run on every backtest prefix (seasonal needs 24 buckets before
    each forecast), so it produces no backtest score.
    """
    forecasts: list[float] = []
    for index in range(len(history) - BACKTEST_BUCKETS, len(history)):
        prefix = history[:index]
        if len(prefix) < _MIN_PREFIX_BUCKETS[method]:
            return None
        forecasts.append(_run(method, params, prefix, 1, demand_class)["result"][0])
    return forecasts


def _fmt(value) -> str:
    """A stable, exact rendering of numbers inside the arithmetic string."""
    if isinstance(value, float):
        return f"{value:.10g}"
    if isinstance(value, (list, tuple)):
        return "[" + ", ".join(_fmt(item) for item in value) + "]"
    return str(value)


def _arithmetic_string(rep: dict) -> str:
    """The winning method's formula written out with its values."""
    parts = [f"{rep['method']}: {rep['formula']}"]
    for name, value in rep["inputs"].items():
        if name != "history":
            parts.append(f"{name}={_fmt(value)}")
    for name, value in rep["intermediates"].items():
        parts.append(f"{name}={_fmt(value)}")
    parts.append(f"forecast={_fmt(rep['result'])}")
    return "; ".join(parts)


def _result(
    method: str,
    params: dict,
    rep: dict,
    history_buckets: int,
    backtest: dict | None,
) -> dict:
    return {
        "method": method,
        "params": params,
        "forecast": rep["result"],
        "history_buckets": history_buckets,
        "arithmetic": _arithmetic_string(rep),
        "backtest": backtest,
    }


def choose_forecast(history, demand_class: str, horizon: int = 12) -> dict | None:
    """Pick the forecast for one item-site's 30-day buckets.

    See the module docstring for the candidate, backtest and tie rules.
    Raises ``ValueError`` for an unknown ``demand_class``, a non-list
    (or empty, or non-numeric) ``history``, or a ``horizon`` below 1.
    """
    if demand_class not in DEMAND_CLASSES:
        raise ValueError(
            f"unknown demand_class {demand_class!r}; "
            f"expected one of {', '.join(DEMAND_CLASSES)}"
        )
    if demand_class == "no_demand":
        return None
    values = methods.validate_history(history, "choose_forecast")
    methods.validate_horizon(horizon, "choose_forecast")
    n = len(values)
    if n < MEAN_MIN_BUCKETS:
        rep = methods._explain_mean(values, horizon)
        if demand_class in FADE_DEMAND_CLASSES:
            rep = _apply_fade(rep, values)
        return _result("mean", {}, rep, n, None)

    actuals = values[n - BACKTEST_BUCKETS :]
    scored: list[tuple[str, dict, float, list[float], list[float]]] = []
    for method, params in _candidates(demand_class, n):
        forecasts = _backtest_forecasts(method, params, values, demand_class)
        if forecasts is None:
            continue
        errors = [abs(f - a) for f, a in zip(forecasts, actuals)]
        scored.append(
            (
                method,
                params,
                sum(errors) / BACKTEST_BUCKETS,
                forecasts,
                errors,
            )
        )

    baseline_mae = next(score for method, _, score, _, _ in scored if method == "mean")
    best = scored[0]
    for candidate in scored[1:]:
        if candidate[2] < best[2]:
            best = candidate
    method, params, mae, forecasts, errors = best
    total_actual = sum(actuals)
    # Each backtest period counts the absolute error of the candidate
    # whose total error over the other five periods is lowest; a tie
    # goes to the earlier candidate in the tie-break order (scored
    # keeps that order).  Only the errors already computed above are
    # used, so no candidate runs more often than in the selection.
    unseen: list[float] = []
    for period in range(BACKTEST_BUCKETS):
        winner = min(
            scored, key=lambda candidate: sum(candidate[4]) - candidate[4][period]
        )
        unseen.append(winner[4][period])
    backtest = {
        "mae": mae,
        "unseen_mae": sum(unseen) / BACKTEST_BUCKETS,
        "baseline_mae": baseline_mae,
        "wape": sum(errors) / total_actual if total_actual else None,
        "bias": (
            (sum(forecasts) - total_actual) / total_actual if total_actual else None
        ),
    }
    rep = _run(method, params, values, horizon, demand_class)
    return _result(method, params, rep, n, backtest)
