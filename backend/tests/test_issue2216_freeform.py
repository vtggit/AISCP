"""Issue #2216 proof: the forecast correction proposes the nearest
end of what the item-site sold in its latest 30-day periods.

Demand for nine item-sites over five to eighteen 30-day periods
ending yesterday, one shipment per period on its first day, with
earlier snapshots captured through ``POST /api/forecast/snapshots``
and the bias measure the app itself runs: the list and the by-key
read propose the nearest end of the latest three periods' range
for forecasts outside it, leave forecasts inside it alone, and
store the proposals in the day's live snapshot.
"""

import uuid
from datetime import date, timedelta

import psycopg2
import psycopg2.extras
import pytest
from fastapi.testclient import TestClient

from app.db.connection import get_connection
from app.main import app
from tests.factories import insert_demand_events

ADMIN_TOKEN = "dev-secret-token:admin"

LIST_URL = "/api/forecast"
BY_KEY_URL = "/api/forecast/by-key"
SNAPSHOTS_URL = "/api/forecast/snapshots"
EXCEPTIONS_URL = "/api/exceptions"
SETTINGS_URL = "/api/settings/exceptions.forecast_bias_min_periods"
SIGNALS_URL = "/api/demand-signals"
OVERRIDES_URL = "/api/forecast/overrides"
SITE = "159"

TODAY = date.today()
YESTERDAY = TODAY - timedelta(days=1)

# The eighteen 30-day blocks ending on yesterday, oldest first.
BLOCK_ENDS = [YESTERDAY - timedelta(days=30 * (17 - index)) for index in range(18)]

# Period quantities, oldest first, one per block from the item's
# first block to yesterday's.
HISTORY = {
    "OVER": [90] * 6 + [10] * 4,
    "UNDER_VAR": [10] * 7 + [80, 90, 100],
    "ZERO": [90] * 4 + [10, 0, 0, 0, 0, 0],
    "ABOVE_CENT": [200] * 4 + [33.33, 33.34, 33.35, 33.33, 33.34, 33.35],
    "BELOW_CENT": [1] * 4 + [33.33, 33.34, 33.35, 33.33, 33.34, 33.35],
    "COMEBACK": [100] * 4 + [0] * 4 + [100, 0],
    "OVERRIDDEN": [60] * 10,
    "EFF0": [10] * 6 + [90] * 4,
    "CALM": [60] * 18,
}


def _block_end(item, period_index):
    """The end of the item's 1-based period in its own history."""
    quantities = HISTORY[item]
    return BLOCK_ENDS[-len(quantities) + period_index - 1]


def _seed_demand():
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            for item, quantities in HISTORY.items():
                daily = {}
                for offset, quantity in enumerate(quantities):
                    if quantity:
                        block_end = BLOCK_ENDS[-len(quantities) + offset]
                        daily[block_end - timedelta(days=29)] = float(quantity)
                insert_demand_events(cur, item, SITE, daily, tag="2216")
        conn.commit()
    finally:
        conn.close()


def _insert_direct_snapshots():
    """Bucket-1 snapshot rows whose effective forecast only was wrong.

    OVERRIDDEN's statistical forecast was right (60 against an actual
    of 60) but its effective forecast was stored at 180; EFF0's
    effective forecast was stored at 0.  Both are inserted at the
    period ends, a day after the posted snapshots, so the measure's
    latest-periods walk keeps these rows for them.
    """
    rows = []
    for period_index in range(4, 10):
        as_of = _block_end("OVERRIDDEN", period_index)
        rows.append(
            (
                str(uuid.uuid4()),
                as_of,
                "backfill",
                "OVERRIDDEN",
                SITE,
                1,
                as_of + timedelta(days=1),
                as_of + timedelta(days=30),
                60.0,
                180.0,
                30,
                0.0,
                None,
                60.0,
                "mean",
                "smooth",
                period_index,
            )
        )
    for period_index in range(4, 10):
        as_of = _block_end("EFF0", period_index)
        quantity = sum(HISTORY["EFF0"][:period_index]) / period_index
        rows.append(
            (
                str(uuid.uuid4()),
                as_of,
                "backfill",
                "EFF0",
                SITE,
                1,
                as_of + timedelta(days=1),
                as_of + timedelta(days=30),
                quantity,
                0.0,
                30,
                0.0,
                None,
                quantity,
                "mean",
                "smooth",
                period_index,
            )
        )
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            cur.executemany(
                "INSERT INTO forecast_snapshots "
                "(id, as_of, origin, item_code, site_code, bucket_index, "
                "bucket_start, bucket_end, quantity, effective_quantity, "
                "override_days, signal_quantity, proposed_quantity, "
                "history_quantity, method, demand_class, history_buckets) "
                "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, "
                "%s, %s, %s, %s)",
                rows,
            )
        conn.commit()
    finally:
        conn.close()


