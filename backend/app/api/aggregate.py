"""Site-grouped roll-forward projection of the recommendable portfolio.

``GET /api/aggregate/projection`` answers with the site groups of
``app.aggregate.projection.aggregate_projection`` over consecutive
calendar-month buckets starting from the month of ``as_of`` (the
current server date when omitted).  ``GET /api/aggregate/spend``
answers with the monthly spend view of the same projection against
the stored per-month purchase budgets (
``app.aggregate.spend.spend_against_budget``): per month the summed
``committed_spend`` (every group's projected supply value) and
``planned_spend`` (its planned receipts value), their total, the
stored budget of the month (null without one), the remaining amount
and whether the total spend exceeds the budget.  ``GET
/api/aggregate/deferrals`` answers with the deferral candidates of
the over-budget months (
``app.aggregate.deferral.deferral_candidates``): for each month whose
total spend exceeds its stored budget, the planned orders arriving in
that month, ordered with the orders that would not stock out first by
cover descending then value descending and then the stock-out ones by
cover descending, suggested in that order while the suggested value
is still below the overrun (an order that would stock out, or has
value 0, is never suggested), with the overrun, the suggested value,
the still-uncovered amount and the estimate of the following month's
total spend and budget status after the suggested deferrals — a
deferral is estimated one month at a time and later months are not
re-planned.  It accepts no pagination parameters: every candidate of
the requested month(s) comes back in a single response.  The three
routes are read-only: they perform a fixed number of reads and write
nothing, and the excess threshold is not applied.  All are Bearer-
authenticated by the mount-time gate like the other routers.

422 when ``as_of`` is after the current server date (the projection
rolls forward from the current on-hand, so a future as-of is invalid),
when ``months`` is outside 1 to 12 inclusive, or when a lever — the
optional ``service_level``, ``demand_multiplier`` or
``lead_time_multiplier`` query parameters, with exactly the meaning
``POST /api/scenarios/simulate`` gives them — is out of range or its
scaled inputs overflow the reorder formula.

``POST /api/aggregate/release`` takes ``{"month": "YYYY-MM",
"confirm": false}`` and answers with the release plan of
``app.aggregate.release.plan_release`` — the baseline plan's planned
orders of the month (no levers), grouped one draft PO per (site,
supplier) pair with each group's first free origin tag (a count
right after the month when the plain tag is taken), lines and value,
the
orders whose item-site has no supplier in its purchase-line history as
``unreleasable`` and the total value — with the Acumatica outcome of
each group on top.  A bad month, a missing body or an extra field is
422, as is a ``ValueError`` from ``plan_release``.  A preview
(``confirm`` false or absent, any signed-in user) answers the plan
with ``acumatica_available`` false and null outcomes and codes when
the Acumatica configuration is incomplete (no client call), and
otherwise calls ``preview_draft_purchase_orders`` once, copying each
group's ``outcome``, ``warehouse_code``, ``vendor_code``, ``order_nbr``
and ``error``; an Acumatica auth or transport failure is 502.  A
confirm (``confirm`` true) is checked in order — a non-admin gets 403
(``require_admin``), a second confirm while one is running gets 409
(the whole release holds a PostgreSQL advisory lock, ``pg_try_advisory_
lock`` on a fixed key, on its own connection held for the duration and
released in a ``finally``, so the guarantee holds across several API
worker processes), incomplete Acumatica configuration gets 503,
switched-off writes get 409 saying writes are off, and the taken
tags of the plan's month are re-read under the lock, a tag another
release has taken since the plan was built refusing the confirm
409 naming that order, with nothing written — and then writes
one ``pending`` ``plan_releases`` row per group (the caller's username
as actor, the group's exact lines), calls
``create_draft_purchase_orders`` once with every group, and updates
each row to the group's outcome (``created``, ``exists`` or ``error``)
with its order number, codes and error, returning the plan with each
group's outcome.  An Acumatica auth or transport failure that aborts
the batch is 502 and marks the release's rows ``aborted``, so the
audit always shows every release attempt; an ``exists`` outcome is
never returned when the current plan's lines differ from the stored
snapshot of the same origin — the release then fails with a conflict
and the group's row is ``error`` instead.  The drafts are created on
hold: committing the spend still requires releasing the hold under
Acumatica's own approval process.  A confirm with no releasable groups
is 200 with empty groups and calls Acumatica not at all.  The plan's
monetary fields — each line's ``unit_cost`` and ``value``, each
group's ``value`` and the plan's ``total_value`` — are exact decimals
(the planned orders' values, never binary floats), rendered as
decimal strings in the JSON body.  ``GET
/api/aggregate/release/audit`` is admin only (403 otherwise) and lists
the stored rows newest first.
The preview and confirm body of the release is the shared
function ``release_groups(plan, confirm, current_user)``, whose two
halves live in ``app.aggregate.release_groups``: a preview runs
``preview_release_groups(plan)``, a confirm the standalone
``confirm_release_groups(plan, actor)`` — one confirm path for a
person and for a grant, the standing-grant run confirming through it
with ``standing-grant:<id>`` as its actor: the order-plan release
route ``POST /api/supply-plan/release`` (in ``app.api.supply_plan``)
feeds it the plan of ``app.supply.release.order_plan_release`` —
same lock, same ``plan_releases`` rows, same audit.
``GET /api/aggregate/releases`` answers the tracking view of
``app.aggregate.tracking.release_tracking``: the newest stored
``plan_releases`` row per released order number (outcomes ``created``
and ``exists`` with an order number), read from Acumatica in one
session and classified as of today.  It is open to any signed-in
user behind the mount-time gate: with nothing released it answers
200 with no orders and the zero counts — and no Acumatica call —
even when the Acumatica configuration is incomplete.  A successful
read is stored as the read-back stores it (every answered order's
status and lines, exactly as returned), and a failed read — a
configuration, auth or transport error, or a ``ValueError`` — is
answered 200 from what the release rows hold (read back before: the
stored status and lines; not read back yet: the order as it was
sent; either way the order's date is the day of its release) with
``erp_error`` the reason — "Acumatica configuration is incomplete"
for a configuration error, the client's own message otherwise — and
``checked_at`` the time of the newest read-back, every order
carrying its own, null when it was never read back: never 503 or
502, nothing of the failed read ever used or stored, and nothing
written otherwise.  Every order also carries ``expected_on`` — the
earliest expected date of the lines that are active, not completed
and short of receipt, as an ISO date, null when there is no such
line — and ``promise_is_default`` — true when that earliest line's
promise is the ERP default, false when it is the supplier's own
date, null with ``expected_on``; both are judged from the supplier
performance read once per call, like Expedite, and ``days_late``
counts from the earliest late line's expected date.
"""

