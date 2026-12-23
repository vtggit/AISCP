"""The supply plan's request and response models.

The pydantic models ``app.api.supply_plan``'s routes answer with and
read bodies from: the plan's terms, lines, supplier groups, response
and one-page summary, the top-up lines, suppliers and response, the
transfer suggestions and their response, the order-plan release body
and its top-up entries, and the transfer-release body, plan, lines,
groups, unreleasable entries and audit rows — each with its fields,
validators and docstring.  ``app.api.supply_plan`` imports the models
back from this module.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    constr,
    field_validator,
    model_serializer,
    model_validator,
)


class SupplyPlanTerms(BaseModel):
    """A plan line's supplier ordering terms (null when the line has no
    supplier): ``min_order_qty``, ``lot_size`` and ``max_order_qty``,
    each a number or null."""

    min_order_qty: float | None = None
    lot_size: float | None = None
    max_order_qty: float | None = None


class SupplyPlanLine(BaseModel):
    """One item-site's line of the supply plan.

    ``position_units`` is on hand plus on order, ``reorder_point_units``
    the recommendation's reorder point in whole units and
    ``daily_demand`` the recommendation's ``inputs.d``.  ``due_in_days``
    is 0 when the position is at or below the reorder point, else the
    days of demand left above it; ``order_by`` is the as-of plus the due
    days and ``arrives_on`` the ``order_by`` plus the lead time in whole
    days (the supplier terms' ``lead_time_days`` when set, else the
    recommendation's ``inputs.lt``).  ``raw_quantity`` is the larger of
    the recommended order quantity and the suggested order quantity;
    ``quantity``, ``adjustments`` and ``short_of_need`` are the raw
    quantity fitted to the line's ``terms`` with
    ``app.supply.terms.fit_to_terms``.  ``value`` is the quantity times
    the item-site's unit cost, rounded to cents (null without a cost),
    and ``arithmetic`` is the one line of text showing the fitting steps.
    ``supplier_reason`` is null while the line's default supplier pick
    stands, and reads ``Chosen over <name> (<Risk> risk: <signs>)``
    when the ``supply_plan.prefer_lower_risk_supplier`` setting
    switched the line to the lower-risk terms row — the name the
    default pick's supplier name from the suppliers table, else its
    code, the risk ``High`` or ``Medium``, and the signs ``late
    deliveries`` and/or ``variable lead times``.  ``source`` reads
    ``"buffer"`` for a line from a DDMRP buffer's order signal (the
    ``supply_plan.plan_buffers_by_signal`` setting) and
    ``"reorder_point"`` for every other line; every line carries it.
    """

    item_code: str
    site_code: str
    position_units: int
    reorder_point_units: int
    daily_demand: float
    due_in_days: int
    order_by: date
    lead_time_days: float | None = None
    arrives_on: date | None = None
    raw_quantity: int
    quantity: int
    adjustments: list[str]
    short_of_need: bool
    terms: SupplyPlanTerms | None = None
    unit_cost: float | None = None
    value: Decimal | None = None
    arithmetic: str
    supplier_reason: str | None = None
    source: str = "reorder_point"

    @model_serializer(mode="wrap")
    def _serialize_line(self, handler):
        """The line's fields, without ``supplier_reason`` while the
        default pick stands (the field stays out of the response,
        exactly as before the lower-risk supplier switch existed)."""
        data = handler(self)
        if data.get("supplier_reason") is None:
            data.pop("supplier_reason", None)
        return data


class SupplyPlanSupplierGroup(BaseModel):
    """The plan lines of one supplier, ordered by ``due_in_days`` then
    ``item_code`` then ``site_code``.

    ``vendor_code`` and ``name`` come from the suppliers table (null
    when the supplier is not stored).  ``total_value`` is the group's
    lines' values summed (a line without a unit cost contributes zero)
    and is 0 when every line's value is null.  ``minimum`` is the
    stored order minimum of the group's (``source_system``,
    ``supplier_code``) pair — the pair's row of
    ``supplier_order_minimums``, listed once per plan build and
    compared exactly as stored — and ``shortfall`` the minimum minus
    the group's ``total_value`` when the total is below the minimum
    and 0 when it is not; both rounded to cents half-up, the way the
    lines' values are, and serialized the way ``total_value`` is.
    Both are null for every group without a stored minimum — the
    group without a supplier included — and are left out of the
    response, exactly as a line leaves out a null
    ``supplier_reason``.  The lines with no supplier form a single
    final group whose ``supplier_code`` and ``source_system`` are
    null, spanning every source system.
    """

    supplier_code: str | None = None
    source_system: str | None = None
    vendor_code: str | None = None
    name: str | None = None
    line_count: int
    total_value: Decimal
    minimum: Decimal | None = None
    shortfall: Decimal | None = None
    lines: list[SupplyPlanLine]

    @model_serializer(mode="wrap")
    def _serialize_group(self, handler):
        """The group's fields, without ``minimum`` and ``shortfall``
        while the group has no stored minimum (the fields stay out of
        the response, exactly as a line leaves out a null
        ``supplier_reason``)."""
        data = handler(self)
        if data.get("minimum") is None:
            data.pop("minimum", None)
            data.pop("shortfall", None)
        return data


class SupplyPlanResponse(BaseModel):
    """The supply plan as of the resolved as-of date (never null), the
    lines due within ``horizon_days``, grouped by supplier — the
    groups in the order of their earliest ``due_in_days``, then
    ``total_value`` descending, the no-supplier group last.

    ``line_count`` is the plan's lines overall and ``total_value`` their
    values summed (0 when every line's value is null).
    """

    as_of: date
    horizon_days: int
    line_count: int
    total_value: Decimal
    suppliers: list[SupplyPlanSupplierGroup]


class SupplyPlanTopUp(BaseModel):
    """One line of the look-ahead plan taken to top up a supplier group
    that is below its stored minimum: the look-ahead line's
    ``item_code``, ``site_code``, ``due_in_days``, ``order_by``,
    ``quantity``, ``unit_cost`` and ``value``, plus ``holding_cost`` —
    the value held until the due date at the effective
    ``replenishment.holding_rate`` the recommendations use:
    ``value`` × ``holding_rate`` × ``due_in_days`` / 365, rounded to
    two places half up."""

    item_code: str
    site_code: str
    due_in_days: int
    order_by: date
    quantity: int
    unit_cost: float | None = None
    value: Decimal
    holding_cost: Decimal


class SupplyPlanTopUpSupplier(BaseModel):
    """One supplier group of the order plan that has a stored minimum
    and a shortfall above 0, in the plan's group order:
    ``supplier_code``, ``source_system``, ``vendor_code``, ``name``,
    ``minimum``, ``total_value`` and ``shortfall`` as the plan's group
    has them, then the top-up — the look-ahead plan's lines of the same
    supplier and source system due after the horizon with a value and
    not on the excess list, taken by ``due_in_days``, then
    ``item_code``, then ``site_code``, each added until the sum of the
    values taken is at least the shortfall, the line that reaches it
    included and none after it.  ``top_up_value`` is the top-ups'
    values summed (0 with none), ``reaches_minimum`` is true when
    ``total_value`` plus ``top_up_value`` is at least the ``minimum``
    and ``still_short`` the minimum minus the two when that is above
    0, else 0 — the money serialized the way the plan serializes the
    group's ``total_value``, rounded to two places half up.

    ``suggestion`` is the group's order suggestion: ``"wait"`` when no
    line of the group in the horizon plan must be ordered within the
    ``exceptions.order_minimum_due_days`` system setting (the stored
    value, else the registry default — read the way the exceptions
    inbox reads it), ``"add_top_ups"`` when one must be ordered and
    ``reaches_minimum`` is true, and ``"order_anyway"`` when one must
    be ordered and ``reaches_minimum`` is false.  The reason,
    ``suggestion_reason``, is "No line must be ordered within N
    days." for ``"wait"`` (written "within 1 day" when N is 1 and
    "today" when N is 0, a whole N written without decimals) and, when
    a line must be ordered, "<item_code> at <site_code> must be
    ordered by <order_by>, and the top-ups reach the minimum." for
    ``"add_top_ups"`` and "<item_code> at <site_code> must be ordered
    by <order_by>, and the top-ups cannot reach the minimum." for
    ``"order_anyway"`` — the line named the group's first in its order
    whose ``due_in_days`` is at most N, ``order_by`` read
    ``YYYY-MM-DD``."""

    supplier_code: str | None = None
    source_system: str | None = None
    vendor_code: str | None = None
    name: str | None = None
    minimum: Decimal
    total_value: Decimal
    shortfall: Decimal
    top_ups: list[SupplyPlanTopUp]
    top_up_value: Decimal
    reaches_minimum: bool
    still_short: Decimal
    suggestion: Literal["wait", "add_top_ups", "order_anyway"]
    suggestion_reason: str


class SupplyPlanTopUpsResponse(BaseModel):
    """The top-ups of the order plan as of the plan's resolved as-of
    date (never null), for the ``horizon_days`` horizon (1 to 60,
    default 7), for any signed-in user.

    ``lookahead_days`` is the effective
    ``supply_plan.top_up_lookahead_days`` setting — the stored value
    rounded down to a whole number of days, else the default — and
    ``holding_rate`` the effective ``replenishment.holding_rate`` the
    recommendations use.  ``suppliers`` is one entry per supplier group
    of the ``horizon_days`` order plan that has a stored minimum and a
    shortfall above 0, in the plan's group order.  Read-only."""

    as_of: date
    horizon_days: int
    lookahead_days: int
    holding_rate: float
    suppliers: list[SupplyPlanTopUpSupplier]


