"""Issue #1839 proof: the recommendations router's models live in
``app.recommend.models``.

Where the models live, with no database: each of the ten — the
current planning settings, the formula inputs, the other demand
basis, the order quantity, the service level source, the empirical
reorder point, the recommendation itself, and the intermittent
impact row, summary and response — has ``app.recommend.models`` as
its ``__module__``, the new module defines exactly these ten classes
at its top level, and the router defines no class.

The routers' names: the router's ``IntermittentImpactResponse`` and
``RecommendationResponse`` are the new module's classes, and so are
the drift router's ``OrderQuantity`` and ``ServiceLevelSource``; the
drift router has no import from ``app.api.recommendations``.

The routes, read from the router's own routes: ``GET
/api/recommendations`` answers with ``list[RecommendationResponse]``,
``GET /api/recommendations/by-key`` with ``RecommendationResponse``
and ``GET /api/recommendations/intermittent-impact`` with
``IntermittentImpactResponse``.

The moved rules: a recommendation built with ``on_hand_units`` 3
keeps it and its ``service_level_source`` equals a default
``ServiceLevelSource()``; it refuses ``on_hand_units`` 3.0 and
``True`` with a ``ValidationError``.
"""

import ast
import pathlib
from datetime import date
from typing import get_args, get_origin

import pytest
from fastapi.routing import APIRoute
from pydantic import ValidationError

import app.api.drift as drift_router
import app.api.recommendations as recommendations_router
import app.recommend.models as models

# The ten models the router moved to the new module.
THE_TEN = (
    "CurrentSettings",
    "RecommendationInputs",
    "OtherBasis",
    "OrderQuantity",
    "ServiceLevelSource",
    "EmpiricalReorderPoint",
    "RecommendationResponse",
    "IntermittentImpactRow",
    "IntermittentImpactSummary",
    "IntermittentImpactResponse",
)

# The two of them the router's routes name, imported back.
ROUTER_NAMES = ("IntermittentImpactResponse", "RecommendationResponse")

# The two of them the drift router imports.
DRIFT_NAMES = ("OrderQuantity", "ServiceLevelSource")

ROUTER_MODULE = "app.api.recommendations"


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


def _effective_module(node: ast.ImportFrom, package: str) -> str:
    """The module a from-import resolves to, relative imports included.

    ``package`` is the importing module's ``__package__``.
    """
    if node.level == 0:
        return node.module or ""
    parts = package.split(".")
    drop = node.level - 1
    base = parts[: len(parts) - drop] if drop else parts
    if node.module:
        base = base + node.module.split(".")
    return ".".join(base)


def _imports_from_router(source: str, package: str) -> bool:
    """True when the source imports anything from the recommendations
    router: the module itself (as named) or one of its names."""
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Import):
            for alias in node.names:
                if alias.name.split(".")[:3] == ROUTER_MODULE.split("."):
                    return True
        elif isinstance(node, ast.ImportFrom):
            target = _effective_module(node, package)
            if target == ROUTER_MODULE:
                return True
            if any(f"{target}.{alias.name}" == ROUTER_MODULE for alias in node.names):
                return True
    return False


def _recommendation(on_hand_units: object) -> models.RecommendationResponse:
    """One minimal ok recommendation with the given on_hand_units."""
    return models.RecommendationResponse(
        item_code="I-1839",
        site_code="S-1839",
        as_of=date(2026, 12, 1),
        status="ok",
        demand_class="continuous",
        method="service_level",
        notes=[],
        current=models.CurrentSettings(),
        on_hand_units=on_hand_units,
    )


def test_issue1839_freeform() -> None:
    # --- Where the models live: each of the ten has the new module
    # as its __module__, the new module defines exactly these at its
    # top level, and the router defines no class.
    for name in THE_TEN:
        assert getattr(models, name).__module__ == "app.recommend.models", name
    defined = sorted(
        name
        for name, value in vars(models).items()
        if isinstance(value, type) and value.__module__ == "app.recommend.models"
    )
    assert defined == sorted(THE_TEN)
    for name, value in vars(recommendations_router).items():
        assert not (
            isinstance(value, type) and value.__module__ == "app.api.recommendations"
        ), f"the router still defines {name}"

    # --- The routers' names: the router's two imported names are the
    # new module's classes, and so are the drift router's two; the
    # drift router imports nothing from the recommendations router.
    for name in ROUTER_NAMES:
        assert getattr(recommendations_router, name) is getattr(models, name), name
    for name in DRIFT_NAMES:
        assert getattr(drift_router, name) is getattr(models, name), name
    drift_source = pathlib.Path(drift_router.__file__).read_text(encoding="utf-8")
    assert not _imports_from_router(drift_source, package=drift_router.__package__)

    # --- The routes, read from the router's own routes.
    assert _is_list_of(
        _response_model(recommendations_router, "GET", "/api/recommendations"),
        models.RecommendationResponse,
    )
    assert (
        _response_model(recommendations_router, "GET", "/api/recommendations/by-key")
        is models.RecommendationResponse
    )
    assert (
        _response_model(
            recommendations_router, "GET", "/api/recommendations/intermittent-impact"
        )
        is models.IntermittentImpactResponse
    )

    # --- The moved rules.
    kept = _recommendation(3)
    assert kept.on_hand_units == 3
    assert kept.service_level_source == models.ServiceLevelSource()
    with pytest.raises(ValidationError):
        _recommendation(3.0)
    with pytest.raises(ValidationError):
        _recommendation(True)
