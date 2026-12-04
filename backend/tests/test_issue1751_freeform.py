"""Issue #1751 proof: the shared decision-body rules.

``app/api/decision_rules.py`` defines ``check_decision_body(body,
max_snooze_days)`` once, raising ``ValueError`` for the first rule
the body breaks: the NUL-byte guard on item_code, site_code and
reason, the action rules — only for the bodies whose model has an
``action`` field, which the planner's does not —, the dismissed
decision's non-blank reason, and the snooze_until rules.  Each
router's ``_check_business_rules`` model validator stays in place
with that shared function as its body.

Signed in as the admin (the ``admin_headers`` fixture), each
queue's ``POST .../decisions`` — ``/api/drift/decisions``,
``/api/excess/decisions`` and ``/api/stockout/decisions`` — carries
the shared function itself, and each broken rule answers 422 with
its message after "Value error, ": a NUL byte in the item code; a
dismissed decision with no reason and with a blank one; a snoozed
decision without ``snooze_until``; an accepted decision with one; a
snooze until today; and a snooze one day past the queue's limit
(90, 90 and 30 days).  Excess and stockout also refuse an accepted
decision without an action and a dismissed one with one.  The
limit's last day passes the rules: a snooze until it does not answer
422 — the proof's item-site does not exist, so the answer is 404
and nothing is stored.

The rule's ``today`` is frozen for the proof — a date far before
the real one — and the boundary is proved to follow the frozen
date, not the wall clock: a snooze until the real tomorrow, inside
the real limit, is refused as past the frozen one.

The identity requirement is proved in a second pass after a full
reload as the NON-ADMIN (role "user"): the page is booted the
production way (the token it would take from the URL hash as
``#access_token=...`` — the development token, role "user" — sent as
its Bearer token), ``GET /api/auth/config`` answers publicly and
``GET /api/auth/me`` resolves the viewer, and the page still renders
— the decision lists answer 200 — while the admin-only control is
absent: the three decision POSTs are refused, and no token is still
a 401.
"""

from datetime import date, timedelta

from fastapi.testclient import TestClient

import app.api.decision_rules as decision_rules
import app.api.excess_decisions as excess_decisions_module
import app.api.planner_decisions as planner_decisions_module
import app.api.stockout_decisions as stockout_decisions_module
from app.main import app

# Each queue: the router module, the decisions route (the POST, and
# the same path's GET list with both codes), the action of the
# queue's accepted decisions — None where the body has no action
# field —, the queue's snooze limit and the 404 detail of the
# missing item-site.
QUEUES = [
    {
        "module": planner_decisions_module,
        "path": "/api/drift/decisions",
        "action": None,
        "limit": 90,
        "not_found": "no current drift row for item site",
    },
    {
        "module": excess_decisions_module,
        "path": "/api/excess/decisions",
        "action": "reduce",
        "limit": 90,
        "not_found": "no current excess row for item site",
    },
    {
        "module": stockout_decisions_module,
        "path": "/api/stockout/decisions",
        "action": "expedite",
        "limit": 30,
        "not_found": "no current stockout row for item site",
    },
]

# The item-site the proof posts about: it exists in no queue, so a
# body that passes the rules finds no row to store on.
ITEM_CODE = "I-1751"
SITE_CODE = "S-1751"
ADMIN_DETAIL = "Role 'admin' is required to perform this action."

# The date the shared rule sees while the proof runs, frozen so the
# boundary cannot drift across a midnight between the test
# computing it and the request reading it; it lies far before the
# real date, which the proof uses to show the boundary follows it.
FROZEN_TODAY = date(2026, 1, 1)


class _FrozenDate:
    """The ``date`` the shared rule sees while the proof runs."""

    @classmethod
    def today(cls) -> date:
        return FROZEN_TODAY


def _base_body(queue: dict, decision: str) -> dict:
    """A valid body for the queue's decision kind: accepted carries
    the queue's action where the body has one, dismissed a non-blank
    reason, snoozed nothing yet."""
    body = {"item_code": ITEM_CODE, "site_code": SITE_CODE, "decision": decision}
    if decision == "dismissed":
        body["reason"] = "not a real signal"
    elif decision == "accepted" and queue["action"] is not None:
        body["action"] = queue["action"]
    return body


def _assert_value_error(response, expected: str, where: str) -> None:
    """The 422 envelope holds the single message after 'Value error, '."""
    assert response.status_code == 422, (where, response.text)
    detail = response.json()["detail"]
    assert isinstance(detail, list) and len(detail) == 1, (where, response.text)
    assert detail[0]["msg"] == f"Value error, {expected}", (where, detail)


