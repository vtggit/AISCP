"""Issue #2217 proof: an accepted stop counts as applied once the
ERP no longer buys the item.

Every item-site is dead and never moved (no demand at all, on hand
100 at a unit cost of 2, so 100 excess units and 200 money tied up),
so every item-site stays on the dead-and-excess list while its
``item_sites`` levels and its open purchase lines move underneath
it.  Each stage is read in three places at once — the
``decision_applied`` flag on ``GET /api/excess``, the excess buckets
and their money on ``GET /api/decisions/summary``, and ``status`` on
``GET /odata/ExcessDecisions`` — and the three must agree:

* an accepted ``stop_replenishing`` with reorder point 5 and max 10
  is outstanding and becomes applied once both are 0, and one level
  above 0 (also a level of 1) keeps it outstanding;
* levels that are not set, and an item-site with no ``item_sites``
  row at all, count as applied;
* 30 units on order in the newest sync keep it outstanding — also
  when they come from a second ERP whose newest sync is older than
  the first ERP's — until they are 0, while a line in an older sync
  of its ERP does not;
* the same item stopped at two sites goes by each site;
* an accepted ``reduce`` with levels of 0 stays outstanding, also
  when it replaces a stop, until its stock is gone;
* a dismissed row and a snoozed row keep their own status.

Decisions are recorded through ``POST /api/excess/decisions``; the
levels and the purchase lines are moved directly in the tables
between route calls, one request at a time.
"""

import base64
from datetime import UTC, date, datetime, timedelta

from fastapi.testclient import TestClient

from app.db.connection import get_connection
from app.main import app
from tests.factories import (
    insert_item_site,
    insert_on_hand,
    insert_open_purchase_line,
)

TAG = "2217"
SITE = "SITE-2217"
SITE_B = "SITE-2217-B"
ON_HAND = 100.0
UNIT_COST = 2.0
MONEY = 200.0
AS_OF_STAMP = datetime(2026, 6, 30, tzinfo=UTC)
ODATA_USER = "odata-machine-2217"
ODATA_PASSWORD = "feed-secret-2217"

STOP = ("ITEM-2217-STOP", SITE)
ONE = ("ITEM-2217-ONE", SITE)
UNSET = ("ITEM-2217-UNSET", SITE)
NOROW = ("ITEM-2217-NOROW", SITE)
ORDER = ("ITEM-2217-ORDER", SITE)
SECOND = ("ITEM-2217-SECOND", SITE)
OLDER = ("ITEM-2217-OLDER", SITE)
DUAL_A = ("ITEM-2217-DUAL", SITE)
DUAL_B = ("ITEM-2217-DUAL", SITE_B)
REDUCE = ("ITEM-2217-REDUCE", SITE)
DISMISSED = ("ITEM-2217-DISMISSED", SITE)
SNOOZED = ("ITEM-2217-SNOOZED", SITE)
ALL_KEYS = {
    STOP,
    ONE,
    UNSET,
    NOROW,
    ORDER,
    SECOND,
    OLDER,
    DUAL_A,
    DUAL_B,
    REDUCE,
    DISMISSED,
    SNOOZED,
}
# (item_code, site_code, reorder_point, max_qty) at seed time; NOROW
# has no item_sites row.
LEVELS = {
    STOP: (5.0, 10.0),
    ONE: (0.0, 1.0),
    UNSET: (None, None),
    ORDER: (0.0, 0.0),
    SECOND: (0.0, 0.0),
    OLDER: (0.0, 0.0),
    DUAL_A: (5.0, 10.0),
    DUAL_B: (0.0, 0.0),
    REDUCE: (0.0, 0.0),
    DISMISSED: (5.0, 10.0),
    SNOOZED: (5.0, 10.0),
}
MAIN_NEWEST = "2026-06-30"
MAIN_OLDER = "2026-01-15"
SECOND_NEWEST = "2026-02-15"
MAIN_SOURCE = "erp-2217-main"
SECOND_SOURCE = "erp-2217-second"


