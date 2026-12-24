"""The Acumatica half of the shared release body.

The release routes share one preview and confirm body
(``app.api.aggregate.release_groups``); this module holds the half of
it that talks to Acumatica.  ``preview_release_groups(plan)`` answers
a preview (any signed-in user) with the plan and
``acumatica_available`` false and null outcomes and codes when the
Acumatica configuration is incomplete (no client call), otherwise
``preview_draft_purchase_orders`` called once and each group's
``outcome``, ``warehouse_code``, ``vendor_code``, ``order_nbr`` and
``error`` copied from the per-order results; an Acumatica auth or
transport failure is 502.  ``confirm_release_groups(plan, actor)``
answers a confirm (an admin, or the standing-grant run with
``standing-grant:<id>`` as its actor) — one confirm path for a person
and for a grant: checked in order with nothing written to Acumatica
before every check passes, the whole release holding the PostgreSQL
advisory lock on its own connection (a second confirm while one is
running gets 409), incomplete Acumatica configuration getting 503 and
switched-off writes 409; otherwise one ``pending`` ``plan_releases``
row per group (``actor`` as its actor, the group's exact lines),
``create_draft_purchase_orders`` called once with every group, and
each row updated to the group's outcome (``created``, ``exists`` or
``error``) with its order number, codes and error.  An Acumatica auth
or transport failure that aborts the batch is 502 and marks the
release's rows ``aborted``, so the audit always shows every release
attempt.  Under the lock, after the write-switch check and before
any row is written, the taken tags of the plan's month are read
again: a group whose tag another release has taken by now is refused
409 naming that release's order number, with nothing written and
nothing sent.  A confirm with no releasable groups is 200 with empty
groups and calls Acumatica not at all.  ``acumatica_config_complete()``
runs the client's own call-time configuration check (no request) and
answers whether the four ``ACUMATICA_*`` credentials are present and
valid — the shared body consults it before every preview, and the
order-plan transfer release consults it for its own preview and
confirm.
``settle_unanswered()`` looks up every release attempt whose
answer was lost, through ``find_unanswered_orders()``, before a
release plan is built: with an incomplete Acumatica configuration
it does nothing (no client call), and an Acumatica auth or
transport failure is 502, so no plan is built from unreconciled
attempts.
"""

from decimal import Decimal, InvalidOperation

from fastapi import HTTPException

from app.aggregate.release import exact_decimal, round_half_up_cents
from app.feed.acumatica_client import (
    AcumaticaAuthError,
    AcumaticaClient,
    AcumaticaConfigError,
    AcumaticaError,
    AcumaticaWritesDisabledError,
)
from app.repositories.plan_releases_postgres_repository import (
    PlanReleasePostgresRepository,
    acquire_release_lock,
    release_lock,
)
from app.supply.release_readback import find_unanswered_orders

_repo = PlanReleasePostgresRepository()


def acumatica_config_complete() -> bool:
    """Whether the Acumatica configuration is complete enough to call.

    Runs the client's own call-time configuration check (no request):
    True when ``ACUMATICA_BASE_URL``, ``ACUMATICA_TENANT``,
    ``ACUMATICA_USERNAME`` and ``ACUMATICA_PASSWORD`` are all present
    and valid, False otherwise.
    """
    try:
        AcumaticaClient()._load_config()
        return True
    except AcumaticaConfigError:
        return False


def settle_unanswered() -> None:
    """Store any order a lost release answer created, before a plan.

    With an incomplete Acumatica configuration this does nothing, so
    a preview works without an ERP as before.  Otherwise
    ``find_unanswered_orders()`` looks each unanswered attempt up by
    its origin tag and stores every order found on its attempt.
    An Acumatica configuration error raised by that lookup is
    likewise unavailable — this does nothing and the caller's own
    configuration check answers as it would — while an auth or
    transport failure is 502 with the failure's reason, so planning
    aborts before any plan is built or row written.
    """
    if not acumatica_config_complete():
        return
    try:
        find_unanswered_orders()
    except AcumaticaConfigError:
        return
    except AcumaticaError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from None


def _client_orders(groups: list[dict]) -> list[dict]:
    """The release groups as the Acumatica batch function's orders.

    The plan's exact decimals are rendered in the client's wire
    format, which validates ints and floats only: whole quantities as
    ints, unit costs as the floats they name.
    """
    return [
        {
            "site_id": group["site_code"],
            "vendor_id": group["supplier_code"],
            "origin": group["origin"],
            "lines": [
                {
                    "item_code": line["item_code"],
                    "quantity": int(line["quantity"]),
                    "unit_cost": (
                        float(line["unit_cost"])
                        if isinstance(line["unit_cost"], Decimal)
                        else line["unit_cost"]
                    ),
                }
                for line in group["lines"]
            ],
        }
        for group in groups
    ]