from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query

from app.aggregate import tracking
from app.aggregate.deferral import deferral_candidates
from app.aggregate.models import (
    DeferralCandidates,
    PlanReleaseRow,
    ProjectionGroup,
    ReleaseIn,
    ReleasePlan,
    ReleaseTrackingView,
    SpendAgainstBudget,
)
from app.aggregate.projection import aggregate_projection
from app.aggregate.release import plan_release
from app.aggregate.release_groups import (
    confirm_release_groups,
    preview_release_groups,
    settle_unanswered,
)
from app.aggregate.spend import spend_against_budget
from app.auth.authorization import require_admin, require_any_authenticated_user
from app.auth.models import AuthUser
from app.repositories.plan_releases_postgres_repository import (
    PlanReleasePostgresRepository,
)

router = APIRouter(prefix="/api/aggregate", tags=["aggregate"])
_repo = PlanReleasePostgresRepository()


@router.get("/projection", response_model=list[ProjectionGroup])
def projection(
    as_of: date | None = Query(default=None),
    months: int = Query(default=6, ge=1, le=12),
    service_level: float | None = Query(default=None),
    demand_multiplier: float | None = Query(default=None),
    lead_time_multiplier: float | None = Query(default=None),
) -> list[dict]:
    """Project demand, supply and on-hand by site over the next months.

    Read-only.  422 when ``as_of`` is after the current server date or
    when ``months`` is outside 1 to 12 inclusive, and 422 when a
    given lever is out of range (``service_level`` must be a number
    strictly between 0 and 1, each multiplier a positive finite
    number) or a scaled input overflows the reorder formula.
    """
    try:
        return aggregate_projection(
            as_of=as_of,
            months=months,
            service_level=service_level,
            demand_multiplier=demand_multiplier,
            lead_time_multiplier=lead_time_multiplier,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))


@router.get("/spend", response_model=SpendAgainstBudget)
def spend(
    as_of: date | None = Query(default=None),
    months: int = Query(default=6, ge=1, le=12),
    service_level: float | None = Query(default=None),
    demand_multiplier: float | None = Query(default=None),
    lead_time_multiplier: float | None = Query(default=None),
) -> dict:
    """The projected spend by month against the stored purchase budgets.

    Read-only.  ``committed_spend`` is every site group's projected
    supply value of the month, ``planned_spend`` its planned receipts
    value and ``total_spend`` the two together; ``budget`` is the
    stored budget of the month (null without one), ``remaining`` the
    budget minus the total spend and ``over_budget`` true only when a
    budget exists and the total spend exceeds it.  422 when
    ``as_of`` is after the current server date or when ``months`` is
    outside 1 to 12 inclusive, and 422 when a given lever is out of
    range (``service_level`` must be a number strictly between 0 and
    1, each multiplier a positive finite number) or a scaled input
    overflows the reorder formula.
    """
    try:
        return spend_against_budget(
            as_of=as_of,
            months=months,
            service_level=service_level,
            demand_multiplier=demand_multiplier,
            lead_time_multiplier=lead_time_multiplier,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))


