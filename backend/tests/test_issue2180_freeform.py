"""Issue #2180 proof: a buffered item-site is DDMRP-managed.

The rule is ``app.ddmrp.zone_rows.buffer_managed_pairs(as_of)`` —
the (item_code, site_code) pairs whose zone row of
``ddmrp_zone_rows(as_of)`` has the status "ok" — and it is the pairs
of one date that the reorder-point side of the product leaves out:
the ranked drift list (and everything that reads it — the CSV
export, the OData Drift set, the by-key read and the decision POST,
the last two answering 404), the drift decision summary and the
cross-kind decision summary, whose drift buckets leave the decisions
on the pairs out of every bucket, and the OData Decisions set, whose
accepted decisions on the pairs carry the status ``buffered`` (a
dismissal and a snooze keep their word).  A designated item-site
whose zones cannot be computed keeps its row, as it keeps its
decision push.

The seed: five item-sites using two units a day (a buffered one
and one without a designation share an item code, at two sites,
so leaving out the item at every site would show), each with a
master lead time of 10 days, a current reorder point of 10 and a
unit cost of 5, and the buffer window stored at 30 days.  Three of
the five get a designation;
one of the three had its last demand before the window — so its
zone row is "no_demand" at the default as-of date, and "ok" at the
earlier date, when it still had demand in the window.  The two
"ok" pairs carry an earlier accepted decision and an earlier
dismissal, and the two item-sites without a designation carry an
earlier accepted decision each; the fifth item-site has no
decision.

Proven:

  * Without a designation all five are listed,
    ``buffer_managed_pairs()`` is the empty set, and no zones are
    computed for the list or the summaries.
  * With the three designations the two "ok" pairs are gone from the
    list — with and without the decided rows —, from the CSV export
    and from the OData Drift set, the ranks of the three remaining
    rows are 1, 2 and 3, and the by-key read and a decision on one
    of the two answer 404.
  * The push preview holds the buffer's levels (the zone tops) for
    the two and the accepted decisions of the two others that have
    one.
  * The earlier decisions on the two "ok" pairs count in neither
    summary, and the two summaries agree.
  * In the OData Decisions set the accepted one is ``buffered``, the
    dismissed one ``dismissed``, and the rest as before.
  * The list of the earlier date goes by the buffers of that day,
    when the third one still had demand.
  * The recommendations are computed once for the list and once for
    the summary of all kinds.
  * Without its designations a row is back, and so is its decision.
"""

import base64
import csv
import io
from datetime import date, timedelta

import app.ddmrp.zone_rows as zone_rows
import app.recommend.reorder as reorder
from app.db.connection import get_connection
from app.ddmrp.zone_rows import buffer_managed_pairs
from tests.factories import (
    delete_seeded,
    insert_ddmrp_buffer,
    insert_demand_events,
    insert_item_site,
    insert_planner_decision,
)

TAG = "i2180"
ADMIN = "dev-secret-token:admin"

SITE = "S-2180"
SITE_B = "S-2180-B"

# The two designated "ok" pairs.  The first shares its item code with
# P4, an item-site without a designation at the other site, so a rule
# that leaves out the item at every site would drop a listed row.
P1 = ("I2180-A", SITE)
P2 = ("I2180-E", SITE_B)
# The designated pair whose last demand is before the buffer window
# at the default as-of date.
P3 = ("I2180-B", SITE)
# The two item-sites without a designation that carry an earlier
# accepted decision; the fifth item-site has no decision.
P4 = ("I2180-A", SITE_B)
P5 = ("I2180-D", SITE)
ALL_FIVE = (P1, P2, P3, P4, P5)

TODAY = date.today()
AS_OF = TODAY - timedelta(days=10)
EARLIER = AS_OF - timedelta(days=35)

UNIT_COST = 5.0
CURRENT_POINT = 10.0
RECOMMENDED_UNITS = 20
MONEY = {"p1": 100.0, "p2": 50.0, "p3": 60.0, "p4": 40.0}

ODATA_USER = "odata-2180"
ODATA_PASSWORD = "odata-2180-password"


