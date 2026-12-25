"""The supply plan's line builders: each order line of
``GET /api/supply-plan`` (the raw quantity fitted to the supplier's
ordering terms, its value, arrival date and one line of arithmetic),
the line from a DDMRP buffer's order signal, the lower-risk supplier
switch with its reason, one top-up's holding cost, and the supplier
group the lines are summed into.

They read nothing from the database: they build from the in-memory
input the caller passes — a recommendation, the item's terms rows, the
risk rating, the suppliers' and the stored order minimums' rows —
and the router (``app.api.supply_plan``) does the reads and imports
them back under its own names.
"""

from __future__ import annotations

import math
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

from app.api.validation import format_thousands
from app.numeric import finite_number as _number
from app.recommend.order_quantity import MAX_COVER_DAYS, MIN_COVER_DAYS
from app.supply.terms import fit_to_terms, pick_terms_row
from app.units import ceil_units

# The risk level's rank for the lower-risk switch: low the safest,
# then medium, then high the riskiest — a line switches only to a
# supplier of a strictly lower rank.
RISK_RANK = {"low": 0, "medium": 1, "high": 2}


BASIS_LABELS = {
    "eoq": "EOQ",
    "assumed_30_days": "assumed 30 days",
}

# The recommended order quantity stays between 7 and 365 days of
# demand; the label says so when one of the two limits set it.
LIMIT_LABELS = {
    "min_cover": f"held at the {MIN_COVER_DAYS}-day minimum",
    "max_cover": f"held at the {MAX_COVER_DAYS}-day maximum",
}


def basis_label(order_quantity: dict) -> str:
    """What set the recommended order quantity: its basis, and the
    limit that held it when one did, e.g. "EOQ" or "EOQ, held at the
    365-day maximum"."""
    label = BASIS_LABELS.get(order_quantity.get("basis"), "recommended")
    limit = LIMIT_LABELS.get(order_quantity.get("clamped"))
    return label if limit is None else f"{label}, {limit}"


def format_number(value: float | None) -> str:
    """A term value for the arithmetic line: whole numbers without a
    decimal point (25.0 reads "25", 2.5 reads "2.5"), grouped with
    thousands separators from 1,000 upward (2500.0 reads "2,500")."""
    return format_thousands(value)


def arithmetic(
    raw: int,
    label: str,
    terms: dict | None,
    adjustments: list[str],
    quantity: int,
) -> str:
    """The line's one line of arithmetic: the raw quantity with the label
    naming the input that set it — the order quantity's basis label, or
    "shortfall below reorder point" when the suggested quantity exceeds
    the order quantity's units — then the fitted steps: raised to the
    minimum, rounded to the lot (named whenever a lot is set, the
    rounding step was run even when it kept the quantity), capped at the
    maximum — and the fitted quantity, e.g. "raw 246 (EOQ) → raised to
    minimum 300 → rounded to lot 25: 300"."""
    parts = [f"raw {raw} ({label})"]
    if terms is not None:
        if "raised_to_minimum" in adjustments:
            parts.append(
                f"raised to minimum {format_number(terms.get('min_order_qty'))}"
            )
        lot = _number(terms.get("lot_size"))
        if lot is not None and lot > 0:
            parts.append(f"rounded to lot {format_number(terms.get('lot_size'))}")
        if "capped_at_maximum" in adjustments:
            parts.append(
                f"capped at maximum {format_number(terms.get('max_order_qty'))}"
            )
    return " → ".join(parts) + f": {quantity}"


