"""Issue #2158 proof: one condition at two severities.

The two kinds of a severity pair name one condition at two
severities — the DDMRP buffers' ``buffer_stocked_out``/
``buffer_critical`` and the stockout risk's ``stockout_likely``/
``stockout_at_risk``, the same ref under either kind — and the reads
and the DELETE of ``app.api.exceptions`` work on the pair: a row of
a pair's lower kind carries the acknowledgement stored under the
pair's higher kind's key when its own key carries none (an
improvement keeps its acknowledgement and its snooze), a row of a
higher kind never carries the lower kind's (a worsening row lists
again unacknowledged), the first-seen date the list shows is the
earlier of the dates stored under the key and under the pair's
other kind's key (the one that is stored when there is one), the
acknowledgement event's proposal uses that same first-seen date,
and the DELETE of a lower kind's key removes the acknowledgement
stored under the higher kind's key too.

The route module's ``_collect`` is replaced (it answers the as-of
date and the rows the step sets), ``_utcnow`` answers
2026-12-15 12:00 UTC and ``_current_stockout_decisions`` answers
one accepted decision to expedite ``AK-A`` at ``AK-MAIN``, made on
2026-12-15; the acknowledgements, their events and the first-seen
dates are the real tables, the four items ``AK-A`` to ``AK-D`` are
all at ``AK-MAIN``, every change of the rows is followed by
``capture_exception_first_seen()`` as the daily job runs, the
acknowledgements go through the API as an admin and the list is
read as a user who is not one.

Day 1, 2026-12-15: ``AK-A`` is likely to run out, ``AK-B`` is
stocked out, ``AK-C`` is at risk and ``AK-D`` is critical, all four
new; an admin acknowledges each, ``AK-A`` and ``AK-C`` with a
snooze to 2026-12-22, and those two leave the list.  Day 2:
``AK-A`` at risk and ``AK-B`` critical have improved, ``AK-C``
likely and ``AK-D`` stocked out have worsened; ``AK-A`` is not in
the list, ``AK-B`` is and is still acknowledged by the admin,
``AK-C`` and ``AK-D`` are unacknowledged with no snooze, and the
counts are 2 high, 1 medium, 1 acknowledged and 0 new; with the
snoozed rows included ``AK-A`` has its snooze and all four were
first seen on 2026-12-15, and with the proposals included ``AK-A``
has one, the decision made on the day it was first seen.  Its own
comes first: an admin acknowledges ``AK-A`` at risk without a
snooze, it is in the list, and the counts route answers two
acknowledgements of the kind ``stockout_at_risk``, one of them with
a proposal.  Clearing: the DELETE of ``AK-A``'s key answers 204 and
``AK-A`` is in the list, unacknowledged, its older snooze gone too,
the DELETE of ``AK-B``'s key answers 204 though its own key holds
none and the row is unacknowledged, a second DELETE of either
answers 404, and so does one of ``AK-C``'s, which carries nothing,
and the only acknowledgements left are the two of day 1 for
``AK-C`` and ``AK-D``.  Another site: on 2026-12-15 ``AK-E`` is
likely to run out at ``AK-OTHER`` and is acknowledged, and on
2026-12-16 at risk at ``AK-MAIN`` that row is unacknowledged, new,
and first seen that day.
"""

from datetime import UTC, date, datetime

from app.api import exceptions as exceptions_api
from app.api.exceptions import capture_exception_first_seen
from app.db.connection import get_cursor
from app.inbox.rows import TITLES, ExceptionRow

DAY_1 = date(2026, 12, 15)
DAY_2 = date(2026, 12, 16)
SNOOZE = date(2026, 12, 22)
MAIN = "AK-MAIN"
OTHER = "AK-OTHER"

URL = "/api/exceptions"
ACK_URL = "/api/exceptions/ack"
COUNTS_URL = "/api/exceptions/proposals"

SEVERITIES = {
    "stockout_likely": "high",
    "stockout_at_risk": "medium",
    "buffer_stocked_out": "high",
    "buffer_critical": "medium",
}

