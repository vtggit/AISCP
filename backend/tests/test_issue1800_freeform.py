"""Issue #1800 proof: the confirm holds one Odoo client.

The confirm (POST /api/parameter-writeback/confirm) writes the
outstanding preview rows back to their ERPs.  An "odoo" pair is
written through an ``OdooClient``; the confirm holds at most one such
client for the whole call — opened at the first writable Odoo pair
and closed when the confirm returns or raises — rather than building
a fresh client for each Odoo pair.  A confirm with no writable Odoo
pair opens no client at all.

Setup: the two client classes in the route module are replaced with
fakes.  Each fake Odoo client records itself when it is created and
records its writes and its closes, in order; its write for one item
raises ``OdooError`` and every other write answers "written"; the
Acumatica fake answers "written".  The item-sites are seeded with
accepted decisions: five Odoo item-sites (A to E) and two Acumatica
ones (X and Y).

Proved here:

  * no Odoo pair, no client — a confirm of Y alone (Acumatica)
    answers "written" and creates no Odoo client;
  * one client, closed once — a confirm of A, X, B (whose write
    raises) and C answers "written", "written", "failed" (reason
    "writer_error") and "written"; it creates exactly one Odoo
    client, whose events are A's write, B's write, C's write, then
    one close;
  * closed when the confirm raises — with the write-back
    repository's ``insert_pending`` made to raise for E, a confirm
    of D and E answers 500 (through a test client built with
    ``raise_server_exceptions=False``) and creates one more Odoo
    client, whose events are D's write, then one close.
"""

import os
from datetime import date

from fastapi.testclient import TestClient

import app.api.parameter_writeback as parameter_writeback
from app.db.connection import get_connection
from app.feed.odoo_client import OdooError
from app.main import app
from tests.factories import insert_item_site, insert_planner_decision

CONFIRM_URL = "/api/parameter-writeback/confirm"

SITE = "SITE-1800"
TAG = "1800"
AS_OF = date(2026, 12, 1)
ADMIN_TOKEN = os.environ.get("AUTH_DEV_TOKEN", "dev-secret-token") + ":admin"

# The Odoo item whose write raises (the failing writer).
FAIL_ITEM = "ITEM-1800-B"

# A to E are Odoo item-sites; X and Y are Acumatica ones.
ODOO_ITEMS = [f"ITEM-1800-{letter}" for letter in "ABCDE"]
ACUMATICA_ITEMS = ["ITEM-1800-X", "ITEM-1800-Y"]

# The seeded item-site values, uniform: the reorder point is far from
# the recommendation, so every decision row is outstanding.
REORDER_POINT = 10.0
MAX_QTY = 150.0
ORDER_QTY = 25.0
RECOMMENDED = 100


class FakeOdooClient:
    """The fake for the route module's OdooClient.

    Records itself when it is created; records its writes and its
    closes, in order.  Its write for FAIL_ITEM raises ``OdooError``
    (the failing writer); every other write answers "written" with
    the seeded before values and the requested values as the
    read-back.
    """

    instances: list["FakeOdooClient"] = []

    def __init__(self) -> None:
        self.events: list[tuple] = []
        FakeOdooClient.instances.append(self)

    def write_reorder_rule(
        self, *, item_code: str, site_code: str, reorder_point: float, max_qty: float
    ) -> dict:
        self.events.append(("write", item_code))
        if item_code == FAIL_ITEM:
            raise OdooError(f"boom: the Odoo write for {item_code} at {site_code}")
        return {
            "outcome": "written",
            "before": {"reorder_point": REORDER_POINT, "max_qty": MAX_QTY},
            "after": {"reorder_point": reorder_point, "max_qty": max_qty},
        }

    def close(self) -> None:
        self.events.append(("close",))


class FakeAcumaticaClient:
    """The fake for the route module's AcumaticaClient: answers
    "written" the way the Odoo fake does."""

    def write_item_warehouse_parameters(
        self, *, item_code: str, site_code: str, reorder_point: float, max_qty: float
    ) -> dict:
        return {
            "outcome": "written",
            "before": {"reorder_point": REORDER_POINT, "max_qty": MAX_QTY},
            "after": {"reorder_point": reorder_point, "max_qty": max_qty},
        }


