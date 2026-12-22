"""Issue #2177 proof: the planned DDMRP adjustment factor.

* the rule — each zone row's ``adjustment_factor`` is the average of
  the factors of the days of the coming lead time of the buffer's
  own lead time (the day after the as-of date first, one day per
  lead-time day, a part of a day counted as a day, at least one, one
  day without a lead time; a day's factor the item-site's own
  adjustment covering it, else the all-buffer one, else 1.0), and
  its ``adu`` is ``adu_base`` times it;
* the read — the stored adjustments come from the one read of the
  rows whose window ends after the as-of date, per call of the
  shared zone rows;
* the effect — the raised buffer's zones are the ``buffer_zones`` of
  the raised ADU, and with the stock just above the usual top of
  yellow there is no order signal, while once an event begins in
  eight days the raised zones carry one, for the raised top of green
  minus the net flow.

The expected returned ``adjustment_factor`` of a plan is the average
factor over the buffer's lead-time window for the stated scenario,
computed as
(unaffected_days * 1.0 + affected_days * event_factor) / total_days
— it is never the stored event factor: an event of 1.15 beginning in
eight days covers the last three of the ten days of the ten-day
buffer's window, so that buffer reads (7 * 1.0 + 3 * 1.15) / 10, and
the 1.15 the API stored is not the factor the zone row returns.
"""

from datetime import UTC, date, datetime, timedelta

from fastapi.testclient import TestClient

from app.db.connection import get_connection
from app.ddmrp.planned_factor import adjustments_by_scope, planned_factor
from app.ddmrp.zone_rows import ddmrp_zone_rows
from app.ddmrp.zones import ZONE_FIELDS, buffer_zones
from app.main import app
from tests.factories import (
    insert_demand_events,
    insert_item_site,
    insert_lead_times,
    insert_on_hand,
)

ADMIN_TOKEN = "dev-secret-token:admin"

TAG = "2177"
ZONES_URL = "/api/ddmrp/zones"
PLAN_URL = "/api/ddmrp/plan"
BUFFERS_URL = "/api/ddmrp/buffers"
ADJUSTMENTS_URL = "/api/ddmrp/adjustments"

# The four buffers, two units a day each, and their lead times:
ITEM_A, SITE_A = "ITEM-2177A", "SITE-2177-1"  # observed, 10 days
ITEM_B, SITE_B = "ITEM-2177B", "SITE-2177-2"  # observed, 4.5 days
ITEM_C, SITE_C = "ITEM-2177C", "SITE-2177-3"  # none at all, 0 days
ITEM_D, SITE_D = "ITEM-2177D", "SITE-2177-4"  # unknown, none
ITEMS = (
    (ITEM_A, SITE_A),
    (ITEM_B, SITE_B),
    (ITEM_C, SITE_C),
    (ITEM_D, SITE_D),
)


def _seed(admin: TestClient) -> date:
    """The four designated buffers and their lead times.

    Two units a day of demand for each, the as-of date the day
    before today (the day of the latest demand event), the observed
    lead times pooled from their observations (10 days and 4.5
    days), the zero lead time from the master data and the unknown
    one from neither source.  The first buffer's stock is one unit
    above its usual top of yellow (40 with the default settings).
    """
    as_of = date.today() - timedelta(days=1)
    daily = {as_of - timedelta(days=offset): 2.0 for offset in range(360)}
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            for item_code, site_code in ITEMS:
                master = 0.0 if item_code == ITEM_C else None
                insert_item_site(
                    cur,
                    item_code,
                    site_code,
                    tag=TAG,
                    unit_cost=1.0,
                    master_lead_time_days=master,
                )
                insert_demand_events(cur, item_code, site_code, daily, tag=TAG)
            received = as_of - timedelta(days=30)
            insert_lead_times(
                cur,
                ITEM_A,
                (
                    (received - timedelta(days=8), received),
                    (received - timedelta(days=10), received),
                    (received - timedelta(days=12), received),
                ),
                tag=TAG,
                supplier_code="SUP-2177-A",
                site_code=SITE_A,
            )
            insert_lead_times(
                cur,
                ITEM_B,
                (
                    (received - timedelta(days=4), received),
                    (received - timedelta(days=5), received),
                ),
                tag=TAG,
                supplier_code="SUP-2177-B",
                site_code=SITE_B,
            )
            insert_on_hand(
                cur,
                ITEM_A,
                SITE_A,
                41.0,
                datetime(as_of.year, as_of.month, as_of.day, 12, 0, tzinfo=UTC),
                tag=TAG,
            )
        conn.commit()
    finally:
        conn.close()
    for item_code, site_code in ITEMS:
        response = admin.put(
            BUFFERS_URL, json={"item_code": item_code, "site_code": site_code}
        )
        assert response.status_code == 200, response.text
    return as_of


