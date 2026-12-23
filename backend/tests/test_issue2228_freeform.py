"""Issue #2228 proof: DDMRP adjustment proposals count a corrected
forecast with its proposed quantity.

Real demand over ten 30-day blocks ending yesterday (one shipment
per block, on its first day, plus a zero event yesterday so the
shared as-of date is yesterday), seven earlier forecast snapshots
captured through ``POST /api/forecast/snapshots`` at the day before
each of seven block ends, and four buffers designated through
``PUT /api/ddmrp/buffers`` (a fifth item-site has demand but no
buffer).

* ``HIGH`` sold 300, 300, 70, 40 and 55 in its last five periods,
  so its forecast is 153 a period and its correction proposes 70:
  every period is proposed at 2.333 a day (uncorrected 5.1) against
  an ADU of 55/30 (1.833), factor 1.27.
* ``LOW`` forecasts 2,080.1 a period, proposed at 3,000 against an
  ADU of 9,570/90: not proposed at the 0.25 threshold, proposed at
  0.05 with factor 0.94 and uncorrected daily 2,080.1/30.
* ``NOCORR`` forecasts 100 a period, inside its last three
  periods' range, so it has no correction: null
  ``uncorrected_daily`` and the factor of its effective quantity.
  An override of ``OVERRIDE``'s first period gives that period the
  override's quantity and a null ``uncorrected_daily``, while its
  second and third periods still count with the corrected quantity.
* Saving a factor from ``HIGH``'s second period counts as taken in
  ``GET /api/ddmrp/adjustments/record``.
* One proposals read works the corrections out once, for the four
  buffered items and not for the fifth, which has no buffer.
"""

from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

import app.api.ddmrp as ddmrp_api
import app.api.forecast as forecast_api
from app.db.connection import get_connection
from app.main import app
from tests.factories import insert_demand_events, insert_item_site

PROPOSALS_URL = "/api/ddmrp/adjustments/proposals"
ADJUSTMENTS_URL = "/api/ddmrp/adjustments"
RECORD_URL = "/api/ddmrp/adjustments/record"
BUFFERS_URL = "/api/ddmrp/buffers"
SNAPSHOTS_URL = "/api/forecast/snapshots"
OVERRIDES_URL = "/api/forecast/overrides"
SETTING_URL = "/api/settings/ddmrp.adjustment_proposal_threshold"

ADMIN_TOKEN = "dev-secret-token:admin"
SITE = "SITE-2228"

HIGH = "HIGH-2228"
LOW = "LOW-2228"
NOCORR = "NOCORR-2228"
OVERRIDE = "OVERRIDE-2228"
UNBUFFERED = "UNBUFFERED-2228"

TODAY = date.today()
YESTERDAY = TODAY - timedelta(days=1)

# Ten 30-day blocks ending on yesterday, oldest first.
BLOCK_ENDS = [YESTERDAY - timedelta(days=30 * k) for k in range(9, -1, -1)]

# Period quantities, oldest first, one per block from each item's
# first block to yesterday's.
HISTORIES = {
    HIGH: [300, 300, 70, 40, 55],
    LOW: [500, 500, 600, 631, 3000, 3000, 3000, 3000, 3285, 3285],
    NOCORR: [140, 140, 200, 10, 10],
    OVERRIDE: [600, 600, 140, 80, 110],
    UNBUFFERED: [90, 90, 90, 90, 90],
}
BUFFERED = [HIGH, LOW, NOCORR, OVERRIDE]

# The three coming periods of the default as-of date (yesterday).
P_STARTS = [TODAY + timedelta(days=30 * i) for i in range(3)]
P_ENDS = [start + timedelta(days=29) for start in P_STARTS]


def _seed():
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            for item in HISTORIES:
                insert_item_site(
                    cur, item, SITE, tag="2228", master_lead_time_days=10.0
                )
            for item, quantities in HISTORIES.items():
                daily = {}
                for offset, quantity in enumerate(quantities):
                    block_end = BLOCK_ENDS[-len(quantities) + offset]
                    daily[block_end - timedelta(days=29)] = float(quantity)
                if item == UNBUFFERED:
                    # A small event yesterday: the shared as-of date
                    # is yesterday, so every history bucket is whole.
                    daily[YESTERDAY] = 0.01
                insert_demand_events(cur, item, SITE, daily, tag="2228")
        conn.commit()
    finally:
        conn.close()


def _proposals(client):
    resp = client.get(PROPOSALS_URL)
    assert resp.status_code == 200, resp.text
    return resp.json()


def _by_item(body):
    grouped = {}
    for proposal in body["proposals"]:
        grouped.setdefault(proposal["item_code"], []).append(proposal)
    return grouped


