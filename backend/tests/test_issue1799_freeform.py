"""Issue #1799 proof: the DDMRP router's models live in their own
module, and the routes use them.

``app.ddmrp.models`` holds the models the DDMRP router used to
define — the stored buffer designation and its body, the DELETE
query pair, the zone row and response, the plan row and response
that keep the adjustment fields, the performance row and response,
the candidate row and response, the stored adjustment factor and
its body, the adjustment proposal and the proposals response, and
the record — the 16 of them, each with its docstrings, fields,
validators and comments, and the ``_NUL`` and the factor's decimal
schema only the models use.  The router imports back the twelve
models it still uses, and the query pair as ``_BufferKey``.
Proved: each of the 16 models has ``app.ddmrp.models`` as its
``__module__``; the response model of each of the buffers, zones,
plan, performance, candidates, adjustments, proposals and record
routes is the module's class (a list of it for the two GET list
routes), and the PUT buffers body and the POST adjustments body
are the module's body models; the request models still refuse what
they refused — a NUL byte in the buffer body's note or in the query
pair's site code, an adjustment naming an item but no site, ending
before it starts, with the factor as a string or as 0, or with a
NUL byte in the note — each raises a ValidationError, the router's
query pair raises RequestValidationError for a NUL byte in an item
code and returns a valid pair unchanged, a valid all-buffer
adjustment body still parses, and the factor's schema keeps format
decimal, precision 12 and scale 6.  No database.
"""

from datetime import date
from typing import get_args, get_origin

import pytest
from fastapi.exceptions import RequestValidationError
from fastapi.routing import APIRoute
from pydantic import ValidationError

import app.api.ddmrp as ddmrp
from app.ddmrp import models

ALL_MODELS = (
    "BufferKey",
    "DdmrpAdjustment",
    "DdmrpAdjustmentBody",
    "DdmrpAdjustmentProposal",
    "DdmrpAdjustmentProposalsResponse",
    "DdmrpAdjustmentRecord",
    "DdmrpBuffer",
    "DdmrpBufferBody",
    "DdmrpCandidateResponse",
    "DdmrpCandidateRow",
    "DdmrpPerformanceResponse",
    "DdmrpPerformanceRow",
    "DdmrpPlanResponseWithAdjustment",
    "DdmrpPlanRowWithAdjustment",
    "DdmrpZoneResponse",
    "DdmrpZoneRow",
)


def _route(method: str, path: str) -> APIRoute:
    """The router's one route with that method and path."""
    matches = [
        route
        for route in ddmrp.router.routes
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


def test_issue1799_freeform() -> None:
    # Where the models live: each of the 16 has the module as its
    # __module__.
    for name in ALL_MODELS:
        assert getattr(models, name).__module__ == "app.ddmrp.models", name

    # The routes answer with the module's classes.
    assert _is_list_of(_response_model("GET", "/api/ddmrp/buffers"), models.DdmrpBuffer)
    assert _response_model("PUT", "/api/ddmrp/buffers") is models.DdmrpBuffer
    assert _response_model("GET", "/api/ddmrp/zones") is models.DdmrpZoneResponse
    assert (
        _response_model("GET", "/api/ddmrp/plan")
        is models.DdmrpPlanResponseWithAdjustment
    )
    assert (
        _response_model("GET", "/api/ddmrp/performance")
        is models.DdmrpPerformanceResponse
    )
    assert (
        _response_model("GET", "/api/ddmrp/candidates") is models.DdmrpCandidateResponse
    )
    assert _is_list_of(
        _response_model("GET", "/api/ddmrp/adjustments"), models.DdmrpAdjustment
    )
    assert _response_model("POST", "/api/ddmrp/adjustments") is models.DdmrpAdjustment
    assert (
        _response_model("GET", "/api/ddmrp/adjustments/proposals")
        is models.DdmrpAdjustmentProposalsResponse
    )
    assert (
        _response_model("GET", "/api/ddmrp/adjustments/record")
        is models.DdmrpAdjustmentRecord
    )

    # The bodies are the module's body models.
    assert _body_model("PUT", "/api/ddmrp/buffers") is models.DdmrpBufferBody
    assert _body_model("POST", "/api/ddmrp/adjustments") is models.DdmrpAdjustmentBody

    # The request models still refuse what they refused.
    with pytest.raises(ValidationError):
        models.DdmrpBufferBody(item_code="I-1", site_code="S-1", note="a\x00b")
    with pytest.raises(ValidationError):
        models.BufferKey(item_code="I-1", site_code="S\x001")
    with pytest.raises(ValidationError):
        models.DdmrpAdjustmentBody(
            item_code="I-1",
            start_on=date(2027, 1, 1),
            end_on=date(2027, 1, 31),
            factor=1.5,
        )
    with pytest.raises(ValidationError):
        models.DdmrpAdjustmentBody(
            start_on=date(2027, 1, 31), end_on=date(2027, 1, 1), factor=1.5
        )
    with pytest.raises(ValidationError):
        models.DdmrpAdjustmentBody(
            start_on=date(2027, 1, 1), end_on=date(2027, 1, 31), factor="1.5"
        )
    with pytest.raises(ValidationError):
        models.DdmrpAdjustmentBody(
            start_on=date(2027, 1, 1), end_on=date(2027, 1, 31), factor=0
        )
    with pytest.raises(ValidationError):
        models.DdmrpAdjustmentBody(
            start_on=date(2027, 1, 1),
            end_on=date(2027, 1, 31),
            factor=1.5,
            note="a\x00b",
        )

    # The router's query pair still refuses a NUL byte and returns a
    # valid pair unchanged.
    with pytest.raises(RequestValidationError):
        ddmrp.buffer_key(item_code="I\x001", site_code="S-1")
    assert ddmrp.buffer_key(item_code="I-1", site_code="S-1") == ("I-1", "S-1")

    # A valid adjustment body for every buffer still parses.
    body = models.DdmrpAdjustmentBody(
        start_on=date(2027, 1, 1), end_on=date(2027, 1, 31), factor=1.5
    )
    assert body.item_code is None
    assert body.site_code is None

    # The factor's schema keeps its decimal shape.
    for model in (models.DdmrpAdjustment, models.DdmrpAdjustmentBody):
        factor = model.model_json_schema()["properties"]["factor"]
        assert factor["format"] == "decimal"
        assert factor["precision"] == 12
        assert factor["scale"] == 6
