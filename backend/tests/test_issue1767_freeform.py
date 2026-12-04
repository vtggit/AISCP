r"""Issue #1767 proof: the 422 renderer answers hostile bodies.

Everything runs against the test database through the app's test
client.  The main pass signs in with the ``admin_headers`` fixture
(the development stub ``dev-secret-token:admin``, sub ``dev-admin-1``,
roles admin+user); the identity pass signs in as a NON-ADMIN (role
``user``, ``dev-secret-token:user``).

Proved here:

  * the renderer's ``echoable`` — what a JSON response cannot carry,
    made into text: NaN maps to "NaN", an infinity to "Infinity", a
    minus infinity to "-Infinity"; a string with a lone surrogate maps
    to the same string with a backslash escape in its place; it walks
    a nested dict, list and tuple, and a tuple comes back as a list,
    or as text when it is a dict key;
    ints, finite floats, None, True and other non-ASCII text come back
    unchanged;
  * the six routes — POST /api/drift/decisions, PUT /api/settings/x,
    POST /api/forecast/overrides, PUT /api/erp-mappings, POST
    /api/scenarios and PUT /api/exceptions/ack — sent four raw bodies
    each, a NaN value, a -Infinity value, a lone-surrogate value and
    a lone-surrogate key, each answering 422 with a non-empty
    ``detail`` list; the body parses as strict JSON, with no NaN or
    Infinity token and no lone surrogate, raw or as a JSON escape; for
    the NaN and -Infinity bodies one of the errors echoes the body
    with the value as text ("NaN" or "-Infinity");
  * the 422 fallback constructs its body and log line without
    serializing the original request payload: while the four raw
    bodies answer, no log line carries a lone surrogate code point —
    the one payload content neither a static nor a sanitized string
    can hold; and PUT /api/supplier-order-minimums with a NaN body
    still answers its own guard's single error (msg "must be a finite
    number", input "<unstoreable value>"), the payload echoed
    nowhere;
  * POST /api/drift/decisions with ``{}`` still answers the ordinary
    missing-field error for ``item_code`` — type "missing", loc
    ["body", "item_code"], msg "Field required", input ``{}`` —
    exactly FastAPI's default 422 for an error a JSON response can
    carry;
  * identity: signed in as the NON-ADMIN, the admin-only routes the
    proof names refuse the request with a valid body — 403 on POST
    /api/drift/decisions, POST /api/forecast/overrides, PUT
    /api/erp-mappings and PUT /api/exceptions/ack, 404 on PUT
    /api/settings/x (the key is not a registered setting, so nothing
    can be stored there) — while the reads that user may make, the
    GET lists of the same areas plus GET /api/standing-grants, still
    answer 200; and a request with no token is still refused as
    unauthenticated with 401.
"""

import json
import logging

from fastapi.testclient import TestClient

from app.api.validation import echoable
from app.main import app

# The four raw bodies every route below is sent: a NaN value, a
# -Infinity value, a lone-surrogate value (the JSON string "\ud800")
# and a lone-surrogate key; the third entry is the text the value is
# echoed as, or None while the body holds no bare value to echo.
_RAW_BODIES = (
    (b"NaN", "NaN"),
    (b"-Infinity", "-Infinity"),
    (b'"\\ud800"', None),
    (b'{"\\ud800": 1}', None),
)

# The six routes the raw bodies are sent to.
_SIX_ROUTES = (
    ("POST", "/api/drift/decisions"),
    ("PUT", "/api/settings/x"),
    ("POST", "/api/forecast/overrides"),
    ("PUT", "/api/erp-mappings"),
    ("POST", "/api/scenarios"),
    ("PUT", "/api/exceptions/ack"),
)

# The admin-only writes the identity pass refuses, each with a body
# that passes the body model's validation so the 403 (not a 422) is
# the answer.
_ADMIN_ONLY_WRITES = (
    (
        "POST",
        "/api/drift/decisions",
        {"item_code": "I-1", "site_code": "S-1", "decision": "accepted"},
    ),
    (
        "POST",
        "/api/forecast/overrides",
        {
            "item_code": "I-1",
            "site_code": "S-1",
            "period_start": "2026-01-01",
            "quantity": 5,
            "reason": "proof",
        },
    ),
    (
        "PUT",
        "/api/erp-mappings",
        {
            "kind": "item",
            "target_system": "odoo",
            "source_code": "I-1",
            "target_code": "O-1",
        },
    ),
    ("PUT", "/api/exceptions/ack", {"key": "proof-key"}),
)