def _zone_rows(client: TestClient) -> dict:
    """The zone rows of ``GET /api/ddmrp/zones`` keyed by pair."""
    response = client.get(ZONES_URL)
    assert response.status_code == 200, response.text
    return {
        (row["item_code"], row["site_code"]): row for row in response.json()["rows"]
    }


def _plan_rows(client: TestClient) -> dict:
    """The plan rows of ``GET /api/ddmrp/plan`` keyed by pair."""
    response = client.get(PLAN_URL)
    assert response.status_code == 200, response.text
    return {
        (row["item_code"], row["site_code"]): row for row in response.json()["rows"]
    }


def _settings_map() -> dict:
    """The stored system settings, the way the zone rows take them."""
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT key, value FROM settings "
                "WHERE scope = 'system' AND owner = ''"
            )
            return {row[0]: row[1] for row in cur.fetchall()}
    finally:
        conn.close()


def _post(
    admin: TestClient,
    start_on: date,
    end_on: date,
    factor: float,
    item_code: str | None = None,
    site_code: str | None = None,
) -> str:
    """Store one adjustment through the API and return its id."""
    body = {
        "start_on": start_on.isoformat(),
        "end_on": end_on.isoformat(),
        "factor": factor,
    }
    if item_code is not None:
        body["item_code"] = item_code
        body["site_code"] = site_code
    response = admin.post(ADJUSTMENTS_URL, json=body)
    assert response.status_code == 201, response.text
    return response.json()["id"]


def _delete(admin: TestClient, adjustment_id: str) -> None:
    response = admin.delete(f"{ADJUSTMENTS_URL}/{adjustment_id}")
    assert response.status_code == 204, response.text


def _expected_zones(row: dict) -> dict:
    """The ``buffer_zones`` of the row's raised ADU and inputs."""
    return buffer_zones(
        row["adu"],
        row["dlt_days"],
        row["order_cycle_days"],
        row["demand_class"],
        row["cv"],
        _settings_map(),
        moq=row["moq"],
    )


