"""The supplier rows of the exceptions triage list.

The rows the supplier sources build: one per entry of the supplier
risk rating whose ``risk`` is "high" (``supplier_risk_high_rows``),
one per sole-source item of a high-risk supplier that no other
supplier holds terms for and that is short of its bridge stock
(``sole_source_short_rows``) and one per supplier group of the
order plan whose order comes in below its stored minimum and a line
is due within the ``exceptions.order_minimum_due_days`` setting
(``order_below_minimum_rows``).  ``app.api.exceptions`` gathers the
rows and answers them.
"""

import math
import numbers
from decimal import Decimal

from app.ddmrp.zones import setting_value
from app.inbox.rows import TITLES, ExceptionRow, as_date
from app.numeric import finite_number

# The exceptions.order_minimum_due_days system setting: how many
# days out a line of an order below its supplier's minimum may be
# due and the order is still an exception (a missing or
# out-of-range stored value falls back to the registry default).
ORDER_MINIMUM_DUE_DAYS_KEY = "exceptions.order_minimum_due_days"


def supplier_risk_high_rows(answer: dict) -> list[ExceptionRow]:
    """The supplier_risk_high rows of the supplier risk rating.

    One row per rating entry whose ``risk`` is "high": kind
    "supplier_risk_high" (medium), the key
    "supplier_risk_high:<supplier_code>", ``item_code`` and
    ``site_code`` null, title "High-risk supplier", the detail
    "<name> is the only supplier of <N> item(s) and <reasons>."
    (the name the entry's ``supplier_name``, else its
    ``supplier_code``, N the entry's ``sole_source_items``, written
    "item" when it is 1, and the reasons "delivers late" when the
    entry is ``late`` and "has variable lead times" when it is
    ``variable``, joined by " and " when both), view "#/suppliers"
    and ``detected_on`` the answer's ``as_of``.  A row whose fields
    are not what the rating reports contributes nothing — nothing
    here can raise on a hostile row (never a 500).
    """
    if not isinstance(answer, dict):
        return []
    detected_on = as_date(answer.get("as_of"))
    if detected_on is None:
        return []
    suppliers = answer.get("suppliers")
    if not isinstance(suppliers, list):
        return []
    rows: list[ExceptionRow] = []
    for entry in suppliers:
        if not isinstance(entry, dict) or entry.get("risk") != "high":
            continue
        supplier_code = entry.get("supplier_code")
        if not isinstance(supplier_code, str) or not supplier_code:
            continue
        name = entry.get("supplier_name")
        if not isinstance(name, str) or not name:
            name = supplier_code
        count = entry.get("sole_source_items")
        if isinstance(count, bool) or not isinstance(count, int) or count < 0:
            continue
        items = "1 item" if count == 1 else f"{count} items"
        reasons = []
        if entry.get("late"):
            reasons.append("delivers late")
        if entry.get("variable"):
            reasons.append("has variable lead times")
        detail = f"{name} is the only supplier of {items}"
        if reasons:
            detail += f" and {' and '.join(reasons)}"
        detail += "."
        rows.append(
            ExceptionRow(
                kind="supplier_risk_high",
                severity="medium",
                key=f"supplier_risk_high:{supplier_code}",
                item_code=None,
                site_code=None,
                title=TITLES["supplier_risk_high"],
                detail=detail,
                view="#/suppliers",
                detected_on=detected_on,
            )
        )
    return rows


def _whole_text(value: object) -> str:
    """A number's text, a whole number's trailing ``.0`` dropped."""
    if isinstance(value, bool) or not isinstance(value, numbers.Real):
        return str(value)
    try:
        number = float(value)
    except (TypeError, ValueError, OverflowError):
        return str(value)
    if number.is_integer():
        return str(int(number))
    return str(value)


def sole_source_short_rows(answer: dict) -> list[ExceptionRow]:
    """The sole_source_short rows of the second-source answer.

    One row per entry whose ``supplier_risk`` is "high", whose
    ``candidates`` hold no candidate with a ``basis`` of "terms"
    and whose ``bridge_short_units`` is a number above 0: kind
    "sole_source_short", severity "high" when the entry has no
    candidates at all and "medium" otherwise, the key
    "sole_source_short:<item_code>", the entry's ``item_code`` and
    ``site_code`` null, title "Sole source, short of stock", the
    detail "<item_code> comes only from <name>, rated high risk,
    and no other supplier has terms for it. Holding <bridge_units>
    units would cover <bridge_days> days; on hand is short by
    <bridge_short_units>." (the name the entry's ``supplier_name``,
    else its ``supplier_code``) plus " Suppliers of similar items
    to approach: <N>." when the entry has N candidates, or " No
    supplier of similar items found." when it has none, view
    "#/suppliers" and ``detected_on`` the answer's ``as_of``.  A
    row whose fields are not what the answer reports contributes
    nothing — nothing here can raise on a hostile row (never a
    500).
    """
    if not isinstance(answer, dict):
        return []
    detected_on = as_date(answer.get("as_of"))
    if detected_on is None:
        return []
    items = answer.get("items")
    if not isinstance(items, list):
        return []
    rows: list[ExceptionRow] = []
    for entry in items:
        if not isinstance(entry, dict) or entry.get("supplier_risk") != "high":
            continue
        item_code = entry.get("item_code")
        if not isinstance(item_code, str) or not item_code:
            continue
        supplier_code = entry.get("supplier_code")
        if not isinstance(supplier_code, str) or not supplier_code:
            continue
        name = entry.get("supplier_name")
        if not isinstance(name, str) or not name:
            name = supplier_code
        candidates = entry.get("candidates")
        if not isinstance(candidates, list):
            candidates = []
        if any(
            isinstance(candidate, dict) and candidate.get("basis") == "terms"
            for candidate in candidates
        ):
            continue
        short_units = finite_number(entry.get("bridge_short_units"))
        if short_units is None or short_units <= 0:
            continue
        bridge_units = finite_number(entry.get("bridge_units"))
        bridge_days = finite_number(entry.get("bridge_days"))
        if bridge_units is None or bridge_days is None:
            continue
        detail = (
            f"{item_code} comes only from {name}, rated high risk, "
            f"and no other supplier has terms for it. Holding "
            f"{_whole_text(bridge_units)} units would cover "
            f"{_whole_text(bridge_days)} days; on hand is short by "
            f"{_whole_text(short_units)}."
        )
        if candidates:
            detail += f" Suppliers of similar items to approach: {len(candidates)}."
        else:
            detail += " No supplier of similar items found."
        rows.append(
            ExceptionRow(
                kind="sole_source_short",
                severity="high" if not candidates else "medium",
                key=f"sole_source_short:{item_code}",
                item_code=item_code,
                site_code=None,
                title=TITLES["sole_source_short"],
                detail=detail,
                view="#/suppliers",
                detected_on=detected_on,
            )
        )
    return rows


