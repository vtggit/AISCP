"""Issue #1722 proof: the backtest scores candidates without re-validating.

The test reads tests/fixtures/forecast_choice_golden.json — nine
choose_forecast cases, each with its history, demand class, horizon and
the expected answer — and for every case the live answer, passed
through json.loads(json.dumps(...)), equals the expected one exactly.
It then wraps app.forecast.methods.validate_history to record each call:
choose_forecast validates its inputs once at the start and scores every
backtest candidate through the unvalidated method cores, so each case's
call makes exactly one validate_history call, while a direct
methods.explain_ses([1.0, 2.0, 3.0], 2, 0.3) still makes one.
The no_demand path returns no forecast, but only after the same
history and horizon validation: a valid no_demand call makes exactly
one validate_history call, while an empty history or a horizon below 1
raises ValueError.
"""

import json
from pathlib import Path

import pytest

from app.forecast import methods
from app.forecast.select import choose_forecast

FIXTURE = json.loads(
    (Path(__file__).parent / "fixtures" / "forecast_choice_golden.json").read_text()
)


def test_issue1722_freeform(monkeypatch):
    cases = FIXTURE["cases"]
    assert len(cases) == 9
    for case in cases:
        answer = choose_forecast(case["history"], case["demand_class"], case["horizon"])
        assert json.loads(json.dumps(answer)) == case["expected"]

    calls: list[str] = []
    original = methods.validate_history

    def recording(history, method, min_buckets=1):
        calls.append(method)
        return original(history, method, min_buckets)

    monkeypatch.setattr(methods, "validate_history", recording)
    for case in cases:
        calls.clear()
        choose_forecast(case["history"], case["demand_class"], case["horizon"])
        assert calls == ["choose_forecast"]
    calls.clear()
    methods.explain_ses([1.0, 2.0, 3.0], 2, 0.3)
    assert calls == ["ses"]

    # no_demand gets no forecast, but not before its inputs validate.
    calls.clear()
    assert choose_forecast([1.0], "no_demand", 12) is None
    assert calls == ["choose_forecast"]
    with pytest.raises(ValueError):
        choose_forecast([], "no_demand", 12)
    with pytest.raises(ValueError):
        choose_forecast([1.0], "no_demand", 0)
