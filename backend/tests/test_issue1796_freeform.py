"""Issue #1796 proof: a hostile JSON body never answers a 500.

Signed in as the admin (the ``admin_headers`` fixture), the four
hostile bodies — ``{``, a 5,000-digit number, an array nested
100,000 deep and ``{"item_code": "\\ud800"}``, which holds the JSON
escape of a lone surrogate — are each sent as application/json:

* the refusal itself, called on a ``starlette.requests.Request``
  whose content type is application/json: a scope whose route has a
  ``body_field`` of None answers None without the request's
  ``receive`` being called, the same when the scope has no route; a
  scope whose route has a body field raises the single
  ``string_unicode`` error with loc ``["body", "item_code"]`` for
  the escape body, a single ``json_invalid`` error for ``{``, and
  answers None for the 5,000-digit number and the nested array;
* on the routes without a body — ``GET /api/inventory-items`` and
  ``DELETE /api/inventory-items/<an id no item has>`` — each hostile
  body answers the route's own: 200 with the list, and 404 with the
  same response body the route gives when the request has no body;
* on the route with a body, ``POST /api/inventory-items``: the
  escape in ``description`` answers the lone-surrogate 422 with the
  single ``string_unicode`` error at loc ``["body", "description"]``,
  ``{`` answers FastAPI's 422 with a single error of type
  ``json_invalid``, and the 5,000-digit number and the nested array
  answer FastAPI's 400; no item with the proof's item code is
  stored.

Signed in as the non-admin (role "user"): each admin-only route the
criteria name refuses the request, the reads the user may make still
answer, and a request with no token is refused as unauthenticated.
"""

import asyncio
import types

import pytest
from fastapi import HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.testclient import TestClient
from starlette.requests import Request

from app.api.validation import refuse_lone_surrogates
from app.main import app

# The JSON escape of U+D800 in the hostile body the criteria name.
ESCAPE_BODY = b'{"item_code": "\\ud800"}'
UNBRACED_BODY = b"{"
BIG_NUMBER_BODY = b"9" * 5000
NESTED_BODY = b"[" * 100_000 + b"]" * 100_000

ITEM_CODE = "I-1796"
MISSING_ID = "00000000-0000-0000-0000-000000000000"

# The refusal looks at a route through its body_field only; the
# marker is a scope with no route at all.
_NO_ROUTE = object()


def _gate_request(body: bytes, route=_NO_ROUTE):
    """A starlette Request carrying ``body`` as an application/json
    body.  ``route`` goes into the scope's ``route`` key — or the
    scope has no route at all when it is ``_NO_ROUTE`` — and the
    returned list is appended to whenever the request's ``receive``
    is called."""
    received = []

    async def receive():
        received.append(None)
        return {"type": "http.request", "body": body, "more_body": False}

    scope = {
        "type": "http",
        "method": "POST",
        "headers": [(b"content-type", b"application/json")],
    }
    if route is not _NO_ROUTE:
        scope["route"] = route
    return Request(scope, receive), received


def _json_request(client, method, path, body: bytes, headers):
    """One request carrying ``body`` verbatim as an application/json
    body: the probes control the wire bytes themselves."""
    return client.request(
        method,
        path,
        content=body,
        headers={**headers, "Content-Type": "application/json"},
    )


