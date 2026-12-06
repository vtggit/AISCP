"""Issue #1836 proof: ``require_admin`` is the authorization
module's.

Where it lives: ``require_admin.__module__`` is
``app.auth.authorization``; the authorization module defines it at
its top level, and the ERP mappings router does not — the router's
``require_admin`` is the imported name, and
``from app.api.erp_mappings import require_admin`` keeps working.

One function: the ``require_admin`` of the ERP mappings router, and
of the eight routers that use it — aggregate, guidance,
inventory_items, supply_plan, erp_standing_grants, purchase_budgets,
sop and supplier_order_minimums — is the authorization module's
function, and so is the ``require_any_authenticated_user`` of the six
modules that imported it from the ERP mappings router —
erp_standing_grants, purchase_budgets, sop,
supplier_order_minimums, erp_currencies and erp_sources.

Who imports the ERP mappings router: under ``backend/app``, only
``app/main.py`` imports from ``app.api.erp_mappings``, and only
``router``.

Behaviour: called with a user whose roles are ``["user"]``,
``require_admin`` raises a 403 with the admin detail; called with a
user whose roles are ``["admin"]``, it returns that user; and with
``require_authenticated_user`` overridden to answer that non-admin,
``PUT /api/erp-mappings`` with a valid body answers 403 with exactly
``{"detail": "Role 'admin' is required to perform this action."}``;
the override is removed afterwards.

Identity: the proof also runs as a NON-ADMIN (role "user"): signed
in as that user, the admin-only routes — the mappings' PUT and
DELETE — refuse the request with the exact 403 body, the reads the
user may make still answer, and a request with no token is still
refused as unauthenticated.
"""

import ast
import pathlib

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

import app as app_package
import app.api.aggregate as aggregate_module
import app.api.erp_currencies as erp_currencies_module
import app.api.erp_mappings as erp_mappings_module
import app.api.erp_sources as erp_sources_module
import app.api.erp_standing_grants as erp_standing_grants_module
import app.api.guidance as guidance_module
import app.api.inventory_items as inventory_items_module
import app.api.purchase_budgets as purchase_budgets_module
import app.api.sop as sop_module
import app.api.supplier_order_minimums as supplier_order_minimums_module
import app.api.supply_plan as supply_plan_module
from app.api.erp_mappings import require_admin
from app.auth import authorization
from app.auth.dependencies import require_authenticated_user
from app.auth.models import AuthUser
from app.main import app

ADMIN_DETAIL = "Role 'admin' is required to perform this action."

MAPPINGS_URL = "/api/erp-mappings"

# A valid PUT /api/erp-mappings body: a kind in item/site/vendor, the
# target system odoo, non-blank NUL-free codes within 255 characters.
PUT_BODY = {
    "kind": "item",
    "target_system": "odoo",
    "source_code": "SRC-1836",
    "target_code": "TGT-1836",
}

# The ERP mappings router and the eight routers that use
# require_admin on their writes.
ADMIN_ROUTERS = (
    erp_mappings_module,
    aggregate_module,
    guidance_module,
    inventory_items_module,
    supply_plan_module,
    erp_standing_grants_module,
    purchase_budgets_module,
    sop_module,
    supplier_order_minimums_module,
)

# The six modules that imported require_any_authenticated_user from
# the ERP mappings router.
ANY_USER_IMPORTERS = (
    erp_standing_grants_module,
    purchase_budgets_module,
    sop_module,
    supplier_order_minimums_module,
    erp_currencies_module,
    erp_sources_module,
)

# The reads any signed-in user may make on the mappings.
READS = (MAPPINGS_URL, f"{MAPPINGS_URL}/suggestions")


def _effective_module(node: ast.ImportFrom, package: str) -> str:
    """The module a from-import resolves to, relative imports included.

    ``package`` is the importing module's ``__package__``.
    """
    if node.level == 0:
        return node.module or ""
    parts = package.split(".") if package else []
    drop = node.level - 1
    base = parts[: len(parts) - drop] if drop else parts
    if node.module:
        base = base + node.module.split(".")
    return ".".join(base)


def _erp_mappings_imports(source: str, package: str) -> set[str]:
    """The names the module's source imports from ``app.api.erp_mappings``."""
    imported: set[str] = set()
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Import):
            for alias in node.names:
                if alias.name.split(".")[:3] == ["app", "api", "erp_mappings"]:
                    imported.add(alias.asname or alias.name)
        elif isinstance(node, ast.ImportFrom):
            target = _effective_module(node, package)
            if target == "app.api.erp_mappings":
                imported.update(alias.name for alias in node.names)
            else:
                # ``from app.api import erp_mappings``, ``from . import
                # erp_mappings`` or ``from ..api import erp_mappings``:
                # the router taken as a name of its package.
                for alias in node.names:
                    if f"{target}.{alias.name}" == "app.api.erp_mappings":
                        imported.add(alias.name)
    return imported