def _canonical_lines(lines: list[dict]) -> tuple:
    """One line snapshot as a comparable value.

    The monetary fields compare as exact decimals — the stored jsonb
    snapshot keeps them as decimal strings while the live plan carries
    Decimals — and the quantity as a whole number, so a changed line
    is detected across both shapes.  Both sides first get the same
    half-up rounding to two decimal places the release applies to
    unit costs, so a snapshot recorded before that rounding —
    unrounded unit costs and values — compares equal to a current
    plan that differs from it only by rounding; a field that is not a
    number at all compares as itself and can never equal a canonical
    one.
    """

    def _money(value: object) -> object:
        try:
            return round_half_up_cents(exact_decimal(value))
        except (ValueError, InvalidOperation):
            return value

    def _units(value: object) -> object:
        if isinstance(value, Decimal):
            return int(value) if value == value.to_integral_value() else value
        if isinstance(value, float):
            return int(value) if value.is_integer() else value
        return value

    return tuple(
        (
            line["item_code"],
            _units(line["quantity"]),
            _money(line["unit_cost"]),
            _money(line["value"]),
        )
        for line in lines
    )


def _apply_results(groups: list[dict], results: list[dict]) -> None:
    """Copy each client per-order result onto its group, in order."""
    for group, result in zip(groups, results):
        group["outcome"] = result["outcome"]
        group["warehouse_code"] = result["warehouse_code"]
        group["vendor_code"] = result["vendor_code"]
        group["order_nbr"] = result["order_nbr"]
        group["error"] = result["error"]


def preview_release_groups(plan: dict) -> dict:
    """The preview half of the shared release body, one preview path
    for every release route.

    ``plan`` is a plan dict of the shape ``plan_release`` returns —
    ``{"month", "groups", "unreleasable", "total_value"}`` — and the
    body answers it with the Acumatica outcome of each group on top.
    With the Acumatica configuration incomplete the answer is the plan
    with ``acumatica_available`` false and null outcomes and codes, no
    client call; otherwise ``preview_draft_purchase_orders`` is called
    once and each group's ``outcome``, ``warehouse_code``,
    ``vendor_code``, ``order_nbr`` and ``error`` are copied from the
    per-order results; an Acumatica auth or transport failure is 502.
    """
    if not acumatica_config_complete():
        return {**plan, "acumatica_available": False}
    client = AcumaticaClient()
    try:
        results = client.preview_draft_purchase_orders(_client_orders(plan["groups"]))
    except AcumaticaAuthError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from None
    except AcumaticaConfigError:
        # The configuration changed between the check and the
        # call: report it as unavailable, not as a failure.
        return {**plan, "acumatica_available": False}
    except AcumaticaError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from None
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None
    _apply_results(plan["groups"], results)
    return {**plan, "acumatica_available": True}


