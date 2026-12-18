"""Issue #2164 proof: the in-flight transfers join the projection's supply.

``app.aggregate.projection.aggregate_projection`` (and the review walk
behind it) counts the in-flight transfers — the rows
``app.recommend.reorder._in_flight_transfer_units_by_key`` keeps, a
transfer counting until the ERP reads it Released, Completed or
Canceled — as on-order supply: one line per transfer item-site, its
units above zero at the receiving site and below zero at the sending
one, no unit cost (a move buys nothing) and promised on the
projection's start date (the move lands in the first month).  Proven
below with the projection's recommendation, on-hand and
open-purchase-line reads monkeypatched (no database for them) and
real ``transfer_releases`` rows under the proof's own origin
(``tests.factories.insert_transfer_release`` /
``delete_release_rows``), the ``list_in_flight`` reads counted, for
one item planned at two sites IT-FROM (700 on hand) and IT-TO (none)
with d 10 (no deviation), reorder point 100, lead time 5 and unit
cost 2.0, with the server date pinned to the start, as of
2026-12-01 over three months (31, 31 and 28 days):

  * with no transfer the projected on-hand is 390 / 80 / -200 at
    IT-FROM and -310 / -620 / -900 at IT-TO, the planned receipts
    0 / 20 / 280 and 410 / 310 / 280;
  * 200 units in flight from IT-FROM to IT-TO — no ERP status, then
    "On Hold", then "Balanced", one projection reading the transfers
    once each time — the projected supply is -200 / 0 / 0 at
    IT-FROM and 200 / 0 / 0 at IT-TO, the projected on-hand
    190 / -120 / -400 and -110 / -420 / -700, the planned receipts
    0 / 220 / 280 and 210 / 310 / 280;
  * a move adds no supply value (every ``projected_supply_value`` is
    0.0) and no committed spend (every month of
    ``GET /api/aggregate/spend``), never lifts the demand, and no
    lever scales it (``demand_multiplier`` 2.0 leaves the projected
    supply unchanged);
  * the planned orders are 210 at IT-TO in 2026-12, 220 at IT-FROM
    and 310 at IT-TO in 2027-01 and 280 at each in 2027-02;
  * ``GET /api/aggregate/projection`` answers the same first-month
    supply at both sites;
  * one more transfer bringing back 50 units (30 of an item the
    projection does not carry) and one sending 40 units to a site it
    does not carry leave the first month's supply at -190 at
    IT-FROM and 150 at IT-TO;
  * a transfer the ERP reads Released, Completed or Canceled, one
    whose release failed and one with no reference number each leave
    the projection exactly as with no transfer.
"""

from datetime import date, timedelta

from app.aggregate import projection
from app.aggregate.projection import aggregate_projection, planned_orders
from app.db.connection import get_connection
from app.recommend import reorder
from tests.factories import delete_release_rows, insert_transfer_release

START = date(2026, 12, 1)
MONTHS = 3
ITEM = "I2164"
FROM = "IT-FROM"
TO = "IT-TO"
EXTRA_SITE = "IT-EXTRA"
UNTRACKED_ITEM = "I2164-OTHER"
ORIGIN = "issue-2164 proof origin"
REFERENCE = "TR-2164-1"


def _rec(item, site):
    """One recommendable recommendation row as the projection sees it."""
    return {
        "status": "ok",
        "item_code": item,
        "site_code": site,
        "reorder_point_units": 100,
        "unit_cost": 2.0,
        "inputs": {
            "d": 10.0,
            "sd_d": 0.0,
            "lt": 5.0,
            "sd_lt": 0.0,
            "z": 1.6448536269514722,
            "service_level": 0.95,
        },
    }


def _install(monkeypatch):
    """Monkeypatch the projection's recommendation, on-hand and
    open-purchase-line reads (no database for them) and count the
    transfer's ``list_in_flight`` reads (the rows are real)."""

    def fake_recommendations(as_of=None):
        return [_rec(ITEM, FROM), _rec(ITEM, TO)]

    def fake_list_rows(limit, offset, **filters):
        return [
            {"item_code": ITEM, "site_code": FROM, "quantity_on_hand": 700},
            {"item_code": ITEM, "site_code": TO, "quantity_on_hand": 0},
        ]

    def fake_list_latest(pairs=None):
        return []

    monkeypatch.setattr(projection, "recommendations_for_all", fake_recommendations)
    monkeypatch.setattr(projection._on_hand_repo, "list_rows", fake_list_rows)
    monkeypatch.setattr(projection._open_po_repo, "list_latest", fake_list_latest)

    calls = [0]
    real_list_in_flight = reorder._transfer_release_repo.list_in_flight

    def counting_list_in_flight():
        calls[0] += 1
        return real_list_in_flight()

    monkeypatch.setattr(
        reorder._transfer_release_repo, "list_in_flight", counting_list_in_flight
    )
    return calls


