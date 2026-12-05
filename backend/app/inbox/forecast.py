"""The forecast rows of the exceptions triage list.

The rows the forecast sources build: one per item-site of the
forecast-accuracy measure whose compared buckets reach the fewest
the setting allows and whose bias is at or above the threshold
setting (``forecast_rows``, the bias itself read by
``forecast_bias``) and the one demand-basis-switch row, when the
basis accuracy measure proposes switching the demand basis the
reorder points are built on (``basis_switch_rows``) — plus the
system settings those rows apply.  ``app.api.exceptions`` gathers
the rows and answers them.
"""

import math
from decimal import Decimal

from app.ddmrp.zones import setting_value
from app.inbox.rows import TITLES, ExceptionRow, as_date
from app.numeric import finite_number
from app.settings.registry import get_setting

# The system settings the forecast-bias measure and filter apply:
# how many of the latest forecast periods, each forecast one period
# ahead, the measure runs over, the absolute bias at or above which
# an item-site is an exception and the fewest compared forecast
# periods it needs first.  The demand-basis-switch settings: the
# fewest periods, one period ahead, the basis measure must compare
# before the inbox proposes switching the basis and the margin, in
# points nearer what sold, one period ahead, the basis not in use
# must have been; and the demand basis the reorder points are built
# on, the basis the switch reads its in-use basis from.  A missing
# or out-of-range stored value falls back to the registry default.
BASIS_SWITCH_MARGIN_KEY = "exceptions.basis_switch_margin"
BASIS_SWITCH_MIN_PERIODS_KEY = "exceptions.basis_switch_min_periods"
FORECAST_BIAS_PERIODS_KEY = "exceptions.forecast_bias_periods"
FORECAST_BIAS_THRESHOLD_KEY = "exceptions.forecast_bias_threshold"
FORECAST_BIAS_MIN_PERIODS_KEY = "exceptions.forecast_bias_min_periods"
DEMAND_BASIS_KEY = "replenishment.demand_basis"


def forecast_bias(value: object) -> float | None:
    """The item-site's ``effective_bias`` as a finite number, or
    None when it is not one — a missing measure is never a bias,
    nor is a non-finite one (nan or infinity: the whole-percent
    it would round to does not exist).  Booleans are not numbers
    here: true is not a 100% bias."""
    if isinstance(value, bool):
        return None
    try:
        bias = float(value)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None
    return bias if math.isfinite(bias) else None


def _compared_bucket_count(value: object) -> int:
    """The item-site's ``compared_buckets`` as a count, 0 when it
    carries no number at all (never a negative)."""
    if isinstance(value, bool) or not isinstance(value, int):
        return 0
    return max(value, 0)


def forecast_rows(
    payload: object,
    bias_threshold: float,
    min_periods: float,
) -> list[ExceptionRow]:
    """The exception rows of the forecast-bias item-sites: one row
    per item-site whose ``compared_buckets`` is at least
    ``min_periods`` and whose ``effective_bias`` is a number of
    absolute value at least ``bias_threshold`` — a positive bias
    forecasts "over", a negative one "under", the
    percent the absolute bias as a whole percent.  A finite bias
    whose whole percent overflows the float percent (``abs(bias) *
    100`` past the largest finite float) is still given its exact
    whole percent, never a failed source.

    The accuracy result's as-of date is the row's ``detected_on``
    only: the source never reports it as the response's as-of.
    """
    as_of = None
    item_sites: list | None = None
    if isinstance(payload, dict):
        as_of = as_date(payload.get("as_of"))
        raw_sites = payload.get("item_sites")
        if isinstance(raw_sites, list):
            item_sites = raw_sites
    rows: list[ExceptionRow] = []
    for site in item_sites or []:
        if not isinstance(site, dict):
            continue
        buckets = _compared_bucket_count(site.get("compared_buckets"))
        bias = forecast_bias(site.get("effective_bias"))
        if buckets < min_periods or bias is None or abs(bias) < bias_threshold:
            continue
        item_code = site.get("item_code")
        site_code = site.get("site_code")
        ref = f"{item_code}/{site_code}"
        pct_value = abs(bias) * 100
        pct = (
            int(round(pct_value))
            if math.isfinite(pct_value)
            else int(round(Decimal(abs(bias)) * 100))
        )
        direction = "over" if bias > 0 else "under"
        rows.append(
            ExceptionRow(
                kind="forecast_bias",
                severity="medium",
                key=f"forecast_bias:{ref}",
                item_code=item_code,
                site_code=site_code,
                title=TITLES["forecast_bias"],
                detail=(
                    f"forecast {direction} actual by {pct}% "
                    f"across {buckets} periods"
                ),
                view="#/demand",
                detected_on=as_of,
            )
        )
    return rows