def confirm_release_groups(plan: dict, actor: str) -> dict:
    """The confirm half of the release body, one path for a person and
        for a grant.

        ``plan`` is the plan dict to release — the same shape the shared
        body of ``app.api.aggregate`` takes — and ``actor`` the actor the
        release's ``plan_releases`` rows record (the caller's username or
        subject for a person's confirm, ``standing-grant:<id>`` for the
        standing-grant run's).  Checked in order with nothing written to
        Acumatica before every check passes: the whole release holds the
        PostgreSQL advisory lock on its own connection (a second confirm
        while one is running gets 409), released in a ``finally`` so the
    guarantee holds across several API worker processes; incomplete
    Acumatica configuration gets 503; switched-off writes get 409
    saying writes are off.  The taken tags of the plan's month are then
    read again under the lock: when another release has taken a group's
    tag since the plan was built, the confirm is refused 409 naming
    that release's order number(s), with no row written and nothing sent
    to Acumatica.  Otherwise one ``pending`` ``plan_releases`` row per
    group is written (``actor`` as its actor, the group's exact lines),
    ``create_draft_purchase_orders`` is called once with every group —
    the drafts are created on hold, committing the spend still requires
    releasing the hold under Acumatica's own approval process — and each
    row is updated to the group's outcome (``created``, ``exists`` or
    ``error``) with its order number, codes and error, returning the
    plan with each group's outcome.  An
    Acumatica auth or transport failure that aborts the batch is 502
    and marks the release's rows ``aborted``, so the audit always shows
    every release attempt.  An ``exists`` outcome is refused — 409, the
    group's row ``error`` — when the current plan's lines differ from
    the stored snapshot of the same origin — a difference of rounding
    alone is not a difference, the stored line's ``unit_cost`` and
    ``value`` are rounded the same half-up way before the comparison —
    so a changed plan is never reported as already bought.  An
    ``exists`` outcome for a tag the taken read left free is the order
    of an attempt that ``settle_unanswered()`` did not find before
    the plan, and is handled by that same
    snapshot check.  A confirm
    with no releasable groups is 200 with empty groups and calls
    Acumatica not at all.
    """
    if not plan["groups"]:
        # Nothing to release: no lock, no configuration consultation,
        # no call of any kind.
        return {**plan, "acumatica_available": acumatica_config_complete()}
    lock_conn = acquire_release_lock()
    if lock_conn is None:
        raise HTTPException(
            status_code=409, detail="Another release is already in progress"
        )
    try:
        if not acumatica_config_complete():
            raise HTTPException(
                status_code=503, detail="Acumatica configuration is incomplete"
            )
        client = AcumaticaClient()
        try:
            # The write switch, consulted the way the client
            # consults it — before any request, no write.
            client.create_draft_purchase_orders([])
        except AcumaticaWritesDisabledError:
            raise HTTPException(
                status_code=409, detail="Acumatica writes are disabled"
            ) from None
        taken = _repo.orders_by_origin(plan["month"])
        interlopers = []
        for group in plan["groups"]:
            order_nbr = taken.get(group["origin"])
            if order_nbr is not None and order_nbr not in interlopers:
                interlopers.append(order_nbr)
        if interlopers:
            raise HTTPException(
                status_code=409,
                detail=(
                    "Nothing was released: another release came first "
                    "and created "
                    + ", ".join(interlopers)
                    + ". Preview the plan again."
                ),
            )
        release_ids = [
            _repo.insert_pending(
                month=plan["month"],
                site_code=group["site_code"],
                supplier_code=group["supplier_code"],
                origin=group["origin"],
                lines=group["lines"],
                value=group["value"],
                actor=actor,
            )
            for group in plan["groups"]
        ]
        try:
            results = client.create_draft_purchase_orders(
                _client_orders(plan["groups"])
            )
        except AcumaticaAuthError as exc:
            for release_id in release_ids:
                _repo.update_outcome(release_id, outcome="aborted", error=str(exc))
            raise HTTPException(status_code=502, detail=str(exc)) from None
        except AcumaticaError as exc:
            for release_id in release_ids:
                _repo.update_outcome(release_id, outcome="aborted", error=str(exc))
            raise HTTPException(status_code=502, detail=str(exc)) from None
        except ValueError as exc:
            for release_id in release_ids:
                _repo.update_outcome(release_id, outcome="error", error=str(exc))
            raise HTTPException(status_code=422, detail=str(exc)) from None
        # An ``exists`` outcome is only accepted when the current
        # plan's snapshot matches every stored snapshot of the same
        # origin — otherwise the existing PO was planned with other
        # lines and the release fails with a conflict instead.
        stale: set[int] = set()
        snapshots_by_origin: dict[str, list] = {}
        for index, (group, result) in enumerate(zip(plan["groups"], results)):
            if result["outcome"] != "exists":
                continue
            if group["origin"] not in snapshots_by_origin:
                snapshots_by_origin[group["origin"]] = _repo.list_snapshots_for_origins(
                    [group["origin"]]
                ).get(group["origin"], [])
            current = _canonical_lines(group["lines"])
            if any(
                _canonical_lines(stored) != current
                for stored in snapshots_by_origin[group["origin"]]
            ):
                stale.add(index)
        for index, (
            group,
            release_id,
            result,
        ) in enumerate(zip(plan["groups"], release_ids, results)):
            if index in stale:
                _repo.update_outcome(
                    release_id,
                    outcome="error",
                    error=(
                        f"the existing PO for origin {group['origin']} "
                        "no longer matches the planned lines; "
                        "re-confirm is required"
                    ),
                )
            else:
                _repo.update_outcome(
                    release_id,
                    outcome=result["outcome"],
                    order_nbr=result["order_nbr"],
                    warehouse_code=result["warehouse_code"],
                    vendor_code=result["vendor_code"],
                    error=result["error"],
                )
        if stale:
            raise HTTPException(
                status_code=409,
                detail=(
                    "the planned lines no longer match the existing "
                    "Acumatica PO(s) for "
                    + ", ".join(sorted(plan["groups"][i]["origin"] for i in stale))
                    + "; the release requires re-confirmation"
                ),
            )
        _apply_results(plan["groups"], results)
        return {**plan, "acumatica_available": True}
    finally:
        release_lock(lock_conn)
