"""Issue #2189 proof: the "budgets" source of the exceptions inbox.

Against the test database, with the server date pinned to
2026-12-15 in the modules that resolve it while serving the answers
(``app.api.exceptions``, ``app.aggregate.projection``,
``app.aggregate.spend``, ``app.stats.demand`` and
``app.recommend.expedite`` — the proof never depends on the wall
clock), the horizon's six months are 2026-12 through 2027-05:

  * one item-site has an open order for the third month (2027-02 —
    100 units at $5.00, $500.00 of committed spend) and another has
    no stock and sells ten a day, so the projection plans receipts
    for it from the first month on;
  * budgets are stored through the API
    (``PUT /api/purchase-budgets/{month}``, the admin role) and each
    amount the rows say is compared with the one of
    ``GET /api/aggregate/spend?months=6`` over the same data;
  * no budget, or only budgets of last month (2026-11) and of the
    month after the six (2027-06): no row, and the spend is not
    projected (the route's ``spend_against_budget`` name, stood in
    for a recorder, is never called);
  * a budget one dollar above the month's spend: projected once —
    the recorder sees exactly one call, with ``months=6`` — and no
    row;
  * a month whose planned orders break the budget (2026-12) and one
    whose placed orders break it alone (2027-02): two rows, both
    "month_over_budget", both medium, each with its own sentence,
    in the order of the months, ``detected_on`` the pinned date,
    view "#/aggregate" and no item and no site;
  * with the second month's budget exactly its placed orders, that
    month says its planned ones can still be deferred;
  * an admin acknowledges one of the two and the other stays open;
  * any signed-in user (the role "user" of the fixture client) reads
    both, while the admin-only routes the proof uses — the
    acknowledgement store and the budget store — refuse the user
    403, and a request with no token is refused 401;
  * a projection that raises: ``sources_failed`` is
    ``["budgets"]``, the log of ``app.api.exceptions`` holds the
    warning "exceptions: source budgets failed: RuntimeError" (the
    raised message never logged, no exception info) and the other
    rows are still there;
  * the rows alone: a month of the spend answer with a missing
    figure, a text, a truth value or NaN in place of an amount,
    one with an overrun of 0.4 cents, and a month whose label is
    not YYYY-MM are left out, while a good month still answers its
    row; the committed spend is counted in cents — 0.4 cents over
    the budget is within it, 0.6 cents over is not; and a huge
    finite amount never raises — the row of an overrun that stays
    in the float range still answers, the one whose subtraction
    overflows it is left out.
"""

import logging
import os
from datetime import UTC, date, datetime, timedelta

from fastapi.testclient import TestClient

import app.aggregate.projection as projection_module
import app.aggregate.spend as spend_module
import app.api.exceptions as exceptions
import app.recommend.expedite as expedite_module
import app.stats.demand as demand_module
from app.aggregate.projection import planned_orders
from app.db.connection import get_connection
from app.inbox.budget import month_over_budget_rows
from app.inbox.rows import money
from app.main import app
from tests.factories import (
    insert_demand_events,
    insert_item_site,
    insert_lead_times,
    insert_on_hand,
    insert_open_purchase_line,
)

TAG = "2189"

# The pinned server date: the horizon's six months are its month
# and the five after.
TODAY = date(2026, 12, 15)
MONTHS = ["2026-12", "2027-01", "2027-02", "2027-03", "2027-04", "2027-05"]
LAST_MONTH = "2026-11"
MONTH_AFTER = "2027-06"

# The seeded item-sites: A carries the open order promised in the
# third month, B has no stock and sells ten a day.
IA, SA = "IA2189", "SA2189"
IB, SB = "IB2189", "SB2189"

# The demand history: 360 smooth days ending two days before the
# pinned date, so the shared default as-of stays the data's.
LAST_DEMAND_DAY = TODAY - timedelta(days=2)
FIRST_DEMAND_DAY = LAST_DEMAND_DAY - timedelta(days=359)
SYNC_AS_OF = datetime(2026, 12, 13, 0, 0, 0, tzinfo=UTC)

URL = "/api/exceptions"
SPEND_URL = "/api/aggregate/spend?months=6"
ACK_URL = "/api/exceptions/ack"

ADMIN_TOKEN = "dev-secret-token:admin"