def test_issue1751_freeform(client, admin_headers, user_token, monkeypatch) -> None:
    monkeypatch.setattr(decision_rules, "date", _FrozenDate)
    today = FROZEN_TODAY
    tomorrow = today + timedelta(days=1)

    for queue in QUEUES:
        module, path, limit = queue["module"], queue["path"], queue["limit"]

        # The shared name: the router's check_decision_body is the
        # shared function itself.
        assert module.check_decision_body is decision_rules.check_decision_body

        def post(body: dict):
            return client.post(path, json=body, headers=admin_headers)

        # A NUL byte in the item code.
        nul = _base_body(queue, "accepted")
        nul["item_code"] = "I-1\x00751"
        _assert_value_error(post(nul), "must not contain NUL bytes", path)

        # A dismissed decision with no reason, and one with a blank
        # reason.
        _assert_value_error(
            post(
                {
                    "item_code": ITEM_CODE,
                    "site_code": SITE_CODE,
                    "decision": "dismissed",
                }
            ),
            "a dismissed decision requires a non-blank reason",
            path,
        )
        blank = _base_body(queue, "dismissed")
        blank["reason"] = "   "
        _assert_value_error(
            post(blank), "a dismissed decision requires a non-blank reason", path
        )

        # A snoozed decision without snooze_until.
        _assert_value_error(
            post(
                {"item_code": ITEM_CODE, "site_code": SITE_CODE, "decision": "snoozed"}
            ),
            "a snoozed decision requires snooze_until",
            path,
        )

        # An accepted decision with snooze_until.
        accepted = _base_body(queue, "accepted")
        accepted["snooze_until"] = tomorrow.isoformat()
        _assert_value_error(
            post(accepted), "snooze_until is only valid for a snoozed decision", path
        )

        # A snooze until today.
        until_today = _base_body(queue, "snoozed")
        until_today["snooze_until"] = today.isoformat()
        _assert_value_error(post(until_today), "snooze_until must be after today", path)

        # A snooze one day past the queue's limit.
        past_limit = _base_body(queue, "snoozed")
        past_limit["snooze_until"] = (today + timedelta(days=limit + 1)).isoformat()
        _assert_value_error(
            post(past_limit),
            f"snooze_until must be at most {limit} days after today",
            path,
        )

        # The boundary follows the frozen date, not the wall clock:
        # a snooze until the real tomorrow — inside the real limit —
        # lies past the frozen one and is refused.
        real_tomorrow = _base_body(queue, "snoozed")
        real_tomorrow["snooze_until"] = (date.today() + timedelta(days=1)).isoformat()
        _assert_value_error(
            post(real_tomorrow),
            f"snooze_until must be at most {limit} days after today",
            path,
        )

        # Excess and stockout also: an accepted decision without an
        # action, and a dismissed decision with one.
        if queue["action"] is not None:
            no_action = _base_body(queue, "accepted")
            no_action.pop("action")
            _assert_value_error(
                post(no_action), "an accepted decision requires an action", path
            )
            with_action = _base_body(queue, "dismissed")
            with_action["action"] = queue["action"]
            _assert_value_error(
                post(with_action), "action is only valid for an accepted decision", path
            )

        # The limit's last day passes the rules: the answer is not
        # 422 — the item-site does not exist, so it is 404 and
        # nothing is stored.
        last_day = _base_body(queue, "snoozed")
        last_day["snooze_until"] = (today + timedelta(days=limit)).isoformat()
        response = post(last_day)
        assert response.status_code == 404, response.text
        assert response.json()["detail"] == queue["not_found"], response.text
        listing = client.get(
            path,
            params={"item_code": ITEM_CODE, "site_code": SITE_CODE},
            headers=admin_headers,
        )
        assert listing.status_code == 200, listing.text
        assert listing.json() == [], listing.text

    # --- Identity: a second pass after a full reload, as the
    #     NON-ADMIN (role "user").  The page is booted the
    #     production way: the token it would take from the URL
    #     hash as #access_token=... is the development token
    #     (role "user") sent as its Bearer token;
    #     GET /api/auth/config answers publicly and
    #     GET /api/auth/me resolves the viewer.
    viewer = TestClient(app, headers={"Authorization": f"Bearer {user_token}"})
    anon = TestClient(app)
    config = anon.get("/api/auth/config")
    assert config.status_code == 200
    assert config.json()["authEnabled"] is True
    me = viewer.get("/api/auth/me")
    assert me.status_code == 200, me.text
    me_body = me.json()
    assert me_body["authenticated"] is True
    assert me_body["user"]["roles"] == ["user"]
    assert "admin" not in me_body["user"]["roles"]

    # The page still renders for the viewer — the decision lists
    # answer — while the admin-only control is absent: the decision
    # POSTs are refused, and no token is still a 401.
    for queue in QUEUES:
        path = queue["path"]
        listing = viewer.get(
            path, params={"item_code": ITEM_CODE, "site_code": SITE_CODE}
        )
        assert listing.status_code == 200, listing.text
        assert listing.json() == [], listing.text
        valid = _base_body(queue, "snoozed")
        valid["snooze_until"] = tomorrow.isoformat()
        refused = viewer.post(path, json=valid)
        assert refused.status_code == 403, refused.text
        assert refused.json()["detail"] == ADMIN_DETAIL, refused.text
        assert anon.post(path, json=valid).status_code == 401