@router.get("/deferrals", response_model=DeferralCandidates)
def deferrals(
    as_of: date | None = Query(default=None),
    months: int = Query(default=6, ge=1, le=12),
    service_level: float | None = Query(default=None),
    demand_multiplier: float | None = Query(default=None),
    lead_time_multiplier: float | None = Query(default=None),
) -> dict:
    """The deferral candidates of the over-budget months of the horizon.

    Read-only, no pagination: every candidate of the requested
    month(s) comes back in a single response.  For each month the
    spend view flags over budget, the planned orders arriving in the
    month are ordered with the orders that would not stock out first,
    by cover descending then value descending, then the stock-out ones
    by cover descending, and suggested in that order while the
    suggested value is still below the overrun — an order that would
    stock out, or has value 0, is never suggested; a deferral is
    estimated one month at a time and later months are not re-planned.
    422 when ``as_of`` is after the current server date or when
    ``months`` is outside 1 to 12 inclusive, and 422 when a given
    lever is out of range (``service_level`` must be a number strictly
    between 0 and 1, each multiplier a positive finite number) or a
    scaled input overflows the reorder formula.
    """
    try:
        return deferral_candidates(
            as_of=as_of,
            months=months,
            service_level=service_level,
            demand_multiplier=demand_multiplier,
            lead_time_multiplier=lead_time_multiplier,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))


def release_groups(plan: dict, confirm: bool, current_user: AuthUser) -> dict:
    """The shared preview and confirm body of the release routes.

    ``plan`` is a plan dict of the shape ``plan_release`` returns —
    ``{"month", "groups", "unreleasable", "total_value"}`` — and the
    body answers it with the Acumatica outcome of each group on top.
    ``release_plan`` feeds it the plan of ``plan_release(month)``; the
    order-plan release route ``POST /api/supply-plan/release`` feeds
    it the plan of ``app.supply.release.order_plan_release``, whose
    groups carry the order-plan origin tag instead of the month's.

    A preview (``confirm`` false or absent, any signed-in user) runs
    the preview half of ``app.aggregate.release_groups``,
    ``preview_release_groups(plan)``; a confirm (``confirm`` true) is
    refused with 403 for a non-admin (``require_admin``) and otherwise
    runs its confirm half, ``confirm_release_groups(plan, actor)``,
    with the caller's username (or subject) as its actor — the
    standing-grant run confirms through the very same function, so a
    person and a grant share one confirm path.
    """
    if confirm:
        require_admin(current_user)
        return confirm_release_groups(plan, current_user.username or current_user.sub)
    return preview_release_groups(plan)


@router.post("/release", response_model=ReleasePlan)
def release_plan(
    body: ReleaseIn,
    current_user: AuthUser = Depends(require_any_authenticated_user),
) -> dict:
    """Preview or confirm the release of one month's planned orders.

    Before the plan is built, for a preview and for a confirm alike,
    ``settle_unanswered()`` looks up every release attempt whose
    answer was lost and stores any order found on its attempt; with
    an incomplete Acumatica configuration it does nothing, and a
    lookup failure answers 502 with the failure's reason, no plan
    built and no row written.

    Preview (``confirm`` false or absent, any signed-in user): the
    plan of ``plan_release(month)`` with ``acumatica_available`` false
    and null outcomes and codes when the Acumatica configuration is
    incomplete (no client call), otherwise
    ``preview_draft_purchase_orders`` called once and each group's
    ``outcome``, ``warehouse_code``, ``vendor_code``, ``order_nbr`` and
    ``error`` copied from the per-order results; an Acumatica auth or
    transport failure is 502.  422 for a bad month or a
    ``plan_release`` ``ValueError``.

    Confirm (``confirm`` true), checked in order with nothing written
    to Acumatica before every check passes: a non-admin gets 403
    (``require_admin``); the whole release then holds the PostgreSQL
    advisory lock on its own connection (a second confirm while one is
    running gets 409), released in a ``finally`` so the guarantee holds
    across several API worker processes; incomplete Acumatica
    configuration gets 503; switched-off writes get 409 saying writes
    are off.  The taken tags of the plan's month are then re-read
    under the lock: a tag another release has taken since the plan
    was built refuses the confirm 409, naming that order, with no
    row written and nothing sent.  Otherwise one ``pending``
    ``plan_releases`` row per group is written (the caller's username
    as actor, the group's exact lines), ``create_draft_purchase_orders``
    is called once with every group — the drafts are created on hold,
    committing the spend still requires releasing the hold under
    Acumatica's own approval process — and each row is updated to
    the group's outcome (``created``, ``exists`` or ``error``) with
    its order number, codes and error, returning the plan with each
    group's outcome.  An
    Acumatica auth or transport failure that aborts the batch is 502
    and marks the release's rows ``aborted``, so the audit always shows
    every release attempt.  An ``exists`` outcome is refused — 409, the
    group's row ``error`` — when the current plan's lines differ from
    the stored
    snapshot of the same origin — a difference of rounding alone is
    not a difference, the stored line's ``unit_cost`` and ``value``
    are rounded the same half-up way before the comparison — so a
    changed plan is never reported as already bought.  A confirm with no releasable groups is
    200 with empty groups and calls Acumatica not at all.
    """
    if body.confirm:
        # The confirm is refused before the plan is built, so a
        # non-admin with a bad month still gets the 403; the same
        # check stands on its own in release_groups for the
        # order-plan route, which has no month of its own.
        require_admin(current_user)
    settle_unanswered()
    try:
        plan = plan_release(body.month)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    return release_groups(plan, body.confirm, current_user)