def _seed() -> None:
    """Seed the item-sites and their accepted decisions."""
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            for item_code, source in [(item, "odoo") for item in ODOO_ITEMS] + [
                (item, "acumatica") for item in ACUMATICA_ITEMS
            ]:
                insert_item_site(
                    cur,
                    item_code,
                    SITE,
                    tag=TAG,
                    unit_cost=1.0,
                    reorder_point=REORDER_POINT,
                    max_qty=MAX_QTY,
                    order_qty=ORDER_QTY,
                    source_system=source,
                )
                insert_planner_decision(
                    cur,
                    item_code,
                    SITE,
                    "accepted",
                    tag=TAG,
                    as_of=AS_OF,
                    recommended_reorder_point_units=RECOMMENDED,
                    money_at_stake=1000.0,
                )
        conn.commit()
    finally:
        conn.close()


def test_issue1800_freeform(monkeypatch, client):
    # The two client classes in the route module are replaced with
    # fakes that record their creation, writes and closes.
    FakeOdooClient.instances = []
    monkeypatch.setattr(parameter_writeback, "OdooClient", FakeOdooClient)
    monkeypatch.setattr(parameter_writeback, "AcumaticaClient", FakeAcumaticaClient)

    _seed()

    admin = TestClient(app, headers={"Authorization": f"Bearer {ADMIN_TOKEN}"})

    def _confirm(item_codes: list[str]) -> dict:
        response = admin.post(
            CONFIRM_URL,
            json={
                "items": [
                    {"item_code": item_code, "site_code": SITE}
                    for item_code in item_codes
                ]
            },
        )
        assert response.status_code == 200, response.text
        return response.json()

    # --- No Odoo pair, no client. ----------------------------------
    # A confirm of Y alone (Acumatica) answers "written" and creates
    # no Odoo client.
    payload = _confirm(["ITEM-1800-Y"])
    assert payload["written"] == 1
    (result,) = payload["results"]
    assert result["item_code"] == "ITEM-1800-Y"
    assert result["outcome"] == "written"
    assert FakeOdooClient.instances == []

    # --- One client, closed once. ----------------------------------
    # A confirm of A, X, B (whose write raises) and C answers
    # "written", "written", "failed" (writer_error) and "written"; it
    # creates exactly one Odoo client, whose events are A's write,
    # B's write, C's write, then one close.
    payload = _confirm(["ITEM-1800-A", "ITEM-1800-X", "ITEM-1800-B", "ITEM-1800-C"])
    assert [(r["item_code"], r["outcome"]) for r in payload["results"]] == [
        ("ITEM-1800-A", "written"),
        ("ITEM-1800-X", "written"),
        ("ITEM-1800-B", "failed"),
        ("ITEM-1800-C", "written"),
    ]
    assert payload["results"][2]["reason"] == "writer_error"
    assert payload["written"] == 3
    assert payload["failed"] == 1
    assert len(FakeOdooClient.instances) == 1
    (odoo,) = FakeOdooClient.instances
    assert odoo.events == [
        ("write", "ITEM-1800-A"),
        ("write", "ITEM-1800-B"),
        ("write", "ITEM-1800-C"),
        ("close",),
    ]

    # --- Closed when the confirm raises. ---------------------------
    # The write-back repository's insert_pending is made to raise for
    # E; a confirm of D and E answers 500 (through a test client built
    # with raise_server_exceptions=False), and creates one more Odoo
    # client, whose events are D's write, then one close.
    real_insert_pending = parameter_writeback._writebacks.insert_pending

    def _insert_pending(**fields):
        if fields["item_code"] == "ITEM-1800-E":
            raise RuntimeError("cannot store the pending row for ITEM-1800-E")
        return real_insert_pending(**fields)

    monkeypatch.setattr(
        parameter_writeback._writebacks, "insert_pending", _insert_pending
    )

    admin_lenient = TestClient(
        app,
        headers={"Authorization": f"Bearer {ADMIN_TOKEN}"},
        raise_server_exceptions=False,
    )
    response = admin_lenient.post(
        CONFIRM_URL,
        json={
            "items": [
                {"item_code": "ITEM-1800-D", "site_code": SITE},
                {"item_code": "ITEM-1800-E", "site_code": SITE},
            ]
        },
    )
    assert response.status_code == 500
    # One more Odoo client (the second), whose events are D's write,
    # then one close.
    assert len(FakeOdooClient.instances) == 2
    _, second = FakeOdooClient.instances
    assert second.events == [
        ("write", "ITEM-1800-D"),
        ("close",),
    ]
