"""Issue #1789 proof: the supply plan's models live in their own
module, and the router uses them.

``app.supply.plan_models`` holds the models the supply-plan router
used to define — the plan's terms, lines, supplier groups, response
and one-page summary, the top-up lines, suppliers and response, the
transfer suggestions and their response, the order-plan release body
and its top-up entries, and the transfer-release body, plan, lines,
groups, unreleasable entries and audit rows — the 19 of them, each
with its docstrings, fields, validators and comments, and the ``_NUL``
the request models' validators use.  The router imports back the
eight models its routes name.  Proved: each of the 19 models has
``app.supply.plan_models`` as its ``__module__``; each of the eight
models the router names is the module's own class; the
``response_model`` of each of the plan, top-ups, transfers, summary
and transfers-release routes is the module's class; and the request
models still check their bodies — a NUL byte in a supplier code, in a
top-up's item code or in a transfer's site, and the same transfer
twice, each raise a ValidationError, and a valid transfer release
body still parses, with ``confirm`` false.  No database.
"""

import pytest
from fastapi.routing import APIRoute
from pydantic import ValidationError

import app.api.supply_plan as supply_plan
from app.supply import plan_models

ALL_MODELS = (
    "SupplyPlanTerms",
    "SupplyPlanLine",
    "SupplyPlanSupplierGroup",
    "SupplyPlanResponse",
    "SupplyPlanTopUp",
    "SupplyPlanTopUpSupplier",
    "SupplyPlanTopUpsResponse",
    "TransferSuggestion",
    "TransferSuggestionsResponse",
    "SupplyPlanSummaryResponse",
    "OrderPlanTopUpEntry",
    "OrderPlanReleaseIn",
    "TransferReleaseEntry",
    "TransferReleaseIn",
    "TransferReleaseLine",
    "TransferReleaseGroup",
    "TransferReleaseUnreleasable",
    "TransferReleasePlan",
    "TransferReleaseRow",
)

ROUTER_MODELS = (
    "OrderPlanReleaseIn",
    "SupplyPlanResponse",
    "SupplyPlanSummaryResponse",
    "SupplyPlanTopUpsResponse",
    "TransferReleaseIn",
    "TransferReleasePlan",
    "TransferReleaseRow",
    "TransferSuggestionsResponse",
)


def _response_model(method: str, path: str):
    """The response_model of the router's one route with that method
    and path."""
    matches = [
        route.response_model
        for route in supply_plan.router.routes
        if isinstance(route, APIRoute)
        and route.path == path
        and method in route.methods
    ]
    assert len(matches) == 1, (method, path, matches)
    return matches[0]


def test_issue1789_freeform() -> None:
    # Where the models live: each of the 19 has the module as its
    # __module__.
    for name in ALL_MODELS:
        assert getattr(plan_models, name).__module__ == "app.supply.plan_models", name

    # The router uses them: the eight models its routes name are the
    # module's own classes.
    for name in ROUTER_MODELS:
        assert getattr(supply_plan, name) is getattr(plan_models, name), name

    # The routes answer with them.
    assert _response_model("GET", "/api/supply-plan") is plan_models.SupplyPlanResponse
    assert (
        _response_model("GET", "/api/supply-plan/top-ups")
        is plan_models.SupplyPlanTopUpsResponse
    )
    assert (
        _response_model("GET", "/api/supply-plan/transfers")
        is plan_models.TransferSuggestionsResponse
    )
    assert (
        _response_model("GET", "/api/supply-plan/summary")
        is plan_models.SupplyPlanSummaryResponse
    )
    assert (
        _response_model("POST", "/api/supply-plan/transfers/release")
        is plan_models.TransferReleasePlan
    )

    # The request models still check their bodies.
    with pytest.raises(ValidationError):
        supply_plan.OrderPlanReleaseIn(supplier_codes=["V\x001"])
    with pytest.raises(ValidationError):
        supply_plan.OrderPlanReleaseIn(
            supplier_codes=["V-1"],
            top_ups=[
                {"supplier_code": "V-1", "item_code": "I\x001", "site_code": "159"}
            ],
        )
    with pytest.raises(ValidationError):
        supply_plan.TransferReleaseIn(
            transfers=[{"item_code": "I-1", "from_site": "1\x0059", "to_site": "154"}]
        )
    with pytest.raises(ValidationError):
        supply_plan.TransferReleaseIn(
            transfers=[
                {"item_code": "I-1", "from_site": "159", "to_site": "154"},
                {"item_code": "I-1", "from_site": "159", "to_site": "154"},
            ]
        )
    # A valid transfer release body still parses, with confirm false.
    body = supply_plan.TransferReleaseIn(
        transfers=[{"item_code": "I-1", "from_site": "159", "to_site": "154"}]
    )
    assert body.confirm is False
