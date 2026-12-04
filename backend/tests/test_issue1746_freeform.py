"""Issue #1746 proof: one shared filter pair for the three decision queues.

``app/api/decision_filters.py`` defines, exactly once, the
``item_code`` / ``site_code`` query filters the three decision routers
— planner_decisions, excess_decisions and stockout_decisions — each
carried privately as a ``_FilterPair`` model plus a
``decision_filters`` dependency: both codes, each optional and at most
64 characters, given together or not at all; one without the other
answers 422 in FastAPI's HTTPValidationError envelope.

Proved:

* for each of the three routers, ``decision_filters`` is
  ``app.api.decision_filters.decision_filters`` and the router no
  longer defines ``_FilterPair``;
* through each queue's GET .../decisions (/api/drift/decisions,
  /api/excess/decisions and /api/stockout/decisions), signed in with
  the development token: only ``item_code``, or only ``site_code``,
  answers 422 with the message "Value error, item_code and site_code
  must be given together"; a 65-character code answers 422; no
  filters answers 200;
* the identity requirement is met at the API boundary (this issue
  adds no frontend page): after the admin pass, the test reloads as a
  non-admin viewer (role "user", the development token's ":user"
  form) and asserts the admin-only control (POST) is denied with 403
  while the queue's data (GET, no filters) still renders with 200,
  and a request without a token still gets 401.
"""

from pathlib import Path

from fastapi.testclient import TestClient

import app.api.decision_filters as shared_filters
from app.api import excess_decisions, planner_decisions, stockout_decisions
from app.main import app

ROUTERS = (planner_decisions, excess_decisions, stockout_decisions)

ITEM_CODE = "I-1746"
SITE_CODE = "S-1746"
LONG_CODE = "x" * 65
VIEWER_TOKEN = "dev-secret-token:user"
PAIR_MESSAGE = "Value error, item_code and site_code must be given together"

# Each queue's GET .../decisions route with a body-valid POST body for
# it: the viewer's POST must pass body validation to reach the
# admin-only control and be denied there with 403.
QUEUES = (
    (
        "/api/drift/decisions",
        {"item_code": ITEM_CODE, "site_code": SITE_CODE, "decision": "accepted"},
    ),
    (
        "/api/excess/decisions",
        {
            "item_code": ITEM_CODE,
            "site_code": SITE_CODE,
            "decision": "accepted",
            "action": "stop_replenishing",
        },
    ),
    (
        "/api/stockout/decisions",
        {
            "item_code": ITEM_CODE,
            "site_code": SITE_CODE,
            "decision": "accepted",
            "action": "expedite",
        },
    ),
)


def _single_error(response) -> dict:
    """The 422 body: exactly one HTTPValidationError error."""
    assert response.status_code == 422, response.text
    detail = response.json()["detail"]
    assert isinstance(detail, list) and len(detail) == 1, response.text
    return detail[0]


def test_issue1746_freeform(client) -> None:
    # --------------------------------------------------------------
    # AC-1 + AC-2: the shared name.
    # --------------------------------------------------------------
    for module in ROUTERS:
        assert module.decision_filters is shared_filters.decision_filters
        assert not hasattr(module, "_FilterPair")
        source = Path(module.__file__).read_text(encoding="utf-8")
        assert (
            "from app.api.decision_filters import decision_filters" in source
        ), module.__name__

    # --------------------------------------------------------------
    # AC-3: the rule, through each queue's GET .../decisions, signed
    # in with the development token (the client fixture's Bearer).
    # --------------------------------------------------------------
    for url, _post_body in QUEUES:
        for single_filter in (
            {"item_code": ITEM_CODE},
            {"site_code": SITE_CODE},
        ):
            error = _single_error(client.get(url, params=single_filter))
            assert error["msg"] == PAIR_MESSAGE

        # A 65-character code overruns max_length=64: 422.
        error = _single_error(
            client.get(
                url,
                params={"item_code": LONG_CODE, "site_code": SITE_CODE},
            )
        )
        assert error["msg"] == "String should have at most 64 characters"

        # No filters: the current decision of every item-site that has
        # one (none stored, so an empty array) with 200.
        response = client.get(url)
        assert response.status_code == 200, response.text
        assert response.json() == []

    # --------------------------------------------------------------
    # Identity, viewer pass: the admin-only control is denied for a
    # role "user" while the queues' data still renders.
    # --------------------------------------------------------------
    viewer = TestClient(app, headers={"Authorization": f"Bearer {VIEWER_TOKEN}"})
    me = viewer.get("/api/auth/me")
    assert me.status_code == 200, me.text
    assert me.json()["user"]["roles"] == ["user"]
    for url, post_body in QUEUES:
        assert viewer.get(url).status_code == 200
        denied = viewer.post(url, json=post_body)
        assert denied.status_code == 403, denied.text
        assert denied.json()["detail"] == (
            "Role 'admin' is required to perform this action."
        )
    anon = TestClient(app)
    for url, _post_body in QUEUES:
        assert anon.get(url).status_code == 401