def _stored_rows(as_of):
    """Every stored snapshot row for one as-of date, by bucket."""
    conn = get_connection()
    try:
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(
                "SELECT * FROM forecast_snapshots WHERE as_of = %s "
                "ORDER BY item_code, site_code, bucket_index",
                (as_of,),
            )
            return [dict(row) for row in cur.fetchall()]
    finally:
        conn.close()


def _measure_from_db():
    """The bias measure recomputed from the stored snapshot rows.

    The same rule the app's measure runs: bucket-1 rows completed
    by the default as-of date (the latest demand date), the
    latest six origins per item-site walked back at least 30 days
    apart, effective and actual totals over the kept rows, and
    the exception detail those totals give.  Returns, per item,
    the measured figures and the detail, keyed by item code.
    """
    conn = get_connection()
    try:
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute("SELECT MAX(occurred_on) AS latest FROM demand_events")
            measured_on = cur.fetchone()["latest"]
            cur.execute(
                "SELECT s.as_of AS as_of, s.item_code AS item_code, "
                "s.site_code AS site_code, s.bucket_start AS bucket_start, "
                "s.bucket_end AS bucket_end, s.quantity AS quantity, "
                "s.effective_quantity AS effective_quantity, "
                "(SELECT SUM(e.quantity) FROM demand_events e "
                "WHERE e.item_code = s.item_code AND e.site_code = s.site_code "
                "AND e.occurred_on >= s.bucket_start "
                "AND e.occurred_on <= s.bucket_end) AS actual "
                "FROM forecast_snapshots s "
                "WHERE s.bucket_index = 1 AND s.bucket_end <= %s",
                (measured_on,),
            )
            rows = [dict(row) for row in cur.fetchall()]
    finally:
        conn.close()
    measured: dict[str, dict] = {}
    for item in HISTORY:
        site_rows = [
            row for row in rows if row["item_code"] == item and row["site_code"] == SITE
        ]
        kept: list[date] = []
        last_kept = None
        for origin in sorted({row["as_of"] for row in site_rows}, reverse=True):
            if last_kept is not None and origin > last_kept - timedelta(days=30):
                continue
            kept.append(origin)
            last_kept = origin
            if len(kept) == 6:
                break
        kept_rows = [row for row in site_rows if row["as_of"] in set(kept)]
        effective_total = sum(
            (
                row["effective_quantity"]
                if row["effective_quantity"] is not None
                else row["quantity"]
            )
            for row in kept_rows
        )
        actual_total = sum(row["actual"] or 0.0 for row in kept_rows)
        bias = (effective_total - actual_total) / actual_total if actual_total else None
        detail = None
        if bias is not None:
            detail = (
                f"forecast {'over' if bias > 0 else 'under'} actual by "
                f"{int(round(abs(bias) * 100))}% across {len(kept_rows)} periods"
            )
        measured[item] = {
            "measured_on": measured_on,
            "compared_buckets": len(kept_rows),
            "effective_total": effective_total,
            "actual_total": actual_total,
            "effective_bias": bias,
            "detail": detail,
        }
    return measured


def _sold_phrase(item, recent_periods):
    """What the item sold in its latest ``recent_periods`` periods."""
    recent = HISTORY[item][-recent_periods:]
    low = round(min(recent), 2)
    high = round(max(recent), 2)
    phrase = (
        "its last period"
        if recent_periods == 1
        else f"each of its last {recent_periods} periods"
    )
    return low, high, phrase


def _reason(detail, low, high, phrase):
    """The correction reason: the exception detail, then the sale."""

    def spell(value):
        return f"{value:,.2f}".rstrip("0").rstrip(".")

    if low == high:
        sold = (
            f"It sold {spell(low)} units in {phrase}, so each period "
            "without an override or a demand signal is proposed at that."
        )
    else:
        sold = (
            f"It sold between {spell(low)} and {spell(high)} units in {phrase}, "
            "so each period without an override or a demand signal is "
            "proposed within that range."
        )
    return f"{detail[:1].upper()}{detail[1:]}. {sold}"


