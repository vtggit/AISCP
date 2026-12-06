"""Read-only API for reorder point recommendations per item and site."""

import math
from datetime import date
from decimal import Decimal

from fastapi import APIRouter, HTTPException, Query, Response
from fastapi.encoders import jsonable_encoder
from starlette.responses import JSONResponse

from app.api.validation import reject_nul_bytes
from app.db.connection import get_cursor
from app.recommend.export import planning_parameters_csv
from app.recommend.models import IntermittentImpactResponse, RecommendationResponse
from app.recommend.reorder import (
    INTERMITTENT_RECOMMENDATIONS_SETTING,
    recommendation_for_key,
    recommendations_for_all,
)
from app.repositories.item_sites_postgres_repository import (
    ItemSitePostgresRepository,
)
from app.repositories.settings_postgres_repository import (
    SettingsPostgresRepository,
)
from app.settings.registry import get_setting
from app.stats.demand import default_as_of

router = APIRouter(prefix="/api/recommendations", tags=["recommendations"])
_repo = ItemSitePostgresRepository()
_settings_repo = SettingsPostgresRepository()


@router.get("", response_model=list[RecommendationResponse])
def list_recommendations(
    limit: int = Query(default=100, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
    item_code: str | None = Query(default=None, max_length=64),
    site_code: str | None = Query(default=None, max_length=64),
    status: str | None = Query(default=None, max_length=64),
    source_system: str | None = Query(default=None, max_length=64),
    as_of: date | None = Query(default=None),
) -> list[dict]:
    """List reorder recommendations per (item_code, site_code), ordered by item_code then site_code."""
    reject_nul_bytes(
        item_code,
        site_code,
        status,
        source_system,
        detail="recommendation filters must not contain NUL bytes",
    )
    try:
        rows = recommendations_for_all(as_of)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if item_code is not None:
        rows = [row for row in rows if row["item_code"] == item_code]
    if site_code is not None:
        rows = [row for row in rows if row["site_code"] == site_code]
    if status is not None:
        rows = [row for row in rows if row["status"] == status]
    if source_system is not None:
        rows = [row for row in rows if row["source_system"] == source_system]
    return rows[offset : offset + limit]


@router.get("/export.csv")
def export_planning_parameters(
    as_of: date | None = Query(default=None),
) -> Response:
    """Export every recommendation row as a CSV attachment (no limit)."""
    if as_of is None:
        with get_cursor() as cur:
            as_of = default_as_of(cur)
    try:
        rows = recommendations_for_all(as_of)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return Response(
        content=planning_parameters_csv(rows),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": (
                f'attachment; filename="planning-parameters-{as_of.isoformat()}.csv"'
            )
        },
    )


@router.get("/by-key", response_model=RecommendationResponse)
def get_recommendation_by_key(
    item_code: str = Query(..., max_length=64),
    site_code: str = Query(..., max_length=64),
    as_of: date | None = Query(default=None),
) -> dict:
    """Fetch one item-site's recommendation; 404 when the item-site is not in item_sites."""
    reject_nul_bytes(
        item_code, site_code, detail="recommendation filters must not contain NUL bytes"
    )
    row = _repo.get_by_key(item_code, site_code)
    if row is None:
        raise HTTPException(status_code=404, detail="item site not found")
    try:
        return recommendation_for_key(item_code, site_code, as_of, item_site_row=row)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


def _intermittent_switch_on() -> bool:
    """The stored or default value of the
    ``replenishment.intermittent_recommendations`` switch: the stored
    system value when one is stored and is a boolean, else the
    registry default — the value ``recommendations_for_all`` applies
    (a value written out of band that the setting cannot hold never
    turns the switch on).
    """
    setting = get_setting(INTERMITTENT_RECOMMENDATIONS_SETTING)
    if setting is None:
        return False
    stored = _settings_repo.get(setting.scope, "", setting.key)
    if stored is not None and isinstance(stored["value"], bool):
        return stored["value"]
    return bool(setting.default)


