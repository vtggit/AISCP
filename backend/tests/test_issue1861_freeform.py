"""Issue #1861 proof: the shared refusal and its routes.

One place: the 403's detail text ("is required to perform this
action") appears under ``backend/app`` only in
``app/auth/authorization.py``, and once.  The refusal's words are
written where ``refuse_without_role`` writes them — a top-level
function of the authorization module, placed just before
``require_role``, whose docstring's first line is "Refuse
*current_user* unless they hold *required_role*." and does not quote
the 403's detail text — and ``require_role``'s inner check, and
``require_admin``, call it and return the user.

The three checks: each of ``refuse_without_role(user, "admin")``,
``require_admin(user)`` and ``require_role("admin")(user)`` raises a
403 with the admin detail and writes exactly one WARNING record on
the ``app.auth.authorization`` logger — naming the user's subject and
saying "lacks role 'admin'" — for a user whose roles are
``["user"]``, and passes for a user whose roles are ``["admin"]``,
writing no WARNING record.

The routes: with ``require_authenticated_user`` overridden to answer
that non-admin, ``GET /api/replenishment/actions/draft-po/audit``,
``POST /api/replenishment/actions/draft-po`` with a valid body whose
``confirm`` is true, ``PUT /api/settings/replenishment.demand_basis``
with any value and
``DELETE /api/settings/replenishment.demand_basis`` each answer 403
with exactly ``{"detail": "Role 'admin' is required to perform this
action."}`` and write exactly one such WARNING record; the override
is removed afterwards.

The dependencies: the audit list route depends directly on
``require_admin`` — not on the any-signed-in-user dependency — and
``app.api.guidance`` has no ``require_signed_in``; each of its three
GET routes depends directly on ``require_any_authenticated_user``.

Identity: the proof also runs as a NON-ADMIN (role "user"): signed in
as that user, each admin-only route the criteria name refuses the
request, the reads that user may make still answer, and a request
with no token is still refused as unauthenticated.
"""

import ast
import logging
import pathlib
import tempfile

import pytest
from fastapi import HTTPException
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

import app as app_package
import app.api.guidance as guidance_module
import app.api.replenishment_actions as replenishment_actions_module
from app.auth import authorization
from app.auth.authorization import (
    refuse_without_role,
    require_admin,
    require_any_authenticated_user,
    require_role,
)
from app.auth.dependencies import require_authenticated_user
from app.auth.models import AuthUser
from app.main import app
from app.models.guidance import item_hash

ADMIN_DETAIL = "Role 'admin' is required to perform this action."
# The 403's detail text, minus the role's words: the words the
# refusal writes, the ones that must live in one place.
NEEDLE = "is required to perform this action"
# The needle is plain ASCII, so its bytes are identical in every
# single-byte encoding: the scan counts them, never decoded text.
NEEDLE_BYTES = NEEDLE.encode("ascii")
AUTHZ_LOGGER = "app.auth.authorization"

AUDIT_URL = "/api/replenishment/actions/draft-po/audit"
DRAFT_PO_URL = "/api/replenishment/actions/draft-po"
SYSTEM_SETTING_URL = "/api/settings/replenishment.demand_basis"

# A valid POST /api/replenishment/actions/draft-po body whose
# confirm is true: non-empty codes, a positive quantity, a
# non-negative unit price.
CONFIRM_BODY = {
    "item_code": "I-1861",
    "site_code": "S-1861",
    "supplier_code": "V-1861",
    "quantity": 10,
    "unit_price": 1.5,
    "confirm": True,
}

# The guidance item the proof publishes through the admin route so
# the item and stamp reads find their rows.
GUIDANCE_KEY = "SHOP-N-1"
GUIDANCE_TYPE = "direction"
GUIDANCE_TITLE = "The shop is the product"
GUIDANCE_STATEMENT = "Keep the shop small and legible."


def _authz_warnings(caplog, start: int) -> list[logging.LogRecord]:
    """The authorization logger's WARNING records from *start* on."""
    return [
        record
        for record in caplog.records[start:]
        if record.name == AUTHZ_LOGGER and record.levelno == logging.WARNING
    ]


def _needle_count(path: pathlib.Path) -> int:
    """Occurrences of the needle in *path*, counted on raw bytes.

    Counting bytes rather than decoded text keeps the scan valid for
    a source file whose bytes are not valid UTF-8: the needle is
    plain ASCII, so its bytes are the same in every single-byte
    encoding, and an undecodable file neither breaks the scan nor
    hides an occurrence.
    """
    return path.read_bytes().count(NEEDLE_BYTES)


