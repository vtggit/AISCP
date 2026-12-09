"""Issue 1992: the shared body of the three decision queues.

The planner, excess and stockout decision routers take four steps in
the same order, and this issue moves the body of each into one shared
module: picking the row a decision is about out of the queue's ranked
rows, listing the stored decisions, recording the remedy proposal
beside a stored decision, and counting the stored remedy proposals of
the current accepted decisions.  This proof checks that the three
routers use that module, that each of the four functions behaves as
the queues need it, and that each queue's routes still answer through
the app.
"""

import contextlib
from pathlib import Path

import pytest
from fastapi import HTTPException

from app.api import (
    decision_service,
    excess_decisions,
    planner_decisions,
    stockout_decisions,
)


def test_issue1992_freeform(client, admin_headers, monkeypatch) -> None:
    # -- The shared names.
    assert planner_decisions.current_row is decision_service.current_row
    assert planner_decisions.list_decisions is decision_service.list_decisions
    assert excess_decisions.current_row is decision_service.current_row
    assert excess_decisions.list_decisions is decision_service.list_decisions
    assert excess_decisions.record_proposal is decision_service.record_proposal
    assert excess_decisions.proposal_counts is decision_service.proposal_counts
    assert stockout_decisions.current_row is decision_service.current_row
    assert stockout_decisions.list_decisions is decision_service.list_decisions
    assert stockout_decisions.record_proposal is decision_service.record_proposal
    assert stockout_decisions.proposal_counts is decision_service.proposal_counts

    for module in (planner_decisions, excess_decisions, stockout_decisions):
        text = Path(module.__file__).read_text()
        assert "for candidate in rows" not in text
        assert "_repo.history(" not in text
        assert "HTTPException" not in text
    for module in (excess_decisions, stockout_decisions):
        text = Path(module.__file__).read_text()
        assert "contextlib" not in text
        assert "without_proposal += 1" not in text

    # -- current_row.
    def broken_ranked() -> list[dict]:
        raise ValueError("the ranking settings are not valid")

    with pytest.raises(HTTPException) as broken:
        decision_service.current_row(broken_ranked, "A", "S1", "drift")
    assert broken.value.status_code == 400
    assert broken.value.detail == "the ranking settings are not valid"

    rows = [
        {"item_code": "B", "site_code": "S1"},
        {"item_code": "A", "site_code": "S1"},
        {"item_code": "A", "site_code": "S1"},
    ]
    reads = 0

    def ranked_once() -> list[dict]:
        nonlocal reads
        reads += 1
        return rows

    assert decision_service.current_row(ranked_once, "A", "S1", "drift") is rows[1]
    assert reads == 1
    for kind in ("drift", "excess", "stockout"):
        with pytest.raises(HTTPException) as missing:
            decision_service.current_row(ranked_once, "A", "S2", kind)
        assert missing.value.status_code == 404
        assert missing.value.detail == f"no current {kind} row for item site"

    # -- list_decisions, over a stand-in repository that records its
    # calls.
    class _ListRepo:
        def __init__(self) -> None:
            self.calls: list[tuple] = []
            self.history_answer = ["the history answer"]
            self.current_answer = ["the current answer"]

        def history(self, item_code, site_code, limit, offset):
            self.calls.append(("history", item_code, site_code, limit, offset))
            return self.history_answer

        def current(self, limit, offset):
            self.calls.append(("current", limit, offset))
            return self.current_answer

    list_repo = _ListRepo()
    history_answer = decision_service.list_decisions(list_repo, ("A", "S1"), 5, 10)
    assert history_answer is list_repo.history_answer
    current_answer = decision_service.list_decisions(list_repo, (None, None), 5, 10)
    assert current_answer is list_repo.current_answer
    assert list_repo.calls == [
        ("history", "A", "S1", 5, 10),
        ("current", 5, 10),
    ]

    # -- record_proposal, over a stand-in proposals repository.
    class _StoringProposals:
        def __init__(self) -> None:
            self.stored: list[tuple] = []

        def insert(self, decision_id, remedy):
            self.stored.append((decision_id, remedy))
            return {"decision_id": decision_id}

    class _ExplodingProposals:
        def insert(self, decision_id, remedy):
            raise RuntimeError("the proposals table is unavailable")

    remedy = {"kind": "reduce"}
    storing = _StoringProposals()
    decision_service.record_proposal(storing, "d1", None)
    assert storing.stored == []
    decision_service.record_proposal(storing, "d1", remedy)
    assert storing.stored == [("d1", remedy)]
    decision_service.record_proposal(_ExplodingProposals(), "d1", remedy)

    # -- proposal_counts, over five current decisions.
    decisions = [
        {"id": "d1", "decision": "accepted", "action": "reduce"},
        {"id": "d2", "decision": "accepted", "action": "dispose"},
        {"id": "d3", "decision": "accepted", "action": "dispose"},
        {"id": "d4", "decision": "accepted", "action": "reduce"},
        {"id": "d5", "decision": "dismissed", "action": None},
    ]

    class _CountsRepo:
        def current_all(self):
            return decisions

    class _CountsProposals:
        def __init__(self) -> None:
            self.calls: list[list[str]] = []

        def for_decisions(self, decision_ids):
            self.calls.append(decision_ids)
            return {
                "d1": {"kind": "reduce"},
                "d2": {"kind": "reduce"},
                "d4": {"kind": "sell_back"},
                "d5": {"kind": "reduce"},
            }

    counts_proposals = _CountsProposals()
    counts = decision_service.proposal_counts(
        _CountsRepo(), counts_proposals, ("stop_replenishing", "reduce", "dispose")
    )
    assert counts == {
        "accepted": 4,
        "stop_replenishing": {"proposed": 0, "chosen": 0},
        "reduce": {"proposed": 2, "chosen": 1},
        "dispose": {"proposed": 0, "chosen": 0},
        "total": {"proposed": 2, "chosen": 1},
        "without_proposal": 2,
    }
    assert list(counts) == [
        "accepted",
        "stop_replenishing",
        "reduce",
        "dispose",
        "total",
        "without_proposal",
    ]
    assert counts_proposals.calls == [["d1", "d2", "d3", "d4"]]

    # -- Each queue's routes, through the app as the admin, with the
    # router's ranked rows replaced on the router module.
    body = {
        "item_code": "A",
        "site_code": "S1",
        "decision": "dismissed",
        "reason": "not needed at this site",
    }
    for module, ranked_name, queue, kinds in (
        (planner_decisions, "drift_ranked", "drift", None),
        (
            excess_decisions,
            "excess_ranked",
            "excess",
            ("stop_replenishing", "reduce", "dispose"),
        ),
        (
            stockout_decisions,
            "stockout_ranked",
            "stockout",
            ("expedite", "transfer", "raise_order"),
        ),
    ):
        monkeypatch.setattr(module, ranked_name, broken_ranked)
        response = client.post(
            f"/api/{queue}/decisions", json=body, headers=admin_headers
        )
        assert response.status_code == 400
        assert response.json()["detail"] == "the ranking settings are not valid"

        monkeypatch.setattr(module, ranked_name, lambda: [])
        response = client.post(
            f"/api/{queue}/decisions", json=body, headers=admin_headers
        )
        assert response.status_code == 404
        assert response.json()["detail"] == f"no current {queue} row for item site"

        response = client.get(
            f"/api/{queue}/decisions",
            params={"item_code": "A", "site_code": "S1"},
            headers=admin_headers,
        )
        assert response.status_code == 200
        assert response.json() == []

        response = client.get(f"/api/{queue}/decisions", headers=admin_headers)
        assert response.status_code == 200
        assert isinstance(response.json(), list)

        if kinds is not None:
            response = client.get(f"/api/{queue}/proposals", headers=admin_headers)
            assert response.status_code == 200
            payload = response.json()
            assert list(payload) == ["accepted", *kinds, "total", "without_proposal"]
            totals = payload["total"]["proposed"] + payload["without_proposal"]
            assert totals == payload["accepted"]

    # -- The stockout memo: the row read and the remedy work out
    # inside it, so it is entered and exited even when no row answers.
    record: list[str] = []

    @contextlib.contextmanager
    def memo():
        record.append("enter")
        try:
            yield
        finally:
            record.append("exit")

    def ranked_recording() -> list[dict]:
        record.append("ranked")
        return []

    monkeypatch.setattr(stockout_decisions, "recommendations_memo", memo)
    monkeypatch.setattr(stockout_decisions, "stockout_ranked", ranked_recording)
    response = client.post("/api/stockout/decisions", json=body, headers=admin_headers)
    assert response.status_code == 404
    assert record == ["enter", "ranked", "exit"]