def top_up_holding_cost(
    value: Decimal, holding_rate: float, due_in_days: int
) -> Decimal:
    """One top-up's ``holding_cost``: the value held until the due date
    at the effective holding rate — ``value`` × ``holding_rate`` ×
    ``due_in_days`` / 365, rounded to two places half up."""
    return (
        Decimal(str(value))
        * Decimal(str(holding_rate))
        * Decimal(due_in_days)
        / Decimal(365)
    ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def lower_risk_terms_row(
    rows: list[dict],
    source_system: str | None,
    default_row: dict,
    risk_by_code: dict,
) -> tuple[dict, dict | None]:
    """The terms row the line buys from under the lower-risk switch:
    the default pick, or — when the default pick's supplier is rated
    ``high`` or ``medium`` — the lowest-rated other terms row of the
    same item and source system, ties to the row marked default, then
    the lowest ``supplier_code``.  Returns the chosen row and the
    default pick's rating entry — None while the default pick stands:
    a supplier missing from the rating is never switched to, and a
    default pick whose supplier is missing from the rating, or rated
    ``low``, is never switched away from."""
    default_code = default_row.get("supplier_code")
    default_entry = (
        risk_by_code.get(default_code) if isinstance(default_code, str) else None
    )
    default_rank = (
        RISK_RANK.get(default_entry.get("risk"))
        if isinstance(default_entry, dict)
        else None
    )
    if default_rank is None or default_rank == 0:
        return default_row, None
    best_row = None
    best_key = None
    for row in rows:
        if row is default_row or row.get("source_system") != source_system:
            continue
        entry = risk_by_code.get(row.get("supplier_code"))
        if not isinstance(entry, dict):
            continue
        rank = RISK_RANK.get(entry.get("risk"))
        if rank is None or rank >= default_rank:
            continue
        key = (
            rank,
            0 if row.get("is_default") is True else 1,
            str(row.get("supplier_code") or ""),
        )
        if best_key is None or key < best_key:
            best_row = row
            best_key = key
    if best_row is None:
        return default_row, None
    return best_row, default_entry


def lower_risk_reason(
    default_row: dict,
    default_entry: dict,
    suppliers_by_code: dict,
) -> str:
    """The switched line's ``supplier_reason``: ``Chosen over <name>
    (<Risk> risk: <signs>)`` — the name the default pick's supplier
    name from the suppliers table, else its code, the risk ``High`` or
    ``Medium``, and the signs ``late deliveries`` and/or ``variable
    lead times``, joined by ``", "``."""
    supplier_code = default_row.get("supplier_code")
    name = None
    if isinstance(supplier_code, str):
        supplier = suppliers_by_code.get(supplier_code)
        if isinstance(supplier, dict):
            name = supplier.get("name")
    if not name:
        name = supplier_code if isinstance(supplier_code, str) else "unknown"
    risk_label = str(default_entry.get("risk")).capitalize()
    signs = [
        sign
        for flag, sign in (
            (default_entry.get("late"), "late deliveries"),
            (default_entry.get("variable"), "variable lead times"),
        )
        if flag
    ]
    if not signs:
        signs = ["late deliveries"]
    return f"Chosen over {name} ({risk_label} risk: {', '.join(signs)})"


def buffer_plan_line(
    recommendation: dict,
    as_of: date,
    buffer_row: dict,
    source_system_by_pair: dict[tuple[str, str], str | None],
    terms_by_item: dict[str, list[dict]],
    risk_by_code: dict | None,
    suppliers_by_code: dict,
) -> dict | None:
    """One plan line from one DDMRP buffer's order signal, or None
    when the signal is off: the designated item-site is planned by its
    buffer, not its reorder point — ``due_in_days`` 0 and ``order_by``
    the as-of date, ``raw_quantity`` the row's
    ``suggested_order_units`` fitted to the supplier's terms exactly
    as every line's raw quantity is, ``position_units`` the row's
    ``net_flow`` rounded down to whole units,
    ``reorder_point_units`` the row's ``top_of_yellow``, and the
    arithmetic's label "buffer signal: top of green <top of green>
    minus net flow <net flow>, rounded up" — the net flow rounded to
    one decimal place, the way ``format_number`` writes numbers —
    while the daily demand, supplier choice, terms, lead time,
    arrival, unit cost, value and grouping are those of any line."""
    if not buffer_row.get("order_signal"):
        return None
    item_code = buffer_row.get("item_code")
    site_code = buffer_row.get("site_code")
    if not isinstance(item_code, str) or not isinstance(site_code, str):
        return None

    inputs = recommendation.get("inputs") or {}
    daily = _number(inputs.get("d"))

    source_system = source_system_by_pair.get((item_code, site_code))
    terms_row = pick_terms_row(terms_by_item.get(item_code, []), source_system)
    supplier_reason = None
    if terms_row is not None and risk_by_code is not None:
        default_row = terms_row
        terms_row, default_entry = lower_risk_terms_row(
            terms_by_item.get(item_code, []),
            source_system,
            default_row,
            risk_by_code,
        )
        if default_entry is not None:
            supplier_reason = lower_risk_reason(
                default_row, default_entry, suppliers_by_code
            )
    terms = None
    supplier_code = None
    line_source_system = None
    lead_time = None
    if terms_row is not None:
        supplier_code = terms_row.get("supplier_code")
        line_source_system = terms_row.get("source_system")
        terms = {
            "min_order_qty": _number(terms_row.get("min_order_qty")),
            "lot_size": _number(terms_row.get("lot_size")),
            "max_order_qty": _number(terms_row.get("max_order_qty")),
        }
        lead_time = _number(terms_row.get("lead_time_days"))
    if lead_time is None:
        lead_time = _number(inputs.get("lt"))

    net_flow = _number(buffer_row.get("net_flow"))
    top_of_yellow = _number(buffer_row.get("top_of_yellow"))
    top_of_green = _number(buffer_row.get("top_of_green"))
    suggested = _number(buffer_row.get("suggested_order_units"))
    raw = math.ceil(suggested) if suggested is not None else 0
    label = (
        "buffer signal: top of green "
        f"{format_number(top_of_green)} minus net flow "
        f"{format_number(round(net_flow, 1) if net_flow is not None else None)}, "
        "rounded up"
    )

    order_by = as_of
    arrives_on = (
        order_by + timedelta(days=math.ceil(lead_time))
        if lead_time is not None
        else None
    )

    fitted = fit_to_terms(raw, terms)
    quantity = fitted["quantity"]

    unit_cost = _number(recommendation.get("unit_cost"))
    value = None
    if unit_cost is not None:
        value = (Decimal(str(unit_cost)) * quantity).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        )

    return {
        "item_code": item_code,
        "site_code": site_code,
        "position_units": int(math.floor(net_flow)) if net_flow is not None else 0,
        "reorder_point_units": int(top_of_yellow) if top_of_yellow is not None else 0,
        "daily_demand": daily if daily is not None else 0.0,
        "due_in_days": 0,
        "order_by": order_by,
        "lead_time_days": lead_time,
        "arrives_on": arrives_on,
        "raw_quantity": raw,
        "quantity": quantity,
        "adjustments": fitted["adjustments"],
        "short_of_need": fitted["short_of_need"],
        "terms": terms,
        "unit_cost": unit_cost,
        "value": value,
        "arithmetic": arithmetic(raw, label, terms, fitted["adjustments"], quantity),
        "supplier_code": supplier_code,
        "source_system": line_source_system,
        "supplier_reason": supplier_reason,
        "source": "buffer",
    }


