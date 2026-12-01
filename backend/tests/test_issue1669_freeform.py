"""Issue #1669 proof: the failed release groups are named apart.

The standing-grant item of ``GET /api/exceptions`` for a latest run
that released with a non-empty ``left_out`` counts the entries of
the ``left_out`` whose ``reason`` is ``release_error`` as failed to
release and the rest as held back over the grant's limits: the
detail is "The standing grant for <the order plan, for transfers>
sent <documents> document(s) at <time>", " and held <h> back over
its limits" added while <h>, the number of the other entries, is
more than zero, "; <f> failed to release" added while <f>, the
number of the ``release_error`` entries, is more than zero, and the
period; the severity is "high" while at least one entry failed to
release, "medium" while none did — a run without a
``release_error`` entry keeps today's detail and severity.

Everything is read through the app's test client the way
``test_issue1208_freeform`` reads the triage list, with ``_utcnow``
in ``app.api.exceptions`` replaced by a stand-in answering a fixed
aware UTC time.  The grants are created and revoked through the
#1173 routes the way that proof calls them, and the run rows are
inserted into ``standing_grant_runs`` directly, each case's
``documents`` and ``left_out`` as the case needs.  Every time is
relative to the grant's ``created_at``, never a fixed date: a run's
``started_at`` is the grant's ``created_at`` plus whole hours, on a
whole minute, and the clock stands two hours after the newest run,
so no idle row raises.  Every field of the item is read strictly.
"""

import json
from datetime import datetime, timedelta

from fastapi.testclient import TestClient

import app.api.exceptions as exceptions
from app.db.connection import get_cursor
from app.main import app

URL = "/api/exceptions"
GRANTS_URL = "/api/standing-grants"
ADMIN_TOKEN = "dev-secret-token:admin"
TITLE = "Standing grant run needs attention"


class _Clock:
    """The stand-in for ``_utcnow``: answers the one fixed aware
    UTC instant the case sets."""

    def __init__(self) -> None:
        self.now: datetime | None = None

    def __call__(self) -> datetime:
        assert self.now is not None, "the clock was not set for this case"
        return self.now


def _on_the_minute(value: datetime) -> datetime:
    """The instant on a whole minute: a run's ``started_at`` is the
    grant's ``created_at`` plus whole hours, on a whole minute."""
    return value.replace(second=0, microsecond=0)


def _fmt(value: datetime) -> str:
    """The detail's time: UTC as ``YYYY-MM-DD HH:MM UTC``."""
    return f"{value:%Y-%m-%d %H:%M} UTC"


def _create_grant(admin: TestClient, process: str) -> dict:
    """Create one grant through the #1173 route, its
    ``created_at`` parsed from the route's answer as an aware UTC
    datetime."""
    response = admin.post(
        GRANTS_URL,
        json={
            "process": process,
            "max_document_value": 1000,
            "max_daily_value": 10000,
            "max_data_age_hours": 26,
        },
    )
    assert response.status_code == 201, response.text
    row = response.json()
    assert row["in_force"] is True
    assert row["created_at"] is not None
    row["created_at"] = datetime.fromisoformat(row["created_at"])
    assert row["created_at"].tzinfo is not None
    return row


def _revoke(admin: TestClient, grant_id: int) -> None:
    response = admin.post(f"{GRANTS_URL}/{grant_id}/revoke")
    assert response.status_code == 200, response.text
    assert response.json()["in_force"] is False


def _insert_run(
    process: str,
    grant_id: int,
    started_at: datetime,
    outcome: str,
    documents: int,
    value: str,
    left_out: list[dict],
) -> int:
    """Insert one ``standing_grant_runs`` row directly and return
    its id."""
    with get_cursor() as cur:
        cur.execute(
            "INSERT INTO standing_grant_runs "
            "(process, grant_id, started_at, outcome, reason, "
            "documents, value, left_out) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s) RETURNING id",
            (
                process,
                grant_id,
                started_at,
                outcome,
                None,
                documents,
                value,
                json.dumps(left_out),
            ),
        )
        return cur.fetchone()["id"]


