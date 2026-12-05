"""The standing-grant rows of the exceptions triage list.

The rows one in-force standing grant raises
(``standing_grant_rows_for``): its latest run's run row — a run
that failed, that skipped, or that released with a ``left_out``
that is not empty — and the idle row, while the grant's time — the
later of the grant's ``created_at`` and the latest run's
``started_at`` under the grant, or ``created_at`` alone while the
process has no run under the grant — is more than
``STANDING_GRANT_IDLE_HOURS`` hours before the current UTC time,
whatever the latest run's outcome.  ``app.api.exceptions`` gathers
the rows and answers them.
"""

from datetime import datetime, timedelta

from app.inbox.rows import TITLES, ExceptionRow, aware_utc

# One daily sync plus two hours: a standing grant whose time is
# more than this many hours before the current UTC time is idle.
STANDING_GRANT_IDLE_HOURS = 26

# The two processes a standing grant covers, and the name each
# reads in a detail of this kind — the order plan and transfers.
_STANDING_GRANT_PROCESS_NAMES = {
    "order_plan_release": "the order plan",
    "transfer_release": "transfers",
}


def _standing_grant_reason(run: dict) -> str:
    """The run's stored reason as the detail names it — an empty
    string while the run stored none (never the word for null)."""
    reason = run.get("reason")
    return reason if isinstance(reason, str) else ""


def standing_grant_rows_for(
    process: str, grant: object, run: object, now: datetime
) -> list[ExceptionRow]:
    """The rows of one in-force grant: its latest run's run row and
    the idle row, when due (the module function's docstring states
    the rule).

    A hostile stored row contributes nothing: a run under another
    grant, a run without a parseable time, a ``left_out`` that is
    not a list and a grant without a parseable ``created_at`` all
    keep their pieces out — nothing here can raise on a stored row
    (never a 500).
    """
    name = _STANDING_GRANT_PROCESS_NAMES.get(process)
    if not isinstance(grant, dict) or name is None:
        return []
    grant_id = grant.get("id")
    created_at = aware_utc(grant.get("created_at"))
    run_under_grant = (
        run
        if isinstance(run, dict)
        and grant_id is not None
        and run.get("grant_id") == grant_id
        else None
    )
    started_at = (
        aware_utc(run_under_grant.get("started_at"))
        if run_under_grant is not None
        else None
    )
    rows: list[ExceptionRow] = []
    if run_under_grant is not None and started_at is not None:
        outcome = run_under_grant.get("outcome")
        left_out = run_under_grant.get("left_out")
        held_back = (
            outcome == "released" and isinstance(left_out, list) and len(left_out) > 0
        )
        if outcome == "failed" or outcome == "skipped" or held_back:
            time_text = f"{started_at:%Y-%m-%d %H:%M} UTC"
            if outcome == "failed":
                severity = "high"
                detail = (
                    f"The standing grant for {name} failed at "
                    f"{time_text}: {_standing_grant_reason(run_under_grant)}."
                )
            elif outcome == "skipped":
                severity = "medium"
                detail = (
                    f"The standing grant for {name} sent nothing at "
                    f"{time_text}: {_standing_grant_reason(run_under_grant)}."
                )
            else:
                failed = sum(
                    1
                    for entry in left_out
                    if isinstance(entry, dict)
                    and entry.get("reason") == "release_error"
                )
                held = len(left_out) - failed
                severity = "high" if failed > 0 else "medium"
                documents = run_under_grant.get("documents")
                detail = (
                    f"The standing grant for {name} sent "
                    f"{documents if isinstance(documents, int) else 0} "
                    f"document(s) at {time_text}"
                )
                if held > 0:
                    detail += f" and held {held} back over its limits"
                if failed > 0:
                    detail += f"; {failed} failed to release"
                detail += "."
            rows.append(
                ExceptionRow(
                    kind="standing_grant_run",
                    severity=severity,
                    key=f"standing_grant_run:{run_under_grant.get('id')}",
                    item_code=None,
                    site_code=None,
                    title=TITLES["standing_grant_run"],
                    detail=detail,
                    view="#/releases",
                    detected_on=started_at.date(),
                )
            )
    # The grant's time: the later of the grant's created_at and the
    # latest run's started_at under the grant, or created_at alone
    # while the process has no run under the grant.
    if run_under_grant is not None and started_at is not None:
        grant_time = started_at
        if created_at is not None and created_at > started_at:
            grant_time = created_at
    else:
        grant_time = created_at
    if grant_time is None:
        return rows
    if now - grant_time > timedelta(hours=STANDING_GRANT_IDLE_HOURS):
        idle_run_id = run_under_grant.get("id") if run_under_grant is not None else 0
        rows.append(
            ExceptionRow(
                kind="standing_grant_run",
                severity="high",
                key=f"standing_grant_run:idle:{grant_id}:{idle_run_id}",
                item_code=None,
                site_code=None,
                title=TITLES["standing_grant_run"],
                detail=(
                    f"The standing grant for {name} has not run since "
                    f"{grant_time:%Y-%m-%d %H:%M} UTC."
                ),
                view="#/releases",
                detected_on=(
                    grant_time + timedelta(hours=STANDING_GRANT_IDLE_HOURS)
                ).date(),
            )
        )
    return rows
