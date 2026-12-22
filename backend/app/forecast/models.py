"""The forecast router's request and response models.

The pydantic models ``app.api.forecast``'s routes answer with and read
bodies from: the forecast bucket, the history bucket and the backtest,
the correction and its period, the forecast row and its detail, the
snapshot body, the snapshot result and summary, the accuracy measures,
horizon and item-site entries and the accuracy result, the basis,
signal and correction accuracy item-site entries and results, the
override body, the withdrawal body, the override row and the override
proposal counts — each with its docstring, fields, validators,
serializers and comments.  ``app.api.forecast`` imports back the
models it uses.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal, Self

from pydantic import BaseModel, PrivateAttr, model_serializer, model_validator


class ForecastBucket(BaseModel):
    """One 30-day bucket: its boundaries, its statistical quantity,
    and the effective forecast beside it.

    ``quantity`` is the statistical forecast, never changed by any
    override [rule: OVR-4].  ``effective_quantity`` is the sum of the
    bucket's day shares — one day's share of the counted override
    covering each day, else one day's share of the statistical
    quantity — and ``override_days`` how many of the bucket's days an
    override covers, from 0 to the bucket's length.
    """

    bucket_start: date
    bucket_end: date
    quantity: float
    effective_quantity: float
    override_days: int
    signal_quantity: float


class HistoryBucket(BaseModel):
    """One of the 30-day history buckets a forecast was built from.

    The history carries its three fields only — ``bucket_start``,
    ``bucket_end`` and ``quantity``; the effective forecast applies
    to the forecast buckets, never to the history.
    """

    bucket_start: date
    bucket_end: date
    quantity: float


class ForecastBacktest(BaseModel):
    """The winning method's one-bucket-ahead backtest scores.

    ``mae`` is the winner's mean absolute error over the 6 backtest
    buckets — the score the selection chose it by.  ``unseen_mae`` is
    the mean of, per backtest bucket, the absolute error of the
    candidate with the lowest total error on the other five buckets:
    the error the backtest expects on a period it did not choose the
    winner on.  The forecast basis' demand variability is built from
    ``unseen_mae``, not ``mae``.
    """

    mae: float
    unseen_mae: float
    baseline_mae: float
    wape: float | None
    bias: float | None


class ForecastCorrectionPeriod(BaseModel):
    """One forecast bucket the correction proposes a quantity for.

    ``period_start`` and ``period_end`` are the bucket's own
    boundaries, ``quantity`` its statistical forecast and
    ``proposed_quantity`` the correction's proposal for it — the
    nearest end of its row's ``ForecastCorrection`` recent range,
    rounded to 2 decimals.
    """

    period_start: date
    period_end: date
    quantity: float
    proposed_quantity: float


class ForecastCorrection(BaseModel):
    """The correction proposed for one forecast row.

    ``measured_on`` is the forecast-bias exception's detected date
    (the measure's as-of), ``compared_buckets`` how many of the
    item-site's latest forecast periods the measure compared,
    ``effective_total`` and ``actual_total`` the measure's totals
    over them, ``effective_bias`` the measure's bias over them and
    ``recent_periods`` how many of the item-site's latest 30-day
    periods the proposal's range covers, ``recent_low`` and
    ``recent_high`` the lowest and highest quantities sold in those
    periods, each rounded to 2 decimals.  ``periods`` carries one
    ``ForecastCorrectionPeriod`` per forecast bucket without an
    override day and without a demand signal whose forecast lies
    outside that range, in the forecast's order, its
    ``proposed_quantity`` the nearer end of the range, and ``reason``
    the one line of text for the proposal.
    """

    measured_on: date
    compared_buckets: int
    effective_total: float
    actual_total: float
    effective_bias: float
    recent_periods: int
    recent_low: float
    recent_high: float
    periods: list[ForecastCorrectionPeriod]
    reason: str


class ForecastRow(BaseModel):
    """One item-site's forecast: the method, the 12 buckets, the backtest.

    ``total_forecast`` and ``forecast`` are the statistical
    forecast's, unchanged by any override [rule: OVR-4]; beside them,
    ``total_effective_forecast`` is the sum of the buckets'
    ``effective_quantity`` and ``overridden_buckets`` how many of the
    buckets have at least one overridden day.
    """

    item_code: str
    site_code: str
    as_of: date
    demand_class: str
    method: str
    params: dict
    history_buckets: int
    total_forecast: float
    forecast: list[ForecastBucket]
    total_effective_forecast: float
    total_signal_quantity: float
    overridden_buckets: int
    backtest: ForecastBacktest | None
    arithmetic: str
    correction: ForecastCorrection | None = None
    # The route's include_correction parameter for this row: read
    # off the answered row's dict (a key the validation ignores) by
    # the validator below and kept as private state, so it is part
    # of neither the model's fields nor its schema, let alone the
    # answer.
    _include_correction: bool = PrivateAttr(default=False)

    @model_validator(mode="wrap")
    def _remember_include_correction(cls, value, handler):
        """Remember the route's include_correction parameter from
        the answered row's dict, so the serializer can drop the
        correction key while it is false."""
        if isinstance(value, dict):
            include_correction = value.get("include_correction", False)
        else:
            include_correction = getattr(value, "_include_correction", False)
        row = handler(value)
        row._include_correction = bool(include_correction)
        return row

    @model_serializer(mode="wrap")
    def _serialize(self, handler):
        """The row's fields, without ``correction`` while the
        route's ``include_correction`` parameter is false (the key
        stays out of the answer, exactly as before the correction
        existed)."""
        data = handler(self)
        if not self._include_correction:
            data.pop("correction", None)
        return data


class ForecastRowDetail(ForecastRow):
    """A forecast row plus the history buckets it was built from."""

    history: list[HistoryBucket]


class SnapshotCaptureBody(BaseModel):
    """The optional body of POST /api/forecast/snapshots.

    ``as_of`` selects the date to snapshot; absent (or null) the
    shared default as-of date is used. A date later than today is a
    business 422 in FastAPI's validation envelope, exactly like a
    malformed one.
    """

    as_of: date | None = None

    @model_validator(mode="after")
    def _check_as_of(self) -> Self:
        if self.as_of is not None and self.as_of > date.today():
            raise ValueError("as_of must not be later than today")
        return self


class SnapshotResult(BaseModel):
    """The result of a snapshot capture.

    ``created`` is true when rows were stored; for a date that
    already has a snapshot it is false and ``origin``, ``item_sites``
    and ``rows`` describe the stored snapshot.
    """

    as_of: date
    origin: Literal["live", "backfill"]
    created: bool
    item_sites: int
    rows: int


class SnapshotSummary(BaseModel):
    """One stored forecast snapshot: the snapshot-level fields only."""

    as_of: date
    origin: Literal["live", "backfill"]
    item_sites: int
    rows: int
    created_at: datetime


class AccuracyMeasures(BaseModel):
    """The measures over one set of compared snapshot buckets.

    ``forecast_total``, ``wape`` and ``bias`` stay the statistical
    forecast's [rule: OVR-4]; ``effective_total``, ``effective_wape``
    and ``effective_bias`` are the same with each bucket's effective
    quantity — a null stored ``effective_quantity`` reads as its
    ``quantity`` and as not overridden, and the stored
    ``signal_quantity`` (a null one reads as 0) stays in it — in
    place of the statistical one, ``overridden_buckets`` how many
    compared buckets had at least one overridden day, and
    ``value_added`` ``wape`` minus the error of the effective
    forecast before the signals — each bucket's effective quantity
    minus its signal quantity — over the actuals (null when
    ``actual_total`` is 0), positive when the overrides, measured
    alone, moved the forecast nearer the actuals.
    """

    forecast_total: float
    actual_total: float
    wape: float | None
    bias: float | None
    effective_total: float
    effective_wape: float | None
    effective_bias: float | None
    overridden_buckets: int
    value_added: float | None


class AccuracyHorizon(BaseModel):
    """The measures for one horizon (``bucket_index``) plus its count."""

    bucket_index: int
    compared_buckets: int
    forecast_total: float
    actual_total: float
    wape: float | None
    bias: float | None
    effective_total: float
    effective_wape: float | None
    effective_bias: float | None
    overridden_buckets: int
    value_added: float | None


class AccuracyItemSite(BaseModel):
    """One item-site's measures, with its most recent compared method."""

    item_code: str
    site_code: str
    method: str
    compared_buckets: int
    forecast_total: float
    actual_total: float
    wape: float | None
    bias: float | None
    effective_total: float
    effective_wape: float | None
    effective_bias: float | None
    overridden_buckets: int
    value_added: float | None