def test_issue1669_freeform(client, monkeypatch):
    clock = _Clock()
    monkeypatch.setattr(exceptions, "_utcnow", clock)
    admin = TestClient(app, headers={"Authorization": f"Bearer {ADMIN_TOKEN}"})

    def _get() -> dict:
        response = client.get(URL)
        assert response.status_code == 200, response.text
        return response.json()

    def _item(body: dict, run_id: int) -> dict:
        """The one standing_grant_run row the list may hold for
        this case: the item keyed by the run, every other row of
        the kind and the source's failure asserted out."""
        assert "standing_grants" not in body["sources_failed"]
        rows = [row for row in body["rows"] if row["kind"] == "standing_grant_run"]
        assert [row["key"] for row in rows] == [f"standing_grant_run:{run_id}"]
        return rows[0]

    # -- The order plan, released, both left-out groups failed:
    #    one high row, the detail names the failures. -------------
    grant_a = _create_grant(admin, "order_plan_release")
    base_a = _on_the_minute(grant_a["created_at"])
    t_plan_failed = base_a + timedelta(hours=1)
    run_a = _insert_run(
        "order_plan_release",
        grant_a["id"],
        t_plan_failed,
        "released",
        documents=1,
        value="40.00",
        left_out=[
            {
                "site_code": "154",
                "supplier_code": "S-1669-1",
                "value": "55.00",
                "reason": "release_error",
            },
            {
                "site_code": "154",
                "supplier_code": "S-1669-2",
                "value": "70.00",
                "reason": "release_error",
            },
        ],
    )
    clock.now = t_plan_failed + timedelta(hours=2)
    row = _item(_get(), run_a)
    assert row["kind"] == "standing_grant_run"
    assert row["severity"] == "high"
    assert row["item_code"] is None
    assert row["site_code"] is None
    assert row["title"] == TITLE
    assert row["view"] == "#/releases"
    assert row["detected_on"] == t_plan_failed.date().isoformat()
    assert row["detail"] == (
        f"The standing grant for the order plan sent 1 document(s) "
        f"at {_fmt(t_plan_failed)}; 2 failed to release."
    )

    # -- Transfers, released, one group over the daily limit and
    #    one failed: one high row, both parts named. --------------
    _revoke(admin, grant_a["id"])
    grant_b = _create_grant(admin, "transfer_release")
    base_b = _on_the_minute(grant_b["created_at"])
    t_transfers = base_b + timedelta(hours=1)
    run_b = _insert_run(
        "transfer_release",
        grant_b["id"],
        t_transfers,
        "released",
        documents=3,
        value="120.00",
        left_out=[
            {
                "from_site": "154",
                "to_site": "159",
                "value": "45.00",
                "reason": "daily_limit",
            },
            {
                "from_site": "154",
                "to_site": "160",
                "value": "60.00",
                "reason": "release_error",
            },
        ],
    )
    clock.now = t_transfers + timedelta(hours=2)
    row = _item(_get(), run_b)
    assert row["kind"] == "standing_grant_run"
    assert row["severity"] == "high"
    assert row["item_code"] is None
    assert row["site_code"] is None
    assert row["title"] == TITLE
    assert row["view"] == "#/releases"
    assert row["detected_on"] == t_transfers.date().isoformat()
    assert row["detail"] == (
        f"The standing grant for transfers sent 3 document(s) "
        f"at {_fmt(t_transfers)} and held 1 back over its limits; "
        "1 failed to release."
    )

    # -- The order plan, released, both left-out groups over their
    #    limits, none failed: one medium row, today's detail. -----
    _revoke(admin, grant_b["id"])
    grant_c = _create_grant(admin, "order_plan_release")
    base_c = _on_the_minute(grant_c["created_at"])
    t_plan_limited = base_c + timedelta(hours=1)
    run_c = _insert_run(
        "order_plan_release",
        grant_c["id"],
        t_plan_limited,
        "released",
        documents=2,
        value="100.00",
        left_out=[
            {
                "site_code": "154",
                "supplier_code": "S-1669-3",
                "value": "55.00",
                "reason": "document_limit",
            },
            {
                "site_code": "154",
                "supplier_code": "S-1669-4",
                "value": "70.00",
                "reason": "daily_limit",
            },
        ],
    )
    clock.now = t_plan_limited + timedelta(hours=2)
    row = _item(_get(), run_c)
    assert row["kind"] == "standing_grant_run"
    assert row["severity"] == "medium"
    assert row["item_code"] is None
    assert row["site_code"] is None
    assert row["title"] == TITLE
    assert row["view"] == "#/releases"
    assert row["detected_on"] == t_plan_limited.date().isoformat()
    assert row["detail"] == (
        f"The standing grant for the order plan sent 2 document(s) "
        f"at {_fmt(t_plan_limited)} and held 2 back over its limits."
    )
