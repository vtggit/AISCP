"""Issue #2155 proof: past-due supply in the aggregate projection.

An open purchase line whose promised date has passed is still expected
for 90 days: ``app.aggregate.projection`` counts it as promised on the
projection's start date, so it arrives in the first month — in the
as-is figures, the planned walk and the committed spend alike.  A line
promised more than 90 days before the start is stale: no supply at
all.  The in-flight release lines take the feed's order numbers from
all of the feed's lines, stale ones included: a release whose order
the ERP still carries is not in flight.

Against the test database, with ``AIERP_SERVICE_LEVEL`` unset and the
server date pinned to 2026-10-02 in the modules that resolve it while
serving the three answers (``app.aggregate.projection``,
``app.aggregate.spend`` and ``app.stats.demand`` — the proof never
depends on the wall clock), seeded with
``test_issue927_freeform``'s data through its ``_seed_projection``
(among the open lines, I2's 40 units at S1, ``id-ol-927-2a``, promised
2026-09-20 — twelve days past due):

  * a state is the three answers together —
    ``GET /api/aggregate/projection?months=6``,
    ``GET /api/aggregate/spend?months=6`` and
    ``planned_orders(months=6)`` — and most checks compare the states
    of two versions of the same data;
  * the past-due line arrives in the first month: S1's 2026-10 bucket
    has a projected supply of 40 units, worth 40.0;
  * the line promised on the start date gives the same state as it
    promised 2026-09-20, and promised 2026-09-20 again, the first
    state;
  * a 25-unit line promised exactly 90 days before the start
    (2026-07-04) gives 65 units of supply in S1's 2026-10, the same
    state promised on the start date, and removed, the first state;
  * a 5,000-unit line promised 91 days before the start (2026-07-03)
    leaves the first state: it is neither received nor on order;
  * a created plan release of 7 units whose order number the feed
    carries only on that stale line leaves the first state; the stale
    line removed, the release is in flight (S1's 2026-10 supply 47
    units), and the release removed too, the first state is back;
  * a 30-unit line with no promised date leaves the as-is figures of
    every bucket as they were.
"""

from datetime import date

import app.aggregate.projection as projection_module
from app.aggregate.projection import planned_orders
from app.db.connection import get_connection
from tests.factories import delete_release_rows, insert_plan_release
from tests.test_issue927_freeform import (
    I2,
    OPEN_LINE_SQL,
    S1,
    SYNC_AS_OF,
    _seed_projection,
)

# The pinned server date, the projection's start date.  2026-09-20 is
# twelve days before it, 2026-07-04 exactly 90 days before it and
# 2026-07-03 one day earlier than that.
START = date(2026, 10, 2)
PAST_DUE = date(2026, 9, 20)
EXACTLY_STALE = date(2026, 7, 4)
STALE = date(2026, 7, 3)

# The proof's own open lines: the 25-unit line, the 5,000-unit stale
# line (whose business key carries the plan release's order number)
# and the undated line.
OL_25 = "id-ol-2155-90"
OL_5000 = "id-ol-2155-91"
OL_UNDATED = "id-ol-2155-undated"
ORDER_NBR = "PO-2155-91"
ORIGIN = "issue-2155"
SUPPLIER = "SUP-2155"

# The planned fields of a bucket: the ones an undated line may move
# (it stays on order throughout), against the as-is figures it may
# not.
PLANNED_FIELDS = (
    "planned_receipts_units",
    "planned_receipts_value",
    "planned_on_hand_units",
    "planned_shortfall",
)


def _execute(sql: str, params: tuple = ()) -> None:
    """One statement against the test database, committed."""
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute(sql, params)
        conn.commit()
    finally:
        conn.close()


def _insert_line(line_id: str, business_key: str, units: float, promised_on) -> None:
    """One open purchase line of I2 at S1 on the seed's newest sync."""
    _execute(
        OPEN_LINE_SQL,
        (
            line_id,
            business_key,
            I2,
            S1,
            SUPPLIER,
            "po",
            units,
            promised_on,
            date(2026, 9, 1),
            SYNC_AS_OF,
            "test",
        ),
    )


def _state(client) -> tuple:
    """The state: the three answers of the data, together."""
    projection = client.get("/api/aggregate/projection", params={"months": 6})
    assert projection.status_code == 200, projection.text
    spend = client.get("/api/aggregate/spend", params={"months": 6})
    assert spend.status_code == 200, spend.text
    return (projection.json(), spend.json(), planned_orders(months=6))


def _s1_bucket(projection_json: list, month: str) -> dict:
    for group in projection_json:
        if group["group"]["code"] != S1:
            continue
        for bucket in group["buckets"]:
            if bucket["month"] == month:
                return bucket
    raise AssertionError(f"no S1 bucket for {month}")