@router.get("/release/audit", response_model=list[PlanReleaseRow])
def list_plan_releases(
    current_user: AuthUser = Depends(require_admin),
) -> list[dict]:
    """Every stored release row, newest first; admin only.

    ADMIN-ONLY, checked via ``require_admin`` exactly like the confirm:
    a signed-in non-admin is refused with 403 and without a token with
    401.  Rows are ordered by ``created_at DESC, id DESC`` so equal
    timestamps list deterministically, and every column of the row is
    returned (``created_at`` and ``updated_at`` as ISO-8601).
    """
    return _repo.list_newest()


@router.get(
    "/releases",
    response_model=ReleaseTrackingView,
    response_model_exclude_unset=True,
)
def release_tracking_view(
    current_user: AuthUser = Depends(require_any_authenticated_user),
) -> dict:
    """Where the released plan POs stand in Acumatica, as of today.

    Open to any signed-in user behind the mount-time gate, like the
    release preview (the admin-only audit route stays admin only).
    The newest ``plan_releases`` row per released order number —
    outcomes ``created`` and ``exists`` with an order number — is
    read from Acumatica in one session and classified as of today:
    the orders come back sorted by state priority (``late`` first,
    then ``awaiting_approval``, ``partially_received``, ``open``,
    ``received``, ``cancelled``, ``missing``) then oldest release
    first, with the fixed counts keys ``awaiting_approval``,
    ``late``, ``partly_received`` and ``received``.  With nothing
    released the answer is 200 with no orders and zero counts — and
    no Acumatica call — even when the Acumatica configuration is
    incomplete.  A successful read is stored as the read-back stores
    it (every answered order's status and lines, exactly as
    returned) and the answer carries no trace of a stored state.
    When the read fails — a configuration error, an auth or
    transport error, or a ``ValueError`` — nothing of the failed
    read is used and nothing is stored: the answer comes from what
    the release rows hold (read back before: the stored status and
    lines, on hold when the status is "On Hold", promised on the
    earliest date of the lines that are not cancelled; not read back
    yet: the order as it was sent, on hold, without a status, with
    the released lines, nothing received and no promised date;
    either way the order's date is the day of its release), with
    ``erp_error`` — the reason, "Acumatica configuration is
    incomplete" for a configuration error, the client's own message
    otherwise — and ``checked_at`` the time of the newest read-back,
    every order carrying its own, null when it was never read back.
    The route no longer answers 503 or 502 for a failed read.

    Every order line in the response carries ``item_description`` —
    null when the item is missing from the inventory items read
    model, which is every item when the read model is empty — so the
    ``exclude_unset`` response never drops the field from the body.
    Every order also carries ``expected_on`` and
    ``promise_is_default`` — judged from the supplier performance
    read once per call, like Expedite, and null together when the
    order has no line that is active, not completed and short of
    receipt — so the ``exclude_unset`` response never drops them,
    except when the performance read is refused — an as_of after
    the server's today, which this route never answers.
    """
    result = tracking.release_tracking()
    # The aggregate leaves item_description off every line when the
    # inventory items read model is empty; set it (null for the
    # unknown item) so the exclude_unset response body still carries
    # the field instead of dropping it entirely.
    for order in result["orders"]:
        for line in order["lines"]:
            if isinstance(line, dict):
                line.setdefault("item_description", None)
    return result