class AccuracyResult(BaseModel):
    """The realised accuracy of the stored forecast snapshots.

    ``overall`` covers everything compared, ``by_horizon`` carries one
    entry per ``bucket_index`` present, in order, and ``item_sites``
    one entry per item-site (the ``method`` from its most recent
    compared snapshot), ordered by ``actual_total`` descending, then
    ``item_code`` and ``site_code``.  A snapshot bucket is compared
    only when its ``bucket_end`` is on or before ``as_of``; with no
    ``as_of`` the shared default as-of date is used, so demand after
    the latest demand date is unknown, not zero.
    """

    as_of: date
    compared_buckets: int
    overall: AccuracyMeasures
    by_horizon: list[AccuracyHorizon]
    item_sites: list[AccuracyItemSite]


class BasisAccuracyItemSite(BaseModel):
    """One item-site's history-basis measures.

    Only the compared buckets with a stored ``history_quantity`` are
    summed in: ``history_total`` is the sum of their history
    quantities, ``forecast_total`` the sum of their effective
    quantities, ``history_wape`` and ``forecast_wape`` the sums of
    their absolute differences from the actuals over
    ``actual_total`` (null when it is 0), ``history_bias`` and
    ``forecast_bias`` ``history_total`` or ``forecast_total`` minus
    ``actual_total``, over ``actual_total`` (null likewise), and
    ``value_added`` ``history_wape`` minus ``forecast_wape`` —
    positive when the forecast basis was nearer the actuals.
    """

    item_code: str
    site_code: str
    compared_buckets: int
    actual_total: float
    history_total: float
    forecast_total: float
    history_wape: float | None
    forecast_wape: float | None
    history_bias: float | None
    forecast_bias: float | None
    value_added: float | None


