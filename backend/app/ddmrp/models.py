"""The DDMRP router's request and response models.

The pydantic models ``app.api.ddmrp``'s routes answer with and read
bodies from: the stored buffer designation and its body, the DELETE
query pair, the zone row and response, the plan row and response
that keep the zones route's adjustment fields, the performance row
and response, the candidate row and response, the stored adjustment
factor and its body, the adjustment proposal and the proposals
response, and the record — each with its docstring, fields,
validators and comments.  ``app.api.ddmrp`` imports back the models
it uses, and the query pair as ``_BufferKey``.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Annotated, Self

from pydantic import (
    BaseModel,
    Field,
    WithJsonSchema,
    field_validator,
    model_validator,
)

from app.ddmrp.plan import DdmrpPlanResponse, DdmrpPlanRow

_NUL = chr(0)

#: The factor field's OpenAPI shape: a decimal number with an
#: explicit precision and scale (12 significant digits, 6 of them
#: after the point) — the decimal the API validates (strictly above
#: 0, at most 10) and the zone rows apply; the table stores it with
#: full double-precision fidelity.
_FACTOR_DECIMAL_SCHEMA = {
    "type": "number",
    "format": "decimal",
    "precision": 12,
    "scale": 6,
}


class DdmrpBuffer(BaseModel):
    """One stored DDMRP buffer designation for an item-site."""

    item_code: str
    site_code: str
    designated_by: str
    designated_by_name: str | None = None
    designated_at: datetime
    note: str | None = None


class DdmrpBufferBody(BaseModel):
    """The body of PUT /api/ddmrp/buffers.

    Every business rule is a model validation, so a rejected body
    answers 422 in FastAPI's HTTPValidationError envelope, exactly like
    a malformed one.
    """

    item_code: str = Field(..., max_length=64)
    site_code: str = Field(..., max_length=64)
    note: str | None = None

    @model_validator(mode="after")
    def _check_business_rules(self) -> Self:
        for value in (self.item_code, self.site_code, self.note):
            if value is not None and _NUL in value:
                raise ValueError("must not contain NUL bytes")
        return self


class BufferKey(BaseModel):
    """The DELETE query pair; a NUL byte in either code answers 422 in
    FastAPI's HTTPValidationError envelope (raised in the dependency
    below)."""

    item_code: str = Field(..., max_length=64)
    site_code: str = Field(..., max_length=64)

    @model_validator(mode="after")
    def _check_business_rules(self) -> Self:
        for value in (self.item_code, self.site_code):
            if _NUL in value:
                raise ValueError("must not contain NUL bytes")
        return self


class DdmrpZoneRow(BaseModel):
    """One designated item-site's DDMRP buffer zones.

    The zone fields (those of ``app.ddmrp.zones.buffer_zones``) are
    null for a row whose status is not "ok".  ``adu_base`` is the
    unadjusted ADU and ``adjustment_factor`` the planned factor of
    the row's own lead time: the average of the factors of the days
    of the coming lead time (the day after the as-of date first, one
    day per lead-time day, a part of a day counted as a day, at
    least one; a day's factor the pair's own item-site adjustment
    covering it, else the all-buffer adjustment covering it, else
    1.0); ``adu`` is ``adu_base`` times that factor, and the zone
    fields are the ``buffer_zones`` of the adjusted ADU, with ``moq``
    the value they took as their minimum order quantity (0.0 when
    none applied, null with the other zone fields for a row whose
    zones are not computed).
    """

    item_code: str
    site_code: str
    status: str
    adu_base: float
    adjustment_factor: float
    adu: float
    adu_window_days: float
    dlt_days: float | None
    dlt_source: str | None
    demand_class: str | None
    cv: float | None
    order_cycle_days: float | None
    lead_time_category: str | None
    lead_time_factor: float | None
    variability_category: str | None
    variability_factor: float | None
    red_base: float | None
    red_safety: float | None
    red: float | None
    yellow: float | None
    green: float | None
    top_of_red: int | None
    top_of_yellow: int | None
    top_of_green: int | None
    moq: float | None
    arithmetic: str | None


class DdmrpZoneResponse(BaseModel):
    """The zones of every designated item-site, as of one date."""

    as_of: date
    rows: list[DdmrpZoneRow]


class DdmrpPlanRowWithAdjustment(DdmrpPlanRow):
    """A plan row that keeps the fields the zones route added to
    the shared zone row: ``adu_base`` (the unadjusted ADU) and
    ``adjustment_factor`` (the planned factor of the row's own lead
    time, the average of the factors of the days of the coming lead
    time, as the zones route computes it), so the
    plan route returns them without omission.  The zones route's own
    fields — its ``moq`` included — pass through with the shared
    zone rows the plan row is built from; the ``moq`` field carries
    no JSON schema of its own, so the plan route's documented answer
    shape stays the one of its declared fields."""

    adu_base: float
    adjustment_factor: float
    moq: Annotated[float | None, WithJsonSchema(None)]


class DdmrpPlanResponseWithAdjustment(DdmrpPlanResponse):
    """The DDMRP plan, with the adjustment-factor fields on every row."""

    rows: list[DdmrpPlanRowWithAdjustment]


class DdmrpPerformanceRow(BaseModel):
    """One item-site's observed plan status over the window.

    ``days_observed`` is the number of the window's days the pair has a
    ``ddmrp_status_snapshots`` row for, and the percentages are the
    shares of those observed days in each planning zone (``red_pct``,
    ``yellow_pct``, ``green_pct``, ``over_pct``) and on-hand status
    (``stocked_out_pct``, ``critical_pct``), each rounded to one
    decimal place.
    """

    item_code: str
    site_code: str
    days_observed: int
    red_pct: float
    yellow_pct: float
    green_pct: float
    over_pct: float
    stocked_out_pct: float
    critical_pct: float


class DdmrpPerformanceResponse(BaseModel):
    """The DDMRP plan status of every captured buffer, over one window.

    ``from`` and ``to`` bound the window of ``days`` days ending on the
    latest ``snapshot_on`` (both null when no snapshot row exists), and
    ``rows`` carries one row per item-site with a snapshot in the
    window, ordered by the red share descending, then item_code and
    site_code.
    """

    from_date: date | None = Field(default=None, alias="from")
    to: date | None = None
    rows: list[DdmrpPerformanceRow] = Field(default_factory=list)


class DdmrpCandidateRow(BaseModel):
    """One DDMRP buffer candidate item-site.

    An "A" or "B" class item-site of the as-of ABC pool that has no
    stored row in ``ddmrp_buffers``.  ``demand_class`` is null when
    the pair has no demand statistics, and ``dlt_days`` with its
    ``dlt_source`` are null when neither lead time source exists —
    the same nullability as the zones route's shared statistics,
    which the qualification rules keep out of the answered rows.
    """

    item_code: str
    site_code: str
    abc_class: str
    annual_value: float
    demand_class: str | None
    adu: float
    dlt_days: float | None
    dlt_source: str | None
    reason: str


class DdmrpCandidateResponse(BaseModel):
    """The DDMRP buffer candidates, as of one date.

    The rows are ordered by ``annual_value`` descending, then
    ``item_code``, then ``site_code``.
    """

    as_of: date
    rows: list[DdmrpCandidateRow]


class DdmrpAdjustment(BaseModel):
    """One stored DDMRP adjustment factor.

    ``item_code`` and ``site_code`` are both null for an adjustment
    that applies to every stored buffer, and both set for one of
    them.  ``factor`` (a decimal strictly above 0 and at most 10)
    scales the average daily usage between ``start_on`` and ``end_on``
    (inclusive).
    """

    id: str
    item_code: str | None
    site_code: str | None
    start_on: date
    end_on: date
    factor: float = Field(json_schema_extra=_FACTOR_DECIMAL_SCHEMA)
    note: str | None
    created_by: str
    created_by_name: str | None
    created_at: datetime


class DdmrpAdjustmentBody(BaseModel):
    """The body of POST /api/ddmrp/adjustments.

    ``item_code`` and ``site_code`` are both absent (an adjustment
    for every stored buffer) or both given (one item-site).  Every
    business rule is a model validation, so a rejected body answers
    422 in FastAPI's HTTPValidationError envelope, exactly like a
    malformed one.
    """

    item_code: str | None = Field(default=None, max_length=64)
    site_code: str | None = Field(default=None, max_length=64)
    start_on: date
    end_on: date
    factor: float = Field(
        gt=0,
        le=10,
        description=(
            "The adjustment factor, a decimal number strictly greater "
            "than 0 and at most 10."
        ),
        json_schema_extra=_FACTOR_DECIMAL_SCHEMA,
    )
    note: str | None = None

    @field_validator("factor", mode="before")
    @classmethod
    def _factor_is_a_decimal_value(cls, value):
        """The factor is a decimal value: a JSON number.

        A string, a boolean or any other non-numeric value answers
        422; the gt/le bounds apply to the number itself.
        """
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise ValueError("factor must be a decimal number")
        return value

    @model_validator(mode="after")
    def _check_business_rules(self) -> Self:
        if (self.item_code is None) != (self.site_code is None):
            raise ValueError(
                "item_code and site_code must both be given or both be absent"
            )
        for value in (self.item_code, self.site_code):
            if value == "":
                raise ValueError("item_code and site_code must not be empty")
        for value in (self.item_code, self.site_code, self.note):
            if value is not None and _NUL in value:
                raise ValueError("must not contain NUL bytes")
        if self.end_on < self.start_on:
            raise ValueError("end_on must not be before start_on")
        return self


class DdmrpAdjustmentProposal(BaseModel):
    """One proposed adjustment factor for one forecast period.

    ``start_on`` and ``end_on`` are the period's ``bucket_start`` and
    ``bucket_end``, ``forecast_daily`` is the period's
    counted quantity — its correction's ``proposed_quantity`` when
    the correction names the period, else its ``effective_quantity``
    — divided by the period's days (inclusive), ``uncorrected_daily``
    is the period's ``effective_quantity`` over its days when it
    counts with a proposed quantity and null otherwise, and
    ``factor`` is ``forecast_daily`` over the buffer's ``adu_base``,
    rounded to 2 decimals and held between 0.05 and 10.
    ``existing_factor`` is the factor of the stored adjustment that
    covers ``start_on`` (the pair's own adjustment first, else the
    all-buffer one, else null).
    """

    item_code: str
    site_code: str
    start_on: date
    end_on: date
    adu_base: float
    forecast_daily: float
    uncorrected_daily: float | None
    factor: float
    existing_factor: float | None


class DdmrpAdjustmentProposalsResponse(BaseModel):
    """The planned DDMRP adjustment factors, as of one date.

    ``threshold`` is the ``ddmrp.adjustment_proposal_threshold``
    share that applied and ``periods`` the number of forecast periods
    scanned per buffered item-site.
    """

    as_of: date
    threshold: float
    periods: int
    proposals: list[DdmrpAdjustmentProposal] = Field(default_factory=list)


class DdmrpAdjustmentRecord(BaseModel):
    """The measure of the ``ddmrp_adjustment_proposals`` record.

    Over every record row: ``saved`` counts the rows,
    ``with_proposal`` those whose ``proposed_factor`` is not null,
    and of those ``taken`` the rows whose ``factor`` is within 0.005
    of ``proposed_factor``, ``below`` those lower by more and
    ``above`` those higher by more — so
    ``taken + below + above = with_proposal``.
    """

    saved: int
    with_proposal: int
    taken: int
    below: int
    above: int
