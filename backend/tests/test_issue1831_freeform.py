"""Issue #1831 proof: the Acumatica half of the release body lives in
``app.aggregate.release_groups``, outside the API package.

Where the code lives: the router's top level defines
``release_groups(plan, confirm, current_user)`` and none of the moved
names — ``acumatica_config_complete`` (the router's private
``_acumatica_config_complete``, renamed public), the private helpers
``_client_orders``, ``_canonical_lines`` and ``_apply_results``,
``confirm_release_groups(plan, actor)`` and
``preview_release_groups(plan)`` — while
``app.aggregate.release_groups`` defines all of them, each with the
new module as its ``__module__``; the router, the standing-grant run
and the order-plan module hold the new module's functions, not copies.

Who imports the router: no module under ``app`` outside ``app/api``
and ``app/main.py`` imports ``app.api.aggregate``, and
``app.api.supply_plan`` imports exactly ``ReleasePlan`` and
``release_groups`` from it.

The behavior, with no database and no Acumatica call — the client's
``preview_draft_purchase_orders`` is a recording fake and the
release's ``plan_release`` is stood in, so no table is read: with the
four ``ACUMATICA_*`` variables unset, a preview of one group answers
``acumatica_available`` false, adds no outcome and never calls the
client, and a confirm of a plan with no groups answers
``acumatica_available`` false without ever taking the release lock;
with the variables set, a preview calls
``preview_draft_purchase_orders`` once with the group as the client's
order (quantity 3, unit cost 1.25) and copies the outcome, the
warehouse code and the vendor code onto the group; an
``AcumaticaAuthError`` of that call is a 502.  The halves cannot
bleed into each other: a preview that reaches the client runs no
confirm logic — the release lock, the client's write and the release
rows stay untouched — and ``confirm_release_groups`` is a
well-formed definition that runs the confirm path: the lock taken
and released, one pending row per group with the actor, the
client's write called once with the groups as its orders and each
row updated to its group's outcome.  Through
``app.api.aggregate.release_groups``: a preview reaches the preview
half, an admin's confirm reaches the confirm half with the username
as its actor (the subject when there is no username), and a
non-admin's confirm is a 403 before either half runs.

Signed in as the role-``user`` dev identity: the admin-only routes —
the release confirm and the release audit — refuse the request with
403, the user's preview read still answers, and a request with no
token is refused as unauthenticated.
"""

import ast
import copy
import inspect
import pathlib
from decimal import Decimal

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

import app as app_package
import app.aggregate.release_groups as release_groups_module
import app.api.aggregate as aggregate_router
import app.api.supply_plan as supply_plan_module
import app.supply.standing_release as standing_release_module
from app.auth.models import AuthUser
from app.feed.acumatica_client import AcumaticaAuthError, AcumaticaClient
from app.main import app as fastapi_app

RELEASE_URL = "/api/aggregate/release"
AUDIT_URL = "/api/aggregate/release/audit"

# The four credentials the release's configuration check consults.
ACUMATICA_VARS = (
    "ACUMATICA_BASE_URL",
    "ACUMATICA_TENANT",
    "ACUMATICA_USERNAME",
    "ACUMATICA_PASSWORD",
)

# The names the release body moved from the router to the new module.
MOVED_NAMES = (
    "acumatica_config_complete",
    "_client_orders",
    "_canonical_lines",
    "_apply_results",
    "confirm_release_groups",
    "preview_release_groups",
)

SITE = "1831"
SUPPLIER = "S-1831"
ITEM = "I-1831"
ORIGIN = f"AIERP plan 2026-12 site {SITE} vendor {SUPPLIER}"


def _one_group_plan() -> dict:
    """The one-group plan every preview scenario feeds the halves."""
    return {
        "month": "2026-12",
        "groups": [
            {
                "site_code": SITE,
                "supplier_code": SUPPLIER,
                "origin": ORIGIN,
                "lines": [
                    {
                        "item_code": ITEM,
                        "quantity": 3,
                        "unit_cost": Decimal("1.25"),
                        "value": Decimal("3.75"),
                    }
                ],
                "value": Decimal("3.75"),
            }
        ],
        "unreleasable": [],
        "total_value": Decimal("3.75"),
    }


def _empty_plan() -> dict:
    """The confirm's no-groups plan."""
    return {
        "month": "2026-12",
        "groups": [],
        "unreleasable": [],
        "total_value": Decimal("0"),
    }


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


def _router_imports(source: str, package: str) -> set[str]:
    """The names the module's source imports from ``app.api.aggregate``."""
    imported: set[str] = set()
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Import):
            for alias in node.names:
                if alias.name.split(".")[:3] == ["app", "api", "aggregate"]:
                    imported.add(alias.asname or alias.name)
        elif isinstance(node, ast.ImportFrom):
            target = _effective_module(node, package)
            if target == "app.api.aggregate":
                imported.update(alias.name for alias in node.names)
            elif not node.module and node.level:
                # ``from . import aggregate``: a name of the package.
                for alias in node.names:
                    if f"{target}.{alias.name}" == "app.api.aggregate":
                        imported.add(alias.name)
    return imported