def _expected(item, measure, row, recent_periods=3):
    """The correction the list and the by-key read answer for an item."""
    low, high, phrase = _sold_phrase(item, recent_periods)
    return {
        "measured_on": measure[item]["measured_on"].isoformat(),
        "compared_buckets": measure[item]["compared_buckets"],
        "effective_total": measure[item]["effective_total"],
        "actual_total": measure[item]["actual_total"],
        "effective_bias": measure[item]["effective_bias"],
        "recent_periods": 3,
        "recent_low": low,
        "recent_high": high,
        "periods": [
            {
                "period_start": bucket["bucket_start"],
                "period_end": bucket["bucket_end"],
                "quantity": bucket["quantity"],
                "proposed_quantity": (
                    high if round(bucket["quantity"], 2) > high else low
                ),
            }
            for bucket in row["forecast"]
            if round(bucket["quantity"], 2) > high or round(bucket["quantity"], 2) < low
        ],
        "reason": _reason(measure[item]["detail"], low, high, phrase),
    }


def _assert_correction(got, expected):
    assert got is not None, "expected a correction, got null"
    assert set(got) == set(expected), (set(got), set(expected))
    assert got["measured_on"] == expected["measured_on"]
    assert got["compared_buckets"] == expected["compared_buckets"]
    assert got["effective_total"] == pytest.approx(
        expected["effective_total"], rel=1e-12
    )
    assert got["actual_total"] == pytest.approx(expected["actual_total"], rel=1e-12)
    assert got["effective_bias"] == pytest.approx(expected["effective_bias"], rel=1e-12)
    assert got["recent_periods"] == expected["recent_periods"]
    assert got["recent_low"] == expected["recent_low"]
    assert got["recent_high"] == expected["recent_high"]
    assert got["reason"] == expected["reason"]
    assert len(got["periods"]) == len(expected["periods"])
    for period, wanted in zip(got["periods"], expected["periods"]):
        assert period["period_start"] == wanted["period_start"]
        assert period["period_end"] == wanted["period_end"]
        assert period["quantity"] == pytest.approx(wanted["quantity"], rel=1e-12)
        assert period["proposed_quantity"] == wanted["proposed_quantity"]


class _CountingCursor:
    """A cursor that counts its execute calls, delegating the rest."""

    def __init__(self, real, counter, queries):
        self._real = real
        self._counter = counter
        self._queries = queries

    def execute(self, query, *args, **kwargs):
        self._counter[0] += 1
        self._queries.append(query)
        return self._real.execute(query, *args, **kwargs)

    def __getattr__(self, name):
        return getattr(self._real, name)

    def __enter__(self):
        return self

    def __exit__(self, *args):
        self._real.close()
        return False


class _CountingConnection:
    """A connection whose cursors count their execute calls."""

    def __init__(self, real, counter, queries):
        self._real = real
        self._counter = counter
        self._queries = queries

    def cursor(self, *args, **kwargs):
        return _CountingCursor(
            self._real.cursor(*args, **kwargs), self._counter, self._queries
        )

    def __getattr__(self, name):
        return getattr(self._real, name)


def _measure(fn):
    """Run fn with psycopg2.connect wrapped; (result, statements, SQL)."""
    counter = [0]
    queries: list[str] = []
    real_connect = psycopg2.connect

    def counting_connect(**params):
        return _CountingConnection(real_connect(**params), counter, queries)

    psycopg2.connect = counting_connect
    try:
        result = fn()
    finally:
        psycopg2.connect = real_connect
    return result, counter[0], queries


