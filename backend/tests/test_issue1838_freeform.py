"""Issue #1838 proof: the aggregate router's models live in
``app.aggregate.models``.

Where the models live, with no database: each of the eighteen —
the projection's key, bucket and group, the spend month and
view, the deferral candidate, month and candidates, the release
body, line, group, unreleasable item, plan and audit row, and
the tracking line, order, counts and view — has
``app.aggregate.models`` as its ``__module__``, the new module
defines exactly these eighteen classes at its top level, and the
router defines no class at its top level.

The routers' names: the router's seven imported names —
``DeferralCandidates``, ``PlanReleaseRow``, ``ProjectionGroup``,
``ReleaseIn``, ``ReleasePlan``, ``ReleaseTrackingView`` and
``SpendAgainstBudget`` — are the new module's classes, and so is
the supply plan router's ``ReleasePlan``.

The routes, read from the routers' own routes:
``GET /api/aggregate/projection`` answers with
``list[ProjectionGroup]``, ``GET /api/aggregate/spend`` with
``SpendAgainstBudget``, ``GET /api/aggregate/deferrals`` with
``DeferralCandidates``, ``POST /api/aggregate/release`` with
``ReleasePlan``, ``GET /api/aggregate/release/audit`` with
``list[PlanReleaseRow]`` and ``GET /api/aggregate/releases`` with
``ReleaseTrackingView``; the release route's body field has
``ReleaseIn`` as its ``field_info.annotation``; and
``POST /api/supply-plan/release`` answers with ``ReleasePlan``.

The moved rules: ``ReleaseIn`` takes a month alone, with
``confirm`` false, and refuses an extra field with a
``ValidationError``; a ``ReleaseLine`` without a source dumps, in
JSON mode, with no ``source`` key and its decimals as strings — a
unit cost of ``Decimal("1.50")`` dumps as ``"1.50"`` — and with
the source ``"buffer"`` the key is kept.
"""

from decimal import Decimal
from typing import get_args, get_origin

import pytest
from fastapi.routing import APIRoute
from pydantic import ValidationError

import app.aggregate.models as models
import app.api.aggregate as aggregate_router
import app.api.supply_plan as supply_plan_router

# The eighteen models the router moved to the new module.
THE_EIGHTEEN = (
    "ProjectionGroupKey",
    "ProjectionBucket",
    "ProjectionGroup",
    "SpendMonth",
    "SpendAgainstBudget",
    "DeferralCandidate",
    "DeferralMonth",
    "DeferralCandidates",
    "ReleaseIn",
    "ReleaseLine",
    "ReleaseGroup",
    "UnreleasableItem",
    "ReleasePlan",
    "PlanReleaseRow",
    "ReleaseTrackingLine",
    "ReleaseTrackingOrder",
    "ReleaseTrackingCounts",
    "ReleaseTrackingView",
)

# The seven of them the router's routes name, imported back.
ROUTER_NAMES = (
    "DeferralCandidates",
    "PlanReleaseRow",
    "ProjectionGroup",
    "ReleaseIn",
    "ReleasePlan",
    "ReleaseTrackingView",
    "SpendAgainstBudget",
)


def _route(router, method: str, path: str) -> APIRoute:
    """The router's one route with that method and path."""
    matches = [
        route
        for route in router.router.routes
        if isinstance(route, APIRoute)
        and route.path == path
        and method in route.methods
    ]
    assert len(matches) == 1, (method, path, matches)
    return matches[0]


def _response_model(router, method: str, path: str):
    """The response_model of the router's one route with that method
    and path."""
    return _route(router, method, path).response_model


def _is_list_of(response_model, cls) -> bool:
    """True when the response model is the generic list of ``cls``."""
    return get_origin(response_model) is list and get_args(response_model) == (cls,)


def test_issue1838_freeform() -> None:
    # --- Where the models live: each of the eighteen has the new
    # module as its __module__, the new module defines exactly
    # these at its top level, and the router defines no class.
    for name in THE_EIGHTEEN:
        assert getattr(models, name).__module__ == "app.aggregate.models", name
    defined = sorted(
        name
        for name, value in vars(models).items()
        if isinstance(value, type) and value.__module__ == "app.aggregate.models"
    )
    assert defined == sorted(THE_EIGHTEEN)
    for name, value in vars(aggregate_router).items():
        assert not (
            isinstance(value, type) and value.__module__ == "app.api.aggregate"
        ), f"the router still defines {name}"

    # --- The routers' names: the router's seven imported names are
    # the new module's classes, and so is the supply plan router's.
    for name in ROUTER_NAMES:
        assert getattr(aggregate_router, name) is getattr(models, name), name
    assert supply_plan_router.ReleasePlan is models.ReleasePlan

    # --- The routes, read from the routers' own routes.
    assert _is_list_of(
        _response_model(aggregate_router, "GET", "/api/aggregate/projection"),
        models.ProjectionGroup,
    )
    assert (
        _response_model(aggregate_router, "GET", "/api/aggregate/spend")
        is models.SpendAgainstBudget
    )
    assert (
        _response_model(aggregate_router, "GET", "/api/aggregate/deferrals")
        is models.DeferralCandidates
    )
    assert (
        _response_model(aggregate_router, "POST", "/api/aggregate/release")
        is models.ReleasePlan
    )
    assert _is_list_of(
        _response_model(aggregate_router, "GET", "/api/aggregate/release/audit"),
        models.PlanReleaseRow,
    )
    assert (
        _response_model(aggregate_router, "GET", "/api/aggregate/releases")
        is models.ReleaseTrackingView
    )
    body_params = _route(
        aggregate_router, "POST", "/api/aggregate/release"
    ).dependant.body_params
    assert len(body_params) == 1
    assert body_params[0].field_info.annotation is models.ReleaseIn
    assert (
        _response_model(supply_plan_router, "POST", "/api/supply-plan/release")
        is models.ReleasePlan
    )

    # --- The moved rules.
    body = models.ReleaseIn(month="2026-12")
    assert body.confirm is False
    with pytest.raises(ValidationError):
        models.ReleaseIn(month="2026-12", surprise=1)
    dumped = models.ReleaseLine(
        item_code="I-1838",
        quantity=2,
        unit_cost=Decimal("1.50"),
        value=Decimal("3.00"),
    ).model_dump(mode="json")
    assert "source" not in dumped
    assert dumped["unit_cost"] == "1.50"
    assert dumped["value"] == "3.00"
    kept = models.ReleaseLine(
        item_code="I-1838",
        quantity=2,
        unit_cost=Decimal("1.50"),
        value=Decimal("3.00"),
        source="buffer",
    ).model_dump(mode="json")
    assert kept["source"] == "buffer"