def _effective_demand_basis(stored_settings: dict | None) -> str:
    """The effective ``replenishment.demand_basis`` of the call's
    stored settings: the stored value when it is one of the
    setting's allowed values, else the registry default
    (``history``) — the same rule the reorder point's basis
    applies.  It runs off the settings the list already read once:
    no settings read of its own, and the enum never runs through
    ``setting_value`` — a value written out of band that the
    setting cannot hold never names a basis, and the exceptions
    flow persists none."""
    setting = get_setting(DEMAND_BASIS_KEY)
    if setting is None:
        return "history"
    value = (stored_settings or {}).get(setting.key)
    if value is not None and value in setting.allowed:
        return value
    return setting.default


def basis_switch_rows(
    answer: object,
    stored_settings: dict | None,
) -> list[ExceptionRow]:
    """The one demand-basis-switch row, when the measure proposes
    one.

    ``answer`` is the call's one ``basis_accuracy(bucket_index=1)``
    read (the demand basis one period ahead, the horizon the
    reorder points compare).  The row is yielded only when the
    measure's ``compared_buckets`` is at least the
    ``exceptions.basis_switch_min_periods`` system setting (default
    60) and the demand basis not in use was nearer what sold, one
    period ahead, by at least the ``exceptions.basis_switch_margin``
    system setting (default 5) points: the in-use basis ``history``
    with ``value_added`` times 100 at least the margin proposes
    ``forecast``; the in-use basis ``forecast`` with minus
    ``value_added`` times 100 at least the margin proposes
    ``history`` — a null ``value_added`` proposes neither.  The two
    settings come from the stored system settings the list already
    read once, through ``setting_value`` — a missing or out-of-range
    stored value falls back to the registry default, as the other
    settings do — while the stored settings hold no read at all
    (the settings read failed) the source runs off the registry
    defaults, never failing on that account — and the effective
    ``replenishment.demand_basis`` from them, the way the reorder
    point reads it.  The row is kind
    "demand_basis_switch" (medium), the key
    "demand_basis_switch:<the proposed basis>", ``item_code`` and
    ``site_code`` null, title "Demand basis to review", the detail
    "One period ahead over <N> periods, the <proposed basis> was
    <Z> points nearer what sold than the <basis in use>, which
    reorder points use. An admin may switch the demand basis to the
    <proposed basis> in Settings." (N the measure's compared
    buckets, with thousands separators, Z the absolute
    ``value_added`` times 100, to one decimal), view "#/settings"
    and ``detected_on`` the measure's ``as_of`` — never the
    response's ``as_of``.  Nothing here can raise on a hostile
    answer (never a 500).
    """
    if not isinstance(answer, dict):
        return []
    min_periods = setting_value(stored_settings, BASIS_SWITCH_MIN_PERIODS_KEY)
    buckets = _compared_bucket_count(answer.get("compared_buckets"))
    if buckets < min_periods:
        return []
    value_added = finite_number(answer.get("value_added"))
    if value_added is None:
        return []
    margin = setting_value(stored_settings, BASIS_SWITCH_MARGIN_KEY)
    basis = _effective_demand_basis(stored_settings)
    if basis == "history":
        if value_added * 100 < margin:
            return []
        proposed, in_use = "forecast", "history"
    else:
        if -value_added * 100 < margin:
            return []
        proposed, in_use = "history", "forecast"
    points = abs(value_added) * 100
    points_text = (
        f"{points:.1f}"
        if math.isfinite(points)
        else f"{Decimal(abs(value_added)) * 100:.1f}"
    )
    as_of = as_date(answer.get("as_of"))
    return [
        ExceptionRow(
            kind="demand_basis_switch",
            severity="medium",
            key=f"demand_basis_switch:{proposed}",
            item_code=None,
            site_code=None,
            title=TITLES["demand_basis_switch"],
            detail=(
                f"One period ahead over {buckets:,} periods, the "
                f"{proposed} was {points_text} points nearer what "
                f"sold than the {in_use}, which reorder points use. "
                f"An admin may switch the demand basis to the "
                f"{proposed} in Settings."
            ),
            view="#/settings",
            detected_on=as_of,
        )
    ]