def _strict_json(body: bytes):
    """Parse a response body as strict JSON, or fail the proof.

    A NaN or Infinity token is refused (``parse_constant``), the
    bytes must decode as UTF-8 (a lone surrogate, raw, cannot), and
    every string in the parsed tree must itself encode as UTF-8 (a
    lone surrogate as a JSON escape cannot).
    """

    def _forbid(token):
        raise AssertionError(f"response body holds a {token} token")

    parsed = json.loads(body, parse_constant=_forbid)

    def _walk(node):
        if isinstance(node, str):
            try:
                node.encode("utf-8")
            except UnicodeEncodeError as exc:
                raise AssertionError("response body holds a lone surrogate") from exc
        elif isinstance(node, dict):
            for key, item in node.items():
                _walk(key)
                _walk(item)
        elif isinstance(node, list):
            for item in node:
                _walk(item)

    _walk(parsed)
    return parsed


def test_issue1767_freeform(client, admin_headers, user_headers, caplog):
    # The renderer: what a JSON response cannot carry, made into text.
    assert echoable(float("nan")) == "NaN"
    assert echoable(float("inf")) == "Infinity"
    assert echoable(float("-inf")) == "-Infinity"
    assert echoable("\ud800") == "\\ud800"
    assert echoable("a\ud800b") == "a\\ud800b"
    assert echoable({"outer": [1, (2, float("nan"))]}) == {"outer": [1, [2, "NaN"]]}
    # A tuple dict key comes back as text, a list cannot be a key;
    # the text holds no lone surrogate, so it is storable text.
    assert echoable({(1, 2): float("nan")}) == {"[1, 2]": "NaN"}
    for key in echoable({("\ud800",): 1}):
        key.encode("utf-8")
    assert echoable(7) == 7
    assert echoable(2.5) == 2.5
    assert echoable(None) is None
    assert echoable(True) is True
    assert echoable("héllo wörld 世界") == "héllo wörld 世界"

    # The six routes, four raw bodies each, signed in as admin.
    with caplog.at_level(logging.INFO):
        for method, path in _SIX_ROUTES:
            for raw, echoed in _RAW_BODIES:
                response = client.request(
                    method,
                    path,
                    content=raw,
                    headers={**admin_headers, "Content-Type": "application/json"},
                )
                assert response.status_code == 422, (method, path, response.text)
                detail = _strict_json(response.content)["detail"]
                assert isinstance(detail, list) and detail
                if echoed is not None:
                    assert any(error.get("input") == echoed for error in detail)

        # An error a JSON response can carry answers exactly
        # FastAPI's default 422.
        response = client.post("/api/drift/decisions", json={}, headers=admin_headers)
        assert response.status_code == 422
        detail = _strict_json(response.content)["detail"]
        missing = next(
            error for error in detail if error.get("loc") == ["body", "item_code"]
        )
        assert missing["type"] == "missing"
        assert missing["msg"] == "Field required"
        assert missing["input"] == {}

        # The route's own unstoreable-body guard keeps its static
        # answer: the payload is echoed nowhere.
        response = client.put(
            "/api/supplier-order-minimums",
            content=b"NaN",
            headers={**admin_headers, "Content-Type": "application/json"},
        )
        assert response.status_code == 422
        detail = _strict_json(response.content)["detail"]
        assert len(detail) == 1
        assert detail[0]["msg"] == "must be a finite number"
        assert detail[0]["input"] == "<unstoreable value>"

    # The 422 fallback built its body and log line without
    # serializing the original request payload: no log line carries a
    # lone surrogate code point — the one payload content neither a
    # static nor a sanitized string can hold.
    for record in caplog.records:
        message = record.getMessage()
        assert all(not 0xD800 <= ord(char) <= 0xDFFF for char in message)

    # The identity pass, signed in as the NON-ADMIN (role user): the
    # admin-only writes refuse with a valid body.
    for method, path, body in _ADMIN_ONLY_WRITES:
        response = client.request(method, path, json=body, headers=user_headers)
        assert response.status_code == 403, (path, response.text)
    # The setting's key is not registered, so nothing can be stored
    # there either: 404, not a write.
    response = client.put("/api/settings/x", json={"value": 1}, headers=user_headers)
    assert response.status_code == 404, response.text

    # The reads that user may make still answer.
    for path in (
        "/api/settings",
        "/api/drift/decisions",
        "/api/forecast/overrides",
        "/api/erp-mappings",
        "/api/scenarios",
        "/api/exceptions",
        "/api/standing-grants",
    ):
        response = client.get(path, headers=user_headers)
        assert response.status_code == 200, (path, response.text)

    # A request with no token is still refused as unauthenticated.
    open_client = TestClient(app)
    assert open_client.get("/api/standing-grants").status_code == 401
    response = open_client.post("/api/drift/decisions", json=_ADMIN_ONLY_WRITES[0][2])
    assert response.status_code == 401