class BasisAccuracyResult(BaseModel):
    """The realised value of the stored history basis.

    Only completed snapshot buckets (``bucket_end`` on or before
    ``as_of`` — the shared default as-of date when absent) with a
    stored ``history_quantity`` are compared with the actual demand
    of their range, the same way ``GET /api/forecast/accuracy``
    compares; a bucket whose history is null is left out.
    ``item_sites`` carries one entry per item-site with the same
    measures, ordered by ``actual_total`` descending, then
    ``item_code`` and ``site_code``.
    """

    as_of: date
    compared_buckets: int
    actual_total: float
    history_total: float
    forecast_total: float
    history_wape: float | None
    forecast_wape: float | None
    history_bias: float | None
    forecast_bias: float | None
    value_added: float | None
    item_sites: list[BasisAccuracyItemSite]


class SignalAccuracyItemSite(BaseModel):
    """One item-site's signal measures.

    Only the compared buckets with a stored ``signal_quantity``
    above 0 are summed in: ``before_total`` is each bucket's
    effective quantity minus its signal quantity (the forecast
    before the signals), ``after_total`` its effective quantity,
    ``signal_total`` its signal quantity, ``before_wape`` and
    ``after_wape`` the sums of their absolute differences from the
    actuals over ``actual_total`` (null when it is 0), and
    ``value_added`` ``before_wape`` minus ``after_wape`` — positive
    when the signals moved the forecast nearer the actuals.
    """

    item_code: str
    site_code: str
    compared_buckets: int
    actual_total: float
    before_total: float
    after_total: float
    signal_total: float
    before_wape: float | None
    after_wape: float | None
    value_added: float | None


class SignalAccuracyResult(BaseModel):
    """The realised value of the stored demand signals.

    Only completed snapshot buckets (``bucket_end`` on or before
    ``as_of`` — the shared default as-of date when absent) with a
    stored ``signal_quantity`` above 0 are compared with the actual
    demand of their range, the same way ``GET /api/forecast/accuracy``
    compares; a bucket whose signal is null or 0 is left out.
    ``item_sites`` carries one entry per item-site with the same
    measures, ordered by ``signal_total`` descending, then
    ``item_code`` and ``site_code``.
    """

    as_of: date
    compared_buckets: int
    actual_total: float
    before_total: float
    after_total: float
    signal_total: float
    before_wape: float | None
    after_wape: float | None
    value_added: float | None
    item_sites: list[SignalAccuracyItemSite]


