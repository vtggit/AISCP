"""The rows of the exceptions triage list.

The kind order and the title of every kind, the ``ExceptionProposal``
and ``ExceptionRow`` models the sources build (the proposal carries
the record that already answers the row — the item-site's stockout
decision, or, for a failed release, transfer or push, the first
later success of the same audit), and the two date readings the
sources apply: ``as_date`` (a source as-of value as a date, else
None) and ``aware_utc`` (a row timestamp as an aware UTC datetime,
else None), and ``money`` (an amount the row details write: dollars
and cents, thousands separated).  ``app.api.exceptions`` gathers
the rows and answers them.
"""

from datetime import UTC, date, datetime
from typing import Literal

from pydantic import BaseModel, PrivateAttr, model_serializer, model_validator

# The kind order after the severity (the source order, the
# forecast bias standing directly after the expedite lines,
# release awaiting approval directly after the forecast bias and
# transfer awaiting release directly after release awaiting
# approval — the three last among the medium kinds, the S&OP
# sign-off due directly after erp_push_failed, the code clash
# directly after the S&OP sign-off due, the currency mismatch
# directly after the code clash, the cross-ERP opportunity
# directly after the currency mismatch, the supplier risk high
# directly after the cross-ERP opportunity, the sole source
# short directly after the supplier risk high, the order
# below minimum directly after the sole source short, the
# standing grant run directly after the order below minimum
# and the demand basis switch the last kind.  The month over
# budget stands last among them).
KIND_ORDER = {
    "buffer_stocked_out": 0,
    "buffer_critical": 1,
    "stockout_likely": 2,
    "stockout_at_risk": 3,
    "expedite_after_stockout": 4,
    "expedite_late": 5,
    "forecast_bias": 6,
    "release_awaiting_approval": 7,
    "transfer_awaiting_release": 8,
    "release_failed": 9,
    "transfer_failed": 10,
    "erp_push_failed": 11,
    "sop_signoff_due": 12,
    "erp_code_clash": 13,
    "erp_currency_mismatch": 14,
    "cross_erp_opportunity": 15,
    "supplier_risk_high": 16,
    "sole_source_short": 17,
    "order_below_minimum": 18,
    "standing_grant_run": 19,
    "demand_basis_switch": 20,
    "month_over_budget": 21,
}


TITLES = {
    "buffer_stocked_out": "Buffer stocked out",
    "buffer_critical": "Buffer critical",
    "stockout_likely": "Stockout likely",
    "stockout_at_risk": "Stockout at risk",
    "expedite_after_stockout": "Expedite after stockout",
    "expedite_late": "Expedite late",
    "forecast_bias": "Forecast bias",
    "release_awaiting_approval": "Release awaiting approval",
    "transfer_awaiting_release": "Transfer awaiting release",
    "release_failed": "Release failed",
    "transfer_failed": "Transfer failed",
    "erp_push_failed": "ERP push failed",
    "sop_signoff_due": "S&OP sign-off due",
    "erp_code_clash": "Same codes in two ERPs",
    "erp_currency_mismatch": "ERP reports in another currency",
    "cross_erp_opportunity": "Short in one ERP, excess in the other",
    "supplier_risk_high": "High-risk supplier",
    "sole_source_short": "Sole source, short of stock",
    "order_below_minimum": "Order below supplier minimum",
    "standing_grant_run": "Standing grant run needs attention",
    "demand_basis_switch": "Demand basis to review",
    "month_over_budget": "Month over budget",
}


class ExceptionProposal(BaseModel):
    """The record that already answers the row.

    ``record_kind`` is the answering record's kind:
    ``stockout_decision``, the item-site's current decision of the
    ``stockout_decisions`` read model; ``plan_release``,
    ``transfer_release`` and ``parameter_writeback``, the later row
    of the release, transfer or push audit that reached the ERP and
    answered the row's failed one.  ``record_id`` is the record's id
    as text, ``decision`` the record's decision or outcome,
    ``action`` the decision's own (null when the record has none),
    ``recorded_at`` the record's time in UTC, ``recorded_by_name``
    who recorded it (a release's record holds only an account, so
    its name is null) and ``reason`` the one line of text for why
    the record answers the row.
    """

    record_kind: Literal[
        "stockout_decision", "plan_release", "transfer_release", "parameter_writeback"
    ]
    record_id: str
    decision: str
    action: str | None = None
    recorded_at: datetime
    recorded_by_name: str | None = None
    reason: str


