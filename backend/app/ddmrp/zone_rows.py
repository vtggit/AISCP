"""The shared DDMRP zone rows, and the plan built from them.

``ddmrp_zone_rows`` holds the shared row builder of
``GET /api/ddmrp/zones`` and ``GET /api/ddmrp/plan`` — the
buffer-zone rows of every designated item-site — and
``ddmrp_plan_as_of`` answers the DDMRP plan of one date over the
zone rows of that date; ``buffer_managed_pairs`` answers the
designated item-sites the buffers manage — the pairs whose zone row
of ``ddmrp_zone_rows`` has the status "ok".  ``ddmrp_stat_context``
holds the one read of every statistic a DDMRP row is built from, and
``ddmrp_item_site_stats`` the ADU, DLT and demand-class computation
of one item-site from that read.
"""

import math
from datetime import date, timedelta

from app.db.connection import get_cursor
from app.db.read_cache import cached_read
from app.ddmrp.plan import plan_ddmrp
from app.ddmrp.planned_factor import adjustments_by_scope, planned_factor
from app.ddmrp.zones import (
    ADU_WINDOW_KEY,
    ZONE_FIELDS,
    buffer_zones,
    minimum_order_qty,
    setting_value,
)
from app.recommend.reorder import recommendations_for_all
from app.repositories.ddmrp_adjustments_postgres_repository import (
    DdmrpAdjustmentPostgresRepository,
)
from app.repositories.ddmrp_buffers_postgres_repository import (
    DdmrpBufferPostgresRepository,
)
from app.repositories.item_sites_postgres_repository import (
    ItemSitePostgresRepository,
)
from app.repositories.settings_postgres_repository import stored_system_settings
from app.repositories.supplier_terms_postgres_repository import (
    SupplierTermsPostgresRepository,
)
from app.stats.demand import default_as_of, demand_stats_for_all
from app.stats.lead_time import lead_time_stats_for_all
from app.supply.terms import pick_terms_row

_repo = DdmrpBufferPostgresRepository()
_adjustments_repo = DdmrpAdjustmentPostgresRepository()
_item_sites = ItemSitePostgresRepository()


def ddmrp_stat_context(as_of: date | None = None, pairs: tuple | None = None) -> dict:
    """The one read of every statistic a DDMRP row is built from.

        The shared loads of ``ddmrp_zone_rows`` and
        ``GET /api/ddmrp/candidates``, read once per call whatever the
        number of rows: the stored system settings, the
        ``ddmrp.adu_window_days`` window, the demand statistics' default
    as-of date (the given ``as_of`` date, or the demand statistics'
        default as-of date (``app.stats.demand.default_as_of``) when none
        is given), the windowed demand totals (the pair's
        ``demand_events.quantity`` sum in the window ending on that date),
        the demand statistics, the pooled
        lead-time statistics, the reorder recommendations, the stored
        supplier terms and the item_sites rows.  ``pairs`` — a tuple
        of (item_code,
    site_code) pairs — is passed on to the demand statistics' read,
    restricting it to those pairs in SQL; ``None`` (the default) reads
    every pair, as before.
    """
    stored = stored_system_settings()
    window_days = setting_value(stored, ADU_WINDOW_KEY)

    with get_cursor() as cur:
        as_of = as_of if as_of is not None else default_as_of(cur)

    try:
        window_start = as_of - timedelta(days=window_days - 1)
    except OverflowError:
        # An as-of date at the edge of the calendar: the window
        # simply starts on the first calendar day.
        window_start = date.min
    with get_cursor() as cur:
        cur.execute(
            "SELECT item_code, site_code, SUM(quantity) AS total "
            "FROM demand_events "
            "WHERE occurred_on >= %s AND occurred_on <= %s "
            "GROUP BY item_code, site_code",
            (window_start, as_of),
        )
        window_totals = {
            (row["item_code"], row["site_code"]): float(row["total"] or 0.0)
            for row in cur.fetchall()
        }

    terms_by_item: dict[str, list[dict]] = {}
    for row in SupplierTermsPostgresRepository().list():
        terms_by_item.setdefault(str(row.get("item_code") or ""), []).append(row)

    return {
        "stored": stored,
        "window_days": window_days,
        "as_of": as_of,
        "terms_by_item": terms_by_item,
        "window_totals": window_totals,
        "demand_by_pair": {
            (row["item_code"], row["site_code"]): row
            for row in demand_stats_for_all(as_of, pairs=pairs)
        },
        "lead_time_by_item": {
            row["item_code"]: row for row in lead_time_stats_for_all(as_of)
        },
        "recommendation_by_pair": {
            (row["item_code"], row["site_code"]): row
            for row in recommendations_for_all(as_of)
        },
        "item_site_by_key": {
            (row["item_code"], row["site_code"]): row
            for row in _item_sites.list_rows(10**9, 0)
        },
    }