def test_issue2155_freeform(client, monkeypatch):
    monkeypatch.delenv("AIERP_SERVICE_LEVEL", raising=False)

    class _FixedDate(date):
        @classmethod
        def today(cls) -> date:
            return START

    # The server date, pinned in every module that resolves it while
    # serving the three answers.
    monkeypatch.setattr(projection_module, "date", _FixedDate)
    monkeypatch.setattr("app.aggregate.spend.date", _FixedDate)
    monkeypatch.setattr("app.stats.demand.date", _FixedDate)

    conn = get_connection()
    try:
        with conn.cursor() as cur:
            _seed_projection(cur)
        conn.commit()
    finally:
        conn.close()

    # --- the past-due line arrives in the first month -------------------
    # I2's 40 units, promised 2026-09-20 — twelve days before the
    # start — count as promised on the start: the first month's supply.
    state = _state(client)
    bucket = _s1_bucket(state[0], "2026-10")
    assert bucket["projected_supply_units"] == 40
    assert bucket["projected_supply_value"] == 40.0

    # --- twelve days past due --------------------------------------------
    # Promised on the start date itself, the state is the same; back to
    # 2026-09-20, the first state.
    _execute(
        "UPDATE open_purchase_lines SET promised_on = %s WHERE id = %s",
        (START, "id-ol-927-2a"),
    )
    assert _state(client) == state
    _execute(
        "UPDATE open_purchase_lines SET promised_on = %s WHERE id = %s",
        (PAST_DUE, "id-ol-927-2a"),
    )
    assert _state(client) == state

    # --- exactly 90 days past due -----------------------------------------
    # A 25-unit line promised 2026-07-04 — exactly 90 days before the
    # start — counts, clamped to the start: 65 units in the first
    # month.  Promised on the start date, the same state; removed, the
    # first state.
    _insert_line(OL_25, "bk-2155-90", 25.0, EXACTLY_STALE)
    state_90 = _state(client)
    bucket = _s1_bucket(state_90[0], "2026-10")
    assert bucket["projected_supply_units"] == 65
    _execute(
        "UPDATE open_purchase_lines SET promised_on = %s WHERE id = %s",
        (START, OL_25),
    )
    assert _state(client) == state_90
    _execute("DELETE FROM open_purchase_lines WHERE id = %s", (OL_25,))
    assert _state(client) == state

    # --- 91 days past due ---------------------------------------------------
    # A 5,000-unit line promised 2026-07-03 — one day earlier — is
    # stale: neither received nor on order, the first state.
    _insert_line(OL_5000, f"po:{ORDER_NBR}", 5000.0, STALE)
    assert _state(client) == state

    # --- the feed's order numbers --------------------------------------------
    # A created plan release of 7 units whose order number the feed
    # carries only on the stale line: not in flight, the first state.
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            insert_plan_release(
                cur,
                "2026-10",
                S1,
                SUPPLIER,
                [
                    {
                        "item_code": I2,
                        "quantity": 7.0,
                        "unit_cost": 1.0,
                        "value": 7.0,
                    }
                ],
                origin=ORIGIN,
                order_nbr=ORDER_NBR,
                outcome="created",
            )
        conn.commit()
    finally:
        conn.close()
    assert _state(client) == state
    # The stale line removed, the order number is the release's own:
    # it is in flight and its 7 units join the first month's supply.
    _execute("DELETE FROM open_purchase_lines WHERE id = %s", (OL_5000,))
    state_release = _state(client)
    bucket = _s1_bucket(state_release[0], "2026-10")
    assert bucket["projected_supply_units"] == 47
    # The release removed too, the first state is back.
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            delete_release_rows(cur, origin=ORIGIN)
        conn.commit()
    finally:
        conn.close()
    assert _state(client) == state

    # --- an undated line -------------------------------------------------------
    # A 30-unit line with no promised date stays on order throughout:
    # the as-is figures of every bucket are as they were.
    _insert_line(OL_UNDATED, "bk-2155-undated", 30.0, None)
    state_undated = _state(client)
    for group_before, group_after in zip(state[0], state_undated[0]):
        assert group_before["group"] == group_after["group"]
        for bucket_before, bucket_after in zip(
            group_before["buckets"], group_after["buckets"]
        ):
            assert bucket_before["month"] == bucket_after["month"]
            as_is_before = {
                field: value
                for field, value in bucket_before.items()
                if field not in PLANNED_FIELDS
            }
            as_is_after = {
                field: value
                for field, value in bucket_after.items()
                if field not in PLANNED_FIELDS
            }
            assert (
                as_is_after == as_is_before
            ), f"the as-is figures of {bucket_before['month']}"