class ExceptionRow(BaseModel):
    """One exception: a row of the triage list.

    ``key`` is the stable ``<kind>:<ref>`` identity; ``item_code``
    and ``site_code`` are null when the exception is not
    item-specific; ``view`` is the planner hash that shows it and
    ``detected_on`` the date the exception was detected.
    ``first_seen_on`` is the date the key was first captured (null
    when it has never been captured) and ``new`` is true only when
    ``first_seen_on`` equals the response's as-of date.
    """

    kind: str
    severity: str
    key: str
    item_code: str | None = None
    site_code: str | None = None
    title: str
    detail: str
    view: str
    detected_on: date
    acknowledged: bool = False
    acknowledged_by_name: str | None = None
    acknowledged_at: str | None = None
    snooze_until: date | None = None
    first_seen_on: date | None = None
    new: bool = False
    proposal: ExceptionProposal | None = None
    # The route's include_proposal parameter for this row: read off
    # the answered row's dict (a key the validation ignores) by the
    # validator below and kept as private state, so it is part of
    # neither the model's fields nor its schema, let alone the answer.
    _include_proposal: bool = PrivateAttr(default=False)
    # The ranked stockout row's chance of a stockout, read off the
    # row's dict (a key the validation ignores) by the validator
    # below and kept as private state, so it is part of neither the
    # model's fields nor its schema, let alone the answer.  Only the
    # stockout rows carry one.
    _p_stockout: float | None = PrivateAttr(default=None)

    @model_validator(mode="wrap")
    def _remember_include_proposal(cls, value, handler):
        """Remember the route's include_proposal parameter and the
        ranked stockout row's chance of a stockout from the row's
        dict, so the serializer can drop the proposal key while it
        is false and a dismissal can be judged against the chance."""
        if isinstance(value, dict):
            include_proposal = value.get("include_proposal", False)
            p_stockout = value.get("p_stockout", value.get("_p_stockout"))
        else:
            include_proposal = getattr(value, "_include_proposal", False)
            p_stockout = getattr(value, "_p_stockout", None)
        row = handler(value)
        row._include_proposal = bool(include_proposal)
        try:
            row._p_stockout = None if p_stockout is None else float(p_stockout)
        except (TypeError, ValueError):
            row._p_stockout = None
        return row

    @model_serializer(mode="wrap")
    def _serialize(self, handler):
        """The row's fields, without ``proposal`` while the route's
        ``include_proposal`` parameter is false (the key stays out of
        the answer, exactly as before the proposal existed)."""
        data = handler(self)
        if not self._include_proposal:
            data.pop("proposal", None)
        return data


def as_date(value: object) -> date | None:
    """A source as-of value (date, datetime or ISO string) as a
    date, or None when it carries no date."""
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, str):
        try:
            return date.fromisoformat(value[:10])
        except ValueError:
            return None
    return None


def aware_utc(value: object) -> datetime | None:
    """A row timestamp (datetime or ISO string) as an aware UTC
    datetime, or None when it carries no timestamp.

    A naive timestamp is taken as UTC; the comparison window is a
    UTC timestamp, never the instance time zone.
    """
    if isinstance(value, datetime):
        parsed = value
    elif isinstance(value, str):
        try:
            parsed = datetime.fromisoformat(value)
        except ValueError:
            return None
    else:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=UTC)
    return parsed.astimezone(UTC)


def money(value: float) -> str:
    """An amount as dollars and cents, thousands separated:
    ``$1,800.00``."""
    return f"${value:,.2f}"