def _seed() -> None:
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            for item_code, site_code in ALL_FIVE:
                insert_item_site(
                    cur,
                    item_code,
                    site_code,
                    tag=TAG,
                    unit_cost=UNIT_COST,
                    reorder_point=CURRENT_POINT,
                    master_lead_time_days=10.0,
                )
            # Two units a day up to AS_OF for four of the five.
            daily = {AS_OF - timedelta(days=days): 2.0 for days in range(185)}
            for item_code, site_code in (P1, P2, P4, P5):
                insert_demand_events(cur, item_code, site_code, daily, tag=TAG)
            # P3's last demand is before the 30-day window ending on
            # AS_OF — and inside the window ending on EARLIER.
            daily_p3 = {AS_OF - timedelta(days=days): 2.0 for days in range(30, 185)}
            insert_demand_events(cur, P3[0], P3[1], daily_p3, tag=TAG)
            insert_planner_decision(
                cur,
                P1[0],
                P1[1],
                "accepted",
                tag=TAG,
                as_of=AS_OF,
                recommended_reorder_point_units=RECOMMENDED_UNITS,
                current_reorder_point=CURRENT_POINT,
                money_at_stake=MONEY["p1"],
            )
            insert_planner_decision(
                cur,
                P2[0],
                P2[1],
                "dismissed",
                tag=TAG,
                as_of=AS_OF,
                # Far enough from the row's 20 units that the
                # dismissal has lapsed: the default list keeps the
                # row, and the summary and the OData feed count the
                # dismissal by its kind alone.
                recommended_reorder_point_units=10,
                current_reorder_point=CURRENT_POINT,
                money_at_stake=MONEY["p2"],
            )
            insert_planner_decision(
                cur,
                P3[0],
                P3[1],
                "accepted",
                tag=TAG,
                as_of=AS_OF,
                recommended_reorder_point_units=RECOMMENDED_UNITS,
                current_reorder_point=CURRENT_POINT,
                money_at_stake=MONEY["p3"],
            )
            insert_planner_decision(
                cur,
                P4[0],
                P4[1],
                "accepted",
                tag=TAG,
                as_of=AS_OF,
                recommended_reorder_point_units=RECOMMENDED_UNITS,
                current_reorder_point=CURRENT_POINT,
                money_at_stake=MONEY["p4"],
            )
        conn.commit()
    finally:
        conn.close()


def _drift_pairs(body: list[dict]) -> set[tuple[str, str]]:
    return {(row["item_code"], row["site_code"]) for row in body}


def _drift_buckets(body: dict) -> dict:
    """One summary's drift buckets, the money key normalised."""
    normalised = {}
    for name in ("accepted", "applied", "outstanding"):
        bucket = body[name]
        money = bucket.get("money_at_stake", bucket.get("money"))
        normalised[name] = (
            bucket["count"],
            float(money),
            bucket["without_money"],
        )
    for name in ("dismissed", "snoozed"):
        normalised[name] = body[name]["count"]
    return normalised


def _preview_rows(client) -> dict:
    response = client.get("/api/parameter-writeback/preview")
    assert response.status_code == 200, response.text
    return {
        (row["item_code"], row["site_code"]): row for row in response.json()["rows"]
    }


def _csv_pairs(response) -> set[tuple[str, str]]:
    reader = csv.reader(io.StringIO(response.text.lstrip("\ufeff")))
    header = next(reader)
    item_col = header.index("item_code")
    site_col = header.index("site_code")
    return {(row[item_col], row[site_col]) for row in reader if row}