def _run(mutate):
    """One committed write of the proof's transfer rows."""
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            mutate(cur)
        conn.commit()
    finally:
        conn.close()


def _groups(rows):
    return {group["group"]["code"]: group["buckets"] for group in rows}


def test_issue2164_freeform(client, monkeypatch):
    # The projection resolves its default as_of and rejects a future
    # one against the current server date: pin the server date to
    # the start so the proof's as_of is never in the future of the
    # clock the test runs on.
    class _FixedDate(date):
        @classmethod
        def today(cls) -> date:
            return START

    monkeypatch.setattr("app.aggregate.projection.date", _FixedDate)
    calls = _install(monkeypatch)

    # The pin holds whatever the real clock says: the default as_of
    # (omitted) is the pinned server date, so the horizon starts in
    # 2026-12, and an as_of after the pinned date is refused.
    defaulted = _groups(aggregate_projection(months=MONTHS))
    assert [b["month"] for b in defaulted[FROM]] == [
        "2026-12",
        "2027-01",
        "2027-02",
    ]
    response = client.get(
        "/api/aggregate/projection",
        params={"as_of": (START + timedelta(days=1)).isoformat(), "months": MONTHS},
    )
    assert response.status_code == 422

    # --- no transfer -----------------------------------------------------
    # IT-FROM (700 on hand, d 10, no supply): 700 - 310 = 390,
    # 390 - 310 = 80, 80 - 280 = -200.  IT-TO (0 on hand):
    # -310, -620, -900.  The review orders up to S = 100 + d x
    # days: IT-FROM 0 / 20 / 280 (its position 700 clears S in
    # December), IT-TO 410 / 310 / 280.
    baseline = _groups(aggregate_projection(as_of=START, months=MONTHS))
    assert [b["projected_on_hand_units"] for b in baseline[FROM]] == [
        390,
        80,
        -200,
    ]
    assert [b["projected_on_hand_units"] for b in baseline[TO]] == [
        -310,
        -620,
        -900,
    ]
    assert [b["planned_receipts_units"] for b in baseline[FROM]] == [0, 20, 280]
    assert [b["planned_receipts_units"] for b in baseline[TO]] == [410, 310, 280]

    # --- 200 units in flight from IT-FROM to IT-TO -----------------------
    # The move is on-order supply: -200 at IT-FROM (its stock is
    # committed to leave, so its supply can be below zero), +200 at
    # IT-TO, promised on 2026-12-01 (the first month), no unit cost.
    # The ERP statuses below are all still in flight.
    def seed_200(cur):
        delete_release_rows(cur, origin=ORIGIN)
        insert_transfer_release(
            cur,
            FROM,
            TO,
            [{"item_code": ITEM, "quantity": 200}],
            origin=ORIGIN,
            reference_nbr=REFERENCE,
        )

    _run(seed_200)
    expected = {
        FROM: ([-200, 0, 0], [190, -120, -400], [0, 220, 280]),
        TO: (
            [200, 0, 0],
            [-110, -420, -700],
            [210, 310, 280],
        ),
    }
    for status in (None, "On Hold", "Balanced"):
        if status is not None:
            _run(
                lambda cur: cur.execute(
                    "UPDATE transfer_releases SET erp_status = %s" " WHERE origin = %s",
                    (status, ORIGIN),
                )
            )
        calls[0] = 0
        rows = _groups(aggregate_projection(as_of=START, months=MONTHS))
        assert calls[0] == 1
        for code, (supply, on_hand, receipts) in expected.items():
            assert [b["projected_supply_units"] for b in rows[code]] == supply
            assert [b["projected_on_hand_units"] for b in rows[code]] == on_hand
            assert [b["planned_receipts_units"] for b in rows[code]] == receipts

    # --- what a move does not change -------------------------------------
    # A move buys nothing: every supply value is 0.0 and so is every
    # month's committed spend; the projected demand is as before.
    for code in (FROM, TO):
        for bucket in rows[code]:
            assert bucket["projected_supply_value"] == 0.0
        assert [b["projected_demand_units"] for b in rows[code]] == [
            b["projected_demand_units"] for b in baseline[code]
        ]
    response = client.get(
        "/api/aggregate/spend", params={"as_of": START.isoformat(), "months": MONTHS}
    )
    assert response.status_code == 200
    spend = response.json()
    assert [m["month"] for m in spend["months"]] == [
        "2026-12",
        "2027-01",
        "2027-02",
    ]
    assert all(m["committed_spend"] == 0.0 for m in spend["months"])

    # No lever scales a transfer: the projected supply is the same.
    levered = _groups(
        aggregate_projection(as_of=START, months=MONTHS, demand_multiplier=2.0)
    )
    for code in (FROM, TO):
        assert [b["projected_supply_units"] for b in levered[code]] == expected[code][0]

    # --- the planned orders ------------------------------------------------
    # The move counts in the review's position: IT-TO orders 210 in
    # December (410 - 200), IT-FROM 220 in January (410 - 190) and
    # both 280 in February (380 - 100).
    orders = planned_orders(as_of=START, months=MONTHS)
    assert [
        (o["item_code"], o["site_code"], o["placed_month"], o["quantity"])
        for o in orders
    ] == [
        (ITEM, TO, "2026-12", 210),
        (ITEM, FROM, "2027-01", 220),
        (ITEM, TO, "2027-01", 310),
        (ITEM, FROM, "2027-02", 280),
        (ITEM, TO, "2027-02", 280),
    ]

    # --- the API -----------------------------------------------------------
    # The same first-month supply at both sites through the route.
    response = client.get(
        "/api/aggregate/projection",
        params={"as_of": START.isoformat(), "months": MONTHS},
    )
    assert response.status_code == 200
    api_groups = _groups(response.json())
    direct = _groups(aggregate_projection(as_of=START, months=MONTHS))
    for code in (FROM, TO):
        assert (
            api_groups[code][0]["projected_supply_units"]
            == direct[code][0]["projected_supply_units"]
        )

    # --- several transfers ---------------------------------------------------
    # One more brings back 50 units (plus 30 of an item the projection
    # does not carry, which counts for nothing) and another sends 40
    # units to a site it does not carry: IT-FROM -200 + 50 - 40 =
    # -190, IT-TO +200 - 50 = 150 in the first month.
    def seed_more(cur):
        insert_transfer_release(
            cur,
            TO,
            FROM,
            [
                {"item_code": ITEM, "quantity": 50},
                {"item_code": UNTRACKED_ITEM, "quantity": 30},
            ],
            origin=ORIGIN,
            reference_nbr="TR-2164-2",
        )
        insert_transfer_release(
            cur,
            FROM,
            EXTRA_SITE,
            [{"item_code": ITEM, "quantity": 40}],
            origin=ORIGIN,
            reference_nbr="TR-2164-3",
        )

    _run(seed_more)
    rows = _groups(aggregate_projection(as_of=START, months=MONTHS))
    assert rows[FROM][0]["projected_supply_units"] == -190
    assert rows[TO][0]["projected_supply_units"] == 150

    # --- not in flight -------------------------------------------------------
    # Each of these leaves the projection exactly as with no transfer:
    # the ERP read it Released, Completed or Canceled, its release
    # failed, or it has no reference number.
    def seed_one(cur, **row):
        delete_release_rows(cur, origin=ORIGIN)
        row.setdefault("reference_nbr", REFERENCE)
        insert_transfer_release(
            cur,
            FROM,
            TO,
            [{"item_code": ITEM, "quantity": 200}],
            origin=ORIGIN,
            **row,
        )

    for override in (
        {"erp_status": "Released"},
        {"erp_status": "Completed"},
        {"erp_status": "Canceled"},
        {"outcome": "error"},
        {"reference_nbr": None},
    ):
        _run(lambda cur, override=override: seed_one(cur, **override))
        assert _groups(aggregate_projection(as_of=START, months=MONTHS)) == baseline

    _run(lambda cur: delete_release_rows(cur, origin=ORIGIN))