class CorrectionAccuracyItemSite(BaseModel):
    """One item-site's correction measures.

    Only the compared buckets with a stored
    ``proposed_quantity`` are summed in: ``before_total`` is each
    bucket's effective quantity (the forecast before the
    corrections), ``after_total`` its proposed quantity,
    ``before_wape`` and ``after_wape`` the sums of their absolute
    differences from the actuals over ``actual_total`` (null when it
    is 0), ``before_bias`` and ``after_bias`` ``before_total`` or
    ``after_total`` minus ``actual_total``, over ``actual_total``
    (null likewise), and ``value_added`` ``before_wape`` minus
    ``after_wape`` — positive when the corrections would have moved
    the forecast nearer the actuals.
    """

    item_code: str
    site_code: str
    compared_buckets: int
    actual_total: float
    before_total: float
    after_total: float
    before_wape: float | None
    after_wape: float | None
    before_bias: float | None
    after_bias: float | None
    value_added: float | None


class CorrectionAccuracyResult(BaseModel):
    """The realised value of the stored corrections.

    Only completed snapshot buckets (``bucket_end`` on or before
    ``as_of`` — the shared default as-of date when absent) with a
    stored ``proposed_quantity`` are compared with the actual demand
    of their range, the same way ``GET /api/forecast/accuracy``
    compares; a bucket whose proposal is null is left out.
    ``item_sites`` carries one entry per item-site with the same
    measures, ordered by ``actual_total`` descending, then
    ``item_code`` and ``site_code``.
    """

    as_of: date
    compared_buckets: int
    actual_total: float
    before_total: float
    after_total: float
    before_wape: float | None
    after_wape: float | None
    before_bias: float | None
    after_bias: float | None
    value_added: float | None
    item_sites: list[CorrectionAccuracyItemSite]


class OverrideBody(BaseModel):
    """The body of POST /api/forecast/overrides.

    ``period_start`` must be the first day of one of the 12 forecast
    periods at the shared default as-of date; the stored
    ``period_end`` is that period's last day.  Every business
    refusal (a blank or over-long reason, a negative or non-finite
    quantity, a period outside the current horizon, an item-site
    with no statistical forecast) answers 422 with a sentence in
    ``detail``, and nothing is stored.
    """

    item_code: str
    site_code: str
    period_start: date
    quantity: float
    reason: str


class WithdrawalBody(BaseModel):
    """The body of POST /api/forecast/overrides/withdrawals.

    Withdraws the current override of the period: a new
    ``withdrawal`` row with the stored period's dates.  A blank or
    over-long reason answers 422; a withdrawal with nothing to
    withdraw, or for a completed period, answers 409.
    """

    item_code: str
    site_code: str
    period_start: date
    reason: str


class OverrideRow(BaseModel):
    """One stored forecast override or withdrawal, plus ``applies``.

    ``applies`` is true only for an ``override`` row that is the
    current row of its period (the highest ``id`` for that
    item-site and ``period_start``).  ``created_by_name`` is the
    caller's display name as the decision tables store it, through
    the shared ``app.auth.display_name.display_name`` helper — the
    token's username, else its email, else its subject — never null
    on a row the API stored; it stays nullable only for rows written
    out of band.
    """

    id: int
    item_code: str
    site_code: str
    period_start: date
    period_end: date
    kind: Literal["override", "withdrawal"]
    quantity: float | None
    reason: str
    created_by: str
    created_by_name: str | None
    created_at: datetime
    applies: bool


class ForecastOverrideProposalCounts(BaseModel):
    """The current overrides' proposals, counted.

    ``overrides`` the number of current overrides — each period's
    highest-``id`` stored row, when it is an ``override`` [rule:
    OVR-2] [rule: OVR-9] [rule: OVR-13]; ``proposed`` those whose
    stored proposal carries a period for the override's own
    ``period_start`` (the override's proposed period); ``taken``
    those of them whose ``quantity``, rounded to 2 decimals, equals
    that period's ``proposed_quantity``; ``same_direction`` those of
    them for which the override's ``quantity`` minus the period's
    ``quantity`` and the period's ``proposed_quantity`` minus its
    ``quantity`` are both above 0 or both below 0; and
    ``without_proposal`` the current overrides with no stored
    proposal, or none for their period — every override stored before
    the proposals existed among them.  ``proposed`` plus
    ``without_proposal`` equals ``overrides``.
    """

    overrides: int
    proposed: int
    taken: int
    same_direction: int
    without_proposal: int