def ddmrp_item_site_stats(context: dict, item_code: str, site_code: str) -> dict:
    """The ADU, DLT and demand class of one item-site.

    The shared computation of ``GET /api/ddmrp/zones`` and
    ``GET /api/ddmrp/candidates``, from the one read of
    ``ddmrp_stat_context``: the ADU is the pair's windowed demand
    total divided by the ``ddmrp.adu_window_days`` window (a
    non-integer window is used whole, never truncated); the DLT is
    the item's pooled observed lead time in days (``dlt_source``
    "observed") or, when the item has no observation in the window,
    the item-site's ``item_sites.master_lead_time_days``
    (``dlt_source`` "master"; both null when neither source exists);
    the demand class is the pair's demand statistics' class (null
    when it has none).
    """
    key = (item_code, site_code)
    adu = context["window_totals"].get(key, 0.0) / context["window_days"]
    demand = context["demand_by_pair"].get(key)
    lead_time = context["lead_time_by_item"].get(item_code)
    if lead_time is not None:
        dlt_days = float(lead_time["mean_days"])
        dlt_source = "observed"
    else:
        item_site = context["item_site_by_key"].get(key)
        master = item_site["master_lead_time_days"] if item_site else None
        dlt_days = float(master) if master is not None else None
        dlt_source = "master" if master is not None else None
    return {
        "adu": adu,
        "dlt_days": dlt_days,
        "dlt_source": dlt_source,
        "demand_class": demand["demand_class"] if demand is not None else None,
    }


