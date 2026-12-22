"""The request and response models of the aggregate router's routes.

The eighteen models of ``app.api.aggregate`` — the projection's
site groups, the spend view against the stored budgets, the
deferral candidates, the release body and plan with its audit
rows, and the release tracking view — live here, and the router
imports back the ones its routes name.
"""

from decimal import Decimal

from pydantic import BaseModel, ConfigDict, model_serializer


class ProjectionGroupKey(BaseModel):
    """The grouping dimension and its code."""

    dimension: str
    code: str


class ProjectionBucket(BaseModel):
    """One calendar-month bucket of one site's projection."""

    month: str
    projected_demand_units: int
    projected_supply_units: float
    projected_on_hand_units: float
    projected_shortfall: bool
    projected_demand_value: float
    projected_supply_value: float
    signal_units: float
    planned_receipts_units: int
    planned_receipts_value: float
    planned_on_hand_units: float
    planned_shortfall: bool


class ProjectionGroup(BaseModel):
    """One site's projection: its buckets and its item-sites without a unit cost."""

    group: ProjectionGroupKey
    buckets: list[ProjectionBucket]
    item_sites_without_unit_cost: int


class SpendMonth(BaseModel):
    """One calendar month of the spend view against the stored budget."""

    month: str
    committed_spend: float
    planned_spend: float
    total_spend: float
    budget: float | None
    remaining: float | None
    over_budget: bool


class SpendAgainstBudget(BaseModel):
    """The monthly spend of the projection against the stored budgets."""

    months: list[SpendMonth]
    item_sites_without_unit_cost: int


class DeferralCandidate(BaseModel):
    """One planned order arriving in an over-budget month."""

    item_code: str
    site_code: str
    quantity: int
    value: float
    cover_days_if_deferred: float | None
    would_stock_out: bool
    suggested: bool
    cumulative_suggested_value: float


class DeferralMonth(BaseModel):
    """One over-budget month and the deferrals estimated for it."""

    month: str
    overrun: float
    suggested_value: float
    uncovered: float
    next_month: str
    next_month_total_after: float | None
    next_month_over_after: bool
    candidates: list[DeferralCandidate]


class DeferralCandidates(BaseModel):
    """The deferral candidates of the over-budget months of the horizon."""

    months: list[DeferralMonth]


class ReleaseIn(BaseModel):
    """The release body: the month and the confirm flag.

    Any extra field is refused with 422, like every other body in the
    app; a missing body is 422 by request validation.
    """

    model_config = ConfigDict(extra="forbid")

    month: str
    confirm: bool = False


class ReleaseLine(BaseModel):
    """One line of one release group, exactly as sent to Acumatica.

    The monetary fields are exact decimals — the planned order's
    values, never binary floats — rendered as decimal strings in the
    JSON body.  ``source`` is the order plan line's source —
    ``buffer`` or ``reorder_point`` — or ``top_up`` for a chosen
    top-up's line; a line with no source — the aggregate release's
    lines and the snapshots stored before the field — leaves it out
    of the answer, the way the plan line's null ``supplier_reason``
    is left out.
    """

    item_code: str
    quantity: int
    unit_cost: Decimal
    value: Decimal
    source: str | None = None

    @model_serializer(mode="wrap")
    def _serialize_line(self, handler):
        """The line's fields, without ``source`` while it is null —
        the aggregate release's lines and a snapshot stored before
        the field answer exactly as before."""
        data = handler(self)
        if data.get("source") is None:
            data.pop("source", None)
        return data


class ReleaseGroup(BaseModel):
    """One (site, supplier) group of the release plan.

    ``outcome``, ``warehouse_code``, ``vendor_code``, ``order_nbr`` and
    ``error`` are null in the bare plan and after a preview with an
    incomplete Acumatica configuration; the preview fills them from
    the client's per-order result, a confirm from its batch.
    """

    site_code: str
    supplier_code: str
    origin: str
    lines: list[ReleaseLine]
    value: Decimal
    outcome: str | None = None
    warehouse_code: str | None = None
    vendor_code: str | None = None
    order_nbr: str | None = None
    error: str | None = None


class UnreleasableItem(BaseModel):
    """One planned order whose item-site has no supplier in history."""

    item_code: str
    site_code: str
    reason: str


