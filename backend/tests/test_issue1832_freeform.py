"""Issue #1832 proof: the DDMRP zone rows and the plan built from
them live in ``app.ddmrp.zone_rows``, and every reader holds that
module's functions.

Where the code lives: the router's top level defines none of the four
moved names — ``ddmrp_zone_rows``, ``ddmrp_plan_as_of``,
``ddmrp_stat_context`` and ``ddmrp_item_site_stats`` — and has
neither old private name (``_ddmrp_stat_context`` and
``_ddmrp_item_site_stats``), not even as an alias, while
``app/ddmrp/zone_rows.py`` defines all four, each with the new module
as its ``__module__``.

One function for every reader: the ``ddmrp_zone_rows``,
``ddmrp_stat_context`` and ``ddmrp_item_site_stats`` of
``app.api.ddmrp``, the ``ddmrp_zone_rows`` of ``app.ddmrp.snapshots``
and ``app.api.parameter_writeback``, and the ``ddmrp_plan_as_of`` of
``app.api.exceptions`` and ``app.api.supply_plan`` are the new
module's functions, not copies.

The settings read: the ``_stored_system_settings`` of
``app.api.exceptions`` and ``app.api.supply_plan`` are the settings
repository's ``stored_system_settings``.

Who imports the router: no module under ``app`` outside ``app/api``
and ``app/main.py`` imports ``app.api.ddmrp``, in any form
(``import app.api.ddmrp``, ``from app.api.ddmrp import ...``,
``from app.api import ddmrp`` or a relative import), and no router
imports from it the moved names, the old private names or
``_stored_system_settings``.

The plan for one date, with no database: ``ddmrp_zone_rows`` and
``plan_ddmrp`` are replaced in the new module by stand-ins, and two
calls of ``ddmrp_plan_as_of`` for the same date inside one
``read_once`` block build the plan once and answer equal plans, while
a second block builds it again.
"""

import ast
import pathlib
from datetime import date

import app as app_package
import app.api.ddmrp as ddmrp_router
import app.api.exceptions as exceptions_module
import app.api.parameter_writeback as parameter_writeback_module
import app.api.supply_plan as supply_plan_module
import app.ddmrp.snapshots as snapshots_module
import app.ddmrp.zone_rows as zone_rows_module
from app.db.read_cache import read_once
from app.repositories import settings_postgres_repository

ROUTER_MODULE = "app.api.ddmrp"
NEW_MODULE = "app.ddmrp.zone_rows"

# The names the router's zone-row code moved to the new module.
MOVED_NAMES = (
    "ddmrp_zone_rows",
    "ddmrp_plan_as_of",
    "ddmrp_stat_context",
    "ddmrp_item_site_stats",
)

# The names the two shared statistics helpers had in the router.
OLD_PRIVATE_NAMES = (
    "_ddmrp_stat_context",
    "_ddmrp_item_site_stats",
)

# The names a router must not import from the DDMRP router anymore.
FORBIDDEN_ROUTER_NAMES = frozenset(
    [*MOVED_NAMES, *OLD_PRIVATE_NAMES, "_stored_system_settings"]
)


def _effective_module(node: ast.ImportFrom, package: str) -> str:
    """The module a from-import resolves to, relative imports included.

    ``package`` is the importing module's ``__package__``.
    """
    if node.level == 0:
        return node.module or ""
    parts = package.split(".")
    drop = node.level - 1
    base = parts[: len(parts) - drop] if drop else parts
    if node.module:
        base = base + node.module.split(".")
    return ".".join(base)


def _ddmrp_router_imports(source: str, package: str) -> set[str]:
    """The names the module's source imports from ``app.api.ddmrp``,
    the module itself (as named) when a plain import takes it."""
    imported: set[str] = set()
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Import):
            for alias in node.names:
                if alias.name.split(".")[:3] == ["app", "api", "ddmrp"]:
                    imported.add(alias.asname or alias.name)
        elif isinstance(node, ast.ImportFrom):
            target = _effective_module(node, package)
            if target == ROUTER_MODULE:
                imported.update(alias.name for alias in node.names)
            else:
                # ``from app.api import ddmrp`` or ``from . import ddmrp``:
                # the router taken as a name of its package.
                for alias in node.names:
                    if f"{target}.{alias.name}" == ROUTER_MODULE:
                        imported.add(alias.name)
    return imported


