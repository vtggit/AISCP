"""Issue #1755 proof: the three list routers share one row enrichment.

The helper, no database: five rows at one site — A dismissed and not
lapsed, B dismissed and lapsed, C with no decision, D snoozed until
tomorrow and E accepted — with a lapse function that records the rows
it is asked about and answers with a flag on the row, and a small
pydantic decision model.  ``queue_rows.enriched_rows`` returns the
pairs in the rows' order; it asks the lapse function about A, B, D and
E only; each decided row's ``decision`` is the model with its item
code and C's is null; ``decision_lapsed`` is true for B only;
``hidden`` is true for A and D only; and each row keeps its own
fields.

The routers, no database: for each of the three, ``_repo`` is replaced
by a fake whose ``current_all()`` counts its calls and
``queue_rows.enriched_rows`` by a recorder that returns a sentinel.
``_enriched_rows(rows)`` returns the sentinel, ``current_all()`` ran
once, and the recorder got the fake's decision list itself, the
queue's model and the router's own ``_decision_lapsed`` — drift and
stockout pass the rows as given, and excess passes them with
``dead_reason`` explicit (null when absent, kept when present).
"""

from datetime import UTC, date, datetime, timedelta

from pydantic import BaseModel
from pytest import MonkeyPatch

import app.api.drift as drift_api
import app.api.excess as excess_api
import app.api.queue_rows as queue_rows
import app.api.stockout as stockout_api

SITE = "S1755"


class _Decision(BaseModel):
    """The small decision model the proof hands the shared helper."""

    item_code: str
    site_code: str
    decision: str
    snooze_until: date | None = None


class _CountingRepo:
    """A stand-in ``_repo`` whose ``current_all()`` counts its calls."""

    def __init__(self, decisions: list[dict]) -> None:
        self.decisions = decisions
        self.calls = 0

    def current_all(self) -> list[dict]:
        self.calls += 1
        return self.decisions


def _check_helper() -> None:
    # Five rows at one site: A dismissed and not lapsed, B dismissed
    # and lapsed, C with no decision, D snoozed until tomorrow and E
    # accepted.  The lapse flag the lapse function reads rides on the
    # row, so each row keeps it in the answer.
    rows = [
        {"item_code": "A", "site_code": SITE, "lapse": False, "note": "dismissed"},
        {"item_code": "B", "site_code": SITE, "lapse": True, "note": "dismissed"},
        {"item_code": "C", "site_code": SITE, "note": "undecided"},
        {"item_code": "D", "site_code": SITE, "lapse": False, "note": "snoozed"},
        {"item_code": "E", "site_code": SITE, "lapse": False, "note": "accepted"},
    ]
    # Tomorrow, on the server's UTC date the snooze rule compares
    # against, so D's snooze hides its row no matter when this runs.
    tomorrow = datetime.now(UTC).date() + timedelta(days=1)
    decisions = [
        {"item_code": "A", "site_code": SITE, "decision": "dismissed"},
        {"item_code": "B", "site_code": SITE, "decision": "dismissed"},
        {
            "item_code": "D",
            "site_code": SITE,
            "decision": "snoozed",
            "snooze_until": tomorrow,
        },
        {"item_code": "E", "site_code": SITE, "decision": "accepted"},
    ]
    asked: list[dict] = []

    def lapse(row: dict, decision: dict) -> bool:
        # The lapse rule the proof stands in for: it records the row it
        # is asked about and answers with the flag on the row.
        asked.append(row)
        return row["lapse"]

    pairs = queue_rows.enriched_rows(rows, decisions, _Decision, lapse)

    # The pairs come back in the rows' order ...
    assert [row["item_code"] for row, _hidden in pairs] == ["A", "B", "C", "D", "E"]
    # ... and the lapse function was asked about A, B, D and E only: C
    # has no decision, so it is false and never asks.
    assert [row["item_code"] for row in asked] == ["A", "B", "D", "E"]

    by_code = {row["item_code"]: (row, hidden) for row, hidden in pairs}
    # Each decided row's decision is the model with its item code, and
    # C's is None.
    for code in ("A", "B", "D", "E"):
        decision, _hidden = by_code[code]
        assert isinstance(decision["decision"], _Decision)
        assert decision["decision"].item_code == code
    assert by_code["C"][0]["decision"] is None

    # decision_lapsed is true for B only ...
    lapsed = [
        code for code, (row, _hidden) in by_code.items() if row["decision_lapsed"]
    ]
    assert lapsed == ["B"]
    # ... and hidden is true for A and D only: the not-yet-lapsed
    # dismissal and the snooze until tomorrow.
    hidden = [code for code, (_row, is_hidden) in by_code.items() if is_hidden]
    assert hidden == ["A", "D"]

    # Each row keeps its own fields.
    original = {row["item_code"]: row for row in rows}
    for row, _hidden in pairs:
        for key, value in original[row["item_code"]].items():
            assert row[key] == value


def _check_router(monkeypatch: MonkeyPatch, router, model, rows: list[dict]) -> None:
    decisions = [{"item_code": "A", "site_code": SITE, "decision": "accepted"}]
    repo = _CountingRepo(decisions)
    sentinel = object()
    recorded: dict[str, tuple] = {}

    def recorder(*args) -> object:
        # The recorder: it keeps what the router passed it and answers
        # with the sentinel.
        recorded["args"] = args
        return sentinel

    monkeypatch.setattr(router, "_repo", repo)
    monkeypatch.setattr(queue_rows, "enriched_rows", recorder)

    assert router._enriched_rows(rows) is sentinel
    # current_all() ran once — one read of the current decisions per
    # request, never one query per row.
    assert repo.calls == 1

    passed_rows, passed_decisions, passed_model, passed_lapse = recorded["args"]
    # The recorder got the fake's decision list itself, the queue's
    # model and the router's own _decision_lapsed.
    assert passed_decisions is decisions
    assert passed_model is model
    assert passed_lapse is router._decision_lapsed

    if router is excess_api:
        # excess passes the rows with dead_reason explicit: null when
        # absent, kept when present — and the rows as given are not
        # touched.
        assert passed_rows == [
            {**row, "dead_reason": row.get("dead_reason")} for row in rows
        ]
        assert passed_rows is not rows
        assert rows[0].get("dead_reason") is None and "dead_reason" not in rows[0]
    else:
        # drift and stockout pass the rows as given.
        assert passed_rows is rows


def test_issue1755_freeform(monkeypatch: MonkeyPatch) -> None:
    # -- The helper ----------------------------------------------------
    _check_helper()

    # -- The routers ---------------------------------------------------
    rows = [
        {"item_code": "A", "site_code": SITE},
        {"item_code": "B", "site_code": SITE, "note": "undecided"},
    ]
    _check_router(monkeypatch, drift_api, drift_api.PlannerDecision, rows)
    _check_router(monkeypatch, stockout_api, stockout_api.StockoutDecision, rows)

    excess_rows = [
        {"item_code": "A", "site_code": SITE, "excess_units": 10.0},
        {
            "item_code": "B",
            "site_code": SITE,
            "excess_units": 5.0,
            "dead_reason": "stopped",
        },
    ]
    _check_router(monkeypatch, excess_api, excess_api.ExcessDecision, excess_rows)
