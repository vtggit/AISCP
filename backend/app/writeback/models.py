"""The parameter writeback router's request and response models.

The pydantic models ``app.api.parameter_writeback``'s routes answer
with and read bodies from: the preview row and the preview
response, the audit row, the confirm item and the confirm body with
its 1 to 200 item-site pairs and no duplicate pair, the confirm
values, the confirm result and the confirm response, and the
record's one kind and the record — each with its docstring, fields
and validators.  ``app.api.parameter_writeback`` imports back the
models it uses.
"""

from datetime import datetime
from decimal import Decimal
from typing import Literal, Self

from pydantic import BaseModel, Field, model_validator

_NUL = chr(0)

_MAX_CONFIRM_ITEMS = 200


class ParameterWritebackRow(BaseModel):
    """One preview row: the outstanding writeback — an accepted
    decision (``basis`` "decision"), a DDMRP buffer (``basis``
    "ddmrp") or an excess stop of AIERP-D-231 (``basis`` "excess") —
    the item-site's current parameters and the proposed writeback
    values."""

    item_code: str
    site_code: str
    decision_id: str | None = None
    decided_at: datetime | None = None
    money_at_stake: float | None = None
    source_system: str | None = None
    current_reorder_point: float | None = None
    current_max_qty: float | None = None
    current_order_qty: float | None = None
    proposed_reorder_point: float
    proposed_max_qty: float
    writable: bool
    blocked_reason: str | None = None
    basis: Literal["decision", "ddmrp", "excess"]


class ParameterWritebackPreviewResponse(BaseModel):
    """The response of GET /api/parameter-writeback/preview: the rows
    (money at stake descending, nulls last, then item and site) and
    the totals."""

    rows: list[ParameterWritebackRow]
    count: int
    writable_count: int


class ParameterWriteback(BaseModel):
    """One parameter-writeback audit row (append-only).

    The parameter values are carried as exact decimals: the binary
    floats of the Float columns are rendered through their shortest
    round-trip representation, so 0.1000 comes back exactly 0.1 —
    never a 17-digit binary-float artifact.
    """

    id: str
    item_code: str
    site_code: str
    source_system: str
    decision_id: str | None = None
    before_reorder_point: Decimal | None = None
    before_max_qty: Decimal | None = None
    after_reorder_point: Decimal | None = None
    after_max_qty: Decimal | None = None
    requested_reorder_point: Decimal
    requested_max_qty: Decimal
    outcome: str
    error: str | None = None
    written_by: str
    written_by_name: str | None = None
    written_at: datetime


class ParameterWritebackConfirmItem(BaseModel):
    """One requested item-site pair of the confirm body.

    A NUL byte in either code, or a code over 64 characters, answers
    422 in FastAPI's HTTPValidationError envelope (raised in the
    validator below) instead of reaching the database."""

    item_code: str = Field(..., max_length=64)
    site_code: str = Field(..., max_length=64)

    @model_validator(mode="after")
    def _check_business_rules(self) -> Self:
        for value in (self.item_code, self.site_code):
            if _NUL in value:
                raise ValueError("must not contain NUL bytes")
        return self


class ParameterWritebackConfirmBody(BaseModel):
    """The body of POST /api/parameter-writeback/confirm.

    1 to 200 item-site pairs, no duplicate pair — an empty list, more
    than 200 items, or a duplicate (item_code, site_code) pair
    answers 422 in FastAPI's HTTPValidationError envelope (raised in
    the field constraint and the validator below)."""

    items: list[ParameterWritebackConfirmItem] = Field(
        ..., min_length=1, max_length=_MAX_CONFIRM_ITEMS
    )

    @model_validator(mode="after")
    def _check_no_duplicate_pairs(self) -> Self:
        seen: set[tuple[str, str]] = set()
        for item in self.items:
            pair = (item.item_code, item.site_code)
            if pair in seen:
                raise ValueError("duplicate item_code/site_code pair")
            seen.add(pair)
        return self


class ParameterWritebackConfirmValues(BaseModel):
    """The before or after values of one confirm result: the
    item-site's parameter fields, mirroring the preview's numeric
    shape, serialized as JSON numbers — ``order_qty`` is null when
    the derived value (max minus reorder point) is not positive."""

    reorder_point: float | None
    max_qty: float | None
    order_qty: float | None = None


class ParameterWritebackConfirmResult(BaseModel):
    """One confirm result, in request order.

    ``reason`` is null for a written or unchanged write, "not
    outstanding" or the row's blocked_reason for a skipped pair, and
    the fixed public reason for the failure for a failed write —
    "writer_error" when no fixed phrase fits —
    never the exception's class name, message, or provider
    internals.  ``before`` and ``after`` are null for a skipped or
    failed pair."""

    item_code: str
    site_code: str
    outcome: Literal["written", "unchanged", "failed", "skipped"]
    reason: str | None = None
    before: ParameterWritebackConfirmValues | None = None
    after: ParameterWritebackConfirmValues | None = None


class ParameterWritebackConfirmResponse(BaseModel):
    """The response of POST /api/parameter-writeback/confirm: the
    per-pair results in request order and the outcome counts."""

    results: list[ParameterWritebackConfirmResult]
    written: int
    unchanged: int
    failed: int
    skipped: int


class ParameterWritebackPushRecordKind(BaseModel):
    """One kind of push in the writeback record: the counted
    pushes of that kind (``pushed``), how many of those the ERPs
    read back (``read``), how many of the read ones the ERPs
    kept unchanged (``unchanged``) and ``rate``, ``unchanged /
    read`` rounded to 4 places, null when ``read`` is 0."""

    pushed: int
    read: int
    unchanged: int
    rate: float | None = None


class ParameterWritebackPushRecord(BaseModel):
    """The response of GET /api/parameter-writeback/record: the
    measure of the counted pushes per kind.  The basis decides the
    kind: a counted push is a reorder-point push when its
    ``basis`` is "decision", a buffer push when its ``basis`` is
    "ddmrp", and an excess push when its ``basis`` is "excess".
    AISCP keeps no history of the ERP's values between syncs, so a
    value changed and changed back between two syncs counts as
    unchanged, and an item-site that no sync lists any more is
    never read back."""

    reorder_points: ParameterWritebackPushRecordKind
    buffers: ParameterWritebackPushRecordKind
    excess: ParameterWritebackPushRecordKind