class ReleasePlan(BaseModel):
    """The release plan with the per-group Acumatica outcomes on top."""

    month: str
    groups: list[ReleaseGroup]
    unreleasable: list[UnreleasableItem]
    total_value: Decimal
    acumatica_available: bool | None = None


class PlanReleaseRow(BaseModel):
    """One stored plan_releases audit row, every column of it."""

    id: int
    month: str
    site_code: str
    supplier_code: str
    origin: str
    warehouse_code: str | None
    vendor_code: str | None
    order_nbr: str | None
    outcome: str
    error: str | None
    line_count: int
    value: Decimal
    lines: list[ReleaseLine]
    actor: str
    created_at: str
    updated_at: str


class ReleaseTrackingLine(BaseModel):
    """One order line as Acumatica reports it.

    ``order_qty`` and ``received_qty`` are the ordered and the on-
    receipt (``QtyOnReceipts``) quantities, and ``promised`` the
    line's promised date as an ISO calendar date, or null.  ``source``
    is the stored source of the release row's line of the same
    ``item_code`` — ``buffer``, ``reorder_point`` or ``top_up``
    — and stays out of the answer, the way a line without
    ``item_description`` does, when the stored line carries no
    source or the release stored no line for the item.
    """

    item_code: str
    warehouse_code: str | None
    order_qty: float
    received_qty: float
    completed: bool
    cancelled: bool
    promised: str | None
    item_description: str | None = None
    source: str | None = None


class ReleaseTrackingOrder(BaseModel):
    """One released order with its tracking state as of today.

    ``state`` is one of ``late``, ``awaiting_approval``,
    ``partially_received``, ``open``, ``received``, ``cancelled``,
    ``missing``, in that priority order.  ``days_waiting`` is the
    whole days since the order's ERP date while it is on hold — null
    when it is not on hold — and ``days_late`` is today minus the
    earliest late line's expected date — null unless the state is
    ``late``.  ``expected_on`` is the earliest expected date of the
    lines that are active, not completed and short of receipt, as an
    ISO date, null when there is no such line, and
    ``promise_is_default`` is true when that earliest line's promise
    is the ERP default, false when it is the supplier's own date —
    both null together with ``expected_on``, judged from the
    supplier performance read like Expedite (absent from the
    order, and from the body, only when that read is refused — an
    as_of after the server's today, which the route never asks
    for).  ``checked_at`` is the instant the order was last read
    back from the ERP, as an ISO-8601 datetime, null when it was
    never read back — set only in the answer from the stored state,
    after a failed read, where every order is classified from what
    its release row holds; a live answer carries the field not at
    all.  ``value`` is the release row's exact decimal, rendered as
    a decimal string in the JSON body.
    """

    order_nbr: str
    state: str
    month: str | None
    site_code: str | None
    supplier_code: str | None
    warehouse_code: str | None
    vendor_code: str | None
    released_at: str | None
    actor: str | None
    value: Decimal | None
    status: str | None
    hold: bool | None
    promised_on: str | None
    days_waiting: int | None
    days_late: int | None
    lines: list[ReleaseTrackingLine]
    supplier_name: str | None = None
    expected_on: str | None = None
    promise_is_default: bool | None = None
    checked_at: str | None = None


class ReleaseTrackingCounts(BaseModel):
    """The fixed state counts of the tracking view.

    Exactly these four keys, each an integer, no more and no fewer:
    ``partly_received`` counts the ``partially_received`` state.
    """

    awaiting_approval: int
    late: int
    partly_received: int
    received: int


class ReleaseTrackingView(BaseModel):
    """The tracking view of every released order as of ``as_of``.

    When the answer comes from the stored state — a failed read of
    Acumatica — it also carries ``erp_error``, the reason
    ("Acumatica configuration is incomplete", or the client's own
    message), and ``checked_at``, the time of the newest read-back
    over all released orders, as an ISO-8601 datetime, null when no
    order was ever read back; every order then carries its own
    ``checked_at``, null when that order was never read back.  A
    live answer carries none of these fields.
    """

    as_of: str
    orders: list[ReleaseTrackingOrder]
    counts: ReleaseTrackingCounts
    erp_error: str | None = None
    checked_at: str | None = None
