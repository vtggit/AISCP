"""The S&OP review router's request and response models.

The pydantic models ``app.api.sop``'s routes answer with and read
bodies from: the review's horizon month, its forecast accuracy, the
drift against the newest stored sign-off — its month and its row —
the stored sign-off row and sign-off, the sign-off proposal's month,
the proposals of every signed month and the sign-off body, the
review's sign-off proposal and the review response, and the
scenarios' baseline, scenario and response — each with its
docstring, fields and validators — beside the review-month shape
``_MONTH`` and the ``_NUL`` the note checks use.
``app.api.sop`` imports back the models it uses and the month shape,
which the sign-off list query checks too.
"""

import re
from datetime import date

from pydantic import BaseModel, ConfigDict, Field, field_validator

# The review-month shape a sign-off body and a list query must carry.
_MONTH = re.compile(r"\d{4}-\d{2}")
_NUL = "\x00"


class SopReviewMonth(BaseModel):
    """One horizon month of the S&OP review."""

    month: str
    demand_units: int
    demand_value: float
    signal_units: float
    supply_units: float
    supply_value: float
    planned_receipts_units: int
    planned_receipts_value: float
    projected_on_hand_units: float
    planned_on_hand_units: float
    sites_short_as_is: list[str]
    sites_short_planned: list[str]
    committed_spend: float
    planned_spend: float
    total_spend: float
    budget: float | None
    remaining: float | None
    over_budget: bool


class SopReviewForecast(BaseModel):
    """The realised accuracy of the stored forecast snapshots."""

    as_of: date
    compared_buckets: int
    wape: float | None
    bias: float | None
    effective_wape: float | None
    effective_bias: float | None
    value_added: float | None
    overridden_buckets: int
    next_month_wape: float | None
    next_month_bias: float | None


class SopReviewSinceSignoffMonth(BaseModel):
    """One horizon month that appears in both the current review and
    the newest stored sign-off's figures: the current value minus the
    stored one of each delta field, null when either value is null,
    missing or not a finite number."""

    month: str
    demand_units_delta: float | None
    demand_value_delta: float | None
    signal_units_delta: float | None
    supply_value_delta: float | None
    planned_receipts_value_delta: float | None
    total_spend_delta: float | None
    budget_delta: float | None


class SopReviewSinceSignoff(BaseModel):
    """The drift of the current review against the newest stored
    sign-off of any month — the review's ``since_signoff`` field,
    ``None`` when no sign-off exists at all.  ``signed_by`` is the
    row's ``actor_name`` (its ``actor`` when that is missing or blank)
    and ``signed_as_of`` the row's figures' ``as_of`` (null when
    absent); ``months`` holds one entry per month in both the review
    and the stored figures' months, in the review's order."""

    signoff_id: int
    signed_month: str
    signed_at: str
    signed_by: str
    signed_as_of: str | None
    months: list[SopReviewSinceSignoffMonth]


class SopSignoffRow(BaseModel):
    """A stored sign-off without its figures."""

    id: int
    month: str
    note: str | None
    actor: str
    actor_name: str | None
    created_at: str


class SopSignoff(SopSignoffRow):
    """One stored sign-off with its figures — the S&OP review answer
    the route computed on the server at sign-off time."""

    figures: dict


class SopSignoffProposalMonth(BaseModel):
    """The stored proposal of one signed month's latest sign-off.

    ``proposed`` is true or false when the stored
    ``figures -> 'signoff_proposal'``'s ``proposed`` is true or false,
    else null — the key absent, the value stored as null, or the
    stored proposal an object missing ``proposed``.
    """

    month: str
    proposed: bool | None


class SopSignoffsProposals(BaseModel):
    """The stored sign-off proposals of every signed month, newest
    month first."""

    signoffs: int
    proposed: int
    not_proposed: int
    without_proposal: int
    months: list[SopSignoffProposalMonth]


class SopSignoffIn(BaseModel):
    """The sign-off body.

    ``month`` is the review month to sign (``YYYY-MM``), ``note`` an
    optional note (at most 500 characters, no NUL bytes — a blank one
    is stored as null) and ``months`` the review's horizon, default 3,
    bounded 1 to 12 inclusive.  Any extra field is refused with 422,
    like every other body in the app.
    """

    model_config = ConfigDict(extra="forbid")

    month: str
    note: str | None = None
    months: int = Field(default=3, ge=1, le=12)

    @field_validator("month")
    @classmethod
    def _month_shape(cls, value: str) -> str:
        if not _MONTH.fullmatch(value):
            raise ValueError("month must match YYYY-MM")
        return value

    @field_validator("note")
    @classmethod
    def _note_bounds(cls, value: str | None) -> str | None:
        if value is not None:
            if len(value) > 500:
                raise ValueError("note must be at most 500 characters")
            if _NUL in value:
                raise ValueError("note must not contain NUL bytes")
        return value


class SopReviewSignoffProposal(BaseModel):
    """The proposal to sign the review month off: the largest
    relative change of the value figures since the newest stored
    sign-off against the effective value of the
    ``sop.signoff_proposal_max_change`` setting, and where the
    largest change was (all null when nothing was compared)."""

    proposed: bool
    max_change: float
    largest_change: float | None
    largest_field: str | None
    largest_month: str | None
    compared_values: int
    since_month: str


class SopReviewResponse(BaseModel):
    """The S&OP review of the horizon months.

    ``signoff_proposal`` is the proposal to sign the month off,
    ``None`` without an earlier sign-off or while the review month
    is already signed off — see the module docstring for its
    fields."""

    as_of: date
    review_month: str
    horizon_months: int
    months: list[SopReviewMonth]
    forecast: SopReviewForecast
    item_sites_without_unit_cost: int
    latest_signoff: SopSignoffRow | None
    since_signoff: SopReviewSinceSignoff | None
    signoff_proposal: SopReviewSignoffProposal | None


class SopScenariosBaseline(BaseModel):
    """The baseline (no-lever) comparison figures over the horizon."""

    demand_value: float
    total_spend: float
    months_over_budget: int
    months_short_planned: int


class SopScenariosScenario(BaseModel):
    """One stored scenario compared against the baseline.

    The figures are null when the scenario answers with an ``error``
    (its levers make the projection raise ``ValueError``, or it carries
    a lever the projection does not accept).
    """

    id: str
    name: str
    service_level: float | None = None
    demand_multiplier: float | None = None
    lead_time_multiplier: float | None = None
    demand_value: float | None = None
    total_spend: float | None = None
    months_over_budget: int | None = None
    months_short_planned: int | None = None
    demand_value_delta: float | None = None
    total_spend_delta: float | None = None
    error: str | None = None


class SopScenariosResponse(BaseModel):
    """The S&OP scenarios comparison of the horizon."""

    as_of: date
    horizon_months: int
    scenarios_total: int
    baseline: SopScenariosBaseline
    scenarios: list[SopScenariosScenario]