class TransferSuggestion(BaseModel):
    """One suggested inter-site transfer.

    ``from_site`` gives ``quantity`` to ``to_site`` of the same item
    and ``source_system``: ``quantity`` the smaller of the receiver's
    remaining need and the donor's remaining surplus, in whole units,
    ``unit_cost`` the receiving item-site's, ``value`` the quantity
    times the unit cost to cents (null without a cost),
    ``to_site_need`` the receiver's full need and
    ``from_site_surplus`` the donor's full surplus.  ``arithmetic`` is
    the one line of text naming both numbers, e.g. "site 159 needs 120
    (ROP 400 \u2212 position 280); site 154 holds 300 beyond ROP +
    order quantity; move 120".
    """

    item_code: str
    source_system: str
    from_site: str
    to_site: str
    quantity: int
    unit_cost: float | None = None
    value: Decimal | None = None
    to_site_need: int
    from_site_surplus: int
    arithmetic: str


class TransferSuggestionsResponse(BaseModel):
    """The transfer suggestions as of the resolved as-of date (never
    null), ordered by ``value`` descending (the suggestions without a
    value last), then ``item_code``.

    ``suggestion_count`` is the suggestions' count and ``total_value``
    their values summed (0 when every suggestion's value is null).
    """

    as_of: date
    suggestion_count: int
    total_value: Decimal
    suggestions: list[TransferSuggestion]