class _FixedDate(date):
    """The pinned server date for the modules that resolve it."""

    @classmethod
    def today(cls):
        return TODAY


class _SpendRecorder:
    """The stand-in for the route module's ``spend_against_budget``:
    it records every call — the source's one projection per call,
    with its keyword arguments — and, while ``raise_on_call`` is
    set, raises instead of answering, the way the proof makes the
    projection fail."""

    calls: list = []
    raise_on_call = False

    def __init__(self, real):
        self.real = real

    def __call__(self, **kwargs):
        _SpendRecorder.calls.append(kwargs)
        if _SpendRecorder.raise_on_call:
            raise RuntimeError("the spend projection is down")
        return self.real(**kwargs)


class _LogCapture(logging.Handler):
    """A handler that keeps every record it is given."""

    def __init__(self):
        super().__init__(level=logging.NOTSET)
        self.records = []

    def emit(self, record):
        self.records.append(record)


def _seed(cur) -> None:
    """The projection's inputs, seeded through the factories.

    A: 10 a day, $5.00 a unit, 50 on hand, and one open order of
    100 units promised 2027-02-10 — the third month of the horizon.
    B: 10 a day, $2.00 a unit and no stock at all: the projection
    plans receipts for it.
    """
    daily = {FIRST_DEMAND_DAY + timedelta(days=i): 10.0 for i in range(360)}
    insert_item_site(
        cur,
        IA,
        SA,
        tag=TAG,
        unit_cost=5.0,
        reorder_point=100.0,
        safety_stock=10.0,
    )
    insert_demand_events(cur, IA, SA, daily, tag=TAG)
    insert_lead_times(
        cur,
        IA,
        [
            (date(2026, 10, 21), date(2026, 10, 31)),
            (date(2026, 10, 31), date(2026, 11, 10)),
            (date(2026, 11, 10), date(2026, 11, 20)),
        ],
        tag=TAG,
        supplier_code="SUPA2189",
        site_code=SA,
    )
    insert_on_hand(cur, IA, SA, 50.0, SYNC_AS_OF, tag=TAG)
    insert_open_purchase_line(
        cur,
        IA,
        SA,
        "bk-2189-a",
        tag=TAG,
        supplier_code="SUPA2189",
        open_units=100.0,
        promised_on=date(2027, 2, 10),
        ordered_on=date(2027, 1, 5),
        as_of=SYNC_AS_OF,
    )
    insert_item_site(
        cur,
        IB,
        SB,
        tag=TAG,
        unit_cost=2.0,
        reorder_point=50.0,
        safety_stock=5.0,
    )
    insert_demand_events(cur, IB, SB, daily, tag=TAG)
    insert_lead_times(
        cur,
        IB,
        [(date(2026, 11, 25 + i), date(2026, 11, 28 + i)) for i in range(3)],
        tag=TAG,
        supplier_code="SUPB2189",
        site_code=SB,
    )


def _expected_detail(month_row: dict, budget: float) -> str:
    """The row's detail from one month of the spend answer: the
    amounts as the spend route answers them, the way the row writes
    them."""
    total = month_row["total_spend"]
    committed = month_row["committed_spend"]
    planned = month_row["planned_spend"]
    detail = (
        f"Projected purchases for {month_row['month']} come to "
        f"{money(total)}, {money(total - budget)} over the budget of "
        f"{money(budget)}."
    )
    if committed <= budget:
        detail += (
            f" {money(planned)} of that is planned orders, which can "
            "still be deferred."
        )
    else:
        detail += (
            f" The orders already placed come to {money(committed)}, "
            "so deferring planned ones is not enough."
        )
    return detail