def test_issue2180_freeform(client, monkeypatch) -> None:
    admin_headers = {"Authorization": f"Bearer {ADMIN}"}
    odata_headers = {
        "Authorization": "Basic "
        + base64.b64encode(f"{ODATA_USER}:{ODATA_PASSWORD}".encode()).decode("ascii")
    }

    _seed()
    response = client.put(
        "/api/settings/ddmrp.adu_window_days",
        json={"value": 30},
        headers=admin_headers,
    )
    assert response.status_code == 200, response.text

    # Count the zone computations and the recommendations
    # computations; both counters delegate to the real functions.
    zone_calls = [0]
    real_zone_rows = zone_rows.ddmrp_zone_rows

    def counting_zone_rows(as_of=None):
        zone_calls[0] += 1
        return real_zone_rows(as_of)

    monkeypatch.setattr(zone_rows, "ddmrp_zone_rows", counting_zone_rows)

    computations = [0]
    real_compute = reorder._compute_recommendations

    def counting_compute(resolved_as_of):
        computations[0] += 1
        return real_compute(resolved_as_of)

    monkeypatch.setattr(reorder, "_compute_recommendations", counting_compute)

    try:
        # -- Without a designation: all five are listed, and no
        #    zones are computed for the list or the summaries. ------
        body = client.get("/api/drift").json()
        assert _drift_pairs(body) == set(ALL_FIVE)
        assert all(row["as_of"] == AS_OF.isoformat() for row in body)

        zone_calls[0] = 0
        assert buffer_managed_pairs() == set()
        assert client.get("/api/drift").status_code == 200
        assert client.get("/api/drift/decisions/summary").status_code == 200
        assert client.get("/api/decisions/summary").status_code == 200
        assert zone_calls[0] == 0

        # The preview lists the three accepted decisions (P2's
        # dismissal is not a decision row) and no buffer rows.
        preview = _preview_rows(client)
        assert set(preview) == {P1, P3, P4}
        assert all(row["basis"] == "decision" for row in preview.values())

        # -- The three designations. --------------------------------
        conn = get_connection()
        try:
            with conn.cursor() as cur:
                for item_code, site_code in (P1, P2, P3):
                    insert_ddmrp_buffer(cur, item_code, site_code, tag=TAG)
            conn.commit()
        finally:
            conn.close()

        # The zone rows: the two designated pairs with demand in the
        # window are "ok", the third — its last demand before the
        # window — is "no_demand".
        zones = client.get("/api/ddmrp/zones").json()
        assert zones["as_of"] == AS_OF.isoformat()
        zones_by_pair = {
            (row["item_code"], row["site_code"]): row for row in zones["rows"]
        }
        assert zones_by_pair[P1]["status"] == "ok"
        assert zones_by_pair[P2]["status"] == "ok"
        assert zones_by_pair[P3]["status"] == "no_demand"

        # -- The list leaves the two "ok" pairs out. ----------------
        body = client.get("/api/drift").json()
        assert _drift_pairs(body) == {P3, P4, P5}
        assert sorted(row["rank"] for row in body) == [1, 2, 3]
        body_decided = client.get(
            "/api/drift", params={"include_decided": "true"}
        ).json()
        assert _drift_pairs(body_decided) == {P3, P4, P5}

        # -- The CSV export and the OData Drift set follow. ---------
        export = client.get("/api/drift/export.csv")
        assert export.status_code == 200, export.text
        assert _csv_pairs(export) == {P3, P4, P5}

        monkeypatch.setenv("AIERP_ODATA_USER", ODATA_USER)
        monkeypatch.setenv("AIERP_ODATA_PASSWORD", ODATA_PASSWORD)
        drift_feed = client.get("/odata/Drift", headers=odata_headers)
        assert drift_feed.status_code == 200, drift_feed.text
        assert _drift_pairs(drift_feed.json()["value"]) == {P3, P4, P5}

        # -- The by-key read and a decision answer 404 for one of
        #    the two. ------------------------------------------------
        missing = client.get(
            "/api/drift/by-key",
            params={"item_code": P1[0], "site_code": P1[1]},
        )
        assert missing.status_code == 404
        present = client.get(
            "/api/drift/by-key",
            params={"item_code": P3[0], "site_code": P3[1]},
        )
        assert present.status_code == 200, present.text
        denied = client.post(
            "/api/drift/decisions",
            json={"item_code": P1[0], "site_code": P1[1], "decision": "accepted"},
            headers=admin_headers,
        )
        assert denied.status_code == 404

        # -- The push preview: the buffer's levels for the two, and
        #    the accepted decisions of the two others that have one.
        preview = _preview_rows(client)
        assert set(preview) == {P1, P2, P3, P4}
        assert preview[P1]["basis"] == "ddmrp"
        assert preview[P2]["basis"] == "ddmrp"
        assert preview[P3]["basis"] == "decision"
        assert preview[P4]["basis"] == "decision"
        for pair in (P1, P2):
            zone = zones_by_pair[pair]
            assert preview[pair]["proposed_reorder_point"] == float(
                zone["top_of_yellow"]
            )
            assert preview[pair]["proposed_max_qty"] == float(zone["top_of_green"])

        # -- The earlier decisions on the two count in neither
        #    summary, and the two summaries agree. -------------------
        drift_summary = client.get("/api/drift/decisions/summary").json()
        assert _drift_buckets(drift_summary) == {
            "accepted": (2, MONEY["p3"] + MONEY["p4"], 0),
            "applied": (0, 0.0, 0),
            "outstanding": (2, MONEY["p3"] + MONEY["p4"], 0),
            "dismissed": 0,
            "snoozed": 0,
        }
        all_kinds = client.get("/api/decisions/summary")
        assert all_kinds.status_code == 200, all_kinds.text
        all_kinds_body = all_kinds.json()
        assert _drift_buckets(all_kinds_body["drift"]) == _drift_buckets(drift_summary)

        # -- The OData Decisions set: the accepted one is "buffered",
        #    the dismissed one "dismissed", the rest as before. -----
        decisions_feed = client.get("/odata/Decisions", headers=odata_headers)
        assert decisions_feed.status_code == 200, decisions_feed.text
        feed_by_pair = {
            (row["item_code"], row["site_code"]): row
            for row in decisions_feed.json()["value"]
        }
        assert set(feed_by_pair) == {P1, P2, P3, P4}
        assert feed_by_pair[P1]["decision"] == "accepted"
        assert feed_by_pair[P1]["status"] == "buffered"
        assert feed_by_pair[P2]["decision"] == "dismissed"
        assert feed_by_pair[P2]["status"] == "dismissed"
        assert feed_by_pair[P3]["decision"] == "accepted"
        assert feed_by_pair[P3]["status"] == "outstanding"
        assert feed_by_pair[P4]["decision"] == "accepted"
        assert feed_by_pair[P4]["status"] == "outstanding"

        # -- The list of the earlier date goes by the buffers of
        #    that day, when the third one still had demand. ---------
        earlier_body = client.get(
            "/api/drift", params={"as_of": EARLIER.isoformat()}
        ).json()
        assert _drift_pairs(earlier_body) == {P4, P5}
        assert sorted(row["rank"] for row in earlier_body) == [1, 2]
        assert buffer_managed_pairs(EARLIER) == {P1, P2, P3}

        # -- The recommendations compute once for the list, and once
        #    for the summary of all kinds. ---------------------------
        before = computations[0]
        recheck = client.get("/api/drift")
        assert recheck.status_code == 200
        assert recheck.json() == body
        assert computations[0] == before + 1

        before = computations[0]
        recheck = client.get("/api/decisions/summary")
        assert recheck.status_code == 200
        assert recheck.json() == all_kinds_body
        assert computations[0] == before + 1

        # -- Without its designations a row is back, and so is its
        #    decision. ------------------------------------------------
        for item_code, site_code in (P1, P2, P3):
            removed = client.delete(
                "/api/ddmrp/buffers",
                params={"item_code": item_code, "site_code": site_code},
                headers=admin_headers,
            )
            assert removed.status_code == 204

        body = client.get("/api/drift").json()
        assert _drift_pairs(body) == set(ALL_FIVE)

        preview = _preview_rows(client)
        assert set(preview) == {P1, P3, P4}
        assert preview[P1]["basis"] == "decision"

        drift_summary = client.get("/api/drift/decisions/summary").json()
        assert _drift_buckets(drift_summary) == {
            "accepted": (
                3,
                MONEY["p1"] + MONEY["p3"] + MONEY["p4"],
                0,
            ),
            "applied": (0, 0.0, 0),
            "outstanding": (
                3,
                MONEY["p1"] + MONEY["p3"] + MONEY["p4"],
                0,
            ),
            "dismissed": 1,
            "snoozed": 0,
        }
    finally:
        conn = get_connection()
        try:
            with conn.cursor() as cur:
                delete_seeded(cur, tag=TAG)
            conn.commit()
        finally:
            conn.close()
