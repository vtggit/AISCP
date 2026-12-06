"""Issue #1837 proof: the parameter writeback router's models live
in their own module, and the routes use them.

``app.writeback.models`` holds the ten models the router used to
define — the preview row and the preview response, the audit row,
the confirm item and the confirm body with its 1 to 200 item-site
pairs and no duplicate pair, the confirm values, the confirm result
and the confirm response, and the record's one kind and the record
— each with its docstring, fields and validators, the confirm
body's cap and the ``_NUL`` the NUL checks use.  The router imports
back the five models its routes name.  Proved: each of the ten has
``app.writeback.models`` as its ``__module__`` and is defined at the
module's top level, and the router's only top-level class is
``_HistoryFilters``; the router's five imported names are the
module's classes; the preview, confirm and record routes answer with
the module's response models and the history route with a list of
the audit row, read from the router's own routes, and the confirm
route's body field is the module's body; the confirm body still
takes 1 pair and 200 pairs, and still refuses an empty list, 201
pairs, a duplicate pair, a NUL byte in a code and a code over 64
characters with a ValidationError.  No database.
"""

from typing import get_args, get_origin

import pytest
from fastapi.routing import APIRoute
from pydantic import ValidationError

import app.api.parameter_writeback as parameter_writeback
from app.writeback import models

ALL_MODELS = (
    "ParameterWriteback",
    "ParameterWritebackConfirmBody",
    "ParameterWritebackConfirmItem",
    "ParameterWritebackConfirmResponse",
    "ParameterWritebackConfirmResult",
    "ParameterWritebackConfirmValues",
    "ParameterWritebackPreviewResponse",
    "ParameterWritebackPushRecord",
    "ParameterWritebackPushRecordKind",
    "ParameterWritebackRow",
)

# The models the router's routes name and import back.
ROUTE_MODELS = (
    "ParameterWriteback",
    "ParameterWritebackConfirmBody",
    "ParameterWritebackConfirmResponse",
    "ParameterWritebackPreviewResponse",
    "ParameterWritebackPushRecord",
)


def _route(method: str, path: str) -> APIRoute:
    """The router's one route with that method and path."""
    matches = [
        route
        for route in parameter_writeback.router.routes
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


def _pairs(count: int) -> list[dict]:
    """``count`` distinct item-site pairs."""
    return [
        {"item_code": f"I-{index}", "site_code": f"S-{index}"} for index in range(count)
    ]


def test_issue1837_freeform() -> None:
    # Where the models live: each of the ten has the module as its
    # __module__ and is defined at the module's top level.
    for name in ALL_MODELS:
        model = getattr(models, name, None)
        assert isinstance(model, type), name
        assert model.__module__ == "app.writeback.models", name
        assert name in vars(models), name

    # The router's only top-level class is _HistoryFilters.
    defined = [
        value.__name__
        for value in vars(parameter_writeback).values()
        if isinstance(value, type) and value.__module__ == "app.api.parameter_writeback"
    ]
    assert defined == ["_HistoryFilters"], defined

    # The router's imported names are the module's classes.
    for name in ROUTE_MODELS:
        assert getattr(parameter_writeback, name) is getattr(models, name), name

    # The routes answer with the module's classes.
    assert (
        _response_model("GET", "/api/parameter-writeback/preview")
        is models.ParameterWritebackPreviewResponse
    )
    assert (
        _response_model("POST", "/api/parameter-writeback/confirm")
        is models.ParameterWritebackConfirmResponse
    )
    assert (
        _response_model("GET", "/api/parameter-writeback/record")
        is models.ParameterWritebackPushRecord
    )
    assert _is_list_of(
        _response_model("GET", "/api/parameter-writeback/history"),
        models.ParameterWriteback,
    )

    # The confirm route reads the module's body.
    assert (
        _body_annotation("POST", "/api/parameter-writeback/confirm")
        is models.ParameterWritebackConfirmBody
    )

    # The confirm body still takes 1 pair and 200 pairs.
    one = models.ParameterWritebackConfirmBody(
        items=[{"item_code": "I-1", "site_code": "S-1"}]
    )
    assert [(item.item_code, item.site_code) for item in one.items] == [("I-1", "S-1")]
    many = models.ParameterWritebackConfirmBody(items=_pairs(200))
    assert len(many.items) == 200

    # ... and still refuses what it refused.
    with pytest.raises(ValidationError):
        models.ParameterWritebackConfirmBody(items=[])
    with pytest.raises(ValidationError):
        models.ParameterWritebackConfirmBody(items=_pairs(201))
    with pytest.raises(ValidationError):
        models.ParameterWritebackConfirmBody(
            items=[
                {"item_code": "I-1", "site_code": "S-1"},
                {"item_code": "I-1", "site_code": "S-1"},
            ]
        )
    with pytest.raises(ValidationError):
        models.ParameterWritebackConfirmBody(
            items=[{"item_code": "I\x001", "site_code": "S-1"}]
        )
    with pytest.raises(ValidationError):
        models.ParameterWritebackConfirmBody(
            items=[{"item_code": "I-1", "site_code": "S\x001"}]
        )
    with pytest.raises(ValidationError):
        models.ParameterWritebackConfirmBody(
            items=[{"item_code": "I" * 65, "site_code": "S-1"}]
        )