def test_issue1796_freeform(client, admin_headers, user_headers) -> None:
    # --- The refusal itself -----------------------------------------
    # A route with no body field: None, without the request's
    # receive being called.
    request, received = _gate_request(
        ESCAPE_BODY, route=types.SimpleNamespace(body_field=None)
    )
    assert asyncio.run(refuse_lone_surrogates(request)) is None
    assert not received

    # The same when the scope has no route.
    request, received = _gate_request(ESCAPE_BODY)
    assert asyncio.run(refuse_lone_surrogates(request)) is None
    assert not received

    body_field_route = types.SimpleNamespace(body_field=object())

    # The single string_unicode error for the escape body, with the
    # value's loc.
    request, _ = _gate_request(ESCAPE_BODY, route=body_field_route)
    with pytest.raises(RequestValidationError) as excinfo:
        asyncio.run(refuse_lone_surrogates(request))
    assert excinfo.value.errors() == [
        {
            "type": "string_unicode",
            "loc": ["body", "item_code"],
            "msg": "must not contain a lone surrogate",
        }
    ]

    # A single json_invalid error for the unbraced body.
    request, _ = _gate_request(UNBRACED_BODY, route=body_field_route)
    with pytest.raises(RequestValidationError) as excinfo:
        asyncio.run(refuse_lone_surrogates(request))
    errors = excinfo.value.errors()
    assert len(errors) == 1, errors
    assert errors[0]["type"] == "json_invalid", errors

    # The refusal decodes the body itself: the unbraced body's
    # decode failure is the malformed-JSON 422, never the 400 the
    # request's json reader answers the same error.
    request, _ = _gate_request(UNBRACED_BODY, route=body_field_route)
    with pytest.raises((RequestValidationError, HTTPException)) as excinfo:
        asyncio.run(refuse_lone_surrogates(request))
    assert isinstance(excinfo.value, RequestValidationError), excinfo.value

    # The refusal's own decode fails for the 5,000-digit number and
    # the nested array, so it leaves them to FastAPI and answers
    # None.
    for body in (BIG_NUMBER_BODY, NESTED_BODY):
        request, _ = _gate_request(body, route=body_field_route)
        assert asyncio.run(refuse_lone_surrogates(request)) is None

    # --- A route without a body --------------------------------------
    # The 404 the delete gives when the request has no body.
    delete_no_body = client.request(
        "DELETE", f"/api/inventory-items/{MISSING_ID}", headers=admin_headers
    )
    assert delete_no_body.status_code == 404, delete_no_body.text

    for name, body in (
        ("unbraced", UNBRACED_BODY),
        ("big-number", BIG_NUMBER_BODY),
        ("nested", NESTED_BODY),
        ("escape", ESCAPE_BODY),
    ):
        response = _json_request(
            client, "GET", "/api/inventory-items", body, admin_headers
        )
        assert response.status_code == 200, (name, response.text)
        assert isinstance(response.json(), list), (name, response.text)

        response = _json_request(
            client, "DELETE", f"/api/inventory-items/{MISSING_ID}", body, admin_headers
        )
        assert response.status_code == 404, (name, response.text)
        assert response.json() == delete_no_body.json(), (name, response.text)

    # --- The route with a body ---------------------------------------
    escape_description = (
        '{"item_code": "' + ITEM_CODE + '", "description": "\\ud800"}'
    ).encode("utf-8")
    response = _json_request(
        client, "POST", "/api/inventory-items", escape_description, admin_headers
    )
    assert response.status_code == 422, response.text
    assert response.json() == {
        "detail": [
            {
                "type": "string_unicode",
                "loc": ["body", "description"],
                "msg": "must not contain a lone surrogate",
            }
        ]
    }, response.text

    # FastAPI's own 422 for a body that is not valid JSON.
    response = _json_request(
        client, "POST", "/api/inventory-items", UNBRACED_BODY, admin_headers
    )
    assert response.status_code == 422, response.text
    detail = response.json()["detail"]
    assert isinstance(detail, list) and len(detail) == 1, response.text
    assert detail[0]["type"] == "json_invalid", detail

    # And FastAPI's 400 when the body is valid JSON its own decode
    # cannot answer.
    for name, body in (("big-number", BIG_NUMBER_BODY), ("nested", NESTED_BODY)):
        response = _json_request(
            client, "POST", "/api/inventory-items", body, admin_headers
        )
        assert response.status_code == 400, (name, response.text)
        assert response.json() == {"detail": "There was an error parsing the body"}, (
            name,
            response.text,
        )

    # No item with the proof's item code is stored.
    items = client.get("/api/inventory-items", headers=admin_headers).json()
    assert all(item["item_code"] != ITEM_CODE for item in items), items

    # --- The non-admin: the admin-only routes refuse, the reads
    #     answer, and no token is still refused as unauthenticated. ----
    assert (
        client.post(
            "/api/inventory-items",
            json={"item_code": ITEM_CODE},
            headers=user_headers,
        ).status_code
        == 403
    )
    assert (
        client.request(
            "DELETE", f"/api/inventory-items/{MISSING_ID}", headers=user_headers
        ).status_code
        == 403
    )
    assert client.get("/api/inventory-items", headers=user_headers).status_code == 200

    with TestClient(app) as unauth:
        assert unauth.get("/api/inventory-items").status_code == 401
        assert (
            unauth.post(
                "/api/inventory-items", json={"item_code": ITEM_CODE}
            ).status_code
            == 401
        )