def plan_line(
    recommendation: dict,
    as_of: date,
    horizon_days: int,
    source_system_by_pair: dict[tuple[str, str], str | None],
    terms_by_item: dict[str, list[dict]],
    risk_by_code: dict | None,
    suppliers_by_code: dict,
    buffer_rows: dict | None = None,
) -> dict | None:
    """One plan line from one recommendation, or None when the
    item-site is not in the plan: not status "ok" without a numeric
    recommended order quantity, not due (no positive daily demand above
    the reorder point), or due beyond the horizon.

    With ``buffer_rows`` — the DDMRP plan's rows keyed by (item_code,
    site_code), the ``supply_plan.plan_buffers_by_signal`` setting on
    — a designated item-site whose recommendation has status "ok" is
    instead planned by its buffer: ``buffer_plan_line`` answers its
    one line, or none when the buffer's ``order_signal`` is off,
    whatever the item-site's reorder point says."""
    if recommendation.get("status") != "ok":
        return None
    item_code = recommendation.get("item_code")
    site_code = recommendation.get("site_code")
    if not isinstance(item_code, str) or not isinstance(site_code, str):
        return None
    if buffer_rows is not None:
        buffer_row = buffer_rows.get((item_code, site_code))
        if buffer_row is not None:
            return buffer_plan_line(
                recommendation,
                as_of,
                buffer_row,
                source_system_by_pair,
                terms_by_item,
                risk_by_code,
                suppliers_by_code,
            )
    order_quantity = recommendation.get("order_quantity")
    raw_units = (
        _number(order_quantity.get("order_quantity_units")) if order_quantity else None
    )
    if raw_units is None:
        return None

    on_hand = _number(recommendation.get("on_hand_units"))
    on_order = _number(recommendation.get("on_order_units"))
    reorder_point = _number(recommendation.get("reorder_point_units"))
    if on_hand is None or on_order is None or reorder_point is None:
        return None
    position = on_hand + on_order
    inputs = recommendation.get("inputs") or {}
    daily = _number(inputs.get("d"))
    if position <= reorder_point:
        due = 0
    elif daily is not None and daily > 0:
        due = ceil_units((position - reorder_point) / daily)
    else:
        return None
    if due > horizon_days:
        return None

    suggested = _number(recommendation.get("suggested_order_quantity"))
    raw = max(
        math.ceil(raw_units),
        math.ceil(suggested) if suggested is not None and suggested > 0 else 0,
    )

    source_system = source_system_by_pair.get((item_code, site_code))
    terms_row = pick_terms_row(terms_by_item.get(item_code, []), source_system)
    supplier_reason = None
    if terms_row is not None and risk_by_code is not None:
        default_row = terms_row
        terms_row, default_entry = lower_risk_terms_row(
            terms_by_item.get(item_code, []),
            source_system,
            default_row,
            risk_by_code,
        )
        if default_entry is not None:
            supplier_reason = lower_risk_reason(
                default_row, default_entry, suppliers_by_code
            )
    terms = None
    supplier_code = None
    line_source_system = None
    lead_time = None
    if terms_row is not None:
        supplier_code = terms_row.get("supplier_code")
        line_source_system = terms_row.get("source_system")
        terms = {
            "min_order_qty": _number(terms_row.get("min_order_qty")),
            "lot_size": _number(terms_row.get("lot_size")),
            "max_order_qty": _number(terms_row.get("max_order_qty")),
        }
        lead_time = _number(terms_row.get("lead_time_days"))
    if lead_time is None:
        lead_time = _number(inputs.get("lt"))

    order_by = as_of + timedelta(days=due)
    arrives_on = (
        order_by + timedelta(days=math.ceil(lead_time))
        if lead_time is not None
        else None
    )

    fitted = fit_to_terms(raw, terms)
    quantity = fitted["quantity"]

    unit_cost = _number(recommendation.get("unit_cost"))
    value = None
    if unit_cost is not None:
        value = (Decimal(str(unit_cost)) * quantity).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        )

    label = (
        "shortfall below reorder point"
        if suggested is not None and suggested > raw_units
        else basis_label(order_quantity)
    )
    return {
        "item_code": item_code,
        "site_code": site_code,
        "position_units": int(position),
        "reorder_point_units": int(reorder_point),
        "daily_demand": daily if daily is not None else 0.0,
        "due_in_days": due,
        "order_by": order_by,
        "lead_time_days": lead_time,
        "arrives_on": arrives_on,
        "raw_quantity": raw,
        "quantity": quantity,
        "adjustments": fitted["adjustments"],
        "short_of_need": fitted["short_of_need"],
        "terms": terms,
        "unit_cost": unit_cost,
        "value": value,
        "arithmetic": arithmetic(raw, label, terms, fitted["adjustments"], quantity),
        "supplier_code": supplier_code,
        "source_system": line_source_system,
        "supplier_reason": supplier_reason,
        "source": "reorder_point",
    }