def test_issue2177_freeform(client):
    admin = TestClient(app, headers={"Authorization": f"Bearer {ADMIN_TOKEN}"})
    as_of = _seed(admin)
    one = timedelta(days=1)

    # --- 1. None stored: the unadjusted row for every buffer.
    rows = _zone_rows(client)
    assert set(rows) == set(ITEMS)
    for item_code, site_code in ITEMS:
        row = rows[(item_code, site_code)]
        assert row["adu_base"] == 2.0
        assert row["adjustment_factor"] == 1.0
        assert row["adu"] == 2.0
    assert rows[(ITEM_A, SITE_A)]["dlt_days"] == 10.0
    assert rows[(ITEM_A, SITE_A)]["dlt_source"] == "observed"
    assert rows[(ITEM_B, SITE_B)]["dlt_days"] == 4.5
    assert rows[(ITEM_B, SITE_B)]["dlt_source"] == "observed"
    assert rows[(ITEM_C, SITE_C)]["dlt_days"] == 0.0
    assert rows[(ITEM_C, SITE_C)]["dlt_source"] == "master"
    assert rows[(ITEM_D, SITE_D)]["dlt_days"] is None
    assert rows[(ITEM_D, SITE_D)]["status"] == "no_lead_time"
    for field in ZONE_FIELDS:
        assert rows[(ITEM_D, SITE_D)][field] is None

    # The order, before any event: the stock (41) is just above the
    # usual top of yellow (40), so no order signal.
    plan_rows = _plan_rows(client)
    row_a = plan_rows[(ITEM_A, SITE_A)]
    assert row_a["net_flow"] == 41.0
    assert row_a["top_of_yellow"] == 40
    assert row_a["top_of_green"] == 581
    assert row_a["planning_zone"] == "green"
    assert row_a["order_signal"] is False
    assert row_a["suggested_order_units"] == 0

    # --- 2. An event that begins in eight days (1.15).
    eight_day_id = _post(admin, as_of + 8 * one, as_of + 30 * one, 1.15)
    rows = _zone_rows(client)
    # The returned adjustment_factor is the average factor over the
    # buffer's lead-time window for the stated scenario, computed as
    # (unaffected_days * 1.0 + affected_days * event_factor) /
    # total_days — not the stored event factor: the window runs
    # as_of + 1 .. as_of + 10 for the ten-day buffer and the event
    # covers as_of + 8 .. as_of + 10, three of the ten days, so the
    # buffer reads (7 * 1.0 + 3 * 1.15) / 10, the stored 1.15 never
    # the factor the zone row returns.  The other buffers' windows
    # end before the event begins: unaffected, 1.0.
    assert rows[(ITEM_A, SITE_A)]["adjustment_factor"] == (7 * 1.0 + 3 * 1.15) / 10
    assert rows[(ITEM_B, SITE_B)]["adjustment_factor"] == 1.0
    assert rows[(ITEM_C, SITE_C)]["adjustment_factor"] == 1.0
    assert rows[(ITEM_D, SITE_D)]["adjustment_factor"] == 1.0

    # The raised buffer: adu_base times the factor, and the zones of
    # the raised ADU.
    row_a = rows[(ITEM_A, SITE_A)]
    assert row_a["adu"] == row_a["adu_base"] * row_a["adjustment_factor"]
    expected_zones = _expected_zones(row_a)
    for field in ZONE_FIELDS:
        assert row_a[field] == expected_zones[field], field
    for item_code, site_code in ((ITEM_B, SITE_B), (ITEM_C, SITE_C)):
        row = rows[(item_code, site_code)]
        assert row["adu"] == 2.0
        assert _zone_matches(row), (item_code, site_code)

    # The order: the same stock now lies at or below the raised top
    # of yellow, so the plan carries a signal, for the raised top of
    # green minus the net flow.
    plan_rows = _plan_rows(client)
    row_a = plan_rows[(ITEM_A, SITE_A)]
    assert row_a["top_of_yellow"] == expected_zones["top_of_yellow"]
    assert row_a["planning_zone"] == "yellow"
    assert row_a["order_signal"] is True
    assert row_a["suggested_order_units"] == (
        expected_zones["top_of_green"] - row_a["net_flow"]
    )
    _delete(admin, eight_day_id)

    # --- 3. The last three days of the ten: 1.3, 1.6 and 2.0.
    last3 = [
        _post(admin, as_of + 8 * one, as_of + 8 * one, 1.3),
        _post(admin, as_of + 9 * one, as_of + 9 * one, 1.6),
        _post(admin, as_of + 10 * one, as_of + 10 * one, 2.0),
    ]
    rows = _zone_rows(client)
    # Seven unaffected days at 1.0 plus the three covered days, over
    # the ten days of the window.
    assert (
        rows[(ITEM_A, SITE_A)]["adjustment_factor"] == (7 * 1.0 + 1.3 + 1.6 + 2.0) / 10
    )
    for item_code, site_code in ((ITEM_B, SITE_B), (ITEM_C, SITE_C), (ITEM_D, SITE_D)):
        assert rows[(item_code, site_code)]["adjustment_factor"] == 1.0
    for adjustment_id in last3:
        _delete(admin, adjustment_id)

    # --- 4. One that ended on the as-of date.
    ended_id = _post(admin, as_of - 5 * one, as_of, 1.9)
    rows = _zone_rows(client)
    # The window ends on the as-of date; every day of every coming
    # lead-time window is after it, so nothing is covered.
    for item_code, site_code in ITEMS:
        assert rows[(item_code, site_code)]["adjustment_factor"] == 1.0
    _delete(admin, ended_id)

    # --- 5. One that begins right after the lead time.
    after_id = _post(admin, as_of + 11 * one, as_of + 20 * one, 2.0)
    rows = _zone_rows(client)
    # It begins on as_of + 11, the day after the ten days, and ends
    # after the as-of date: it is stored and read, but it covers no
    # day of any window.
    for item_code, site_code in ITEMS:
        assert rows[(item_code, site_code)]["adjustment_factor"] == 1.0
    _delete(admin, after_id)

    # --- 6. Events of one day, on the last day of the ten, on the
    #     fifth of 4.5 rounded up, and on the first.
    single = [
        _post(admin, as_of + 10 * one, as_of + 10 * one, 1.5),
        _post(admin, as_of + 5 * one, as_of + 5 * one, 1.5),
        _post(admin, as_of + 1 * one, as_of + 1 * one, 1.5),
    ]
    rows = _zone_rows(client)
    # Ten days: covered on the first, the fifth and the last,
    # (7 * 1.0 + 3 * 1.5) / 10; 4.5 days rounded up to five: covered
    # on the first and the fifth, (3 * 1.0 + 2 * 1.5) / 5; the
    # zero-day and the unknown lead time average the single day
    # after the as-of date, which is covered: the event factor
    # itself.
    assert rows[(ITEM_A, SITE_A)]["adjustment_factor"] == (7 * 1.0 + 3 * 1.5) / 10
    assert rows[(ITEM_B, SITE_B)]["adjustment_factor"] == (3 * 1.0 + 2 * 1.5) / 5
    assert rows[(ITEM_C, SITE_C)]["adjustment_factor"] == 1.5
    assert rows[(ITEM_D, SITE_D)]["adjustment_factor"] == 1.5
    for adjustment_id in single:
        _delete(admin, adjustment_id)

    # --- 7. One longer than every lead time: back to the digit.
    long_id = _post(admin, as_of - 5 * one, as_of + 100 * one, 0.9)
    rows = _zone_rows(client)
    # It covers every day of every window, so the average is the
    # event factor itself, digit for digit.
    for item_code, site_code in ITEMS:
        assert rows[(item_code, site_code)]["adjustment_factor"] == 0.9
        assert rows[(item_code, site_code)]["adu"] == 1.8
    _delete(admin, long_id)

    # --- 8. The item-site's own factor on some days, the one of
    #     every buffer on the others.
    own_id = _post(admin, as_of + 1 * one, as_of + 5 * one, 1.2, ITEM_A, SITE_A)
    all_buffer_id = _post(admin, as_of + 3 * one, as_of + 8 * one, 1.4)
    rows = _zone_rows(client)
    # Ten days: the own factor on as_of + 1 .. 5 (it wins the overlap
    # on +3 .. 5), the all-buffer one on +6 .. 8, 1.0 on +9 .. 10;
    # the other buffers read only the all-buffer days within their
    # own windows.
    assert (
        rows[(ITEM_A, SITE_A)]["adjustment_factor"]
        == (5 * 1.2 + 3 * 1.4 + 2 * 1.0) / 10
    )
    assert rows[(ITEM_B, SITE_B)]["adjustment_factor"] == (2 * 1.0 + 3 * 1.4) / 5
    assert rows[(ITEM_C, SITE_C)]["adjustment_factor"] == 1.0
    assert rows[(ITEM_D, SITE_D)]["adjustment_factor"] == 1.0
    _delete(admin, own_id)
    _delete(admin, all_buffer_id)

    # --- 9. Two events in one lead time.
    first_id = _post(admin, as_of + 2 * one, as_of + 3 * one, 1.3)
    second_id = _post(admin, as_of + 7 * one, as_of + 9 * one, 2.0)
    rows = _zone_rows(client)
    # Ten days: 1.3 on +2 .. 3, 2.0 on +7 .. 9, 1.0 on the other
    # five; the five-day window reaches only the first event.
    assert (
        rows[(ITEM_A, SITE_A)]["adjustment_factor"]
        == (5 * 1.0 + 2 * 1.3 + 3 * 2.0) / 10
    )
    assert rows[(ITEM_B, SITE_B)]["adjustment_factor"] == (3 * 1.0 + 2 * 1.3) / 5
    assert rows[(ITEM_C, SITE_C)]["adjustment_factor"] == 1.0
    assert rows[(ITEM_D, SITE_D)]["adjustment_factor"] == 1.0
    _delete(admin, first_id)
    _delete(admin, second_id)

    # --- 10. None again: the unadjusted row for every buffer.
    rows = _zone_rows(client)
    for item_code, site_code in ITEMS:
        row = rows[(item_code, site_code)]
        assert row["adjustment_factor"] == 1.0
        assert row["adu"] == row["adu_base"] == 2.0

    # --- 11. Windows at the edge of the calendar: the start never
    #     underflows the first calendar day, the end never overflows
    #     the last.
    # The planned factor at date.max: the window keeps its ten days,
    # and a day past the last calendar day is covered by no stored
    # window, so it counts at 1.0 — the five stored days give the
    # average, the five missing ones hold the divisor.
    edge_scopes = adjustments_by_scope(
        [
            {
                "item_code": None,
                "site_code": None,
                "start_on": date.max - timedelta(days=2),
                "end_on": date.max,
                "factor": 1.5,
            }
        ]
    )
    near_max = date.max - timedelta(days=5)
    assert (
        planned_factor(edge_scopes, "EDGE-2177", "SITE-2177-E", near_max, 10.0)
        == (2 * 1.0 + 3 * 1.5 + 5 * 1.0) / 10
    )
    assert (
        planned_factor(edge_scopes, "EDGE-2177", "SITE-2177-E", date.max, 10.0) == 1.0
    )

    # The zone rows at as_of date.min: the ADU window cannot start
    # before the first calendar day, so it starts there and the read
    # still answers — no demand on that day, the unadjusted rows.
    edge_as_of, edge_rows = ddmrp_zone_rows(as_of=date.min)
    assert edge_as_of == date.min
    edge_by_pair = {(row["item_code"], row["site_code"]): row for row in edge_rows}
    for item_code, site_code in ITEMS:
        row = edge_by_pair[(item_code, site_code)]
        assert row["adjustment_factor"] == 1.0
        assert row["adu"] == 0.0

    # The performance window at date.min: a capture on the first
    # calendar day ends the window there, and its start clamps to it.
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute(
                "INSERT INTO ddmrp_status_snapshots "
                "(snapshot_on, item_code, site_code, planning_zone, "
                "on_hand_status, net_flow, on_hand, top_of_red, "
                "top_of_yellow, top_of_green) "
                "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
                (date.min, ITEM_A, SITE_A, "green", "ok", 0.0, 41.0, 0.0, 0.0, 0.0),
            )
        conn.commit()
    finally:
        conn.close()
    response = client.get("/api/ddmrp/performance", params={"days": 90})
    assert response.status_code == 200, response.text
    performance = response.json()
    assert performance["from"] == date.min.isoformat()
    assert performance["to"] == date.min.isoformat()
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute(
                "DELETE FROM ddmrp_status_snapshots WHERE snapshot_on = %s",
                (date.min,),
            )
        conn.commit()
    finally:
        conn.close()


def _zone_matches(row: dict) -> bool:
    """Whether the row's zone fields are the ``buffer_zones`` of its
    (unraised) ADU — the unadjusted output."""
    return all(row[field] == _expected_zones(row)[field] for field in ZONE_FIELDS)