def test_issue2216_freeform(client, monkeypatch):
    admin = TestClient(app, headers={"Authorization": f"Bearer {ADMIN_TOKEN}"})

    _seed_demand()

    # Earlier snapshots, captured through the route at the day
    # before each block's end, so their first period is the block.
    for block_end in BLOCK_ENDS[:-1]:
        response = admin.post(
            SNAPSHOTS_URL,
            json={"as_of": (block_end - timedelta(days=1)).isoformat()},
        )
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["created"] is True, body
        assert body["origin"] == "backfill", body

    _insert_direct_snapshots()

    def _list(**params):
        response = client.get(LIST_URL, params={"limit": 1000, **params})
        assert response.status_code == 200, response.text
        return response.json()

    def _by_key(item, **params):
        response = client.get(
            BY_KEY_URL,
            params={"item_code": item, "site_code": SITE, **params},
        )
        assert response.status_code == 200, response.text
        return response.json()

    rows = _list(include_correction="true")
    by_key = {(row["item_code"], row["site_code"]): row for row in rows}
    assert set(by_key) == {(item, SITE) for item in HISTORY}

    measure = _measure_from_db()
    for item in ("OVER", "UNDER_VAR", "ZERO", "ABOVE_CENT", "BELOW_CENT", "EFF0"):
        assert measure[item]["detail"] is not None, item
        wanted = _expected(item, measure, by_key[(item, SITE)])
        correction = by_key[(item, SITE)]["correction"]
        _assert_correction(correction, wanted)
        assert "factor" not in correction
        # The by-key read answers the same correction.
        assert _by_key(item, include_correction="true")["correction"] == correction
    # The ends of the range to the cent.
    assert by_key[("ABOVE_CENT", SITE)]["correction"]["recent_low"] == 33.33
    assert by_key[("ABOVE_CENT", SITE)]["correction"]["recent_high"] == 33.35
    assert by_key[("BELOW_CENT", SITE)]["correction"]["recent_low"] == 33.33
    assert by_key[("BELOW_CENT", SITE)]["correction"]["recent_high"] == 33.35
    assert (
        by_key[("ZERO", SITE)]["correction"]["periods"][0]["proposed_quantity"] == 0.0
    )

    # Null: the forecast has come back inside what it sold, the
    # past forecasts were only wrong through overrides, and the
    # bias is below the threshold.
    for item in ("COMEBACK", "OVERRIDDEN", "CALM"):
        assert by_key[(item, SITE)]["correction"] is None, item
        assert _by_key(item, include_correction="true")["correction"] is None, item

    # The exceptions still name the override-only item-site, although
    # it carries no correction. Since #2222 the come-back one is not
    # among them: its stored forecasts fade through its silence, so
    # its bias stays below the threshold.
    response = client.get(EXCEPTIONS_URL)
    assert response.status_code == 200, response.text
    bias_rows = {
        (row["item_code"], row["site_code"]): row
        for row in response.json()["rows"]
        if row["kind"] == "forecast_bias"
    }
    assert ("COMEBACK", SITE) not in bias_rows
    assert bias_rows[("OVERRIDDEN", SITE)]["detail"] == measure["OVERRIDDEN"]["detail"]
    assert bias_rows[("EFF0", SITE)]["detail"] == measure["EFF0"]["detail"]
    assert ("CALM", SITE) not in bias_rows

    # One answered row costs the same statements as all of them.
    one, one_statements, _ = _measure(
        lambda: client.get(LIST_URL, params={"limit": 1, "include_correction": "true"})
    )
    all_rows, all_statements, _ = _measure(
        lambda: client.get(
            LIST_URL, params={"limit": 1000, "include_correction": "true"}
        )
    )
    assert one.status_code == 200, one.text
    assert all_rows.status_code == 200, all_rows.text
    assert len(one.json()) == 1
    assert len(all_rows.json()) == len(HISTORY)
    assert one_statements > 0
    assert one_statements == all_statements

    # An earlier as-of: the range follows the history at that date.
    earlier = {
        (row["item_code"], row["site_code"]): row
        for row in _list(
            as_of=(YESTERDAY - timedelta(days=30)).isoformat(),
            include_correction="true",
        )
    }
    over_earlier = earlier[("OVER", SITE)]["correction"]
    assert over_earlier is not None
    assert over_earlier["recent_periods"] == 3
    assert over_earlier["recent_low"] == 10.0
    assert over_earlier["recent_high"] == 10.0
    assert [period["proposed_quantity"] for period in over_earlier["periods"]] == [
        10.0
    ] * 12
    assert earlier[("UNDER_VAR", SITE)]["correction"] is None

    # The setting: how many latest periods the range covers.
    def _set_min_periods(value):
        response = admin.put(SETTINGS_URL, json={"value": value})
        assert response.status_code == 200, response.text

    _set_min_periods(1)
    rows = {
        (row["item_code"], row["site_code"]): row
        for row in _list(include_correction="true")
    }
    over = rows[("OVER", SITE)]["correction"]
    assert over["recent_periods"] == 1
    assert over["recent_low"] == 10.0
    assert over["recent_high"] == 10.0
    assert over["reason"] == _reason(
        measure["OVER"]["detail"], 10.0, 10.0, "its last period"
    )
    under = rows[("UNDER_VAR", SITE)]["correction"]
    assert under["recent_periods"] == 1
    assert under["recent_low"] == 100.0
    assert under["recent_high"] == 100.0
    assert [period["proposed_quantity"] for period in under["periods"]] == [100.0] * 12
    assert under["reason"] == _reason(
        measure["UNDER_VAR"]["detail"], 100.0, 100.0, "its last period"
    )

    _set_min_periods(2)
    rows = {
        (row["item_code"], row["site_code"]): row
        for row in _list(include_correction="true")
    }
    over = rows[("OVER", SITE)]["correction"]
    assert over["recent_periods"] == 2
    assert over["recent_low"] == 10.0
    assert over["recent_high"] == 10.0
    under = rows[("UNDER_VAR", SITE)]["correction"]
    assert under["recent_periods"] == 2
    assert under["recent_low"] == 90.0
    assert under["recent_high"] == 100.0
    assert [period["proposed_quantity"] for period in under["periods"]] == [90.0] * 12
    assert under["reason"] == _reason(
        measure["UNDER_VAR"]["detail"], 90.0, 100.0, "each of its last 2 periods"
    )

    _set_min_periods(4)
    rows = {
        (row["item_code"], row["site_code"]): row
        for row in _list(include_correction="true")
    }
    over = rows[("OVER", SITE)]["correction"]
    assert over["recent_periods"] == 4
    assert over["recent_low"] == 10.0
    assert over["recent_high"] == 10.0
    # The range now covers a 10, so the forecast lies within it.
    assert rows[("UNDER_VAR", SITE)]["correction"] is None

    _set_min_periods(2.5)
    rows = {
        (row["item_code"], row["site_code"]): row
        for row in _list(include_correction="true")
    }
    assert rows[("OVER", SITE)]["correction"]["recent_periods"] == 3
    _set_min_periods(3)

    # Periods with an override or a demand signal are left out.
    over_row = _by_key("OVER")
    buckets = over_row["forecast"]
    response = admin.post(
        OVERRIDES_URL,
        json={
            "item_code": "OVER",
            "site_code": SITE,
            "period_start": buckets[0]["bucket_start"],
            "quantity": 999.0,
            "reason": "the override",
        },
    )
    assert response.status_code == 201, response.text
    response = admin.post(
        SIGNALS_URL,
        json={
            "kind": "promotion",
            "item_code": "OVER",
            "site_code": SITE,
            "start_date": buckets[1]["bucket_start"],
            "end_date": (
                date.fromisoformat(buckets[1]["bucket_start"]) + timedelta(days=5)
            ).isoformat(),
            "quantity": 12.0,
            "reason": "the signal",
        },
    )
    assert response.status_code == 201, response.text
    over = _by_key("OVER", include_correction="true")["correction"]
    assert over is not None
    assert over["recent_low"] == 10.0
    assert over["recent_high"] == 10.0
    assert [period["period_start"] for period in over["periods"]] == [
        bucket["bucket_start"] for bucket in buckets[2:]
    ]
    assert [period["proposed_quantity"] for period in over["periods"]] == [10.0] * 10

    # The day's snapshot stores the proposals.
    response = admin.post(SNAPSHOTS_URL)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["created"] is True, body
    assert body["origin"] == "live", body
    assert body["as_of"] == measure["OVER"]["measured_on"].isoformat(), body
    assert body["item_sites"] == len(HISTORY), body
    assert body["rows"] == len(HISTORY) * 12, body

    stored = _stored_rows(measure["OVER"]["measured_on"])
    assert len(stored) == len(HISTORY) * 12
    over_rows = [row for row in stored if row["item_code"] == "OVER"]
    assert [row["proposed_quantity"] for row in over_rows] == [None, None] + [10.0] * 10
    assert over_rows[0]["override_days"] == 30
    assert over_rows[1]["signal_quantity"] == 12.0
    under_rows = [row for row in stored if row["item_code"] == "UNDER_VAR"]
    assert [row["proposed_quantity"] for row in under_rows] == [80.0] * 12
    comeback_rows = [row for row in stored if row["item_code"] == "COMEBACK"]
    assert [row["proposed_quantity"] for row in comeback_rows] == [None] * 12
