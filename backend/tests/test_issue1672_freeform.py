"""Issue #1672 proof: the exceptions list's one connection.

AC-1 — the pool-timeout handler of the app is a coroutine function
(``inspect.iscoroutinefunction(app.main._pool_timeout_response)``),
and while the pool's one connection is held, the list request
answers 503 in under 1.5 s (the pool's deadline is 0.3 s) with the
busy body and Retry-After: 5.

AC-2 — the list opens its one connection first: with a fresh
single-connection pool, one ``GET /api/exceptions`` and one
``GET /api/exceptions?include_proposal=true`` each answer 200 with
an empty ``sources_failed`` and call the pool's checkout exactly
once — the block's connection is opened by the list's empty
``get_cursor()`` before the first source runs, and every read of
the request shares it.  While the pool's one connection is held,
that first ``get_cursor()`` — outside every source's try — raises
PoolTimeoutError once, after one DB_POOL_TIMEOUT, and the request
answers the 503 above.

AC-3 — the open clashes read rides the caller's connection:
``ErpCodeClashPostgresRepository.list_open`` runs through
``get_cursor()``, so inside the list's ``one_connection()`` block
it shares the block's one connection — the one-checkout count above
covers it — and the issue 995 proof's moving pin still counts one
SQL statement per ``list_open`` call.

AC-5 — the list's sources share the list's one connection, each
source wrapped in its own savepoint: with one source broken by a
real SQL error — a statement the database refuses — the sources
after it still answer: the response is 200, ``sources_failed``
lists only the broken source, and the clashes row the test seeded
(the clashes source stands after the broken one) is in the rows.
"""

import inspect
import time
from contextlib import suppress

import app.api.exceptions as exceptions
import app.db.connection as connection
import app.main as main_module
from app.db.connection import get_connection, get_cursor

URL = "/api/exceptions"
BUSY_BODY = {"detail": "The database is busy; try again shortly."}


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


def _seed_clash() -> None:
    """One open clash row straight into the table."""
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute(
                "INSERT INTO erp_code_clashes "
                "(item_code, site_code, held_by, refused_source, "
                "first_seen_at, last_seen_at) "
                "VALUES (%s, %s, %s, %s, %s, %s)",
                (
                    "ITEM-1672",
                    "S1",
                    "acumatica",
                    "odoo",
                    "2026-12-01T09:00:00+00:00",
                    "2026-12-01T10:00:00+00:00",
                ),
            )
        conn.commit()
    finally:
        conn.close()


def test_issue1672_freeform(client, monkeypatch) -> None:
    # AC-1: the pool-timeout handler is a coroutine function.
    assert inspect.iscoroutinefunction(main_module._pool_timeout_response)

    # A fresh pool of one connection and a 0.3 s deadline, with the
    # app's request paths pointed at it and its checkouts counted.
    pool = connection._Pool()
    monkeypatch.setattr(connection, "_pool", pool)
    monkeypatch.setenv("DB_POOL_SIZE", "1")
    monkeypatch.setenv("DB_POOL_TIMEOUT", "0.3")
    checkouts = {"count": 0}
    real_checkout = pool.checkout

    def counting_checkout():
        checkouts["count"] += 1
        return real_checkout()

    monkeypatch.setattr(pool, "checkout", counting_checkout)

    try:
        # AC-2: with the connection free, each variant of the list
        # answers 200 with an empty sources_failed and calls the
        # pool's checkout exactly once — every read of the request
        # shares the list's one connection.
        for url in (URL, URL + "?include_proposal=true"):
            checkouts["count"] = 0
            response = client.get(url)
            assert response.status_code == 200, response.text
            body = response.json()
            assert body["sources_failed"] == []
            assert body["rows"] == []
            assert checkouts["count"] == 1, url

        # AC-2 and AC-1: while the pool's one connection is held,
        # the list's first get_cursor — the one that opens the
        # block's connection, outside every source's try — waits out
        # the one deadline and raises PoolTimeoutError: the 503 with
        # the busy body and the retry hint, in under 1.5 s.
        kept = pool.checkout()
        checkouts["count"] = 0
        started = time.monotonic()
        response = client.get(URL)
        waited = time.monotonic() - started
        assert response.status_code == 503, response.text
        assert response.json() == BUSY_BODY
        assert response.headers["Retry-After"] == "5"
        assert waited < 1.5, waited
        kept.close()

        # The pool is usable again: the same request answers 200 on
        # its one checkout.
        checkouts["count"] = 0
        response = client.get(URL)
        assert response.status_code == 200, response.text
        assert checkouts["count"] == 1

        # AC-5: one source's statement refused by the database rolls
        # back to the source's own savepoint on the list's one
        # connection, and the sources after it still answer.  A
        # clash row is seeded — the clashes source stands after the
        # broken one — and the sop source's first read is replaced
        # by a statement the database refuses (an undefined table).
        _seed_clash()

        def _broken_sop_list_newest(month=None, limit=50):
            with get_cursor() as cur:
                cur.execute("SELECT * FROM sop_signoffs_missing_for_issue1672")
            return []

        monkeypatch.setattr(
            exceptions._sop_signoffs_repo,
            "list_newest",
            _broken_sop_list_newest,
        )
        response = client.get(URL)
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["sources_failed"] == ["sop"]
        assert "erp_code_clash:odoo:ITEM-1672/S1" in [
            row["key"] for row in body["rows"]
        ]
    finally:
        _drain(pool)