def _seed() -> None:
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            for key in ALL_KEYS:
                insert_on_hand(cur, key[0], key[1], ON_HAND, AS_OF_STAMP, tag=TAG)
            for key, (reorder_point, max_qty) in LEVELS.items():
                insert_item_site(
                    cur,
                    key[0],
                    key[1],
                    tag=TAG,
                    unit_cost=UNIT_COST,
                    reorder_point=reorder_point,
                    max_qty=max_qty,
                    source_system="test",
                )
            insert_open_purchase_line(
                cur,
                ORDER[0],
                ORDER[1],
                "ol-2217-main-order",
                tag=TAG,
                open_units=30.0,
                as_of=datetime(2026, 6, 30, tzinfo=UTC),
                source_system=MAIN_SOURCE,
            )
            # An older sync of the same ERP: the newest sync of
            # MAIN_SOURCE is 2026-06-30, so this line is not current.
            insert_open_purchase_line(
                cur,
                OLDER[0],
                OLDER[1],
                "ol-2217-main-older",
                tag=TAG,
                open_units=30.0,
                as_of=datetime(2026, 1, 15, tzinfo=UTC),
                source_system=MAIN_SOURCE,
            )
            # The second ERP's newest sync (2026-02-15) is older
            # than the first ERP's, but it is still that ERP's
            # newest, so this line is current.
            insert_open_purchase_line(
                cur,
                SECOND[0],
                SECOND[1],
                "ol-2217-second",
                tag=TAG,
                open_units=30.0,
                as_of=datetime(2026, 2, 15, tzinfo=UTC),
                source_system=SECOND_SOURCE,
            )
        conn.commit()
    finally:
        conn.close()


def _post_decision(admin_client, key, decision, **kwargs) -> dict:
    response = admin_client.post(
        "/api/excess/decisions",
        json={
            "item_code": key[0],
            "site_code": key[1],
            "decision": decision,
            **kwargs,
        },
    )
    assert response.status_code == 201, (key, response.status_code, response.text)
    return response.json()


def _set_levels(key, reorder_point, max_qty) -> None:
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE item_sites SET reorder_point = %s, max_qty = %s "
                "WHERE item_code = %s AND site_code = %s",
                (reorder_point, max_qty, key[0], key[1]),
            )
            assert cur.rowcount == 1, f"no item_sites row for {key}"
        conn.commit()
    finally:
        conn.close()


def _set_open_units(business_key, open_units) -> None:
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE open_purchase_lines SET open_units = %s "
                "WHERE business_key = %s",
                (open_units, business_key),
            )
            assert cur.rowcount == 1, f"no purchase line {business_key}"
        conn.commit()
    finally:
        conn.close()


def _delete_on_hand(key) -> None:
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute(
                "DELETE FROM on_hand WHERE item_code = %s AND site_code = %s",
                key,
            )
            assert cur.rowcount == 1, f"no on_hand row for {key}"
        conn.commit()
    finally:
        conn.close()


def _bucket(keys):
    return {
        "count": len(keys),
        "money": sum(MONEY for key in keys if key != NOROW),
        "without_money": 1 if NOROW in keys else 0,
    }


def _check(client, odata_headers, applied, outstanding) -> None:
    """The three surfaces agree on ``applied`` / ``outstanding``.

    ``applied`` and ``outstanding`` are the accepted item-sites in
    each state; every other current decision is the dismissed or the
    snoozed one, and every item-site is still listed.
    """
    assert not (applied & outstanding), (applied, outstanding)
    assert applied | outstanding == ALL_KEYS - {DISMISSED, SNOOZED}

    response = client.get(
        "/api/excess", params={"limit": 1000, "include_decided": True}
    )
    assert response.status_code == 200, response.text
    rows = {(row["item_code"], row["site_code"]): row for row in response.json()}
    assert set(rows) == ALL_KEYS, rows.keys()
    for key, row in rows.items():
        assert row["decision_applied"] is (key in applied), (key, row)
        assert row["excess_units"] == ON_HAND, (key, row)

    response = client.get("/api/decisions/summary")
    assert response.status_code == 200, response.text
    excess = response.json()["excess"]
    assert excess["accepted"] == _bucket(applied | outstanding), excess
    assert excess["applied"] == _bucket(applied), excess
    assert excess["outstanding"] == _bucket(outstanding), excess
    assert excess["dismissed"] == {"count": 1}, excess
    assert excess["snoozed"] == {"count": 1}, excess
    assert excess["accepted"]["count"] == (
        excess["applied"]["count"] + excess["outstanding"]["count"]
    )
    assert excess["accepted"]["money"] == (
        excess["applied"]["money"] + excess["outstanding"]["money"]
    )

    response = client.get("/odata/ExcessDecisions", headers=odata_headers)
    assert response.status_code == 200, response.text
    feed = {
        (row["item_code"], row["site_code"]): row for row in response.json()["value"]
    }
    assert set(feed) == ALL_KEYS, feed.keys()
    for key, row in feed.items():
        expected = (
            "applied"
            if key in applied
            else (
                "outstanding"
                if key in outstanding
                else "dismissed" if key == DISMISSED else "snoozed"
            )
        )
        assert row["status"] == expected, (key, row)
        assert row["excess_units_now"] == ON_HAND, (key, row)


