"""Issue #2169 proof: the later success that answers a failed
release, transfer or push.

``failure_rows`` sets each failure row's ``proposal`` to the first
later row of the same audit that reached the ERP and answers the
failure — or leaves it null — looking only in the rows the call is
given: a release is answered by a later ``created`` or ``exists`` row
of the same site and supplier that holds every item of the failed
order by the item_code of its stored lines (a failed order with no
stored lines has no answer), a transfer by one between the same two
sites, and a push by a later ``written`` or ``unchanged`` row of the
same item, site and source system.  The proposal has the later row's
id as text in ``record_id``, its outcome in ``decision``, a null
``action``, its time in ``recorded_at``, its ``written_by_name`` or
``actor_name`` in ``recorded_by_name`` (a release's record holds only
an account, so its name is null) and its one-line ``reason`` —
"as <the order number>" left out when the later row has none.  With
several answers, the first one counts, whatever order the rows were
read in.  The failed row's severity, detail and 14-day window stay as
they were, and the stored error text is never shown.

``ExceptionProposal.record_kind`` takes the three record kinds of the
audits alongside ``stockout_decision``, and ``_row_proposal`` answers
a row's own proposal when its source set one, before it looks at the
stockout decisions, so a failed read of the decisions does not lose
it; the acknowledgement's stored event carries it too, through the
same function.

Proved here, with the route's reads replaced so no stored data is
needed:

* the pushes — an earlier success, a later failure, a pending push,
  an ``unchanged`` one and a ``written`` one: the ``unchanged`` one
  answers, the whole proposal checked; nothing answers for another
  item, another site or another ERP, for a success at the same
  moment, or for one without a time, and a failure after a success
  stays open;
* the releases — a later order without one of the items does not
  answer, and the next one with all of them does; nothing answers
  for another site, another supplier, an ``error``, ``aborted`` or
  ``pending`` row, or a row without lines (a failed order with no
  stored lines has no answer), and an ``exists`` row without a
  vendor and an order number gives the shorter text;
* the transfers — only the one between the same two sites answers,
  whatever the order of its lines;
* the order the rows are read in does not matter;
* the route — without ``include_proposal`` no row has a
  ``proposal``, and with it, with the stockout decisions read
  failing, the answered rows carry their proposal and the open ones
  a null, and each acknowledgement stores what the list showed.
"""

import random
from datetime import UTC, date, datetime

from fastapi.testclient import TestClient

from app.api import exceptions as exceptions_api
from app.db.connection import get_cursor
from app.inbox import execution
from app.inbox.rows import ExceptionProposal
from app.main import app

ADMIN_TOKEN = "dev-secret-token:admin"

URL = "/api/exceptions"
ACK_URL = "/api/exceptions/ack"

# The times of the proof's rows, far from the real clock, so the
# 14-day window never depends on the day the test runs.
NOW = datetime(2026, 11, 6, 12, 0, tzinfo=UTC)

T_EARLY = datetime(2026, 11, 4, 8, 0, tzinfo=UTC)
T_FAIL = datetime(2026, 11, 5, 8, 0, tzinfo=UTC)
T_PENDING = datetime(2026, 11, 5, 9, 0, tzinfo=UTC)
T_UNCHANGED = datetime(2026, 11, 5, 10, 0, tzinfo=UTC)
T_WRITTEN = datetime(2026, 11, 5, 11, 0, tzinfo=UTC)
T_AFTER = datetime(2026, 11, 5, 12, 0, tzinfo=UTC)
T_R_FAIL = datetime(2026, 11, 4, 9, 0, tzinfo=UTC)
T_R_PARTIAL = datetime(2026, 11, 4, 10, 0, tzinfo=UTC)
T_R_COMPLETE = datetime(2026, 11, 4, 11, 0, tzinfo=UTC)
T_R_ROUTE = datetime(2026, 11, 4, 15, 0, tzinfo=UTC)
T_T_FAIL = datetime(2026, 11, 5, 8, 0, tzinfo=UTC)
T_T_OTHER = datetime(2026, 11, 5, 8, 30, tzinfo=UTC)
T_T_REVERSED = datetime(2026, 11, 5, 9, 0, tzinfo=UTC)
T_T_ANSWER = datetime(2026, 11, 5, 9, 30, tzinfo=UTC)
T_T_ROUTE = datetime(2026, 11, 5, 9, 0, tzinfo=UTC)
T_P_FAIL_B = datetime(2026, 11, 5, 10, 30, tzinfo=UTC)