def ddmrp_zone_rows(as_of: date | None = None) -> tuple[date, list[dict]]:
    """The DDMRP buffer-zone rows of every designated item-site.

    The shared row builder of ``GET /api/ddmrp/zones`` and
    ``GET /api/ddmrp/plan``: the zones route answers with exactly
    these rows, and the plan route keeps the "ok" ones and enriches
    them with the on-hand and open-supply position.  As of the given
    ``as_of`` date, or the demand statistics' default as-of date
    (``app.stats.demand.default_as_of``) when none is given, one row
    per stored designation, ordered by item_code then
    site_code: the ADU is the sum of the pair's
    ``demand_events.quantity`` in the ``ddmrp.adu_window_days`` days
    ending on that date, divided by that number of days (a
    non-integer window is used whole, never truncated); the DLT is
    the item's pooled observed lead time in days (``dlt_source``
    "observed") or, when the item has no observation in the window,
    the item-site's ``item_sites.master_lead_time_days``
    (``dlt_source`` "master"); the demand class and the coefficient of
    variation (the square root of the statistics' cv2, null when it is
    null) come from the demand statistics and the order cycle days
    from the item-site's recommended order quantity (null when it has
    none).  The status is "no_demand" when the ADU is 0 or the pair
    has no demand statistics, "no_lead_time" when neither DLT source
    exists and "ok" otherwise; only the "ok" rows carry the zone
    fields of ``app.ddmrp.zones.buffer_zones``, the others carry null
    zone fields.  Every row carries ``adu_base`` (the unadjusted ADU)
    and ``adjustment_factor`` (``app.ddmrp.planned_factor.
    planned_factor`` over the stored adjustments and the row's own
    lead time: the average of the factors of the days of the coming
    lead time — the day after the as-of date first, one day per
    lead-time day, a part of a day counted as a day, at least one —
    a day's factor the pair's own item-site adjustment covering it,
    else the all-buffer adjustment covering it, else 1.0), and its
    ``adu`` is ``adu_base`` times that factor — the zones are the
    ``buffer_zones`` of the adjusted ADU, so with no adjustment
    stored every number is the unadjusted one.  Each row's ``moq`` —
    passed to ``buffer_zones`` as its ``moq`` — is the ``min_order_qty``
    of the item's picked supplier terms row (``app.supply.terms.
    pick_terms_row`` over the context's ``terms_by_item`` rows of the
    item and the ``source_system`` of the item-site's row of the
    context's ``item_site_by_key``), None with no item-site row, no
    terms row or a null ``min_order_qty``: the row answers the value
    the zones used, as a float (0.0 when none applies) and rows
    whose zones are not computed carry it null.  The ADU, the DLT
    with its source and the demand class are the shared
    ``ddmrp_item_site_stats`` computation
    ``GET /api/ddmrp/candidates`` uses, and the plan rows
    ``app.ddmrp.snapshots.capture_ddmrp_snapshot`` stores.  Every
    statistic is read once per call — the stored adjustments among
    them, in the single ``list_ending_after`` read of the rows whose
    window ends after the as-of date, the only rows that can cover a
    day of a coming lead-time window — whatever the number of rows,
    and nothing is written.  Returns the as-of date and the rows.

    The stored designations are read first, and the demand
    statistics' read is then asked for the designated pairs only —
    the normalized (item_code, site_code) set of the designations,
    passed on through ``ddmrp_stat_context``'s ``pairs`` — never for
    every pair.
    """
    designations = _repo.list_all()
    pairs = tuple(
        sorted({(buffer["item_code"], buffer["site_code"]) for buffer in designations})
    )
    context = ddmrp_stat_context(as_of, pairs=pairs)
    stored = context["stored"]

    # The stored adjustments grouped by scope, in one read: a stored
    # window of one scope never overlaps a stored window of the same
    # scope (the API answers 409), so a scope covers a day with at
    # most one row.  The all-buffer rows key on (None, None), their
    # stored codes being null; an empty-string code, should one ever
    # be stored straight in the database, keys on its own scope and
    # never collides with the all-buffer one.
    scopes = adjustments_by_scope(_adjustments_repo.list_ending_after(context["as_of"]))

    rows = []
    for buffer in designations:
        item_code = buffer["item_code"]
        site_code = buffer["site_code"]
        key = (item_code, site_code)

        stats = ddmrp_item_site_stats(context, item_code, site_code)
        adu_base = stats["adu"]
        dlt_days = stats["dlt_days"]
        factor = planned_factor(
            scopes, item_code, site_code, context["as_of"], dlt_days
        )
        adu = adu_base * factor
        demand = context["demand_by_pair"].get(key)

        if adu_base == 0.0 or demand is None:
            status = "no_demand"
        elif dlt_days is None:
            status = "no_lead_time"
        else:
            status = "ok"

        cv2 = demand["cv2"] if demand is not None else None
        recommendation = context["recommendation_by_pair"].get(key)
        order_quantity = (
            recommendation.get("order_quantity") if recommendation else None
        )

        moq = None
        item_site = context["item_site_by_key"].get(key)
        if item_site is not None:
            terms_row = pick_terms_row(
                context["terms_by_item"].get(item_code, []),
                item_site.get("source_system"),
            )
            if terms_row is not None:
                moq = terms_row.get("min_order_qty")

        row = {
            "item_code": item_code,
            "site_code": site_code,
            "status": status,
            "adu_base": adu_base,
            "adjustment_factor": factor,
            "adu": adu,
            "adu_window_days": context["window_days"],
            "dlt_days": dlt_days,
            "dlt_source": stats["dlt_source"],
            "demand_class": stats["demand_class"],
            "cv": math.sqrt(cv2) if cv2 is not None else None,
            "order_cycle_days": (
                order_quantity["cover_days"] if order_quantity is not None else None
            ),
        }
        if status == "ok":
            row["moq"] = minimum_order_qty(moq)
            row.update(
                buffer_zones(
                    adu,
                    dlt_days,
                    row["order_cycle_days"],
                    stats["demand_class"],
                    row["cv"],
                    stored,
                    moq=moq,
                )
            )
        else:
            row["moq"] = None
            for field in ZONE_FIELDS:
                row[field] = None
        rows.append(row)

    return context["as_of"], rows


def buffer_managed_pairs(as_of: date | None = None) -> set[tuple[str, str]]:
    """The (item_code, site_code) pairs the buffers manage.

    The pairs whose zone row of ``ddmrp_zone_rows(as_of)`` has the
    status "ok" — the designated item-sites the DDMRP buffer writes:
    the reorder-point list has no row for one, nobody is asked for
    its reorder point, and an earlier decision on it counts in no
    decision summary.  With no stored designation it answers the
    empty set and computes no zones.
    """
    if not _repo.list_all():
        return set()
    _, zone_rows = ddmrp_zone_rows(as_of)
    return {
        (row["item_code"], row["site_code"])
        for row in zone_rows
        if row["status"] == "ok"
    }


@cached_read
def ddmrp_plan_as_of(as_of: date) -> dict:
    """The DDMRP plan as of one date: ``plan_ddmrp`` over the zone
    rows of ``ddmrp_zone_rows(as_of)``.

    Inside a ``read_once()`` block the first call builds the plan,
    and a later call with the same date gets a copy of the first
    result.
    """
    answered_as_of, zone_rows = ddmrp_zone_rows(as_of)
    return plan_ddmrp(answered_as_of, zone_rows)