def _money(value: float) -> str:
    """A number as dollars and cents, thousands separated:
    ``$1,800.00``."""
    return f"${value:,.2f}"


def _plan_money(value: object) -> float | None:
    """A plan amount (int, float or Decimal) as a finite float, None
    for anything else — the plan answers its money as Decimals, which
    ``finite_number`` does not take."""
    if isinstance(value, bool) or not isinstance(value, (numbers.Real, Decimal)):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError, OverflowError):
        return None
    return number if math.isfinite(number) else None


def order_below_minimum_rows(
    stored_settings: dict | None, plan: object
) -> list[ExceptionRow]:
    """The order_below_minimum rows of the order plan's answer.

    One row per supplier group of the plan that carries a
    ``minimum`` and a ``shortfall`` above 0 and holds a line whose
    ``due_in_days`` is at most the
    ``exceptions.order_minimum_due_days`` system setting (the
    stored value when it is a number within the setting's bounds,
    else the registry default — a failed settings read reads the
    default too): kind "order_below_minimum", severity "high" when
    one of the group's lines has a ``due_in_days`` of 0, else
    "medium", the key
    "order_below_minimum:<source_system>:<supplier_code>",
    ``item_code`` and ``site_code`` null, title "Order below
    supplier minimum", the detail "The order to <name> comes to
    <total_value>, <shortfall> below its minimum of <minimum>;
    <item_code> at <site_code> must be ordered by <order_by>."
    (the name the group's ``name``, else its ``supplier_code``; the
    line named the group's first — its lines are ordered by
    ``due_in_days``, then item, then site — the amounts dollars and
    cents with thousands separators, ``order_by`` read
    ``YYYY-MM-DD``), view "#/orders" and ``detected_on`` the
    plan's ``as_of`` (the plan's ``as_of`` is the rows'
    ``detected_on`` only, never the response's ``as_of``).  A group
    without a supplier has no minimum, so it never qualifies, and a
    group whose fields are not what the plan reports contributes
    nothing — nothing here can raise on a hostile row (never a
    500).
    """
    due_days = setting_value(stored_settings, ORDER_MINIMUM_DUE_DAYS_KEY)
    if not isinstance(plan, dict):
        return []
    detected_on = as_date(plan.get("as_of"))
    if detected_on is None:
        return []
    suppliers = plan.get("suppliers")
    if not isinstance(suppliers, list):
        return []
    rows: list[ExceptionRow] = []
    for group in suppliers:
        if not isinstance(group, dict):
            continue
        supplier_code = group.get("supplier_code")
        if not isinstance(supplier_code, str) or not supplier_code:
            continue
        source_system = group.get("source_system")
        if not isinstance(source_system, str) or not source_system:
            continue
        total_value = _plan_money(group.get("total_value"))
        minimum = _plan_money(group.get("minimum"))
        shortfall = _plan_money(group.get("shortfall"))
        if total_value is None or minimum is None or shortfall is None:
            continue
        if shortfall <= 0:
            continue
        lines = group.get("lines")
        if not isinstance(lines, list) or not lines:
            continue
        first_line = lines[0]
        if not isinstance(first_line, dict):
            continue
        item_code = first_line.get("item_code")
        site_code = first_line.get("site_code")
        if not isinstance(item_code, str) or not item_code:
            continue
        if not isinstance(site_code, str) or not site_code:
            continue
        order_by = as_date(first_line.get("order_by"))
        if order_by is None:
            continue
        due_in = [
            _plan_money(line.get("due_in_days"))
            for line in lines
            if isinstance(line, dict)
        ]
        if not any(due is not None and due <= due_days for due in due_in):
            continue
        severity = "high" if any(due == 0 for due in due_in) else "medium"
        name = group.get("name")
        if not isinstance(name, str) or not name:
            name = supplier_code
        detail = (
            f"The order to {name} comes to {_money(total_value)}, "
            f"{_money(shortfall)} below its minimum of "
            f"{_money(minimum)}; {item_code} at {site_code} must be "
            f"ordered by {order_by.isoformat()}."
        )
        rows.append(
            ExceptionRow(
                kind="order_below_minimum",
                severity=severity,
                key=f"order_below_minimum:{source_system}:{supplier_code}",
                item_code=None,
                site_code=None,
                title=TITLES["order_below_minimum"],
                detail=detail,
                view="#/orders",
                detected_on=detected_on,
            )
        )
    return rows