REASON_PUSH = "A later push of A at 159 reached acumatica on 2026-11-05."
REASON_RELEASE = (
    "A later release to V1 for site 159, with every item of this one, "
    "reached the ERP as PO-3 on 2026-11-04."
)
REASON_RELEASE_SHORT = (
    "A later release to S3 for site 160, with every item of this one, "
    "reached the ERP on 2026-11-04."
)
REASON_TRANSFER = (
    "A later transfer from 159 to 160, with every item of this one, "
    "reached the ERP as T-4 on 2026-11-05."
)

PROPOSAL_KEYS = {
    "record_kind",
    "record_id",
    "decision",
    "action",
    "recorded_at",
    "recorded_by_name",
    "reason",
}


def _push(row_id, outcome, written_at, item="A", site="159", name=None):
    return {
        "id": row_id,
        "item_code": item,
        "site_code": site,
        "source_system": "acumatica",
        "outcome": outcome,
        "written_by_name": name,
        "written_at": written_at,
    }


def _release(
    row_id,
    outcome,
    updated_at,
    lines=None,
    site="159",
    supplier="S1",
    vendor=None,
    order=None,
):
    return {
        "id": row_id,
        "site_code": site,
        "supplier_code": supplier,
        "outcome": outcome,
        "updated_at": updated_at,
        "lines": lines,
        "vendor_code": vendor,
        "order_nbr": order,
        "actor": "planner",
    }


def _transfer(
    row_id,
    outcome,
    updated_at,
    lines=None,
    frm="159",
    to="160",
    ref=None,
    name=None,
):
    return {
        "id": row_id,
        "from_site_code": frm,
        "to_site_code": to,
        "outcome": outcome,
        "updated_at": updated_at,
        "lines": lines,
        "reference_nbr": ref,
        "actor": "planner",
        "actor_name": name,
    }


def _items(*codes):
    return [
        {"item_code": code, "quantity": 1, "unit_cost": "1.00", "value": "1.00"}
        for code in codes
    ]


def _check_proposal(
    proposal,
    *,
    record_kind,
    record_id,
    decision,
    recorded_at,
    recorded_by_name,
    reason,
):
    """The whole proposal, model or dict: the seven fields exact,
    recorded_at compared as a parsed time."""
    if isinstance(proposal, ExceptionProposal):
        proposal = proposal.model_dump(mode="json")
    assert isinstance(proposal, dict), proposal
    assert set(proposal) == PROPOSAL_KEYS, proposal
    assert proposal["record_kind"] == record_kind
    assert proposal["record_id"] == record_id
    assert proposal["decision"] == decision
    assert proposal["action"] is None
    parsed = datetime.fromisoformat(proposal["recorded_at"])
    assert parsed.astimezone(UTC) == recorded_at
    assert proposal["recorded_by_name"] == recorded_by_name
    assert proposal["reason"] == reason


