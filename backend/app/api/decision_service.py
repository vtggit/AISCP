"""The shared body of the planner, excess and stockout decision routers.

The three queues take four steps in the same order, and this module
carries the body of each: ``current_row`` reads the queue's ranked
rows once and returns the first of them that is the item-site the
decision is about; ``list_decisions`` lists the queue's stored
decisions; ``record_proposal`` stores the remedy proposal beside a
stored decision, quietly; and ``proposal_counts`` counts the stored
remedy proposals of the queue's current accepted decisions.
What differs per queue stays in the queue's router: the models, the
ranked rows, the snapshot a decision stores, the remedy it proposes,
the snooze limit, and the stockout memo.
"""

import contextlib
from collections.abc import Callable

from fastapi import HTTPException


def current_row(
    ranked: Callable[[], list[dict]],
    item_code: str,
    site_code: str,
    kind: str,
) -> dict:
    """The first of a queue's ranked rows that is the given item-site
    — the row the decision snapshots.

    The ranked rows are read once.  A ``ValueError`` from reading
    them answers 400 with its message; no row for the item-site
    answers 404.
    """
    try:
        rows = ranked()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    for candidate in rows:
        if candidate["item_code"] == item_code and candidate["site_code"] == site_code:
            return candidate
    raise HTTPException(status_code=404, detail=f"no current {kind} row for item site")


def list_decisions(
    repo,
    filters: tuple[str | None, str | None],
    limit: int,
    offset: int,
) -> list[dict]:
    """A queue's stored decisions, newest first.

    With both item_code and site_code in ``filters``, the full
    decision history of that item-site; without either, the current
    decision (the latest by decided_at, id breaking ties) of every
    item-site that has one.
    """
    item_code, site_code = filters
    if item_code is not None:
        return repo.history(item_code, site_code, limit, offset)
    return repo.current(limit, offset)


def record_proposal(proposal_repo, decision_id: str, remedy: dict | None) -> None:
    """Store the remedy proposal beside a stored decision.

    The proposal is a side note: while no remedy was proposed, or
    storing one failed, nothing is stored and nothing raises.
    """
    if remedy is None:
        return
    with contextlib.suppress(Exception):
        proposal_repo.insert(decision_id, remedy)


def proposal_counts(repo, proposal_repo, kinds: tuple[str, ...]) -> dict:
    """Count the stored remedy proposals of a queue's current accepted
    decisions.

    Over the queue's current decisions whose decision is accepted:
    ``accepted`` is their number, read with one ``for_decisions``
    call for their proposals.  Under each remedy kind, ``proposed``
    counts those decisions whose stored proposal is of that kind and
    ``chosen`` counts those that also chose the kind — their action
    is it.  A decision with no stored proposal, or one of a kind not
    in ``kinds``, counts as without a proposal: ``without_proposal``
    is their number, so ``total.proposed`` plus ``without_proposal``
    equals ``accepted``.
    """
    accepted = [
        decision
        for decision in repo.current_all()
        if decision["decision"] == "accepted"
    ]
    proposals = proposal_repo.for_decisions([decision["id"] for decision in accepted])
    buckets = {kind: {"proposed": 0, "chosen": 0} for kind in kinds}
    without_proposal = 0
    for decision in accepted:
        proposal = proposals.get(decision["id"])
        if proposal is None:
            without_proposal += 1
            continue
        kind = proposal.get("kind")
        if kind not in buckets:
            without_proposal += 1
            continue
        buckets[kind]["proposed"] += 1
        if decision["action"] == kind:
            buckets[kind]["chosen"] += 1
    counts: dict = {"accepted": len(accepted)}
    for kind in kinds:
        counts[kind] = buckets[kind]
    counts["total"] = {
        "proposed": sum(bucket["proposed"] for bucket in buckets.values()),
        "chosen": sum(bucket["chosen"] for bucket in buckets.values()),
    }
    counts["without_proposal"] = without_proposal
    return counts