def _exact_decimal(value: object) -> Decimal | None:
    """The value as an exact finite ``Decimal``, else None.

    A ``Decimal`` passes through untouched (the shape the database
    numeric column returns); ``int`` and finite ``float`` convert via
    their shortest decimal representation — the value the caller
    meant, not the binary-float artifact.  bools, NaN, infinities and
    non-numeric values never raise — they simply are not a number.
    """
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, Decimal):
        number = value
    elif isinstance(value, int):
        number = Decimal(value)
    elif isinstance(value, float) and math.isfinite(value):
        number = Decimal(str(value))
    else:
        return None
    return number if number.is_finite() else None


def _dollar_product(units: object, cost: Decimal) -> Decimal | None:
    """``units`` times ``cost`` in exact decimal arithmetic, else None
    when the units are not a number."""
    number = _exact_decimal(units)
    if number is None:
        return None
    return number * cost


@router.get("/intermittent-impact", response_model=IntermittentImpactResponse)
def intermittent_impact(
    as_of: date | None = Query(default=None),
) -> dict | JSONResponse:
    """The dollar impact of the empirical reorder points, per item-site.

    One row per result of ``recommendations_for_all(as_of)`` whose
    ``demand_class`` is ``"intermittent"`` or ``"lumpy"`` and whose
    ``empirical`` is not null, ordered by ``item_code`` then
    ``site_code``.  The rows describe what the
    ``replenishment.intermittent_recommendations`` switch does, not
    whether it is on: the same rows are served with the switch on or
    off, and the summary's ``switch_on`` reports the switch' stored or
    default value.  Read-only: nothing is written.  Served through a
    ``JSONResponse`` (not the ``response_model``) so that a row
    carries ``adopted`` only when the result carries
    ``empirical_adopted`` — a value the call did not read is not
    masked as false.
    """
    try:
        rows = recommendations_for_all(as_of)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    item_sites = []
    current_value = Decimal(0)
    empirical_value = Decimal(0)
    without_unit_cost = 0
    candidates = [
        row
        for row in rows
        if row.get("demand_class") in ("intermittent", "lumpy")
        and row.get("empirical") is not None
    ]
    for row in sorted(
        candidates,
        key=lambda candidate: (candidate["item_code"], candidate["site_code"]),
    ):
        unit_cost = row.get("unit_cost")
        current = row.get("current") or {}
        current_reorder_point = current.get("reorder_point")
        baseline_units = 0 if current_reorder_point is None else current_reorder_point
        empirical_units = row["empirical"]["reorder_point_units"]
        delta = empirical_units - baseline_units
        cost = _exact_decimal(unit_cost)
        if cost is not None and cost > 0:
            product = _dollar_product(delta, cost)
            dollar_delta = None
            if product is not None:
                try:
                    dollar_delta = float(product)
                except OverflowError:
                    dollar_delta = None
            current_value += _dollar_product(baseline_units, cost)
            empirical_value += _dollar_product(empirical_units, cost)
        else:
            dollar_delta = None
            without_unit_cost += 1
        item_site_row = {
            "item_code": row["item_code"],
            "site_code": row["site_code"],
            "demand_class": row["demand_class"],
            "unit_cost": unit_cost,
            "current_reorder_point": current_reorder_point,
            "empirical_reorder_point_units": empirical_units,
            "reorder_point_units_delta": delta,
            "dollar_delta": dollar_delta,
        }
        # The row carries adopted only when the result carries
        # empirical_adopted — a value the call did not read is not
        # masked as false.
        adopted = row.get("empirical_adopted")
        if adopted is not None:
            item_site_row["adopted"] = adopted
        item_sites.append(item_site_row)
    return JSONResponse(
        jsonable_encoder(
            {
                "summary": {
                    "item_sites": len(item_sites),
                    "current_value": float(round(current_value, 2)),
                    "empirical_value": float(round(empirical_value, 2)),
                    "dollar_delta": float(
                        round(empirical_value, 2) - round(current_value, 2)
                    ),
                    "item_sites_without_unit_cost": without_unit_cost,
                    "switch_on": _intermittent_switch_on(),
                },
                "item_sites": item_sites,
            }
        )
    )