class SupplyPlanSummaryResponse(BaseModel):
    """The one-page summary of the 7-day supply plan (the plan's
    resolved as-of, never null).

    ``horizon_days`` is the plan's horizon (7); ``line_count`` and
    ``total_value`` are the plan's own, the way
    ``SupplyPlanResponse`` answers them for the same builder's
    call, and ``supplier_count`` is the plan's supplier groups with
    a non-null ``supplier_code`` (the no-supplier group never
    counts).  ``transfer_count`` and ``transfer_value`` are the
    transfer suggestions' ``suggestion_count`` and ``total_value``,
    the way ``TransferSuggestionsResponse`` answers them for the
    same builder's call.  ``transfers_in_flight`` is the number of
    the rows ``TransferReleasePostgresRepository.list_in_flight``
    returns whose ``erp_status`` is null or none of "Released",
    "Completed", "Canceled" or "Missing" — the rows still awaiting the ERP's
    release — and ``transfers_awaiting_release`` how many of those
    are at least the ``exceptions.release_approval_days`` system
    setting (default 3) old by ``updated_at``, the exact cutoff
    inclusive, a missing or out-of-range stored value falling back
    to the registry default.
    """

    as_of: date
    horizon_days: int
    line_count: int
    total_value: Decimal
    supplier_count: int
    transfer_count: int
    transfer_value: Decimal
    transfers_in_flight: int
    transfers_awaiting_release: int


