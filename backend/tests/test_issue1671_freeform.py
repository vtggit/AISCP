"""Issue #1671 proof: the request ID is bounded and captured per record.

AC-4 — the ID the client sends: ``GET /api/health`` answers 200 and
carries an ``X-Request-ID`` header that is a lowercase UUID (8-4-4-4-12
hex) when no header is sent; an incoming value that matches
``[A-Za-z0-9._-]{1,64}`` (``abc-123``) is echoed back exactly, while an
overlong (65 chars) or malformed (``a b``, ``a/b``) value is rejected
and a fresh UUID goes out instead.  A request that arrives as
``X-Request-ID: trace-1`` logs exactly one record from
``app.observability.middleware`` — the summary line starting with
``request completed method=GET path=/api/health status=200
duration_ms=`` — and that record's ``request_id``, read after the
response (the middleware has already cleared the context), is
``trace-1``.  ``GET /api/erp-sources`` with ``X-Request-ID: trace-2``
and ``Authorization: Basic abc`` answers 401 and the first record from
``app.auth.dependencies`` is the warning
``auth: malformed Authorization header request_id=trace-2`` with
``request_id`` ``trace-2``; a warning logged outside any request
carries ``request_id`` ``"-"``.

Identity — the gate answers 401 on login, so the pass also runs as a
NON-ADMIN (role ``user``): a second pass in the same test after a full
reload (a fresh TestClient) boots the page the production way — the
development token the page would hold from its ``#access_token=...``
fragment sent as its Bearer token, ``GET /api/auth/config`` (public),
then ``GET /api/auth/me`` — and asserts the admin-only control is
absent (the ``erp.reporting_currency`` system setting is refused 403
to the non-admin) while the page still renders (``GET
/api/erp-sources`` answers 200, unchanged, before and after).
"""

import logging
import re

from fastapi.testclient import TestClient

from app.main import app

HEALTH_URL = "/api/health"
SOURCES_URL = "/api/erp-sources"
SETTINGS_URL = "/api/settings"
SYSTEM_SETTING = "erp.reporting_currency"
ADMIN_ONLY_DETAIL = "Role 'admin' is required to perform this action."
UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
INVALID_IDS = ("a" * 65, "a b", "a/b")


def test_issue1671_freeform(client, caplog, user_token):
    caplog.set_level(logging.INFO)

    # -- No incoming header: a generated lowercase UUID goes out. ----
    response = client.get(HEALTH_URL)
    assert response.status_code == 200
    generated = response.headers["x-request-id"]
    assert UUID_RE.match(generated)

    # -- A safe incoming ID is kept verbatim. --------------------------
    response = client.get(HEALTH_URL, headers={"X-Request-ID": "abc-123"})
    assert response.status_code == 200
    assert response.headers["x-request-id"] == "abc-123"

    # -- Overlong or malformed IDs are rejected: a fresh UUID goes
    #    out for each, and the three are distinct from one another. --
    fresh = []
    for bad in INVALID_IDS:
        response = client.get(HEALTH_URL, headers={"X-Request-ID": bad})
        assert response.status_code == 200
        fresh_id = response.headers["x-request-id"]
        assert UUID_RE.match(fresh_id)
        fresh.append(fresh_id)
    assert len(set(fresh)) == len(fresh)

    # -- The summary line: exactly one record from the middleware, and
    #    the record keeps the ID it was made with — read after the
    #    response, once the middleware has cleared the context. ------
    caplog.clear()
    response = client.get(HEALTH_URL, headers={"X-Request-ID": "trace-1"})
    assert response.status_code == 200
    middleware_records = [
        record
        for record in caplog.records
        if record.name == "app.observability.middleware"
    ]
    assert len(middleware_records) == 1
    summary = middleware_records[0]
    assert summary.getMessage().startswith(
        "request completed method=GET path=/api/health status=200 duration_ms="
    )
    assert summary.request_id == "trace-1"

    # -- The gate: a malformed Authorization header still answers 401,
    #    and the first auth record carries the request ID. ------------
    caplog.clear()
    response = client.get(
        SOURCES_URL,
        headers={"X-Request-ID": "trace-2", "Authorization": "Basic abc"},
    )
    assert response.status_code == 401
    auth_records = [
        record for record in caplog.records if record.name == "app.auth.dependencies"
    ]
    assert auth_records
    first = auth_records[0]
    assert first.getMessage() == (
        "auth: malformed Authorization header request_id=trace-2"
    )
    assert first.request_id == "trace-2"

    # -- Outside a request, a record carries "-". ----------------------
    caplog.clear()
    logging.getLogger("app.observability.issue1671").warning("outside a request")
    record = caplog.records[-1]
    assert record.getMessage() == "outside a request"
    assert record.request_id == "-"

    # -- Identity: the non-admin pass, after a full reload. ------------
    # The page boots the production way: the token it would take from
    # the URL hash as #access_token=... (the development token for a
    # role "user" caller) is sent as its Bearer token; GET
    # /api/auth/config answers publicly and GET /api/auth/me resolves
    # the viewer.
    viewer = TestClient(app, headers={"Authorization": f"Bearer {user_token}"})

    config = viewer.get("/api/auth/config")
    assert config.status_code == 200, config.text
    assert config.json()["authEnabled"] is True

    me = viewer.get("/api/auth/me")
    assert me.status_code == 200, me.text
    user = me.json()["user"]
    assert user["sub"] == "dev-user-1"
    assert user["roles"] == ["user"]
    assert "admin" not in user["roles"]

    # The page still renders for the non-admin: the route the ACs
    # exercise is open to any signed-in user and carries the ID.
    page = viewer.get(SOURCES_URL, headers={"X-Request-ID": "trace-3"})
    assert page.status_code == 200, page.text
    assert page.headers["x-request-id"] == "trace-3"

    # The admin-only control is absent: the system setting is refused
    # 403 to the non-admin, body unchanged...
    refused = viewer.put(f"{SETTINGS_URL}/{SYSTEM_SETTING}", json={"value": "EUR"})
    assert refused.status_code == 403, refused.text
    assert refused.json() == {"detail": ADMIN_ONLY_DETAIL}

    # ...and the page still renders after the refusal, answer
    # unchanged.
    again = viewer.get(SOURCES_URL)
    assert again.status_code == 200, again.text
    assert again.json() == page.json()