def test_issue2189_freeform(client, monkeypatch):
    # The pinned server date, in every module that resolves one.
    monkeypatch.setattr(exceptions, "date", _FixedDate)
    monkeypatch.setattr(projection_module, "date", _FixedDate)
    monkeypatch.setattr(spend_module, "date", _FixedDate)
    monkeypatch.setattr(demand_module, "date", _FixedDate)
    monkeypatch.setattr(expedite_module, "date", _FixedDate)

    conn = get_connection()
    try:
        with conn.cursor() as cur:
            _seed(cur)
        conn.commit()
    finally:
        conn.close()

    admin = TestClient(app, headers={"Authorization": f"Bearer {ADMIN_TOKEN}"})

    def _spend() -> dict:
        """The spend answer of the six-month horizon, by month —
        read through the fixture client, the role "user"."""
        response = client.get(SPEND_URL)
        assert response.status_code == 200, response.text
        return {row["month"]: row for row in response.json()["months"]}

    def _exceptions(caller) -> dict:
        response = caller.get(URL)
        assert response.status_code == 200, response.text
        return response.json()

    def _month_rows(body) -> list:
        return [row for row in body["rows"] if row["kind"] == "month_over_budget"]

    def _store_budget(month: str, amount: float):
        response = admin.put(f"/api/purchase-budgets/{month}", json={"amount": amount})
        assert response.status_code == 200, response.text

    def _drop_budget(month: str):
        response = admin.delete(f"/api/purchase-budgets/{month}")
        assert response.status_code == 204, response.text

    # The route's projection, stood in for the recorder.
    _SpendRecorder.calls = []
    _SpendRecorder.raise_on_call = False
    monkeypatch.setattr(
        exceptions,
        "spend_against_budget",
        _SpendRecorder(exceptions.spend_against_budget),
    )

    # --- The seeded shape of the horizon ------------------------------
    # The open order lands in the third month; the no-stock item
    # plans receipts from the first month on.
    spend = _spend()
    assert list(spend) == MONTHS
    assert spend[MONTHS[2]]["committed_spend"] == 500.0
    assert spend[MONTHS[0]]["committed_spend"] == 0.0
    for month in MONTHS:
        assert spend[month]["planned_spend"] > 0.0
    assert any(entry["item_code"] == IB for entry in planned_orders(months=6))

    # --- No budget: no row, and the spend is not projected ------------
    _SpendRecorder.calls = []
    _SpendRecorder.raise_on_call = True
    body = _exceptions(client)
    assert _SpendRecorder.calls == []
    assert "budgets" not in body["sources_failed"]
    assert _month_rows(body) == []
    _SpendRecorder.raise_on_call = False

    # --- Only budgets of last month and of the month after the six:
    #     no row, and the spend is not projected ------------------------
    _store_budget(LAST_MONTH, 1000.0)
    _store_budget(MONTH_AFTER, 2000.0)
    _SpendRecorder.calls = []
    body = _exceptions(client)
    assert _SpendRecorder.calls == []
    assert "budgets" not in body["sources_failed"]
    assert _month_rows(body) == []
    _drop_budget(LAST_MONTH)
    _drop_budget(MONTH_AFTER)

    # --- A budget one dollar above the month's spend: projected once,
    #     no row ---------------------------------------------------------
    spend = _spend()
    _store_budget(MONTHS[0], spend[MONTHS[0]]["total_spend"] + 1.0)
    _SpendRecorder.calls = []
    body = _exceptions(client)
    assert _SpendRecorder.calls == [{"months": 6}]
    assert _month_rows(body) == []
    _drop_budget(MONTHS[0])

    # --- The two over-budget months: two rows, medium, each with its
    #     own sentence ----------------------------------------------------
    spend = _spend()
    planned_month = spend[MONTHS[0]]
    placed_month = spend[MONTHS[2]]
    budget_planned = planned_month["total_spend"] - 1.0
    budget_placed = placed_month["committed_spend"] - 1.0
    _store_budget(MONTHS[0], budget_planned)
    _store_budget(MONTHS[2], budget_placed)
    _SpendRecorder.calls = []
    body = _exceptions(client)
    assert _SpendRecorder.calls == [{"months": 6}]
    rows = _month_rows(body)
    assert [row["key"] for row in rows] == [
        f"month_over_budget:{MONTHS[0]}",
        f"month_over_budget:{MONTHS[2]}",
    ]
    for row in rows:
        assert row["severity"] == "medium"
        assert row["title"] == "Month over budget"
        assert row["item_code"] is None
        assert row["site_code"] is None
        assert row["view"] == "#/aggregate"
        assert row["detected_on"] == TODAY.isoformat()
    # Each amount is the one of the spend answer of the same month.
    assert rows[0]["detail"] == _expected_detail(planned_month, budget_planned)
    assert rows[1]["detail"] == _expected_detail(placed_month, budget_placed)
    assert (
        f" {money(planned_month['planned_spend'])} of that is planned "
        "orders, which can still be deferred." in rows[0]["detail"]
    )
    assert (
        f" The orders already placed come to "
        f"{money(placed_month['committed_spend'])}, so deferring "
        "planned ones is not enough." in rows[1]["detail"]
    )

    # --- A budget exactly the placed orders: the second month says its
    #     planned ones can still be deferred ------------------------------
    _store_budget(MONTHS[2], placed_month["committed_spend"])
    body = _exceptions(client)
    placed_row = next(
        row
        for row in _month_rows(body)
        if row["key"] == f"month_over_budget:{MONTHS[2]}"
    )
    assert placed_row["detail"] == _expected_detail(
        placed_month, placed_month["committed_spend"]
    )
    assert "which can still be deferred." in placed_row["detail"]

    # --- An admin acknowledges one of the two; the other stays open -----
    response = admin.put(ACK_URL, json={"key": f"month_over_budget:{MONTHS[0]}"})
    assert response.status_code == 200, response.text
    body = _exceptions(admin)
    rows = {row["key"]: row for row in _month_rows(body)}
    assert rows[f"month_over_budget:{MONTHS[0]}"]["acknowledged"] is True
    assert rows[f"month_over_budget:{MONTHS[0]}"]["acknowledged_by_name"]
    assert rows[f"month_over_budget:{MONTHS[2]}"]["acknowledged"] is False

    # --- Any signed-in user reads both -----------------------------------
    body = _exceptions(client)
    rows = _month_rows(body)
    assert [row["key"] for row in rows] == [
        f"month_over_budget:{MONTHS[0]}",
        f"month_over_budget:{MONTHS[2]}",
    ]
    # The admin-only routes the proof uses refuse the user...
    response = client.put(ACK_URL, json={"key": f"month_over_budget:{MONTHS[2]}"})
    assert response.status_code == 403, response.text
    response = client.put(f"/api/purchase-budgets/{MONTHS[1]}", json={"amount": 1.0})
    assert response.status_code == 403, response.text
    # ...and a request with no token is refused as unauthenticated.
    assert TestClient(app).get(URL).status_code == 401
    assert TestClient(app).get(SPEND_URL).status_code == 401

    # --- A projection that raises: "budgets" in sources_failed, the
    #     warning logged, the other rows still there ----------------------
    log = logging.getLogger(exceptions.__name__)
    old_level, old_disabled = log.level, log.disabled
    log.setLevel(logging.WARNING)
    log.disabled = False
    capture = _LogCapture()
    log.addHandler(capture)
    try:
        _SpendRecorder.calls = []
        _SpendRecorder.raise_on_call = True
        body = _exceptions(admin)
    finally:
        log.removeHandler(capture)
        log.setLevel(old_level)
        log.disabled = old_disabled
        _SpendRecorder.raise_on_call = False
    assert body["sources_failed"] == ["budgets"]
    assert _month_rows(body) == []
    # The other rows are still there — the stockouts of the seeded
    # item-sites among them.
    assert any(
        row["item_code"] == IB
        for row in body["rows"]
        if row["kind"] in ("stockout_likely", "stockout_at_risk")
    )
    warnings = [
        record for record in capture.records if record.levelno == logging.WARNING
    ]
    assert [record.getMessage() for record in warnings] == [
        "exceptions: source budgets failed: RuntimeError"
    ]
    assert warnings[0].exc_info is None
    assert not any(
        "the spend projection is down" in record.getMessage()
        for record in capture.records
    )

    # --- The rows alone: the hostile months are left out, the good one
    #     still answers -----------------------------------------------------
    good = {
        "month": "2027-01",
        "committed_spend": 4250.0,
        "planned_spend": 9000.0,
        "total_spend": 13250.0,
        "budget": 10000.0,
        "remaining": -3250.0,
        "over_budget": True,
    }
    hostile_view = {
        "months": [
            # The missing figure.
            {
                "month": "2027-02",
                "planned_spend": 5.0,
                "total_spend": 6.0,
                "budget": 1.0,
                "over_budget": True,
            },
            # A text in place of an amount.
            {
                "month": "2027-03",
                "committed_spend": "ten",
                "planned_spend": 5.0,
                "total_spend": 6.0,
                "budget": 1.0,
                "over_budget": True,
            },
            # A truth value in place of an amount.
            {
                "month": "2027-04",
                "committed_spend": True,
                "planned_spend": 5.0,
                "total_spend": 6.0,
                "budget": 1.0,
                "over_budget": True,
            },
            # A NaN in place of an amount.
            {
                "month": "2027-05",
                "committed_spend": 0.0,
                "planned_spend": float("nan"),
                "total_spend": 6.0,
                "budget": 1.0,
                "over_budget": True,
            },
            # An overrun of 0.4 cents: none.
            {
                "month": "2027-06",
                "committed_spend": 0.0,
                "planned_spend": 10.004,
                "total_spend": 10.004,
                "budget": 10.0,
                "over_budget": True,
            },
            # A month label that is not YYYY-MM.
            {
                "month": "not-a-month",
                "committed_spend": 0.0,
                "planned_spend": 5.0,
                "total_spend": 6.0,
                "budget": 1.0,
                "over_budget": True,
            },
            # A label whose month is not one of the twelve.
            {
                "month": "2027-13",
                "committed_spend": 0.0,
                "planned_spend": 5.0,
                "total_spend": 6.0,
                "budget": 1.0,
                "over_budget": True,
            },
            good,
            # The committed spend a 0.4-cent fraction over the
            # budget: counted in cents it rounds to the budget's
            # cents, so it is within it.
            {
                "month": "2027-08",
                "committed_spend": 100.004,
                "planned_spend": 50.0,
                "total_spend": 150.0,
                "budget": 100.0,
                "over_budget": True,
            },
            # The committed spend a 0.6-cent fraction over: one
            # cent above the budget's cents, so deferring is not
            # enough.
            {
                "month": "2027-09",
                "committed_spend": 100.006,
                "planned_spend": 50.0,
                "total_spend": 150.0,
                "budget": 100.0,
                "over_budget": True,
            },
            "not-a-month",
        ]
    }
    rows = month_over_budget_rows(hostile_view, today=TODAY)
    assert [row.key for row in rows] == [
        "month_over_budget:2027-01",
        "month_over_budget:2027-08",
        "month_over_budget:2027-09",
    ]
    assert rows[0].detail == (
        "Projected purchases for 2027-01 come to $13,250.00, $3,250.00 "
        "over the budget of $10,000.00. $9,000.00 of that is planned "
        "orders, which can still be deferred."
    )
    # The committed spend is counted in cents: the 0.4-cent overrun
    # rounds to the budget's cents and is within it, the 0.6-cent
    # one rounds a cent above.
    assert rows[1].detail == (
        "Projected purchases for 2027-08 come to $150.00, $50.00 over "
        "the budget of $100.00. $50.00 of that is planned orders, "
        "which can still be deferred."
    )
    assert rows[2].detail == (
        "Projected purchases for 2027-09 come to $150.00, $50.00 over "
        "the budget of $100.00. The orders already placed come to "
        "$100.01, so deferring planned ones is not enough."
    )
    assert rows[0].detected_on == TODAY

    # A huge finite amount never raises: the overrun that stays in
    # the float range still answers its row, the one whose
    # subtraction overflows it is left out.
    huge = {
        "months": [
            {
                "month": "2027-01",
                "committed_spend": 0.0,
                "planned_spend": 1e308,
                "total_spend": 1e308,
                "budget": 0.0,
                "over_budget": True,
            },
            {
                "month": "2027-02",
                "committed_spend": 0.0,
                "planned_spend": 1e308,
                "total_spend": 1e308,
                "budget": -1e308,
                "over_budget": True,
            },
        ]
    }
    rows = month_over_budget_rows(huge, today=TODAY)
    assert [row.key for row in rows] == ["month_over_budget:2027-01"]
    assert rows[0].detail.startswith("Projected purchases for 2027-01 come to ")
    assert "over the budget of $0.00." in rows[0].detail
    assert rows[0].detail.endswith("which can still be deferred.")
    assert month_over_budget_rows({"months": None}, today=TODAY) == []
    assert month_over_budget_rows(None, today=TODAY) == []
