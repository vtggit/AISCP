"""Issue #1840 proof: the S&OP review router's models live in
their own module, and the routes use them.

``app.sop.models`` holds the fourteen models the router used to
define — the review's horizon month, its forecast accuracy, the
drift against the newest stored sign-off — its month and its row —
the stored sign-off row and sign-off, the sign-off proposal's month,
the proposals of every signed month and the sign-off body, the
review's sign-off proposal and the review response, and the
scenarios' baseline, scenario and response — each with its
docstring, fields and validators, beside ``_MONTH`` and ``_NUL``.
Proved: each of the fourteen has ``app.sop.models`` as its
``__module__`` and is defined at the module's top level — its only
top-level classes — and ``_MONTH`` and ``_NUL`` are assigned there,
while the router defines no class, assigns neither ``_MONTH`` nor
``_NUL`` of its own, and its imported names are the module's
objects; the review, scenarios and sign-off routes answer with the
module's response models — the list with a list of the row and the
proposals with the proposals response — read from the router's own
routes, and the sign-off route's body field is the module's body;
the sign-off body still takes a month alone, with no note and a
horizon of 3, and a 500-character note with a horizon of 12, and
still refuses the months "2027-1" and "January", a 501-character
note, a note with a NUL byte, horizons of 0 and 13 and an extra
field with a ValidationError; and the sign-off list's month check
refuses "2027-1" with a 422 "month must match YYYY-MM" before it
reads anything.  No database.
"""

from typing import get_args, get_origin

import pytest
from fastapi import HTTPException
from fastapi.routing import APIRoute
from pydantic import ValidationError

import app.api.sop as sop
from app.sop import models

ALL_MODELS = (
    "SopReviewMonth",
    "SopReviewForecast",
    "SopReviewSinceSignoffMonth",
    "SopReviewSinceSignoff",
    "SopSignoffRow",
    "SopSignoff",
    "SopSignoffProposalMonth",
    "SopSignoffsProposals",
    "SopSignoffIn",
    "SopReviewSignoffProposal",
    "SopReviewResponse",
    "SopScenariosBaseline",
    "SopScenariosScenario",
    "SopScenariosResponse",
)

# The six models the router's routes name and import back.
ROUTE_MODELS = (
    "SopReviewResponse",
    "SopScenariosResponse",
    "SopSignoff",
    "SopSignoffIn",
    "SopSignoffRow",
    "SopSignoffsProposals",
)

# A well-shaped review month for the sign-off body's cases.
MONTH = "2027-01"


def _route(method: str, path: str) -> APIRoute:
    """The router's one route with that method and path."""
    matches = [
        route
        for route in sop.router.routes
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


def _body_annotation(method: str, path: str):
    """The field_info.annotation of the router's one body field on
    that route."""
    params = _route(method, path).dependant.body_params
    assert len(params) == 1, (method, path, params)
    return params[0].field_info.annotation


def _is_list_of(response_model, cls) -> bool:
    """True when the response model is the generic list of ``cls``."""
    return get_origin(response_model) is list and get_args(response_model) == (cls,)


class _NoReadRepo:
    """The sign-offs repository that counts every read it is asked for."""

    def __init__(self) -> None:
        self.reads = 0

    def list_newest(self, **kwargs) -> list:
        self.reads += 1
        return []


def test_issue1840_freeform(monkeypatch) -> None:
    # Where the models live: each of the fourteen has the module as
    # its __module__ and is defined at the module's top level — its
    # only top-level classes — beside _MONTH and _NUL.
    for name in ALL_MODELS:
        model = getattr(models, name, None)
        assert isinstance(model, type), name
        assert model.__module__ == "app.sop.models", name
        assert name in vars(models), name
    defined = [
        value.__name__
        for value in vars(models).values()
        if isinstance(value, type) and value.__module__ == "app.sop.models"
    ]
    assert sorted(defined) == sorted(ALL_MODELS), defined
    assert "_MONTH" in vars(models)
    assert "_NUL" in vars(models)

    # The router defines no class and assigns neither _MONTH nor
    # _NUL of its own: its _MONTH is the module's object, and it
    # carries no _NUL at all.
    defined = [
        value.__name__
        for value in vars(sop).values()
        if isinstance(value, type) and value.__module__ == "app.api.sop"
    ]
    assert defined == [], defined
    assert "_NUL" not in vars(sop)
    assert sop._MONTH is models._MONTH

    # The router's imported names are the module's classes.
    for name in ROUTE_MODELS:
        assert getattr(sop, name) is getattr(models, name), name

    # The routes answer with the module's classes.
    assert _response_model("GET", "/api/sop/review") is models.SopReviewResponse
    assert _response_model("GET", "/api/sop/scenarios") is models.SopScenariosResponse
    assert _response_model("POST", "/api/sop/signoffs") is models.SopSignoff
    assert _is_list_of(
        _response_model("GET", "/api/sop/signoffs"),
        models.SopSignoffRow,
    )
    assert (
        _response_model("GET", "/api/sop/signoffs/proposals")
        is models.SopSignoffsProposals
    )
    assert _response_model("GET", "/api/sop/signoffs/{signoff_id}") is models.SopSignoff

    # The sign-off route reads the module's body.
    assert _body_annotation("POST", "/api/sop/signoffs") is models.SopSignoffIn

    # The sign-off body still takes a month alone, with no note and a
    # horizon of 3, and a 500-character note with a horizon of 12.
    bare = models.SopSignoffIn(month=MONTH)
    assert (bare.month, bare.note, bare.months) == (MONTH, None, 3)
    full = models.SopSignoffIn(month=MONTH, note="a" * 500, months=12)
    assert (full.note, full.months) == ("a" * 500, 12)

    # ... and still refuses what it refused.
    for body in (
        {"month": "2027-1"},
        {"month": "January"},
        {"month": MONTH, "note": "a" * 501},
        {"month": MONTH, "note": "a\x00b"},
        {"month": MONTH, "months": 0},
        {"month": MONTH, "months": 13},
        {"month": MONTH, "actor": "admin"},
    ):
        with pytest.raises(ValidationError):
            models.SopSignoffIn(**body)

    # The list's month check: "2027-1" is a 422 before any read.
    repo = _NoReadRepo()
    monkeypatch.setattr(sop, "_signoffs_repo", repo)
    with pytest.raises(HTTPException) as raised:
        sop.list_signoffs(month="2027-1", limit=50, current_user=None)
    assert raised.value.status_code == 422
    assert raised.value.detail == "month must match YYYY-MM"
    assert repo.reads == 0

    # A well-shaped month passes the check and reaches the read.
    assert sop.list_signoffs(month=MONTH, limit=50, current_user=None) == []
    assert repo.reads == 1