def test_issue2217_freeform(client, admin_token, monkeypatch):
    admin_client = TestClient(app, headers={"Authorization": f"Bearer {admin_token}"})
    monkeypatch.setenv("AIERP_ODATA_USER", ODATA_USER)
    monkeypatch.setenv("AIERP_ODATA_PASSWORD", ODATA_PASSWORD)
    token = base64.b64encode(f"{ODATA_USER}:{ODATA_PASSWORD}".encode()).decode()
    odata_headers = {"Authorization": f"Basic {token}"}
    tomorrow = (date.today() + timedelta(days=1)).isoformat()

    _seed()
    for key in (STOP, ONE, UNSET, NOROW, ORDER, SECOND, OLDER, DUAL_A, DUAL_B):
        _post_decision(admin_client, key, "accepted", action="stop_replenishing")
    _post_decision(admin_client, REDUCE, "accepted", action="stop_replenishing")
    _post_decision(admin_client, DISMISSED, "dismissed", reason="seasonal stock")
    _post_decision(admin_client, SNOOZED, "snoozed", snooze_until=tomorrow)

    # Levels 5 and 10, one level at 1, and 30 units on order keep a
    # stop outstanding; unset levels, a missing item_sites row, and a
    # line in an older sync count as applied.  The two sites of one
    # item go by their own levels.
    _check(
        client,
        odata_headers,
        applied={UNSET, NOROW, OLDER, DUAL_B, REDUCE},
        outstanding={STOP, ONE, ORDER, SECOND, DUAL_A},
    )

    # A reduce with levels of 0, replacing the stop, is outstanding.
    _post_decision(admin_client, REDUCE, "accepted", action="reduce")
    _check(
        client,
        odata_headers,
        applied={UNSET, NOROW, OLDER, DUAL_B},
        outstanding={STOP, ONE, ORDER, SECOND, DUAL_A, REDUCE},
    )

    # Both levels to 0: the stop is applied, still listed.
    _set_levels(STOP, 0.0, 0.0)
    _check(
        client,
        odata_headers,
        applied={UNSET, NOROW, OLDER, DUAL_B, STOP},
        outstanding={ONE, ORDER, SECOND, DUAL_A, REDUCE},
    )

    # A level of 1, on the other level, is still above 0.
    _set_levels(ONE, 1.0, 0.0)
    _check(
        client,
        odata_headers,
        applied={UNSET, NOROW, OLDER, DUAL_B, STOP},
        outstanding={ONE, ORDER, SECOND, DUAL_A, REDUCE},
    )
    _set_levels(ONE, 0.0, 0.0)
    _check(
        client,
        odata_headers,
        applied={UNSET, NOROW, OLDER, DUAL_B, STOP, ONE},
        outstanding={ORDER, SECOND, DUAL_A, REDUCE},
    )

    # The first ERP's 30 units on order, then the second ERP's, until
    # each is 0.
    _set_open_units("ol-2217-main-order", 0.0)
    _check(
        client,
        odata_headers,
        applied={UNSET, NOROW, OLDER, DUAL_B, STOP, ONE, ORDER},
        outstanding={SECOND, DUAL_A, REDUCE},
    )
    _set_open_units("ol-2217-second", 0.0)
    _check(
        client,
        odata_headers,
        applied={UNSET, NOROW, OLDER, DUAL_B, STOP, ONE, ORDER, SECOND},
        outstanding={DUAL_A, REDUCE},
    )

    # The other site of the shared item, by its own levels.
    _set_levels(DUAL_A, 0.0, 0.0)
    _check(
        client,
        odata_headers,
        applied={UNSET, NOROW, OLDER, DUAL_B, STOP, ONE, ORDER, SECOND, DUAL_A},
        outstanding={REDUCE},
    )

    # The reduce stays outstanding while its stock is on the list;
    # once the stock is gone it is applied in the summary and the
    # feed, and the row leaves the list.
    _delete_on_hand(REDUCE)
    response = client.get(
        "/api/excess", params={"limit": 1000, "include_decided": True}
    )
    assert response.status_code == 200, response.text
    listed = {(row["item_code"], row["site_code"]) for row in response.json()}
    assert listed == ALL_KEYS - {REDUCE}
    response = client.get("/api/decisions/summary")
    assert response.status_code == 200, response.text
    excess = response.json()["excess"]
    assert excess["applied"] == _bucket(ALL_KEYS - {DISMISSED, SNOOZED}), excess
    assert excess["outstanding"] == {"count": 0, "money": 0.0, "without_money": 0}
    response = client.get("/odata/ExcessDecisions", headers=odata_headers)
    assert response.status_code == 200, response.text
    feed = {
        (row["item_code"], row["site_code"]): row for row in response.json()["value"]
    }
    assert feed[REDUCE]["status"] == "applied", feed[REDUCE]
    assert feed[REDUCE]["excess_units_now"] is None, feed[REDUCE]
