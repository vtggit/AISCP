"""The month-over-budget rows of the exceptions triage list.

The rows the budgets source of the exceptions list builds: one per
month of the answer of
``app.aggregate.spend.spend_against_budget`` whose ``month`` is a
YYYY-MM label, whose ``over_budget`` is true and whose overrun
counts at least one cent (``month_over_budget_rows``), in the
order of the months.
``app.api.exceptions`` gathers the rows and answers them.
"""

from __future__ import annotations

import math
import re
from datetime import date

from app.inbox.rows import TITLES, ExceptionRow, money
from app.models.purchase_budgets import MONTH_PATTERN
from app.numeric import finite_number

# The month label of the answer's months: the same YYYY-MM the
# stored budgets are keyed by.
_MONTH = re.compile(MONTH_PATTERN)


def _counts_in_cents(overrun: float) -> bool:
    """Whether an overrun — the total spend minus the budget —
    counts in cents: positive and rounding to at least one cent, an
    overrun that rounds to no cent none.  A subtraction that
    overflowed the float range is not what the answer reports and
    raises no row."""
    if not math.isfinite(overrun) or overrun <= 0:
        return False
    cents = overrun * 100
    if not math.isfinite(cents):
        return True
    return round(cents) > 0


def _whole_cents(value: float) -> int | None:
    """The whole cents of a finite amount: ``round(value * 100)``
    while that product stays in the float range, else None (the
    amount is beyond any cent count)."""
    cents = value * 100
    if not math.isfinite(cents):
        return None
    return round(cents)


def _within_budget(committed: float, budget: float) -> bool:
    """Whether the orders already placed are within the budget, the
    amounts counted in cents: while the committed spend is not
    above the budget at all it is within it, and above it the two
    cent counts decide — a committed spend beyond any cent count is
    not within."""
    if committed <= budget:
        return True
    committed_cents = _whole_cents(committed)
    budget_cents = _whole_cents(budget)
    if committed_cents is None or budget_cents is None:
        return False
    return committed_cents <= budget_cents


def month_over_budget_rows(view: object, *, today: date) -> list[ExceptionRow]:
    """The month_over_budget rows of a spend-against-budget answer.

    One row per month of the answer's ``months`` whose
    ``month`` is a YYYY-MM label, whose ``over_budget`` is true and
    whose overrun — the ``total_spend`` minus the ``budget`` —
    counts at least one cent (an overrun that rounds to no cent
    raises no row), in the order of the months: kind
    "month_over_budget" (medium), the key
    "month_over_budget:<YYYY-MM>", ``item_code`` and ``site_code``
    null, title "Month over budget", the detail "Projected purchases
    for <month> come to <total>, <over> over the budget of
    <budget>." (the amounts dollars and cents with thousands
    separators, the overrun the total spend minus the budget) going
    on with "<planned> of that is planned orders, which can still be
    deferred." while the orders already placed — the
    ``committed_spend`` — are within the budget, the amounts
    counted in cents, and with "The orders already placed come to
    <committed>, so deferring planned ones is not enough." while
    they are not, view "#/aggregate" and ``detected_on`` the given
    ``today``.  A month whose fields are not what the answer
    reports contributes nothing — nothing here can raise on a
    hostile month, an amount beyond the float range included (never
    a 500).
    """
    if not isinstance(view, dict):
        return []
    months = view.get("months")
    if not isinstance(months, list):
        return []
    rows: list[ExceptionRow] = []
    for entry in months:
        if not isinstance(entry, dict):
            continue
        month = entry.get("month")
        if not isinstance(month, str) or not _MONTH.fullmatch(month):
            continue
        committed = finite_number(entry.get("committed_spend"))
        planned = finite_number(entry.get("planned_spend"))
        total = finite_number(entry.get("total_spend"))
        budget = finite_number(entry.get("budget"))
        if None in (committed, planned, total, budget):
            continue
        if entry.get("over_budget") is not True:
            continue
        overrun = total - budget
        if not _counts_in_cents(overrun):
            continue
        detail = (
            f"Projected purchases for {month} come to {money(total)}, "
            f"{money(overrun)} over the budget of {money(budget)}."
        )
        if _within_budget(committed, budget):
            detail += (
                f" {money(planned)} of that is planned orders, which can "
                "still be deferred."
            )
        else:
            detail += (
                f" The orders already placed come to "
                f"{money(committed)}, so deferring planned ones is not "
                "enough."
            )
        rows.append(
            ExceptionRow(
                kind="month_over_budget",
                severity="medium",
                key=f"month_over_budget:{month}",
                item_code=None,
                site_code=None,
                title=TITLES["month_over_budget"],
                detail=detail,
                view="#/aggregate",
                detected_on=today,
            )
        )
    return rows
