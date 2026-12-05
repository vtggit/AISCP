"""Issue #1801 proof: the forecast router's models live in their own
module, and the routes use them.

``app.forecast.models`` holds the pydantic models the forecast router
used to define — the 24 of them, each with its docstrings, fields,
validators, serializers and comments — from the forecast bucket, the
history bucket and the backtest, the correction and its period, the
forecast row and its detail, the snapshot body, result and summary,
the accuracy measures, horizon and item-site entries and the accuracy
result, the basis, signal and correction accuracy item-site entries
and results, the override body, the withdrawal body and the override
row, to the override proposal counts.  The router imports back the 14
models it still uses, under the same names, ``OverrideRow`` among
them, so the imports from the router keep working.  Proved: each of
the 24 models has ``app.forecast.models`` as its ``__module__``; the
router's 14 names are the module's classes; the response model of
each of the list, by-key, snapshot capture and snapshot list, the
four accuracy, the override, the withdrawal and the override list and
the proposal count routes is the module's class, a list of it for the
three list routes, and the bodies of the snapshot capture, the
override and the withdrawal posts are the module's body models, the
snapshot one optional; the models still behave as they did —
``SnapshotCaptureBody`` raises a ValidationError for an as-of later
than today and takes today or no as-of at all, ``OverrideBody``
raises one without its reason, and a ``ForecastRow`` validated from a
row without ``include_correction`` leaves ``correction`` out of its
dump while one from a row with it dumps ``correction`` as None.  No
database.
"""

from datetime import date, timedelta
from types import UnionType
from typing import get_args, get_origin

import pytest
from fastapi.routing import APIRoute
from pydantic import ValidationError

import app.api.forecast as forecast_api
from app.forecast import models

ALL_MODELS = (
    "AccuracyHorizon",
    "AccuracyItemSite",
    "AccuracyMeasures",
    "AccuracyResult",
    "BasisAccuracyItemSite",
    "BasisAccuracyResult",
    "CorrectionAccuracyItemSite",
    "CorrectionAccuracyResult",
    "ForecastBacktest",
    "ForecastBucket",
    "ForecastCorrection",
    "ForecastCorrectionPeriod",
    "ForecastOverrideProposalCounts",
    "ForecastRow",
    "ForecastRowDetail",
    "HistoryBucket",
    "OverrideBody",
    "OverrideRow",
    "SignalAccuracyItemSite",
    "SignalAccuracyResult",
    "SnapshotCaptureBody",
    "SnapshotResult",
    "SnapshotSummary",
    "WithdrawalBody",
)

# The 14 the router imports back, under the same names.
ROUTER_MODELS = (
    "AccuracyResult",
    "BasisAccuracyResult",
    "CorrectionAccuracyResult",
    "ForecastCorrection",
    "ForecastOverrideProposalCounts",
    "ForecastRow",
    "ForecastRowDetail",
    "OverrideBody",
    "OverrideRow",
    "SignalAccuracyResult",
    "SnapshotCaptureBody",
    "SnapshotResult",
    "SnapshotSummary",
    "WithdrawalBody",
)


def _route(method: str, path: str) -> APIRoute:
    """The router's one route with that method and path."""
    matches = [
        route
        for route in forecast_api.router.routes
        if isinstance(route, APIRoute)
        and route.path == path
        and method in route.methods
    ]
    assert len(matches) == 1, (method, path, matches)
    return matches[0]


def _response_model(method: str, path: str):
    """The response_model of the router's one route with that method
    and path."""
    return _route(method, path).response_model


def _body_model(method: str, path: str):
    """The body model of the router's one route with that method and
    path."""
    params = _route(method, path).dependant.body_params
    assert len(params) == 1, (method, path, params)
    return params[0].field_info.annotation


def _is_list_of(response_model, cls) -> bool:
    """True when the response model is the generic list of ``cls``."""
    return get_origin(response_model) is list and get_args(response_model) == (cls,)


def test_issue1801_freeform() -> None:
    # Where the models live: each of the 24 has the module as its
    # __module__.
    for name in ALL_MODELS:
        assert getattr(models, name).__module__ == "app.forecast.models", name

    # The router imports back the 14 it still uses, under the same
    # names.
    for name in ROUTER_MODELS:
        assert getattr(forecast_api, name) is getattr(models, name), name

    # The routes answer with the module's classes, not the names the
    # router module imports.
    assert _is_list_of(_response_model("GET", "/api/forecast"), models.ForecastRow)
    assert _response_model("GET", "/api/forecast/by-key") is models.ForecastRowDetail
    assert _response_model("POST", "/api/forecast/snapshots") is models.SnapshotResult
    assert _is_list_of(
        _response_model("GET", "/api/forecast/snapshots"), models.SnapshotSummary
    )
    assert _response_model("GET", "/api/forecast/accuracy") is models.AccuracyResult
    assert (
        _response_model("GET", "/api/forecast/accuracy/basis")
        is models.BasisAccuracyResult
    )
    assert (
        _response_model("GET", "/api/forecast/accuracy/signals")
        is models.SignalAccuracyResult
    )
    assert (
        _response_model("GET", "/api/forecast/accuracy/corrections")
        is models.CorrectionAccuracyResult
    )
    assert _response_model("POST", "/api/forecast/overrides") is models.OverrideRow
    assert (
        _response_model("POST", "/api/forecast/overrides/withdrawals")
        is models.OverrideRow
    )
    assert _is_list_of(
        _response_model("GET", "/api/forecast/overrides"), models.OverrideRow
    )
    assert (
        _response_model("GET", "/api/forecast/overrides/proposals")
        is models.ForecastOverrideProposalCounts
    )

    # The bodies are the module's body models; the snapshot one is
    # optional.
    snapshot_body = _body_model("POST", "/api/forecast/snapshots")
    assert get_origin(snapshot_body) is UnionType
    assert get_args(snapshot_body) == (models.SnapshotCaptureBody, type(None))
    assert _body_model("POST", "/api/forecast/overrides") is models.OverrideBody
    assert (
        _body_model("POST", "/api/forecast/overrides/withdrawals")
        is models.WithdrawalBody
    )

    # The models still behave as they did.
    with pytest.raises(ValidationError):
        models.SnapshotCaptureBody(as_of=date.today() + timedelta(days=1))
    assert models.SnapshotCaptureBody(as_of=date.today()).as_of == date.today()
    assert models.SnapshotCaptureBody().as_of is None
    with pytest.raises(ValidationError):
        models.OverrideBody(
            item_code="I-1",
            site_code="S-1",
            period_start=date(2026, 11, 17),
            quantity=10.0,
        )

    # A forecast row: the correction key stays out of the dump while
    # include_correction is false, and dumps None while it is true.
    row = {
        "item_code": "I-1",
        "site_code": "S-1",
        "as_of": date(2026, 11, 16),
        "demand_class": "smooth",
        "method": "mean",
        "params": {},
        "history_buckets": 30,
        "total_forecast": 60.0,
        "forecast": [],
        "total_effective_forecast": 60.0,
        "total_signal_quantity": 0.0,
        "overridden_buckets": 0,
        "backtest": None,
        "arithmetic": "mean",
    }
    dump = models.ForecastRow.model_validate(row).model_dump()
    assert "correction" not in dump
    dump = models.ForecastRow.model_validate(
        {**row, "include_correction": True}
    ).model_dump()
    assert dump["correction"] is None