def _direct_dependency_calls(router_module, path: str, method: str) -> set:
    """The callables the router's *method* route at *path* depends on directly."""
    routes = [
        route
        for route in router_module.router.routes
        if isinstance(route, APIRoute)
        and route.path == path
        and method in route.methods
    ]
    assert len(routes) == 1, (path, len(routes))
    return {dependency.call for dependency in routes[0].dependant.dependencies}


def _publish_guidance(admin: TestClient) -> str:
    """Publish one item through the admin route; return its hash."""
    item_hash_value = item_hash(GUIDANCE_TYPE, GUIDANCE_TITLE, GUIDANCE_STATEMENT)
    response = admin.put(
        "/api/guidance",
        json={
            "source": "The 1861 proof publication",
            "items": [
                {
                    "key": GUIDANCE_KEY,
                    "type": GUIDANCE_TYPE,
                    "scope": "SHOP",
                    "area": "shop",
                    "area_title": "The shop",
                    "title": GUIDANCE_TITLE,
                    "statement": GUIDANCE_STATEMENT,
                    "status": "active",
                    "decided_by": "engine",
                    "decided_on": "2026-01-01",
                    "hash": item_hash_value,
                }
            ],
        },
    )
    assert response.status_code == 200, response.text
    return item_hash_value


def test_issue1861_freeform(client, user_token, admin_token, caplog) -> None:
    # --- One place.  Under backend/app the 403's detail text is
    #     written only in the authorization module, and once.
    app_root = pathlib.Path(app_package.__file__).parent
    total = 0
    for path in sorted(app_root.rglob("*.py")):
        count = _needle_count(path)
        if count:
            assert path.relative_to(app_root) == pathlib.Path(
                "auth/authorization.py"
            ), path
            total += count
    assert total == 1

    # The scan must not assume the sources decode as UTF-8: a file
    # whose bytes are not valid UTF-8 is still counted — the needle
    # is plain ASCII, counted on its bytes.
    with tempfile.TemporaryDirectory() as scan_tmp:
        latin1_file = pathlib.Path(scan_tmp) / "latin1.py"
        latin1_file.write_bytes(b"# caf\xe9\nx = " + NEEDLE_BYTES + b"\n")
        try:
            latin1_file.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            pass
        else:
            pytest.fail("the fixture must not decode as UTF-8")
        assert _needle_count(latin1_file) == 1
        stray_file = pathlib.Path(scan_tmp) / "stray.py"
        stray_file.write_bytes(b"caf\xe9\n")
        assert _needle_count(stray_file) == 0

    # --- The refusal.  A top-level function of the authorization
    #     module, placed just before require_role; its docstring's
    #     first line is the refusal's contract and it does not quote
    #     the 403's detail text.
    assert refuse_without_role.__module__ == "app.auth.authorization"
    source = pathlib.Path(authorization.__file__).read_text(encoding="utf-8")
    top_level = [
        node.name
        for node in ast.parse(source).body
        if isinstance(node, ast.FunctionDef)
    ]
    assert top_level.index("refuse_without_role") + 1 == top_level.index("require_role")
    assert refuse_without_role.__doc__.splitlines()[0] == (
        "Refuse *current_user* unless they hold *required_role*."
    )
    assert ADMIN_DETAIL not in (refuse_without_role.__doc__ or "")

    # --- The three checks.  Each of the three admin checks refuses a
    #     user whose roles are ["user"] with the 403 and the admin
    #     detail, writing exactly one WARNING that names the user's
    #     subject and the role they lack on the authorization
    #     logger, and passes a user whose roles are ["admin"]
    #     without writing one.
    non_admin = AuthUser(sub="viewer-1861", roles=["user"])
    admin = AuthUser(sub="admin-1861", roles=["admin"])
    checks = (
        (lambda user: refuse_without_role(user, "admin"), None),
        (lambda user: require_admin(user), admin),
        (lambda user: require_role("admin")(user), admin),
    )
    for check, expected_return in checks:
        start = len(caplog.records)
        with (
            caplog.at_level(logging.WARNING, logger=AUTHZ_LOGGER),
            pytest.raises(HTTPException) as refused,
        ):
            check(non_admin)
        assert refused.value.status_code == 403
        assert refused.value.detail == ADMIN_DETAIL
        warnings = _authz_warnings(caplog, start)
        assert len(warnings) == 1, [record.getMessage() for record in warnings]
        message = warnings[0].getMessage()
        assert non_admin.sub in message
        assert "lacks role 'admin'" in message

        start = len(caplog.records)
        with caplog.at_level(logging.WARNING, logger=AUTHZ_LOGGER):
            returned = check(admin)
        assert returned is expected_return
        assert _authz_warnings(caplog, start) == []

    # --- The routes.  With the app's authenticated-user dependency
    #     overridden to answer that non-admin, each admin-only route
    #     answers the exact 403 body and writes exactly one such
    #     WARNING record; the override is removed afterwards.
    app.dependency_overrides[require_authenticated_user] = lambda: non_admin
    try:
        route_client = TestClient(app)
        for method, path, body in (
            ("GET", AUDIT_URL, None),
            ("POST", DRAFT_PO_URL, CONFIRM_BODY),
            ("PUT", SYSTEM_SETTING_URL, {"value": "forecast"}),
            ("DELETE", SYSTEM_SETTING_URL, None),
        ):
            start = len(caplog.records)
            with caplog.at_level(logging.WARNING, logger=AUTHZ_LOGGER):
                response = route_client.request(method, path, json=body)
            assert response.status_code == 403, (method, path, response.text)
            assert response.json() == {"detail": ADMIN_DETAIL}, (method, path)
            warnings = _authz_warnings(caplog, start)
            assert len(warnings) == 1, (
                method,
                path,
                [record.getMessage() for record in warnings],
            )
            message = warnings[0].getMessage()
            assert non_admin.sub in message
            assert "lacks role 'admin'" in message
    finally:
        del app.dependency_overrides[require_authenticated_user]
    assert require_authenticated_user not in app.dependency_overrides

    # --- The dependencies.  The audit list route depends directly on
    #     require_admin — not on the any-signed-in-user dependency —
    #     and the guidance router has no require_signed_in: each of
    #     its three GET routes depends directly on
    #     require_any_authenticated_user.
    audit_calls = _direct_dependency_calls(
        replenishment_actions_module, AUDIT_URL, "GET"
    )
    assert require_admin in audit_calls
    assert require_any_authenticated_user not in audit_calls
    assert not hasattr(guidance_module, "require_signed_in")
    assert not hasattr(guidance_module, "require_authenticated_user")
    for path in (
        "/api/guidance",
        "/api/guidance/items/{key}",
        "/api/guidance/stamps/{stamp}",
    ):
        assert require_any_authenticated_user in _direct_dependency_calls(
            guidance_module, path, "GET"
        )

    # --- Identity: the proof also runs as the NON-ADMIN (role
    #     "user").  Each admin-only route the criteria name refuses
    #     the request, the reads that user may make still answer,
    #     and a request with no token is still refused as
    #     unauthenticated.
    viewer = TestClient(app, headers={"Authorization": f"Bearer {user_token}"})
    anon = TestClient(app)

    me = viewer.get("/api/auth/me")
    assert me.status_code == 200, me.text
    assert me.json()["user"]["roles"] == ["user"]

    for method, path, body in (
        ("GET", AUDIT_URL, None),
        ("POST", DRAFT_PO_URL, CONFIRM_BODY),
        ("PUT", SYSTEM_SETTING_URL, {"value": "forecast"}),
        ("DELETE", SYSTEM_SETTING_URL, None),
    ):
        response = viewer.request(method, path, json=body)
        assert response.status_code == 403, (method, path, response.text)
        assert response.json() == {"detail": ADMIN_DETAIL}, (method, path)

    # The reads that user may make still answer: the settings list
    # and the three guidance reads — the guidance published through
    # the admin route so the item and stamp reads find their rows.
    settings = viewer.get("/api/settings")
    assert settings.status_code == 200, settings.text
    assert isinstance(settings.json(), list)
    item_hash_value = _publish_guidance(
        TestClient(app, headers={"Authorization": f"Bearer {admin_token}"})
    )
    guidance = viewer.get("/api/guidance")
    assert guidance.status_code == 200, guidance.text
    assert any(item["key"] == GUIDANCE_KEY for item in guidance.json()["items"])
    history = viewer.get(f"/api/guidance/items/{GUIDANCE_KEY}")
    assert history.status_code == 200, history.text
    assert history.json()["key"] == GUIDANCE_KEY
    stamp = viewer.get(f"/api/guidance/stamps/{GUIDANCE_KEY}@{item_hash_value}")
    assert stamp.status_code == 200, stamp.text
    assert stamp.json()["key"] == GUIDANCE_KEY
    assert stamp.json()["hash"] == item_hash_value

    # A request with no token is still refused as unauthenticated.
    for method, path, body in (
        ("GET", AUDIT_URL, None),
        ("POST", DRAFT_PO_URL, CONFIRM_BODY),
        ("PUT", SYSTEM_SETTING_URL, {"value": "forecast"}),
        ("DELETE", SYSTEM_SETTING_URL, None),
    ):
        response = anon.request(method, path, json=body)
        assert response.status_code == 401, (method, path, response.text)