def _check_router_importers(app_root: pathlib.Path) -> None:
    """Only ``app/api`` modules and ``app/main.py`` import the router."""
    for path in sorted(app_root.rglob("*.py")):
        relative = path.relative_to(app_root.parent)
        imported = _router_imports(
            path.read_text(encoding="utf-8"),
            package=".".join(relative.parts[:-1]),
        )
        if not imported:
            continue
        allowed = relative == pathlib.Path("app/main.py") or (
            len(relative.parts) > 2 and relative.parts[1] == "api"
        )
        assert allowed, (
            f"{relative.as_posix()} imports {sorted(imported)} from "
            "app.api.aggregate; only app/api and app/main.py may"
        )


def test_issue1831_freeform(monkeypatch, client) -> None:
    app_root = pathlib.Path(app_package.__file__).parent

    # --- Where the code lives.  The router defines release_groups
    # with its signature and none of the moved names (the two halves
    # it holds are the new module's functions, not definitions); the
    # new module defines every moved name.
    assert list(inspect.signature(aggregate_router.release_groups).parameters) == [
        "plan",
        "confirm",
        "current_user",
    ]
    assert aggregate_router.release_groups.__module__ == "app.api.aggregate"
    for name in MOVED_NAMES:
        if name in vars(aggregate_router):
            assert (
                vars(aggregate_router)[name].__module__ != "app.api.aggregate"
            ), f"the router still defines {name}"
    assert "_acumatica_config_complete" not in vars(aggregate_router)

    for name in MOVED_NAMES:
        assert name in vars(release_groups_module), name
    for name in (
        "acumatica_config_complete",
        "preview_release_groups",
        "confirm_release_groups",
    ):
        assert (
            getattr(release_groups_module, name).__module__
            == "app.aggregate.release_groups"
        )

    # Each consumer holds the new module's function, not a copy.
    assert (
        aggregate_router.confirm_release_groups
        is release_groups_module.confirm_release_groups
    )
    assert (
        aggregate_router.preview_release_groups
        is release_groups_module.preview_release_groups
    )
    assert (
        standing_release_module.confirm_release_groups
        is release_groups_module.confirm_release_groups
    )
    assert (
        supply_plan_module.acumatica_config_complete
        is release_groups_module.acumatica_config_complete
    )

    # --- Who imports the router.
    _check_router_importers(app_root)
    supplied = _router_imports(
        (app_root / "api" / "supply_plan.py").read_text(encoding="utf-8"),
        package="app.api",
    )
    assert supplied == {"ReleasePlan", "release_groups"}

    # --- The halves, with the client faked to a recorder — never a
    # request — and the four credentials unset: a preview of the one
    # group answers unavailable, adds no outcome and never reaches
    # the client.
    preview_calls: list[list[dict]] = []

    def fake_preview(self, orders):
        preview_calls.append([dict(entry) for entry in orders])
        return [
            {
                "origin": entry["origin"],
                "outcome": "would_create",
                "order_nbr": None,
                "warehouse_code": "WH-1831",
                "vendor_code": "VND-1831",
                "line_count": len(entry["lines"]),
                "error": None,
            }
            for entry in orders
        ]

    monkeypatch.setattr(AcumaticaClient, "preview_draft_purchase_orders", fake_preview)
    for var in ACUMATICA_VARS:
        monkeypatch.delenv(var, raising=False)

    plan = _one_group_plan()
    group_before = copy.deepcopy(plan["groups"][0])
    answer = release_groups_module.preview_release_groups(plan)
    assert answer["acumatica_available"] is False
    assert answer["groups"][0] == group_before
    for key in ("outcome", "warehouse_code", "vendor_code", "order_nbr", "error"):
        assert key not in answer["groups"][0]
    assert preview_calls == []

    # The confirm's no-groups plan: unavailable, the release lock
    # never taken — the lock is a recorder that fails the proof if
    # any confirm reaches it.
    lock_taken: list[bool] = []

    def fake_acquire_release_lock():
        lock_taken.append(True)
        return object()

    monkeypatch.setattr(
        release_groups_module, "acquire_release_lock", fake_acquire_release_lock
    )
    monkeypatch.setattr(release_groups_module, "release_lock", lambda conn: None)

    empty_answer = release_groups_module.confirm_release_groups(
        _empty_plan(), "actor-1831"
    )
    assert empty_answer["acumatica_available"] is False
    assert empty_answer["groups"] == []
    assert lock_taken == []

    # The four credentials set: the preview calls
    # preview_draft_purchase_orders once, the group as the client's
    # order, and copies the outcome, warehouse code and vendor code
    # onto the group.
    monkeypatch.setenv("ACUMATICA_BASE_URL", "https://acumatica.example.com/Instance")
    monkeypatch.setenv("ACUMATICA_TENANT", "AIERP")
    monkeypatch.setenv("ACUMATICA_USERNAME", "svc-aierp")
    monkeypatch.setenv("ACUMATICA_PASSWORD", "s3cret-password!")

    answer = release_groups_module.preview_release_groups(_one_group_plan())
    assert answer["acumatica_available"] is True
    assert len(preview_calls) == 1
    assert preview_calls[0] == [
        {
            "site_id": SITE,
            "vendor_id": SUPPLIER,
            "origin": ORIGIN,
            "lines": [{"item_code": ITEM, "quantity": 3, "unit_cost": 1.25}],
        }
    ]
    group = answer["groups"][0]
    assert group["outcome"] == "would_create"
    assert group["warehouse_code"] == "WH-1831"
    assert group["vendor_code"] == "VND-1831"
    assert group["order_nbr"] is None
    assert group["error"] is None

    # --- The halves cannot bleed into each other.  The preview runs
    # no confirm logic: with the client's write and the release
    # rows' repository recording, a preview that reaches the client
    # leaves the release lock, the write and the rows untouched.
    confirm_write_calls: list[list[dict]] = []

    def fake_confirm_write(self, orders):
        confirm_write_calls.append([dict(entry) for entry in orders])
        return [
            {
                "origin": entry["origin"],
                "outcome": "created",
                "order_nbr": "PO-1831",
                "warehouse_code": "WH-1831",
                "vendor_code": "VND-1831",
                "line_count": len(entry["lines"]),
                "error": None,
            }
            for entry in orders
        ]

    inserted_rows: list[dict] = []
    row_outcomes: list[dict] = []

    class _RecordingRows:
        def insert_pending(self, **row):
            inserted_rows.append(row)
            return len(inserted_rows)

        def update_outcome(self, release_id, **outcome):
            row_outcomes.append({"release_id": release_id, **outcome})

        def list_snapshots_for_origins(self, origins):
            return {}

        def orders_by_origin(self, month):
            return {}

    monkeypatch.setattr(
        AcumaticaClient, "create_draft_purchase_orders", fake_confirm_write
    )
    monkeypatch.setattr(release_groups_module, "_repo", _RecordingRows())

    previewed = len(preview_calls)
    answer = release_groups_module.preview_release_groups(_one_group_plan())
    assert answer["acumatica_available"] is True
    assert len(preview_calls) == previewed + 1
    assert lock_taken == []
    assert confirm_write_calls == []
    assert inserted_rows == []
    assert row_outcomes == []

    # The confirm half is a well-formed definition that runs the
    # confirm logic: the lock taken and released, one pending row
    # per group with the actor, the client's write called once with
    # the groups as its orders, each row updated to its group's
    # outcome and the outcome copied onto the group.
    assert inspect.isfunction(release_groups_module.confirm_release_groups)
    assert list(
        inspect.signature(release_groups_module.confirm_release_groups).parameters
    ) == ["plan", "actor"]

    confirm_lock: list[str] = []
    monkeypatch.setattr(
        release_groups_module,
        "acquire_release_lock",
        lambda: confirm_lock.append("acquire") or object(),
    )
    monkeypatch.setattr(
        release_groups_module,
        "release_lock",
        lambda conn: confirm_lock.append("release"),
    )

    answer = release_groups_module.confirm_release_groups(
        _one_group_plan(), "actor-1831"
    )
    assert answer["acumatica_available"] is True
    group = answer["groups"][0]
    assert group["outcome"] == "created"
    assert group["order_nbr"] == "PO-1831"
    assert group["warehouse_code"] == "WH-1831"
    assert group["vendor_code"] == "VND-1831"
    assert confirm_lock == ["acquire", "release"]
    # The first call is the write-switch check, consulted before any
    # request with no order; the second releases the groups.
    assert len(confirm_write_calls) == 2
    assert confirm_write_calls[0] == []
    assert confirm_write_calls[1] == [
        {
            "site_id": SITE,
            "vendor_id": SUPPLIER,
            "origin": ORIGIN,
            "lines": [{"item_code": ITEM, "quantity": 3, "unit_cost": 1.25}],
        }
    ]
    assert len(inserted_rows) == 1
    row = inserted_rows[0]
    assert row["actor"] == "actor-1831"
    assert row["month"] == "2026-12"
    assert row["site_code"] == SITE
    assert row["supplier_code"] == SUPPLIER
    assert row["origin"] == ORIGIN
    assert row["lines"] == _one_group_plan()["groups"][0]["lines"]
    assert row["value"] == Decimal("3.75")
    assert row_outcomes == [
        {
            "release_id": 1,
            "outcome": "created",
            "order_nbr": "PO-1831",
            "warehouse_code": "WH-1831",
            "vendor_code": "VND-1831",
            "error": None,
        }
    ]

    # An Acumatica auth failure of that call is a 502.

    def auth_error_preview(self, orders):
        raise AcumaticaAuthError("the Acumatica login was rejected with HTTP 401")

    monkeypatch.setattr(
        AcumaticaClient, "preview_draft_purchase_orders", auth_error_preview
    )
    with pytest.raises(HTTPException) as auth_error:
        release_groups_module.preview_release_groups(_one_group_plan())
    assert auth_error.value.status_code == 502

    # --- The public routes, with the release's plan_release stood in
    # so no table is read and the four credentials unset again.
    for var in ACUMATICA_VARS:
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setattr(
        aggregate_router, "plan_release", lambda month: _one_group_plan()
    )
    admin_client = TestClient(
        fastapi_app, headers={"Authorization": "Bearer dev-secret-token:admin"}
    )
    anon_client = TestClient(fastapi_app)

    # The user's read (the default dev identity is role 'user'): the
    # preview answers with the plan, unavailable, and no client call.
    preview_calls.clear()
    response = client.post(RELEASE_URL, json={"month": "2026-12"})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["acumatica_available"] is False
    route_group = body["groups"][0]
    assert route_group["outcome"] is None
    assert route_group["warehouse_code"] is None
    assert route_group["vendor_code"] is None
    assert route_group["order_nbr"] is None
    assert route_group["error"] is None
    assert preview_calls == []

    # The admin-only routes the user may not run: the confirm and the
    # audit refuse the request with 403.
    response = client.post(RELEASE_URL, json={"month": "2026-12", "confirm": True})
    assert response.status_code == 403
    assert client.get(AUDIT_URL).status_code == 403
    assert preview_calls == []

    # A request with no token is refused as unauthenticated.
    assert anon_client.post(RELEASE_URL, json={"month": "2026-12"}).status_code == 401
    assert anon_client.get(AUDIT_URL).status_code == 401

    # An admin's confirm of a plan with no groups: 200, unavailable,
    # the release lock never taken.
    monkeypatch.setattr(aggregate_router, "plan_release", lambda month: _empty_plan())
    response = admin_client.post(
        RELEASE_URL, json={"month": "2026-12", "confirm": True}
    )
    assert response.status_code == 200, response.text
    assert response.json()["acumatica_available"] is False
    assert response.json()["groups"] == []
    assert lock_taken == []

    # --- Through app.api.aggregate.release_groups, the halves faked
    # to recorders: a preview reaches the preview half, an admin's
    # confirm the confirm half with the username as its actor (the
    # subject when there is no username), a non-admin's confirm is a
    # 403 before either half runs.
    preview_dispatch: list[dict] = []
    confirm_dispatch: list[tuple[dict, str]] = []

    def fake_preview_half(dispatched_plan):
        preview_dispatch.append(dispatched_plan)
        return {"half": "preview"}

    def fake_confirm_half(dispatched_plan, actor):
        confirm_dispatch.append((dispatched_plan, actor))
        return {"half": "confirm", "actor": actor}

    monkeypatch.setattr(aggregate_router, "preview_release_groups", fake_preview_half)
    monkeypatch.setattr(aggregate_router, "confirm_release_groups", fake_confirm_half)

    user = AuthUser(sub="dev-user-1", username="developer", roles=["user"])
    admin = AuthUser(sub="dev-admin-1", username="admin", roles=["admin", "user"])
    admin_without_username = AuthUser(sub="dev-admin-1", roles=["admin", "user"])

    plan = _one_group_plan()
    assert aggregate_router.release_groups(plan, False, user) == {"half": "preview"}
    assert preview_dispatch == [plan]
    assert confirm_dispatch == []

    assert aggregate_router.release_groups(plan, True, admin) == {
        "half": "confirm",
        "actor": "admin",
    }
    assert confirm_dispatch == [(plan, "admin")]

    assert aggregate_router.release_groups(plan, True, admin_without_username) == {
        "half": "confirm",
        "actor": "dev-admin-1",
    }
    assert confirm_dispatch == [(plan, "admin"), (plan, "dev-admin-1")]

    with pytest.raises(HTTPException) as forbidden:
        aggregate_router.release_groups(plan, True, user)
    assert forbidden.value.status_code == 403
    # Neither half ran for the refused confirm.
    assert preview_dispatch == [plan]
    assert len(confirm_dispatch) == 2

    # The proof's end: the release lock was never taken and the
    # client's preview was never called by the route section.
    assert lock_taken == []
    assert preview_calls == []