_NUL = chr(0)


class OrderPlanTopUpEntry(BaseModel):
    """One chosen top-up of the order-plan release body: the supplier,
    the item and the site — exactly the keys the top-up suggestions
    hold.  ``supplier_code`` is 1 to 255 characters and ``item_code``
    and ``site_code`` are 1 to 64 characters, all without NUL bytes, and any
    extra field is refused with 422, like every other body in the app.
    """

    model_config = ConfigDict(extra="forbid")

    supplier_code: constr(min_length=1, max_length=255)
    item_code: constr(min_length=1, max_length=64)
    site_code: constr(min_length=1, max_length=64)


class OrderPlanReleaseIn(BaseModel):
    """The order-plan release body.

    ``horizon_days`` is the supply-plan horizon (1 to 60, default 7),
    ``supplier_codes`` the non-empty list of up to 50 supplier codes —
    each 1 to 255 characters, no NUL bytes — ``top_ups`` the (default
    empty) list of at most 200 chosen top-ups — each exactly
    ``supplier_code``, ``item_code`` and ``site_code`` — ``supplier_code``
    1 to 255 characters and the other two 1 to 64 characters, all
    without NUL bytes, repeated entries counting once, and
    each entry's ``supplier_code`` one of ``supplier_codes`` (a code
    that is not is refused with 422, naming that code) — and
    ``confirm`` the preview/confirm flag (default false).  Any extra
    field is refused with 422, like every other body in the app; a
    missing body is 422 by request validation.
    """

    model_config = ConfigDict(extra="forbid")

    horizon_days: int = Field(default=7, ge=1, le=60)
    supplier_codes: list[constr(min_length=1, max_length=255)] = Field(
        min_length=1, max_length=50
    )
    top_ups: list[OrderPlanTopUpEntry] = Field(default_factory=list, max_length=200)
    confirm: bool = False

    @field_validator("supplier_codes")
    @classmethod
    def _no_nul_bytes(cls, codes: list[str]) -> list[str]:
        if any(_NUL in code for code in codes):
            raise ValueError("a supplier code must not contain NUL bytes")
        return codes

    @model_validator(mode="after")
    def _top_ups_named_and_counted(self) -> OrderPlanReleaseIn:
        named = set(self.supplier_codes)
        seen: set[tuple[str, str, str]] = set()
        for entry in self.top_ups:
            for field in ("supplier_code", "item_code", "site_code"):
                if _NUL in getattr(entry, field):
                    raise ValueError(f"{field} must not contain NUL bytes")
            key = (entry.supplier_code, entry.item_code, entry.site_code)
            if key in seen:
                continue  # repeated entries count once
            if entry.supplier_code not in named:
                raise ValueError(
                    f"top-up supplier code {entry.supplier_code!r} is not "
                    "one of the named supplier codes"
                )
            seen.add(key)
        if len(seen) > 200:
            raise ValueError("at most 200 top-ups may be named")
        return self