def group_value(lines: list[dict]) -> Decimal:
    """The group's lines' values summed to 0 (a line without a value
    contributes nothing)."""
    return sum(
        (line["value"] for line in lines if line["value"] is not None),
        Decimal(0),
    )


def supplier_group(
    key: tuple[str | None, str | None],
    lines: list[dict],
    suppliers_by_code: dict[str | None, dict],
    minimums_by_pair: dict[tuple[str | None, str | None], object],
) -> dict:
    supplier_code, source_system = key
    supplier = (
        suppliers_by_code.get(supplier_code) if supplier_code is not None else None
    )
    total_value = group_value(lines)
    # The group's stored order minimum, keyed by (source_system,
    # supplier_code) compared exactly as stored — a stored pair never
    # matches a group of another case, system or code — and the
    # shortfall of the total against it, both rounded to cents
    # half-up the way the lines' values are.  Null for every group
    # without a stored minimum: the keys stay out of the response.
    minimum = None
    shortfall = None
    amount = minimums_by_pair.get((source_system, supplier_code))
    if amount is not None:
        minimum = Decimal(str(amount)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        shortfall = (
            minimum - total_value if total_value < minimum else Decimal(0)
        ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    return {
        "supplier_code": supplier_code,
        "source_system": source_system,
        "vendor_code": supplier.get("vendor_code") if supplier else None,
        "name": supplier.get("name") if supplier else None,
        "line_count": len(lines),
        "total_value": total_value,
        "minimum": minimum,
        "shortfall": shortfall,
        "lines": [
            {
                field: line[field]
                for field in (
                    "item_code",
                    "site_code",
                    "position_units",
                    "reorder_point_units",
                    "daily_demand",
                    "due_in_days",
                    "order_by",
                    "lead_time_days",
                    "arrives_on",
                    "raw_quantity",
                    "quantity",
                    "adjustments",
                    "short_of_need",
                    "terms",
                    "unit_cost",
                    "value",
                    "arithmetic",
                    "supplier_reason",
                    "source",
                )
            }
            for line in lines
        ],
    }