def _check_router_importers(app_root: pathlib.Path) -> None:
    """Only ``app/api`` modules and ``app/main.py`` import the router."""
    for path in sorted(app_root.rglob("*.py")):
        relative = path.relative_to(app_root.parent)
        imported = _ddmrp_router_imports(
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
            f"{ROUTER_MODULE}; only app/api and app/main.py may"
        )


def _check_router_name_importers(app_root: pathlib.Path) -> None:
    """No router imports the moved or private names from the router."""
    for path in sorted((app_root / "api").rglob("*.py")):
        relative = path.relative_to(app_root.parent)
        imported = _ddmrp_router_imports(
            path.read_text(encoding="utf-8"),
            package=".".join(relative.parts[:-1]),
        )
        taken = imported & FORBIDDEN_ROUTER_NAMES
        assert not taken, (
            f"{relative.as_posix()} imports {sorted(taken)} from " f"{ROUTER_MODULE}"
        )


def test_issue1832_freeform(monkeypatch) -> None:
    app_root = pathlib.Path(app_package.__file__).parent

    # --- Where the code lives.  The router's top level defines none
    # of the four moved names and neither old private name; the new
    # module defines all four.
    for name in [*MOVED_NAMES, *OLD_PRIVATE_NAMES]:
        value = vars(ddmrp_router).get(name)
        if value is not None:
            assert value.__module__ != ROUTER_MODULE, f"the router still defines {name}"
    for name in OLD_PRIVATE_NAMES:
        assert name not in vars(ddmrp_router), f"the router still has {name}"

    for name in MOVED_NAMES:
        value = getattr(zone_rows_module, name, None)
        assert value is not None, name
        assert value.__module__ == NEW_MODULE, name

    # --- One function for every reader.  Each reader holds the new
    # module's function, not a copy.
    assert ddmrp_router.ddmrp_zone_rows is zone_rows_module.ddmrp_zone_rows
    assert ddmrp_router.ddmrp_stat_context is zone_rows_module.ddmrp_stat_context
    assert ddmrp_router.ddmrp_item_site_stats is zone_rows_module.ddmrp_item_site_stats
    assert snapshots_module.ddmrp_zone_rows is zone_rows_module.ddmrp_zone_rows
    assert (
        parameter_writeback_module.ddmrp_zone_rows is zone_rows_module.ddmrp_zone_rows
    )
    assert exceptions_module.ddmrp_plan_as_of is zone_rows_module.ddmrp_plan_as_of
    assert supply_plan_module.ddmrp_plan_as_of is zone_rows_module.ddmrp_plan_as_of

    # --- The settings read.  The two routers' private settings name
    # is the settings repository's stored_system_settings itself.
    assert (
        exceptions_module._stored_system_settings
        is settings_postgres_repository.stored_system_settings
    )
    assert (
        supply_plan_module._stored_system_settings
        is settings_postgres_repository.stored_system_settings
    )

    # --- Who imports the router.
    _check_router_importers(app_root)
    _check_router_name_importers(app_root)

    # --- The plan for one date, with no database: the new module's
    # ddmrp_zone_rows and plan_ddmrp are replaced by stand-ins that
    # record their calls.
    as_of = date(2026, 12, 5)
    zone_builds: list[date | None] = []
    plan_builds: list[date] = []

    def stand_in_zone_rows(as_of=None):
        zone_builds.append(as_of)
        return as_of, [{"item_code": "I-1832", "site_code": "S-1832", "status": "ok"}]

    def stand_in_plan_ddmrp(as_of, zone_rows):
        plan_builds.append(as_of)
        return {"as_of": as_of, "rows": [dict(row) for row in zone_rows]}

    monkeypatch.setattr(zone_rows_module, "ddmrp_zone_rows", stand_in_zone_rows)
    monkeypatch.setattr(zone_rows_module, "plan_ddmrp", stand_in_plan_ddmrp)

    # Two calls for the same date in one read_once block: the plan is
    # built once and the second call gets the equal first result.
    with read_once():
        first = zone_rows_module.ddmrp_plan_as_of(as_of)
        second = zone_rows_module.ddmrp_plan_as_of(as_of)
        assert plan_builds == [as_of]
        assert zone_builds == [as_of]
        assert first == second

    # A second block builds the plan again.
    with read_once():
        third = zone_rows_module.ddmrp_plan_as_of(as_of)
        assert plan_builds == [as_of, as_of]
        assert zone_builds == [as_of, as_of]
        assert third == first
