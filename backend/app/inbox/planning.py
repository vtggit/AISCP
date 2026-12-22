"""The planning rows of the exceptions triage list.

The rows the planning sources build: one per DDMRP buffer whose
``on_hand_status`` is "stocked_out" or "critical" (``ddmrp_rows``),
one per ranked stockout-risk row whose category is "likely" or
"at_risk" (``stockout_rows``, naming the oldest of the item-site's
waiting orders, when given, at the end of its detail) and one per
expedite line whose
reasons name "after_stockout" or "late" (``expedite_rows``, with the
source's as-of date).  ``app.api.exceptions`` gathers the rows and
answers them.
"""

from datetime import date

from app.inbox.rows import TITLES, ExceptionRow, as_date


def _whole_pct(probability: object) -> int | None:
    """A 0..1 probability as a whole percent (0.83 -> 83)."""
    try:
        value = float(probability)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None
    return int(round(value * 100))


def ddmrp_rows(as_of: date, plan_rows: list[dict]) -> list[ExceptionRow]:
    """The exception rows of the DDMRP plan's buffer rows."""
    rows: list[ExceptionRow] = []
    for plan_row in plan_rows:
        status = plan_row.get("on_hand_status")
        if status == "stocked_out":
            kind = "buffer_stocked_out"
        elif status == "critical":
            kind = "buffer_critical"
        else:
            continue
        item_code = plan_row.get("item_code")
        site_code = plan_row.get("site_code")
        ref = f"{item_code}/{site_code}"
        on_hand = plan_row.get("on_hand")
        pct = plan_row.get("on_hand_pct_of_red")
        if pct is None:
            detail = f"on hand {on_hand:g}"
        else:
            detail = f"on hand {on_hand:g} ({pct:g}% of top of red)"
        rows.append(
            ExceptionRow(
                kind=kind,
                severity="high" if status == "stocked_out" else "medium",
                key=f"{kind}:{ref}",
                item_code=item_code,
                site_code=site_code,
                title=TITLES[kind],
                detail=detail,
                view="#/buffers",
                detected_on=as_of,
            )
        )
    return rows


def stockout_rows(
    source_rows: list[dict], waiting: dict | None = None
) -> list[ExceptionRow]:
    """The exception rows of the ranked stockout-risk rows.

    ``waiting`` is the answer of ``app.recommend.waiting_orders``,
    when given: a row whose item-site it carries waiting orders for
    ends its detail with "; order <order_nbr> waits for approval in
    the ERP", naming the oldest of them by its first day
    (``released_on``)."""
    rows: list[ExceptionRow] = []
    for row in source_rows:
        if not isinstance(row, dict):
            continue
        category = row.get("category")
        if category == "likely":
            kind = "stockout_likely"
        elif category == "at_risk":
            kind = "stockout_at_risk"
        else:
            continue
        item_code = row.get("item_code")
        site_code = row.get("site_code")
        ref = f"{item_code}/{site_code}"
        projected = as_date(row.get("projected_stockout_on"))
        pct = _whole_pct(row.get("p_stockout"))
        if projected is not None:
            if pct is None:
                detail = f"projected stockout {projected.isoformat()}"
            else:
                detail = f"projected stockout {projected.isoformat()}, {pct}% chance"
        elif pct is None:
            detail = "no projected stockout date"
        else:
            detail = f"no projected stockout date, {pct}% chance"
        order_nbr = _oldest_waiting_order(waiting, item_code, site_code)
        if order_nbr is not None:
            detail += f"; order {order_nbr} waits for approval in the ERP"
        rows.append(
            ExceptionRow(
                kind=kind,
                severity="high" if category == "likely" else "medium",
                key=f"{kind}:{ref}",
                item_code=item_code,
                site_code=site_code,
                title=TITLES[kind],
                detail=detail,
                view="#/queue?kind=stockout",
                detected_on=as_date(row.get("as_of")),
                p_stockout=row.get("p_stockout"),
            )
        )
    return rows


def _oldest_waiting_order(
    waiting: dict | None, item_code: object, site_code: object
) -> str | None:
    """The oldest waiting order's number for one item-site, or None.

    The oldest by ``released_on`` — the first day — among the
    orders ``waiting`` carries for the item-site, in the order
    given breaking a tie of days; a malformed ``waiting`` or entry
    names nothing, and never raises."""
    if not isinstance(waiting, dict):
        return None
    orders = waiting.get((item_code, site_code))
    if not isinstance(orders, (list, tuple)):
        return None
    best: tuple[date, int] | None = None
    best_order: str | None = None
    for index, order in enumerate(orders):
        if not isinstance(order, dict):
            continue
        order_nbr = order.get("order_nbr")
        if not isinstance(order_nbr, str) or not order_nbr:
            continue
        released_on = as_date(order.get("released_on"))
        rank = (released_on if released_on is not None else date.max, index)
        if best is None or rank < best:
            best = rank
            best_order = order_nbr
    return best_order


def expedite_rows(payload: dict) -> tuple[date | None, list[ExceptionRow]]:
    """The exception rows of the expedite lines, with the source's
    as-of date."""
    as_of = as_date(payload.get("as_of"))
    rows: list[ExceptionRow] = []
    for line in payload.get("lines") or []:
        reasons = line.get("reasons") or []
        if "after_stockout" in reasons:
            kind = "expedite_after_stockout"
        elif "late" in reasons:
            kind = "expedite_late"
        else:
            continue
        order_nbr = line.get("order_nbr")
        line_nbr = line.get("line_nbr")
        ref = f"{order_nbr}/{line_nbr}"
        open_units = line.get("open_units")
        days_late = line.get("days_late")
        if days_late is None:
            detail = f"{open_units:g} units"
        else:
            detail = f"{open_units:g} units, {days_late} days late"
        rows.append(
            ExceptionRow(
                kind=kind,
                severity="high" if "after_stockout" in reasons else "medium",
                key=f"{kind}:{ref}",
                item_code=line.get("item_code"),
                site_code=line.get("site_code"),
                title=TITLES[kind],
                detail=detail,
                view="#/expedite",
                detected_on=as_of,
            )
        )
    return as_of, rows