KEYS = {
    "a_likely": f"stockout_likely:AK-A/{MAIN}",
    "a_risk": f"stockout_at_risk:AK-A/{MAIN}",
    "b_out": f"buffer_stocked_out:AK-B/{MAIN}",
    "b_crit": f"buffer_critical:AK-B/{MAIN}",
    "c_risk": f"stockout_at_risk:AK-C/{MAIN}",
    "c_likely": f"stockout_likely:AK-C/{MAIN}",
    "d_crit": f"buffer_critical:AK-D/{MAIN}",
    "d_out": f"buffer_stocked_out:AK-D/{MAIN}",
    "e_likely_other": f"stockout_likely:AK-E/{OTHER}",
    "e_risk_main": f"stockout_at_risk:AK-E/{MAIN}",
}

DECISION = {
    "id": "decision-ak-a",
    "item_code": "AK-A",
    "site_code": MAIN,
    "decision": "accepted",
    "action": "expedite",
    "decided_at": datetime(2026, 12, 15, 9, 0, tzinfo=UTC),
    "decided_by_name": "admin",
}


def _row(key, kind, item, site, detected_on):
    """One stand-in exception row for the step's list."""
    return ExceptionRow(
        kind=kind,
        severity=SEVERITIES[kind],
        key=key,
        item_code=item,
        site_code=site,
        title=TITLES[kind],
        detail="stand-in",
        view="#/exceptions",
        detected_on=detected_on,
    )


class _Rows:
    """The stand-in ``_collect``: the as-of date and the rows the
    step sets, no failed source."""

    def __init__(self):
        self.as_of: date | None = None
        self.rows: list[ExceptionRow] = []

    def __call__(self):
        return self.as_of, list(self.rows), []


def _stored_acks():
    """The stored acknowledgements as (key, snooze_until), in key
    order."""
    with get_cursor() as cur:
        cur.execute('SELECT "key", snooze_until FROM exception_acks ORDER BY "key"')
        return [(row["key"], row["snooze_until"]) for row in cur.fetchall()]


