"""Issue #1750 proof: the shared any-signed-in-user dependency.

The eight routers — aggregate, decision_summary, erp_mappings,
parameter_writeback, planner_decisions, replenishment_actions,
settings and work — no longer carry a private
``require_any_authenticated_user``: each module's name is
``app.auth.authorization.require_any_authenticated_user`` itself, and
so are the names the existing importers resolve — supply_plan from
aggregate, and purchase_budgets, erp_currencies, erp_standing_grants,
sop, erp_sources and supplier_order_minimums from erp_mappings.

Against the test database migrated to head, each router's route —
``GET /api/aggregate/releases``, ``GET /api/decisions/summary``,
``GET /api/erp-mappings``, ``GET /api/parameter-writeback/preview``,
``GET /api/drift/decisions/summary``,
``GET /api/replenishment/actions/draft-po/audit``,
``GET /api/settings`` and ``GET /api/work/scorecard`` — answers 401
without a token and not 401 with the development token.

The identity requirement is proved in a second pass after a full
reload as a NON-ADMIN (role "user"): the page boots the production
way (the token it would take from the URL hash as
``#access_token=...`` — the development token, role "user" — sent as
its Bearer token), ``GET /api/auth/config`` answers publicly and
``GET /api/auth/me`` resolves the viewer, the page still renders —
the routes answer the same bodies as for the admin, the settings
entries aside from the viewer's ``editable`` flags — while the
admin-only controls are absent: the draft-PO audit route and the
edit of a system setting are refused, and no token is still a 401.
"""

from fastapi.testclient import TestClient

import app.api.aggregate as aggregate_module
import app.api.decision_summary as decision_summary_module
import app.api.erp_currencies as erp_currencies_module
import app.api.erp_mappings as erp_mappings_module
import app.api.erp_sources as erp_sources_module
import app.api.erp_standing_grants as erp_standing_grants_module
import app.api.parameter_writeback as parameter_writeback_module
import app.api.planner_decisions as planner_decisions_module
import app.api.purchase_budgets as purchase_budgets_module
import app.api.replenishment_actions as replenishment_actions_module
import app.api.settings as settings_module
import app.api.sop as sop_module
import app.api.supplier_order_minimums as supplier_order_minimums_module
import app.api.supply_plan as supply_plan_module
import app.api.work as work_module
from app.auth import authorization
from app.main import app

# Each of the eight routers and the route the proof checks on it.
ROUTERS = [
    (aggregate_module, "/api/aggregate/releases"),
    (decision_summary_module, "/api/decisions/summary"),
    (erp_mappings_module, "/api/erp-mappings"),
    (parameter_writeback_module, "/api/parameter-writeback/preview"),
    (planner_decisions_module, "/api/drift/decisions/summary"),
    (
        replenishment_actions_module,
        "/api/replenishment/actions/draft-po/audit",
    ),
    (settings_module, "/api/settings"),
    (work_module, "/api/work/scorecard"),
]

# The modules that import the dependency from a router module.
IMPORTERS = [
    supply_plan_module,
    purchase_budgets_module,
    erp_currencies_module,
    erp_standing_grants_module,
    sop_module,
    erp_sources_module,
    supplier_order_minimums_module,
]

AUDIT = "/api/replenishment/actions/draft-po/audit"
SETTINGS = "/api/settings"
SYSTEM_SETTING = "ddmrp.adjustment_proposal_threshold"
# The routes whose bodies carry no user-specific field.
SAME_FOR_EVERY_USER = [path for _, path in ROUTERS if path not in (AUDIT, SETTINGS)]


def _settings_without_editable(entries: list[dict]) -> list[dict]:
    """The settings entries with the caller-dependent flag removed."""
    return [
        {key: value for key, value in entry.items() if key != "editable"}
        for entry in entries
    ]


def test_issue1750_freeform(client, admin_token, user_token) -> None:
    anon = TestClient(app)
    admin = TestClient(app, headers={"Authorization": f"Bearer {admin_token}"})

    # The eight routers carry the shared dependency itself, and the
    # proof route of each answers 401 without a token and not 401
    # with the development token.
    for module, path in ROUTERS:
        assert module.require_any_authenticated_user is (
            authorization.require_any_authenticated_user
        )
        unauthenticated = anon.get(path)
        assert unauthenticated.status_code == 401, path
        with_token = client.get(path)
        assert with_token.status_code != 401, (path, with_token.text)

    # The existing importers resolve the same shared function.
    for module in IMPORTERS:
        assert module.require_any_authenticated_user is (
            authorization.require_any_authenticated_user
        )

    # --- Identity: a second pass after a full reload, as the
    #     NON-ADMIN (role "user").  The page is booted the
    #     production way: the token it would take from the URL
    #     hash as #access_token=... is the development token
    #     (role "user") sent as its Bearer token;
    #     GET /api/auth/config answers publicly and
    #     GET /api/auth/me resolves the viewer.
    viewer = TestClient(app, headers={"Authorization": f"Bearer {user_token}"})
    anon_viewer = TestClient(app)
    config = anon_viewer.get("/api/auth/config")
    assert config.status_code == 200
    assert config.json()["authEnabled"] is True
    me = viewer.get("/api/auth/me")
    assert me.status_code == 200, me.text
    me_body = me.json()
    assert me_body["authenticated"] is True
    assert me_body["user"]["roles"] == ["user"]
    assert "admin" not in me_body["user"]["roles"]

    # The page still renders for the viewer: the user-independent
    # routes answer the same bodies as for the admin, and the
    # settings entries differ only in the viewer's editable flags
    # (no system setting is editable for the viewer).
    for path in SAME_FOR_EVERY_USER:
        viewer_body = viewer.get(path)
        admin_body = admin.get(path)
        assert viewer_body.status_code == 200, viewer_body.text
        assert viewer_body.json() == admin_body.json(), path
    viewer_settings = viewer.get(SETTINGS)
    admin_settings = admin.get(SETTINGS)
    assert viewer_settings.status_code == 200, viewer_settings.text
    assert _settings_without_editable(viewer_settings.json()) == (
        _settings_without_editable(admin_settings.json())
    )
    assert all(entry["editable"] for entry in admin_settings.json())
    assert all(
        entry["scope"] == "user" or not entry["editable"]
        for entry in viewer_settings.json()
    )

    # The admin-only controls are absent for the viewer: the
    # draft-PO audit route and the edit of a system setting are
    # refused, while the admin's audit answers; no token is still a
    # 401.
    refused = viewer.get(AUDIT)
    assert refused.status_code == 403, refused.text
    assert refused.json()["detail"] == (
        "Role 'admin' is required to perform this action."
    )
    edit = viewer.put(f"{SETTINGS}/{SYSTEM_SETTING}", json={"value": 0.3})
    assert edit.status_code == 403, edit.text
    assert admin.get(AUDIT).status_code == 200
    assert anon_viewer.get(SETTINGS).status_code == 401