def _check_erp_mappings_importers(app_root: pathlib.Path) -> None:
    """Only ``app/main.py`` imports from the router, and only ``router``."""
    for path in sorted(app_root.rglob("*.py")):
        relative = path.relative_to(app_root.parent)
        imported = _erp_mappings_imports(
            path.read_text(encoding="utf-8"),
            package=".".join(relative.parts[:-1]),
        )
        if relative == pathlib.Path("app/main.py"):
            assert imported == {"router"}, (
                f"{relative.as_posix()} imports {sorted(imported)} from "
                "app.api.erp_mappings; it imports only router"
            )
        else:
            assert not imported, (
                f"{relative.as_posix()} imports {sorted(imported)} from "
                "app.api.erp_mappings; only app/main.py may"
            )


def test_issue1836_freeform(client, user_token) -> None:
    app_root = pathlib.Path(app_package.__file__).parent

    # --- Where it lives.  The name is importable from the ERP
    #     mappings router, but its ``__module__`` is the
    #     authorization module's: the authorization module defines
    #     it at its top level, and the router holds the imported
    #     name, no definition of its own.
    assert require_admin.__module__ == "app.auth.authorization"
    assert require_admin is authorization.require_admin
    assert erp_mappings_module.require_admin is require_admin

    # --- One function.  Every router that uses the admin check
    #     holds the authorization module's function, and so does
    #     every module that holds the any-signed-in-user name.
    for module in ADMIN_ROUTERS:
        assert module.require_admin is authorization.require_admin
    for module in ANY_USER_IMPORTERS:
        assert module.require_any_authenticated_user is (
            authorization.require_any_authenticated_user
        )

    # --- Who imports the ERP mappings router: under backend/app,
    #     only app/main.py, and only router.
    _check_erp_mappings_importers(app_root)

    # --- Behaviour.  A user whose roles are ["user"] is refused
    #     with the 403 and the admin detail; a user whose roles are
    #     ["admin"] is returned unchanged.
    non_admin = AuthUser(sub="viewer-1836", roles=["user"])
    admin = AuthUser(sub="admin-1836", roles=["admin"])

    with pytest.raises(HTTPException) as refused:
        require_admin(non_admin)
    assert refused.value.status_code == 403
    assert refused.value.detail == ADMIN_DETAIL
    assert require_admin(admin) is admin

    # With the app's authenticated-user dependency overridden to
    # answer that non-admin, the PUT with a valid body answers the
    # exact 403 body; the override is removed afterwards.
    app.dependency_overrides[require_authenticated_user] = lambda: non_admin
    try:
        response = TestClient(app).put(MAPPINGS_URL, json=PUT_BODY)
    finally:
        del app.dependency_overrides[require_authenticated_user]
    assert response.status_code == 403, response.text
    assert response.json() == {"detail": ADMIN_DETAIL}
    assert require_authenticated_user not in app.dependency_overrides

    # --- Identity: a second pass, signed in as the NON-ADMIN (role
    #     "user").  GET /api/auth/me resolves the viewer.
    viewer = TestClient(app, headers={"Authorization": f"Bearer {user_token}"})
    anon = TestClient(app)

    me = viewer.get("/api/auth/me")
    assert me.status_code == 200, me.text
    assert me.json()["user"]["roles"] == ["user"]

    # The admin-only routes the criteria name refuse the request,
    # with the exact 403 body.
    response = viewer.put(MAPPINGS_URL, json=PUT_BODY)
    assert response.status_code == 403, response.text
    assert response.json() == {"detail": ADMIN_DETAIL}
    response = viewer.delete(f"{MAPPINGS_URL}/1")
    assert response.status_code == 403, response.text
    assert response.json() == {"detail": ADMIN_DETAIL}

    # The reads the user may make still answer.
    for path in READS:
        response = viewer.get(path)
        assert response.status_code == 200, (path, response.text)
        assert isinstance(response.json(), list)

    # A request with no token is still refused as unauthenticated.
    assert anon.get(MAPPINGS_URL).status_code == 401
    response = anon.put(MAPPINGS_URL, json=PUT_BODY)
    assert response.status_code == 401, response.text
    assert anon.delete(f"{MAPPINGS_URL}/1").status_code == 401