def test_issue2158_freeform(client, admin_headers, monkeypatch):
    rows = _Rows()
    monkeypatch.setattr(exceptions_api, "_collect", rows)
    monkeypatch.setattr(
        exceptions_api,
        "_utcnow",
        lambda: datetime(2026, 12, 15, 12, 0, tzinfo=UTC),
    )
    monkeypatch.setattr(
        exceptions_api, "_current_stockout_decisions", lambda: [DECISION]
    )

    def _set(as_of, step_rows):
        """The step's list, then the first-seen capture as the daily
        job runs."""
        rows.as_of = as_of
        rows.rows = list(step_rows)
        capture_exception_first_seen()

    def _list(**params):
        response = client.get(URL, params=params or None)
        assert response.status_code == 200, response.text
        return response.json()

    def _row_of(body, key):
        return {row["key"]: row for row in body["rows"]}[key]

    def _ack(key, snooze=None):
        body = {"key": key}
        if snooze is not None:
            body["snooze_until"] = snooze.isoformat()
        response = client.put(ACK_URL, json=body, headers=admin_headers)
        assert response.status_code == 200, response.text
        return response.json()

    def _clear(key):
        return client.delete(ACK_URL, params={"key": key}, headers=admin_headers)

    # -- Day 1, 2026-12-15: all four new, then acknowledged. ------------
    _set(
        DAY_1,
        [
            _row(KEYS["b_out"], "buffer_stocked_out", "AK-B", MAIN, DAY_1),
            _row(KEYS["a_likely"], "stockout_likely", "AK-A", MAIN, DAY_1),
            _row(KEYS["d_crit"], "buffer_critical", "AK-D", MAIN, DAY_1),
            _row(KEYS["c_risk"], "stockout_at_risk", "AK-C", MAIN, DAY_1),
        ],
    )
    body = _list()
    assert body["as_of"] == DAY_1.isoformat()
    assert [row["key"] for row in body["rows"]] == [
        KEYS["b_out"],
        KEYS["a_likely"],
        KEYS["d_crit"],
        KEYS["c_risk"],
    ]
    assert all(row["new"] for row in body["rows"])
    assert body["counts"] == {"high": 2, "medium": 2, "acknowledged": 0, "new": 4}

    assert _ack(KEYS["a_likely"], SNOOZE)["snooze_until"] == SNOOZE.isoformat()
    assert _ack(KEYS["b_out"])["snooze_until"] is None
    assert _ack(KEYS["c_risk"], SNOOZE)["snooze_until"] == SNOOZE.isoformat()
    assert _ack(KEYS["d_crit"])["snooze_until"] is None
    body = _list()
    assert [row["key"] for row in body["rows"]] == [KEYS["b_out"], KEYS["d_crit"]]
    assert all(row["acknowledged"] for row in body["rows"])
    assert body["counts"] == {"high": 1, "medium": 1, "acknowledged": 2, "new": 2}

    # -- Day 2: AK-A and AK-B improved, AK-C and AK-D worsened. ---------
    _set(
        DAY_2,
        [
            _row(KEYS["d_out"], "buffer_stocked_out", "AK-D", MAIN, DAY_2),
            _row(KEYS["c_likely"], "stockout_likely", "AK-C", MAIN, DAY_2),
            _row(KEYS["b_crit"], "buffer_critical", "AK-B", MAIN, DAY_2),
            _row(KEYS["a_risk"], "stockout_at_risk", "AK-A", MAIN, DAY_2),
        ],
    )
    body = _list()
    assert [row["key"] for row in body["rows"]] == [
        KEYS["d_out"],
        KEYS["c_likely"],
        KEYS["b_crit"],
    ]
    improved = _row_of(body, KEYS["b_crit"])
    assert improved["acknowledged"] is True
    assert improved["acknowledged_by_name"] == "admin"
    for key in (KEYS["c_likely"], KEYS["d_out"]):
        worse = _row_of(body, key)
        assert worse["acknowledged"] is False
        assert worse["acknowledged_by_name"] is None
        assert worse["snooze_until"] is None
    assert body["counts"] == {"high": 2, "medium": 1, "acknowledged": 1, "new": 0}

    body = _list(include_snoozed=True)
    assert [row["key"] for row in body["rows"]] == [
        KEYS["d_out"],
        KEYS["c_likely"],
        KEYS["b_crit"],
        KEYS["a_risk"],
    ]
    snoozed = _row_of(body, KEYS["a_risk"])
    assert snoozed["acknowledged"] is True
    assert snoozed["snooze_until"] == SNOOZE.isoformat()
    assert all(row["first_seen_on"] == DAY_1.isoformat() for row in body["rows"])

    body = _list(include_snoozed=True, include_proposal=True)
    proposal = _row_of(body, KEYS["a_risk"])["proposal"]
    assert proposal is not None
    assert proposal["record_id"] == DECISION["id"]
    assert proposal["decision"] == "accepted"
    assert proposal["action"] == "expedite"
    for key in (KEYS["b_crit"], KEYS["c_likely"], KEYS["d_out"]):
        assert _row_of(body, key)["proposal"] is None

    # -- Its own comes first. --------------------------------------------
    assert _ack(KEYS["a_risk"])["snooze_until"] is None
    body = _list()
    assert KEYS["a_risk"] in {row["key"] for row in body["rows"]}
    response = client.get(COUNTS_URL)
    assert response.status_code == 200, response.text
    assert response.json()["by_kind"]["stockout_at_risk"] == {
        "acknowledged": 2,
        "proposed": 1,
    }

    # -- Clearing. ---------------------------------------------------------
    assert _clear(KEYS["a_risk"]).status_code == 204
    body = _list()
    cleared = _row_of(body, KEYS["a_risk"])
    assert cleared["acknowledged"] is False
    assert cleared["snooze_until"] is None

    assert _clear(KEYS["b_crit"]).status_code == 204
    body = _list()
    assert _row_of(body, KEYS["b_crit"])["acknowledged"] is False

    assert _clear(KEYS["a_risk"]).status_code == 404
    assert _clear(KEYS["b_crit"]).status_code == 404
    assert _clear(KEYS["c_likely"]).status_code == 404
    assert _stored_acks() == [
        (KEYS["d_crit"], None),
        (KEYS["c_risk"], SNOOZE),
    ]

    # -- Another site. -------------------------------------------------------
    _set(
        DAY_1,
        [_row(KEYS["e_likely_other"], "stockout_likely", "AK-E", OTHER, DAY_1)],
    )
    assert _ack(KEYS["e_likely_other"])["snooze_until"] is None
    _set(
        DAY_2,
        [_row(KEYS["e_risk_main"], "stockout_at_risk", "AK-E", MAIN, DAY_2)],
    )
    body = _list()
    moved = _row_of(body, KEYS["e_risk_main"])
    assert moved["acknowledged"] is False
    assert moved["acknowledged_by_name"] is None
    assert moved["snooze_until"] is None
    assert moved["new"] is True
    assert moved["first_seen_on"] == DAY_2.isoformat()