def test_issue2169_freeform(client, monkeypatch) -> None:
    # -- The pushes --------------------------------------------------------
    # An earlier success, a later failure, a pending push, an
    # unchanged one and a written one: the unchanged one answers, the
    # whole proposal checked.
    push_rows = [
        _push("p-early", "written", T_EARLY),
        _push("p-fail", "failed", T_FAIL),
        _push("p-pending", "pending", T_PENDING),
        {**_push("p-unchanged", "unchanged", T_UNCHANGED), "written_by_name": "Pat"},
        _push("p-written", "written", T_WRITTEN),
    ]
    rows = execution.failure_rows(
        "erp_push_failed",
        push_rows,
        "written_at",
        ("failed",),
        execution.push_detail,
        now=NOW,
    )
    assert [row.key for row in rows] == ["erp_push_failed:p-fail"]
    row = rows[0]
    assert row.kind == "erp_push_failed"
    assert row.severity == "high"
    assert row.detail == "push to acumatica failed"
    assert row.view == "#/writeback"
    assert row.detected_on == date(2026, 11, 5)
    _check_proposal(
        row.proposal,
        record_kind="parameter_writeback",
        record_id="p-unchanged",
        decision="unchanged",
        recorded_at=T_UNCHANGED,
        recorded_by_name="Pat",
        reason=REASON_PUSH,
    )

    def _push_failure(fail, candidates):
        return execution.failure_rows(
            "erp_push_failed",
            [fail, *candidates],
            "written_at",
            ("failed",),
            execution.push_detail,
            now=NOW,
        )

    # Nothing answers for another item, another site or another ERP.
    for fail in (
        _push("p-fail-b", "failed", T_FAIL, item="B"),
        _push("p-fail-160", "failed", T_FAIL, site="160"),
        {**_push("p-fail-odoo", "failed", T_FAIL), "source_system": "odoo"},
    ):
        (only,) = _push_failure(fail, [push_rows[3], push_rows[4]])
        assert only.proposal is None, only.key

    # A success at the same moment does not answer.
    (only,) = _push_failure(
        _push("p-fail-same", "failed", T_UNCHANGED),
        [_push("p-same", "unchanged", T_UNCHANGED)],
    )
    assert only.proposal is None

    # One without a time does not answer (the 10:00 one stands earlier
    # than the failure, so only the one without a time could answer).
    (only,) = _push_failure(
        _push("p-fail-notime", "failed", T_AFTER),
        [_push("p-notime", "written", None), push_rows[3]],
    )
    assert only.proposal is None

    # A failure after a success stays open.
    (only,) = _push_failure(
        _push("p-fail-after", "failed", T_AFTER),
        [push_rows[0], push_rows[3], push_rows[4]],
    )
    assert only.proposal is None

    # -- The releases -------------------------------------------------------
    # A later order without one of the items does not answer, and the
    # next one with all of them does.
    release_rows = [
        _release(71, "error", T_R_FAIL, lines=_items("A", "B")),
        _release(
            72,
            "created",
            T_R_PARTIAL,
            lines=_items("A"),
            vendor="V1",
            order="PO-1",
        ),
        _release(
            73,
            "created",
            T_R_COMPLETE,
            lines=_items("B", "A"),
            vendor="V1",
            order="PO-3",
        ),
    ]
    rows = execution.failure_rows(
        "release_failed",
        release_rows,
        "updated_at",
        ("error", "aborted"),
        execution.release_detail,
        now=NOW,
    )
    assert [row.key for row in rows] == ["release_failed:71"]
    row = rows[0]
    assert row.severity == "high"
    assert row.detail == "release to S1 failed"
    assert row.view == "#/releases"
    assert row.detected_on == date(2026, 11, 4)
    _check_proposal(
        row.proposal,
        record_kind="plan_release",
        record_id="73",
        decision="created",
        recorded_at=T_R_COMPLETE,
        recorded_by_name=None,
        reason=REASON_RELEASE,
    )

    def _release_failure(fail, candidates):
        return execution.failure_rows(
            "release_failed",
            [fail, *candidates],
            "updated_at",
            ("error", "aborted"),
            execution.release_detail,
            now=NOW,
        )

    # Nothing answers for another site or another supplier.
    for fail in (
        _release(74, "error", T_R_FAIL, lines=_items("A", "B"), site="160"),
        _release(75, "error", T_R_FAIL, lines=_items("A", "B"), supplier="S2"),
    ):
        (only,) = _release_failure(fail, [release_rows[2]])
        assert only.proposal is None, only.key

    # Nor an error, an aborted or a pending row (an error or aborted
    # candidate is itself listed — the check is the failed row's).
    for outcome in ("error", "aborted", "pending"):
        rows = _release_failure(
            _release(76, "error", T_R_FAIL, lines=_items("A", "B")),
            [_release(77, outcome, T_R_PARTIAL, lines=_items("A", "B"))],
        )
        by_key = {row.key: row for row in rows}
        assert by_key["release_failed:76"].proposal is None, outcome

    # Nor a row without lines.
    (only,) = _release_failure(
        _release(78, "error", T_R_FAIL, lines=_items("A", "B")),
        [_release(79, "created", T_R_PARTIAL, vendor="V1", order="PO-9")],
    )
    assert only.proposal is None

    # A failed order with no stored lines has no answer.
    (only,) = _release_failure(
        _release(80, "error", T_R_FAIL),
        [release_rows[2]],
    )
    assert only.proposal is None

    # An exists row without a vendor and an order number gives the
    # shorter text.
    (only,) = _release_failure(
        _release(
            81,
            "error",
            T_R_FAIL,
            lines=_items("C"),
            site="160",
            supplier="S3",
        ),
        [
            _release(
                82,
                "exists",
                T_R_PARTIAL,
                lines=_items("C"),
                site="160",
                supplier="S3",
            )
        ],
    )
    _check_proposal(
        only.proposal,
        record_kind="plan_release",
        record_id="82",
        decision="exists",
        recorded_at=T_R_PARTIAL,
        recorded_by_name=None,
        reason=REASON_RELEASE_SHORT,
    )

    # -- The transfers -------------------------------------------------------
    # Only the one between the same two sites answers, whatever the
    # order of its lines.
    transfer_rows = [
        _transfer(91, "error", T_T_FAIL, lines=_items("A", "B")),
        _transfer(92, "created", T_T_OTHER, lines=_items("A", "B"), to="161"),
        _transfer(93, "created", T_T_REVERSED, lines=_items("A", "B"), frm="160"),
        _transfer(
            94,
            "created",
            T_T_ANSWER,
            lines=_items("B", "A"),
            ref="T-4",
            name="Rita",
        ),
    ]
    rows = execution.failure_rows(
        "transfer_failed",
        transfer_rows,
        "updated_at",
        ("error", "aborted"),
        execution.transfer_detail,
        now=NOW,
    )
    assert [row.key for row in rows] == ["transfer_failed:91"]
    row = rows[0]
    assert row.severity == "high"
    assert row.detail == "transfer 159 \u2192 160 failed"
    assert row.view == "#/orders"
    assert row.detected_on == date(2026, 11, 5)
    _check_proposal(
        row.proposal,
        record_kind="transfer_release",
        record_id="94",
        decision="created",
        recorded_at=T_T_ANSWER,
        recorded_by_name="Rita",
        reason=REASON_TRANSFER,
    )

    # -- The order the rows are read in does not matter ----------------------
    def _dumped(kind, ts_field, outcomes, detail_for, source_rows):
        return [
            row.model_dump(mode="json")
            for row in execution.failure_rows(
                kind, source_rows, ts_field, outcomes, detail_for, now=NOW
            )
        ]

    KINDS = {
        "push": ("erp_push_failed", "written_at", ("failed",), execution.push_detail),
        "release": (
            "release_failed",
            "updated_at",
            ("error", "aborted"),
            execution.release_detail,
        ),
        "transfer": (
            "transfer_failed",
            "updated_at",
            ("error", "aborted"),
            execution.transfer_detail,
        ),
    }
    for name, source_rows in (
        ("push", push_rows),
        ("release", release_rows),
        ("transfer", transfer_rows),
    ):
        kind, ts_field, outcomes, detail_for = KINDS[name]
        expected = _dumped(kind, ts_field, outcomes, detail_for, source_rows)
        reversed_rows = list(reversed(source_rows))
        assert _dumped(kind, ts_field, outcomes, detail_for, reversed_rows) == expected
        shuffled_rows = list(source_rows)
        random.Random(2169).shuffle(shuffled_rows)
        assert _dumped(kind, ts_field, outcomes, detail_for, shuffled_rows) == expected

    # -- The route -------------------------------------------------------------
    # The route's reads, replaced: the three audits answer the rows of
    # this proof and the stockout decisions read fails, so no stored
    # data is needed.
    route_releases = [
        _release(71, "error", T_R_FAIL, lines=_items("A", "B")),
        _release(
            72,
            "created",
            T_R_ROUTE,
            lines=_items("B", "A"),
            vendor="V1",
            order="PO-3",
        ),
        _release(73, "aborted", T_R_PARTIAL, lines=_items("C"), supplier="S2"),
    ]
    route_transfers = [
        _transfer(91, "error", T_T_FAIL, lines=_items("A")),
        _transfer(
            92,
            "created",
            T_T_ROUTE,
            lines=_items("A"),
            ref="T-4",
            name="Rita",
        ),
        _transfer(93, "error", T_T_OTHER, lines=_items("A"), frm="160", to="161"),
    ]
    route_pushes = [
        _push("push-1", "failed", T_UNCHANGED),
        _push("push-2", "unchanged", T_WRITTEN, name="Pat"),
        _push("push-3", "failed", T_P_FAIL_B, item="B"),
    ]
    monkeypatch.setattr(exceptions_api, "_utcnow", lambda: NOW)
    monkeypatch.setattr(
        exceptions_api._plan_releases_repo, "list_newest", lambda: route_releases
    )
    monkeypatch.setattr(
        exceptions_api._transfer_releases_repo,
        "list_newest",
        lambda limit=200: route_transfers,
    )
    monkeypatch.setattr(
        exceptions_api._transfer_releases_repo, "list_in_flight", lambda: []
    )
    monkeypatch.setattr(
        exceptions_api._parameter_writebacks_repo,
        "list",
        lambda limit=100, offset=0, item_code=None, site_code=None: route_pushes,
    )
    decisions_calls = []

    def _decisions_read(*args, **kwargs):
        decisions_calls.append((args, kwargs))
        raise RuntimeError("the stockout decisions read fails")

    monkeypatch.setattr(
        exceptions_api._stockout_decisions_repo, "current_all", _decisions_read
    )

    # What the list answers for the six failure rows: the three
    # answered rows' proposals, the open three's nulls.
    ANSWERED = {
        "release_failed:71": {
            "record_kind": "plan_release",
            "record_id": "72",
            "decision": "created",
            "recorded_at": T_R_ROUTE,
            "recorded_by_name": None,
            "reason": REASON_RELEASE,
        },
        "transfer_failed:91": {
            "record_kind": "transfer_release",
            "record_id": "92",
            "decision": "created",
            "recorded_at": T_T_ROUTE,
            "recorded_by_name": "Rita",
            "reason": REASON_TRANSFER,
        },
        "erp_push_failed:push-1": {
            "record_kind": "parameter_writeback",
            "record_id": "push-2",
            "decision": "unchanged",
            "recorded_at": T_WRITTEN,
            "recorded_by_name": "Pat",
            "reason": REASON_PUSH,
        },
    }
    OPEN = ("release_failed:73", "transfer_failed:93", "erp_push_failed:push-3")

    # Without the parameter no row has a proposal — and the decisions
    # are not read.
    response = client.get(URL)
    assert response.status_code == 200, response.text
    body = response.json()
    for key in (*ANSWERED, *OPEN):
        assert any(row["key"] == key for row in body["rows"]), key
    for row in body["rows"]:
        assert "proposal" not in row, row["key"]
    assert decisions_calls == []

    # With it, and with the stockout decisions read failing: the
    # answered rows carry their proposal and the open ones a null.
    response = client.get(URL, params={"include_proposal": "true"})
    assert response.status_code == 200, response.text
    assert decisions_calls, "the stockout decisions read ran (and failed)"
    listed = {row["key"]: row for row in response.json()["rows"]}
    for key, expected in ANSWERED.items():
        _check_proposal(listed[key]["proposal"], **expected)
    for key in OPEN:
        assert listed[key]["proposal"] is None, key

    # Each acknowledgement stores what the list showed.
    admin = TestClient(app, headers={"Authorization": f"Bearer {ADMIN_TOKEN}"})
    for key in (*ANSWERED, *OPEN):
        response = admin.put(ACK_URL, json={"key": key})
        assert response.status_code == 200, response.text
    with get_cursor() as cur:
        cur.execute(
            "SELECT key, kind, item_code, site_code, proposal "
            "FROM exception_ack_events ORDER BY id"
        )
        events = [dict(row) for row in cur.fetchall()]
    assert [event["key"] for event in events] == [*ANSWERED, *OPEN]
    for event in events:
        key = event["key"]
        assert event["kind"] == key.split(":")[0]
        if key == "erp_push_failed:push-1":
            assert event["item_code"] == "A"
            assert event["site_code"] == "159"
        elif key == "erp_push_failed:push-3":
            assert event["item_code"] == "B"
            assert event["site_code"] == "159"
        else:
            assert event["item_code"] is None
            assert event["site_code"] is None
        if key in OPEN:
            assert event["proposal"] is None, event
        else:
            _check_proposal(event["proposal"], **ANSWERED[key])
