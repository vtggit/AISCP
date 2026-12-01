"""Issue #1673 proof: the override and signal writes take one connection.

Against a fresh single-connection pool (DB_POOL_SIZE "1",
DB_POOL_TIMEOUT "0.3"), one item-site with 2.0 of demand every day
for 401 days ending 2026-09-30 — the shared default as-of date — and
one with no demand at all:

* the override write: as admin, POST /api/forecast/overrides for the
  seeded item-site's first forecast period (2026-10-01) answers 201
  with the stored row — its as-of read, its statistical-forecast
  check and its insert ride the block's one connection, so the
  pool's one 0.3 s deadline never passes;
* the signal write: as admin, POST /api/demand-signals for the
  seeded item-site (kind "promotion", 2026-10-05 through 2026-10-10,
  quantity 10) answers 201 with the stored row, on the pool's one
  connection as well;
* the no-forecast refusals: the same two calls for the no-demand
  item-site answer 422, with the no-forecast detail of each write,
  and the four calls together take under 3 seconds.
"""

import time
from contextlib import suppress
from datetime import date, timedelta

from fastapi.testclient import TestClient

import app.db.connection as connection
from app.db.connection import get_connection
from app.main import app

# The last demand day across all seeded events — the shared default
# as-of date (never later than today).
LAST = date(2026, 9, 30)
# The first seeded demand day, 401 days back.
HIST_START = LAST - timedelta(days=400)

ITEM_A, SITE_A = "ITEM-1673-A", "SITE-1673-A"
ITEM_B, SITE_B = "ITEM-1673-B", "SITE-1673-B"

# The first forecast period at the shared default as-of date.
PERIOD_START = LAST + timedelta(days=1)  # 2026-10-01
PERIOD_END = LAST + timedelta(days=30)  # 2026-10-30


def _drain(pool) -> None:
    """Close every connection the pool holds: it ends empty and
    counted down, so nothing of it leaks into the rest of the
    session."""
    with pool._wake:
        idle = list(pool._idle)
        assert pool._live == len(idle) and pool._closing == 0
        pool._idle.clear()
        pool._live = 0
        pool._closing = 0
        pool._wake.notify_all()
    for conn, _factory in idle:
        with suppress(Exception):
            conn.close()


def _seed() -> None:
    """401 days of 2.0/day demand for ITEM-A, nothing for ITEM-B."""
    events = [
        (
            f"id-de-1673-{offset}",
            f"de-1673-{offset}",
            ITEM_A,
            SITE_A,
            2.0,
            (HIST_START + timedelta(days=offset)).isoformat(),
            "shipment",
            "test",
        )
        for offset in range((LAST - HIST_START).days + 1)
    ]
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            cur.executemany(
                "INSERT INTO demand_events "
                "(id, business_key, item_code, site_code, quantity, "
                "occurred_on, event_type, source_system) "
                "VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
                events,
            )
        conn.commit()
    finally:
        conn.close()


def _bodies(item_code: str, site_code: str) -> tuple[dict, dict]:
    """The two write bodies for one item-site: the override of the
    first forecast period, then the promotion signal."""
    return (
        {
            "item_code": item_code,
            "site_code": site_code,
            "period_start": PERIOD_START.isoformat(),
            "quantity": 25.0,
            "reason": "promo spike",
        },
        {
            "kind": "promotion",
            "item_code": item_code,
            "site_code": site_code,
            "start_date": "2026-10-05",
            "end_date": "2026-10-10",
            "quantity": 10,
            "reason": "promo window",
        },
    )


def test_issue1673_freeform(client, admin_headers, monkeypatch) -> None:
    # A fresh pool of one connection and a 0.3 s deadline, with the
    # app's request paths pointed at it.
    pool = connection._Pool()
    monkeypatch.setattr(connection, "_pool", pool)
    monkeypatch.setenv("DB_POOL_SIZE", "1")
    monkeypatch.setenv("DB_POOL_TIMEOUT", "0.3")

    # ``client`` is requested for its per-test table truncation only.
    admin = TestClient(app, headers=admin_headers)
    try:
        _seed()
        override_body, signal_body = _bodies(ITEM_A, SITE_A)

        started = time.monotonic()
        response = admin.post("/api/forecast/overrides", json=override_body)
        assert response.status_code == 201, response.text
        stored = response.json()
        assert stored["item_code"] == ITEM_A
        assert stored["site_code"] == SITE_A
        assert stored["period_start"] == PERIOD_START.isoformat()
        assert stored["period_end"] == PERIOD_END.isoformat()
        assert stored["kind"] == "override"
        assert stored["quantity"] == 25.0
        assert stored["reason"] == "promo spike"
        assert stored["applies"] is True

        response = admin.post("/api/demand-signals", json=signal_body)
        assert response.status_code == 201, response.text
        stored = response.json()
        assert stored["kind"] == "promotion"
        assert stored["item_code"] == ITEM_A
        assert stored["site_code"] == SITE_A
        assert stored["start_date"] == "2026-10-05"
        assert stored["end_date"] == "2026-10-10"
        assert stored["quantity"] == 10
        assert stored["reason"] == "promo window"
        assert stored["withdrawn"] is False

        override_body, signal_body = _bodies(ITEM_B, SITE_B)
        response = admin.post("/api/forecast/overrides", json=override_body)
        assert response.status_code == 422, response.text
        assert response.json()["detail"] == (
            "The item site has no statistical forecast to override."
        )

        response = admin.post("/api/demand-signals", json=signal_body)
        assert response.status_code == 422, response.text
        assert response.json()["detail"] == (
            "The item site has no statistical forecast to signal."
        )

        assert time.monotonic() - started < 3.0
    finally:
        _drain(pool)