def test_issue2228_freeform(client, admin_token, monkeypatch):
    admin = TestClient(app, headers={"Authorization": f"Bearer {ADMIN_TOKEN}"})

    _seed()

    for item in BUFFERED:
        resp = admin.put(BUFFERS_URL, json={"item_code": item, "site_code": SITE})
        assert resp.status_code == 200, resp.text

    # Seven earlier snapshots, at the day before each of seven
    # block ends.
    for block_end in BLOCK_ENDS[1:8]:
        resp = admin.post(
            SNAPSHOTS_URL,
            json={"as_of": (block_end - timedelta(days=1)).isoformat()},
        )
        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert body["created"] is True, body
        assert body["origin"] == "backfill", body

    # -- The corrected proposals at the default threshold. -----------
    body = _proposals(client)
    assert body["as_of"] == YESTERDAY.isoformat()
    assert body["threshold"] == 0.25
    assert body["periods"] == 3
    by_item = _by_item(body)

    high = by_item[HIGH]
    assert len(high) == 3
    for proposal, start, end in zip(high, P_STARTS, P_ENDS):
        assert proposal["site_code"] == SITE
        assert proposal["start_on"] == start.isoformat()
        assert proposal["end_on"] == end.isoformat()
        assert proposal["adu_base"] == pytest.approx(165 / 90)
        assert proposal["forecast_daily"] == pytest.approx(70 / 30)
        assert proposal["uncorrected_daily"] == pytest.approx(153 / 30)
        assert proposal["factor"] == 1.27

    # LOW, corrected up to 3,000, is not proposed at 0.25.
    assert LOW not in by_item
    assert UNBUFFERED not in by_item

    # NOCORR has no correction: the factor of its effective quantity.
    nocorr = by_item[NOCORR]
    assert len(nocorr) == 3
    for proposal in nocorr:
        assert proposal["adu_base"] == pytest.approx(220 / 90)
        assert proposal["forecast_daily"] == pytest.approx(100 / 30)
        assert proposal["uncorrected_daily"] is None
        assert proposal["factor"] == 1.36

    # OVERRIDE, before any override, counts with the correction.
    override = by_item[OVERRIDE]
    assert len(override) == 3
    for proposal in override:
        assert proposal["adu_base"] == pytest.approx(330 / 90)
        assert proposal["forecast_daily"] == pytest.approx(140 / 30)
        assert proposal["uncorrected_daily"] == pytest.approx(306 / 30)
        assert proposal["factor"] == 1.27

    # -- LOW at a 0.05 threshold. ------------------------------------
    resp = admin.put(SETTING_URL, json={"value": 0.05})
    assert resp.status_code == 200, resp.text
    body = _proposals(client)
    assert body["threshold"] == 0.05
    low = _by_item(body)[LOW]
    assert len(low) == 3
    for proposal, start, end in zip(low, P_STARTS, P_ENDS):
        assert proposal["start_on"] == start.isoformat()
        assert proposal["end_on"] == end.isoformat()
        assert proposal["adu_base"] == pytest.approx(9570 / 90)
        assert proposal["forecast_daily"] == pytest.approx(100.0)
        assert proposal["uncorrected_daily"] == pytest.approx(2080.1 / 30)
        assert proposal["factor"] == 0.94
    resp = admin.delete(SETTING_URL)
    assert resp.status_code == 200, resp.text
    assert LOW not in _by_item(_proposals(client))

    # -- An override of the first period. ----------------------------
    resp = admin.post(
        OVERRIDES_URL,
        json={
            "item_code": OVERRIDE,
            "site_code": SITE,
            "period_start": P_STARTS[0].isoformat(),
            "quantity": 300.0,
            "reason": "the first period override",
        },
    )
    assert resp.status_code == 201, resp.text

    override = _by_item(_proposals(client))[OVERRIDE]
    assert len(override) == 3
    assert override[0]["start_on"] == P_STARTS[0].isoformat()
    assert override[0]["forecast_daily"] == pytest.approx(300 / 30)
    assert override[0]["uncorrected_daily"] is None
    assert override[0]["factor"] == 2.73
    for proposal in override[1:]:
        assert proposal["forecast_daily"] == pytest.approx(140 / 30)
        assert proposal["uncorrected_daily"] == pytest.approx(306 / 30)
        assert proposal["factor"] == 1.27

    # -- Saving HIGH's second-period proposal is taken. --------------
    before = client.get(RECORD_URL).json()
    second = next(
        proposal
        for proposal in _by_item(_proposals(client))[HIGH]
        if proposal["start_on"] == P_STARTS[1].isoformat()
    )
    assert second["factor"] == 1.27
    resp = admin.post(
        ADJUSTMENTS_URL,
        json={
            "item_code": HIGH,
            "site_code": SITE,
            "start_on": P_STARTS[1].isoformat(),
            "end_on": P_ENDS[1].isoformat(),
            "factor": second["factor"],
        },
    )
    assert resp.status_code == 201, resp.text
    after = client.get(RECORD_URL).json()
    assert after["saved"] == before["saved"] + 1
    assert after["with_proposal"] == before["with_proposal"] + 1
    assert after["taken"] == before["taken"] + 1
    assert after["below"] == before["below"]
    assert after["above"] == before["above"]
    assert after["taken"] + after["below"] + after["above"] == after["with_proposal"]

    # -- The corrections are worked out once, for the four buffers.
    real_corrections_for = forecast_api._corrections_for
    calls = []

    def counting_corrections_for(rows):
        calls.append([(row.get("item_code"), row.get("site_code")) for row in rows])
        return real_corrections_for(rows)

    monkeypatch.setattr(ddmrp_api, "_corrections_for", counting_corrections_for)
    resp = client.get(PROPOSALS_URL)
    assert resp.status_code == 200, resp.text
    assert len(calls) == 1, calls
    assert len(calls[0]) == 4, calls
    assert set(calls[0]) == {(item, SITE) for item in BUFFERED}, calls
    assert (UNBUFFERED, SITE) not in calls[0]