class TransferReleaseEntry(BaseModel):
    """One chosen transfer suggestion: the item and the two sites.

    The request never carries a quantity — the quantity comes from
    the suggestion the entry matches.  Any extra field is refused
    with 422, like every other body in the app.
    """

    model_config = ConfigDict(extra="forbid")

    item_code: constr(min_length=1, max_length=64)
    from_site: constr(min_length=1, max_length=64)
    to_site: constr(min_length=1, max_length=64)


class TransferReleaseIn(BaseModel):
    """The transfer release body.

    ``transfers`` is a non-empty list of up to 50 chosen transfer
    suggestions — each string 1 to 64 characters without NUL bytes,
    one entry per distinct suggestion (two entries with the same
    (item_code, from_site, to_site) are refused) — and ``confirm``
    the preview/confirm flag (default false).  Any extra field is
    refused with 422, like every other body in the app; a missing
    body is 422 by request validation.
    """

    model_config = ConfigDict(extra="forbid")

    transfers: list[TransferReleaseEntry] = Field(min_length=1, max_length=50)
    confirm: bool = False

    @model_validator(mode="after")
    def _no_nul_no_duplicates(self) -> TransferReleaseIn:
        seen: set[tuple[str, str, str]] = set()
        for entry in self.transfers:
            for field in ("item_code", "from_site", "to_site"):
                if _NUL in getattr(entry, field):
                    raise ValueError(f"{field} must not contain NUL bytes")
            key = (entry.item_code, entry.from_site, entry.to_site)
            if key in seen:
                raise ValueError(
                    "one entry per distinct suggestion: (item_code, "
                    "from_site, to_site) is repeated"
                )
            seen.add(key)
        return self


class TransferReleaseLine(BaseModel):
    """One line of one transfer release group, exactly as sent to
    Acumatica: the item and the suggested quantity in whole units."""

    item_code: str
    quantity: int


class TransferReleaseGroup(BaseModel):
    """One (from_site, to_site) group of the transfer release plan.

    ``outcome``, ``reference_nbr``, ``from_warehouse_code``,
    ``to_warehouse_code`` and ``error`` are null in the bare plan and
    in the preview with an incomplete Acumatica configuration; the
    preview fills them from the client's per-order result, a confirm
    from its batch — and for an ``exists`` outcome whose current plan
    lines no longer match the stored snapshot of the origin, the
    group keeps the outcome but not the existing order's reference
    number (null) and carries the stale-lines error instead.
    """

    origin: str
    from_site: str
    to_site: str
    lines: list[TransferReleaseLine]
    outcome: str | None = None
    reference_nbr: str | None = None
    from_warehouse_code: str | None = None
    to_warehouse_code: str | None = None
    error: str | None = None


class TransferReleaseUnreleasable(BaseModel):
    """One requested entry that is not released: the entry's item and
    sites with the reason — no longer suggested, or a source system
    other than Acumatica."""

    item_code: str
    from_site: str
    to_site: str
    reason: str


class TransferReleasePlan(BaseModel):
    """The transfer release plan with the per-group Acumatica outcomes
    on top.

    ``as_of`` is the as-of snapshot the current suggestions were read
    at (never null), ``groups`` the (from_site, to_site) groups with
    their lines in request order, and ``unreleasable`` the requested
    entries that are no longer suggested or come from a source system
    other than Acumatica.
    """

    as_of: date
    groups: list[TransferReleaseGroup]
    unreleasable: list[TransferReleaseUnreleasable]


class TransferReleaseRow(BaseModel):
    """One stored transfer_releases audit row, every column of it."""

    id: int
    origin: str
    from_site_code: str
    to_site_code: str
    from_warehouse_code: str | None
    to_warehouse_code: str | None
    reference_nbr: str | None
    outcome: str
    error: str | None
    line_count: int
    lines: list[TransferReleaseLine]
    actor: str
    actor_name: str | None
    created_at: str
    updated_at: str
    erp_status: str | None
    erp_status_checked_at: str | None
