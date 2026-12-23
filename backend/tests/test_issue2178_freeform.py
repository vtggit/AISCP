"""Issue #2178 proof: the released orders' read of Acumatica is
stored, and a failed read is answered from the stored state.

Against the test database, with six released orders seeded as real
``plan_releases`` rows under the proof's own origin (through
``tests.factories.insert_plan_release``) and the read of Acumatica
replaced, with ``today`` fixed at 2026-11-10: one order on hold with
three lines (one of them cancelled), one late and one partly
received — all three read back at one instant — one completed and
one cancelled read back twelve days before the others, and one not
read back yet.

  * Acumatica cannot be read, in four ways — no configuration, an
    HTTP 503 on the read, a refused login, an unusable order number:
    each answers 200 with its own reason in ``erp_error`` and the
    same orders — state, status, hold, promised date, days waiting,
    days late, lines, own ``checked_at`` (null for the one never
    read back), the counts and the newest ``checked_at`` — with the
    stored rows untouched;
  * Acumatica answers two of the orders: their states are those of
    the answer, the four others are missing, and no field speaks of
    a stored state (no ``erp_error``, no ``checked_at`` anywhere);
    the two rows hold the new status, lines and time; of the four
    others, the partly received and never-read ones are stored
    ``Missing`` with their lines as before and the time of the
    read, and the completed and canceled ones are unchanged;
  * it fails again: the two orders stand as they were just read,
    the stored ``Missing`` ones classify as ``missing``, and the
    completed and canceled ones stand as they were;
  * identity, as a NON-ADMIN (role ``user``, the suite's ``client``):
    the read the user may make still answers while the admin-only
    audit route still refuses them 403, and a request with no token
    is still refused 401.
"""

from datetime import UTC, date, datetime

from fastapi.testclient import TestClient

import app.aggregate.tracking as tracking
from app.db.connection import get_connection
from app.feed.acumatica_client import (
    AcumaticaAuthError,
    AcumaticaClient,
    AcumaticaConfigError,
    AcumaticaError,
)
from app.main import app
from app.repositories.plan_releases_postgres_repository import (
    PlanReleasePostgresRepository,
)
from tests.factories import delete_release_rows, insert_plan_release

ORIGIN = "issue-2178"
SITE = "ST-2178"
SUPPLIER = "SUP-2178"
MONTH = "2026-10"

TODAY = date(2026, 11, 10)
# The read-back of the on-hold, late and partly-received orders.
READ_RECENT = datetime(2026, 11, 8, 9, 0, 0, tzinfo=UTC)
# The read-back of the completed and cancelled ones: twelve days
# before the others.
READ_OLD = datetime(2026, 10, 27, 9, 0, 0, tzinfo=UTC)

ORDER_HOLD = "PO-2178-hold"
ORDER_LATE = "PO-2178-late"
ORDER_PART = "PO-2178-part"
ORDER_DONE = "PO-2178-done"
ORDER_CANC = "PO-2178-canc"
ORDER_NEW = "PO-2178-new"

ITEM_A, ITEM_B, ITEM_C = ("I-2178-hold-a", "I-2178-hold-b", "I-2178-hold-c")
ITEM_D = "I-2178-late"
ITEM_E = "I-2178-part"
ITEM_F = "I-2178-done"
ITEM_G = "I-2178-canc"
ITEM_H = "I-2178-new"


def _erp_line(item, qty, received, completed, cancelled, promised):
    """One ERP order line, the shape the read-back stores."""
    return {
        "item_code": item,
        "warehouse_code": SITE,
        "order_qty": qty,
        "received_qty": received,
        "completed": completed,
        "cancelled": cancelled,
        "promised": promised,
    }


def _resp_line(item, qty, received, completed, cancelled, promised, warehouse=SITE):
    """One order line as the route answers it (item_description null
    — the inventory items read model is empty)."""
    return {
        "item_code": item,
        "warehouse_code": warehouse,
        "order_qty": qty,
        "received_qty": received,
        "completed": completed,
        "cancelled": cancelled,
        "promised": promised,
        "item_description": None,
    }


def _released_line(item, quantity, value):
    """One line of a stored release snapshot."""
    return {
        "item_code": item,
        "quantity": quantity,
        "unit_cost": "10.00",
        "value": value,
    }


def _seed(cur) -> None:
    """The six released orders, under the proof's own origin."""
    # On hold, three lines (one of them cancelled); read back at the
    # recent instant.
    insert_plan_release(
        cur,
        MONTH,
        SITE,
        SUPPLIER,
        [
            _released_line(ITEM_A, 100, "1000.00"),
            _released_line(ITEM_B, 50, "500.00"),
            _released_line(ITEM_C, 25, "250.00"),
        ],
        origin=ORIGIN,
        order_nbr=ORDER_HOLD,
        erp_status="On Hold",
        erp_lines=[
            _erp_line(ITEM_A, 100.0, 0.0, False, False, "2026-12-01"),
            _erp_line(ITEM_B, 50.0, 0.0, False, True, "2026-12-01"),
            _erp_line(ITEM_C, 25.0, 0.0, False, False, "2026-12-15"),
        ],
        erp_checked_at=READ_RECENT,
        created_at=datetime(2026, 10, 21, 9, 0, 0, tzinfo=UTC),
        value=1750.0,
    )
    # Late: promised before the fixed day, nothing received.
    insert_plan_release(
        cur,
        MONTH,
        SITE,
        SUPPLIER,
        [_released_line(ITEM_D, 100, "1000.00")],
        origin=ORIGIN,
        order_nbr=ORDER_LATE,
        erp_status="Open",
        erp_lines=[
            _erp_line(ITEM_D, 100.0, 0.0, False, False, "2026-11-01"),
        ],
        erp_checked_at=READ_RECENT,
        created_at=datetime(2026, 10, 20, 9, 0, 0, tzinfo=UTC),
        value=1000.0,
    )
    # Partly received: 40 of 100 on receipt, promised after.
    insert_plan_release(
        cur,
        MONTH,
        SITE,
        SUPPLIER,
        [_released_line(ITEM_E, 100, "1000.00")],
        origin=ORIGIN,
        order_nbr=ORDER_PART,
        erp_status="Open",
        erp_lines=[
            _erp_line(ITEM_E, 100.0, 40.0, False, False, "2026-12-01"),
        ],
        erp_checked_at=READ_RECENT,
        created_at=datetime(2026, 10, 22, 9, 0, 0, tzinfo=UTC),
        value=1000.0,
    )
    # Completed; read back twelve days before the others.
    insert_plan_release(
        cur,
        MONTH,
        SITE,
        SUPPLIER,
        [_released_line(ITEM_F, 100, "1000.00")],
        origin=ORIGIN,
        order_nbr=ORDER_DONE,
        erp_status="Completed",
        erp_lines=[
            _erp_line(ITEM_F, 100.0, 100.0, True, False, "2026-11-05"),
        ],
        erp_checked_at=READ_OLD,
        created_at=datetime(2026, 10, 15, 9, 0, 0, tzinfo=UTC),
        value=1000.0,
    )
    # Cancelled; read back twelve days before the others.
    insert_plan_release(
        cur,
        MONTH,
        SITE,
        SUPPLIER,
        [_released_line(ITEM_G, 60, "600.00")],
        origin=ORIGIN,
        order_nbr=ORDER_CANC,
        erp_status="Canceled",
        erp_lines=[
            _erp_line(ITEM_G, 60.0, 0.0, False, True, "2026-11-10"),
        ],
        erp_checked_at=READ_OLD,
        created_at=datetime(2026, 10, 18, 9, 0, 0, tzinfo=UTC),
        value=600.0,
    )
    # Not read back yet: no readback at all.
    insert_plan_release(
        cur,
        MONTH,
        SITE,
        SUPPLIER,
        [_released_line(ITEM_H, 10, "100.00")],
        origin=ORIGIN,
        order_nbr=ORDER_NEW,
        created_at=datetime(2026, 10, 25, 9, 0, 0, tzinfo=UTC),
        value=100.0,
    )


def _stored_rows() -> dict[str, dict]:
    """The proof's stored rows, by order number."""
    return {
        row["order_nbr"]: row
        for row in PlanReleasePostgresRepository().list_newest()
        if row.get("origin") == ORIGIN
    }


def _readbacks(rows: dict[str, dict]) -> dict[str, tuple]:
    """Each row's stored readback: status, lines and time."""
    return {
        nbr: (row["erp_status"], row["erp_lines"], row["erp_checked_at"])
        for nbr, row in rows.items()
    }


class _FixedDate(date):
    """date with today() fixed at 2026-11-10 (the route's default)."""

    @classmethod
    def today(cls) -> date:
        return cls(2026, 11, 10)


def test_issue2178_freeform(monkeypatch, client):
    # -- The six released orders, as real rows. --------------------------
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            _seed(cur)
        conn.commit()
    finally:
        conn.close()
    readbacks = _readbacks(_stored_rows())

    # The fixed day, and the replaced read of Acumatica.
    monkeypatch.setattr(tracking, "date", _FixedDate)

    def fail_read(error: Exception) -> None:
        def fake_read(self, order_nbrs):
            raise error

        monkeypatch.setattr(AcumaticaClient, "read_purchase_orders", fake_read)

    def answer(mapping: dict[str, dict]) -> None:
        def fake_read(self, order_nbrs):
            return {nbr: record for nbr, record in mapping.items() if nbr in order_nbrs}

        monkeypatch.setattr(AcumaticaClient, "read_purchase_orders", fake_read)

    def assert_stored_orders(by_nbr: dict[str, dict]) -> None:
        """The six orders as the stored state classifies them."""
        hold = by_nbr[ORDER_HOLD]
        assert hold["state"] == "awaiting_approval"
        assert hold["status"] == "On Hold"
        assert hold["hold"] is True
        # The earliest date of the lines that are not cancelled.
        assert hold["promised_on"] == "2026-12-01"
        assert hold["days_waiting"] == 20  # 2026-11-10 minus 2026-10-21
        assert hold["days_late"] is None
        assert hold["lines"] == [
            _resp_line(ITEM_A, 100.0, 0.0, False, False, "2026-12-01"),
            _resp_line(ITEM_B, 50.0, 0.0, False, True, "2026-12-01"),
            _resp_line(ITEM_C, 25.0, 0.0, False, False, "2026-12-15"),
        ]
        assert hold["checked_at"] == READ_RECENT.isoformat()
        late = by_nbr[ORDER_LATE]
        assert late["state"] == "late"
        assert late["status"] == "Open"
        assert late["hold"] is False
        assert late["promised_on"] == "2026-11-01"
        assert late["days_waiting"] is None
        assert late["days_late"] == 9  # 2026-11-10 minus 2026-11-01
        assert late["lines"] == [
            _resp_line(ITEM_D, 100.0, 0.0, False, False, "2026-11-01"),
        ]
        assert late["checked_at"] == READ_RECENT.isoformat()
        part = by_nbr[ORDER_PART]
        assert part["state"] == "partially_received"
        assert part["status"] == "Open"
        assert part["hold"] is False
        assert part["promised_on"] == "2026-12-01"
        assert part["days_waiting"] is None
        assert part["days_late"] is None
        assert part["lines"] == [
            _resp_line(ITEM_E, 100.0, 40.0, False, False, "2026-12-01"),
        ]
        assert part["checked_at"] == READ_RECENT.isoformat()
        done = by_nbr[ORDER_DONE]
        assert done["state"] == "received"
        assert done["status"] == "Completed"
        assert done["hold"] is False
        assert done["promised_on"] == "2026-11-05"
        assert done["days_waiting"] is None
        assert done["days_late"] is None
        assert done["lines"] == [
            _resp_line(ITEM_F, 100.0, 100.0, True, False, "2026-11-05"),
        ]
        assert done["checked_at"] == READ_OLD.isoformat()
        canc = by_nbr[ORDER_CANC]
        assert canc["state"] == "cancelled"
        assert canc["status"] == "Canceled"
        assert canc["hold"] is False
        # Every line is cancelled: nothing promises a date.
        assert canc["promised_on"] is None
        assert canc["days_waiting"] is None
        assert canc["days_late"] is None
        assert canc["lines"] == [
            _resp_line(ITEM_G, 60.0, 0.0, False, True, "2026-11-10"),
        ]
        assert canc["checked_at"] == READ_OLD.isoformat()
        new = by_nbr[ORDER_NEW]
        assert new["state"] == "awaiting_approval"
        assert new["status"] is None
        assert new["hold"] is True
        assert new["promised_on"] is None
        assert new["days_waiting"] == 16  # 2026-11-10 minus 2026-10-25
        assert new["days_late"] is None
        # As it was sent: the released lines, nothing received, no
        # promised date.
        assert new["lines"] == [
            _resp_line(ITEM_H, 10.0, 0.0, False, False, None, warehouse=None),
        ]
        assert new["checked_at"] is None

    try:
        # -- Acumatica cannot be read, in four ways ----------------------
        failures = [
            # No configuration: the fixed reason.
            (
                AcumaticaConfigError("ACUMATICA_BASE_URL is required"),
                "Acumatica configuration is incomplete",
            ),
            # HTTP 503 on the read: the client's own message.
            (
                AcumaticaError("the Acumatica PurchaseOrder read failed with HTTP 503"),
                "the Acumatica PurchaseOrder read failed with HTTP 503",
            ),
            # A refused login: the client's own message.
            (
                AcumaticaAuthError("the Acumatica login was rejected with HTTP 401"),
                "the Acumatica login was rejected with HTTP 401",
            ),
            # An unusable order number: the client's own message.
            (
                ValueError("order_nbrs[0] must be a non-empty order number string"),
                "order_nbrs[0] must be a non-empty order number string",
            ),
        ]
        first_body = None
        for error, reason in failures:
            fail_read(error)
            response = client.get("/api/aggregate/releases")
            assert response.status_code == 200, response.text
            payload = response.json()
            assert payload["erp_error"] == reason
            # The newest read-back over all released orders.
            assert payload["checked_at"] == READ_RECENT.isoformat()
            # The same orders, in the answer's order.
            assert [order["order_nbr"] for order in payload["orders"]] == [
                ORDER_LATE,
                ORDER_HOLD,
                ORDER_NEW,
                ORDER_PART,
                ORDER_DONE,
                ORDER_CANC,
            ]
            assert payload["counts"] == {
                "awaiting_approval": 2,
                "late": 1,
                "partly_received": 1,
                "received": 1,
            }
            by_nbr = {order["order_nbr"]: order for order in payload["orders"]}
            assert_stored_orders(by_nbr)
            # The same orders in every way the read can fail.
            body = {key: value for key, value in payload.items() if key != "erp_error"}
            if first_body is None:
                first_body = body
            else:
                assert body == first_body
            # The stored rows stay as they were.
            assert _readbacks(_stored_rows()) == readbacks

        # -- Acumatica answers two of the orders -------------------------
        live_answers = {
            ORDER_HOLD: {
                "status": "Open",
                "hold": False,
                "date": "2026-10-21",
                "promised_on": "2026-12-01",
                "total": 1750.0,
                "lines": [
                    _erp_line(ITEM_A, 100.0, 10.0, False, False, "2026-12-01"),
                    _erp_line(ITEM_C, 25.0, 0.0, False, False, "2026-12-15"),
                ],
            },
            ORDER_LATE: {
                "status": "Completed",
                "hold": False,
                "date": "2026-10-20",
                "promised_on": "2026-11-05",
                "total": 1000.0,
                "lines": [
                    _erp_line(ITEM_D, 100.0, 100.0, True, False, "2026-11-01"),
                ],
            },
        }
        before_live = datetime.now(UTC)
        answer(live_answers)
        response = client.get("/api/aggregate/releases")
        assert response.status_code == 200, response.text
        payload = response.json()
        # No field speaks of a stored state.
        assert "erp_error" not in payload
        assert "checked_at" not in payload
        assert all("checked_at" not in order for order in payload["orders"])
        assert [order["order_nbr"] for order in payload["orders"]] == [
            ORDER_HOLD,
            ORDER_LATE,
            ORDER_DONE,
            ORDER_CANC,
            ORDER_PART,
            ORDER_NEW,
        ]
        by_nbr = {order["order_nbr"]: order for order in payload["orders"]}
        hold = by_nbr[ORDER_HOLD]
        assert hold["state"] == "partially_received"
        assert hold["status"] == "Open"
        assert hold["hold"] is False
        assert hold["promised_on"] == "2026-12-01"
        assert hold["days_waiting"] is None
        assert hold["days_late"] is None
        assert hold["lines"] == [
            _resp_line(ITEM_A, 100.0, 10.0, False, False, "2026-12-01"),
            _resp_line(ITEM_C, 25.0, 0.0, False, False, "2026-12-15"),
        ]
        late = by_nbr[ORDER_LATE]
        assert late["state"] == "received"
        assert late["status"] == "Completed"
        assert late["hold"] is False
        assert late["days_waiting"] is None
        assert late["days_late"] is None
        assert late["lines"] == [
            _resp_line(ITEM_D, 100.0, 100.0, True, False, "2026-11-01"),
        ]
        # The four others are missing.
        for nbr in (ORDER_PART, ORDER_DONE, ORDER_CANC, ORDER_NEW):
            missing = by_nbr[nbr]
            assert missing["state"] == "missing"
            assert missing["status"] is None
            assert missing["hold"] is None
            assert missing["promised_on"] is None
            assert missing["lines"] == []
            assert missing["days_waiting"] is None
            assert missing["days_late"] is None
        assert payload["counts"] == {
            "awaiting_approval": 0,
            "late": 0,
            "partly_received": 1,
            "received": 1,
        }
        # The two rows hold the new status, lines and time; of the
        # four others, the partly received and never-read ones are
        # stored Missing with their lines as before and the time of
        # the read, and the completed and canceled ones are unchanged.
        after = _stored_rows()
        assert after[ORDER_HOLD]["erp_status"] == "Open"
        assert after[ORDER_HOLD]["erp_lines"] == [
            _erp_line(ITEM_A, 100.0, 10.0, False, False, "2026-12-01"),
            _erp_line(ITEM_C, 25.0, 0.0, False, False, "2026-12-15"),
        ]
        assert after[ORDER_LATE]["erp_status"] == "Completed"
        assert after[ORDER_LATE]["erp_lines"] == [
            _erp_line(ITEM_D, 100.0, 100.0, True, False, "2026-11-01"),
        ]
        for nbr in (ORDER_HOLD, ORDER_LATE):
            stamp = after[nbr]["erp_checked_at"]
            assert stamp is not None
            if stamp.tzinfo is None:
                stamp = stamp.replace(tzinfo=UTC)
            assert before_live <= stamp
            assert stamp != readbacks[nbr][2]
        for nbr in (ORDER_PART, ORDER_NEW):
            assert after[nbr]["erp_status"] == "Missing"
            assert after[nbr]["erp_lines"] == readbacks[nbr][1]
            stamp = after[nbr]["erp_checked_at"]
            assert stamp is not None
            if stamp.tzinfo is None:
                stamp = stamp.replace(tzinfo=UTC)
            assert before_live <= stamp
            assert stamp != readbacks[nbr][2]
        for nbr in (ORDER_DONE, ORDER_CANC):
            assert (
                after[nbr]["erp_status"],
                after[nbr]["erp_lines"],
                after[nbr]["erp_checked_at"],
            ) == readbacks[nbr]

        # -- It fails again: the two orders stand as they were just read.
        fail_read(
            AcumaticaError("the Acumatica PurchaseOrder read failed with HTTP 503")
        )
        response = client.get("/api/aggregate/releases")
        assert response.status_code == 200, response.text
        payload = response.json()
        assert (
            payload["erp_error"]
            == "the Acumatica PurchaseOrder read failed with HTTP 503"
        )
        by_nbr = {order["order_nbr"]: order for order in payload["orders"]}
        hold = by_nbr[ORDER_HOLD]
        assert hold["state"] == "partially_received"
        assert hold["status"] == "Open"
        assert hold["hold"] is False
        assert hold["lines"] == [
            _resp_line(ITEM_A, 100.0, 10.0, False, False, "2026-12-01"),
            _resp_line(ITEM_C, 25.0, 0.0, False, False, "2026-12-15"),
        ]
        late = by_nbr[ORDER_LATE]
        assert late["state"] == "received"
        assert late["status"] == "Completed"
        assert late["lines"] == [
            _resp_line(ITEM_D, 100.0, 100.0, True, False, "2026-11-01"),
        ]
        # The stored Missing ones classify as missing; the
        # completed and canceled ones stand as they were.
        assert by_nbr[ORDER_PART]["state"] == "missing"
        assert by_nbr[ORDER_PART]["status"] is None
        assert by_nbr[ORDER_PART]["lines"] == []
        assert by_nbr[ORDER_DONE]["state"] == "received"
        assert by_nbr[ORDER_CANC]["state"] == "cancelled"
        assert by_nbr[ORDER_NEW]["state"] == "missing"
        assert by_nbr[ORDER_NEW]["status"] is None
        assert payload["counts"] == {
            "awaiting_approval": 0,
            "late": 0,
            "partly_received": 1,
            "received": 2,
        }
        # The newest read-back is the one the live read just stored.
        assert payload["checked_at"] == after[ORDER_HOLD]["erp_checked_at"].isoformat()
        assert _readbacks(_stored_rows()) == _readbacks(after)

        # -- Identity: the suite's client is a NON-ADMIN (role "user") —
        #    the read it may make still answers, the admin-only audit
        #    route refuses it, and no token is still refused 401.
        me = client.get("/api/auth/me")
        assert me.status_code == 200, me.text
        user = me.json()["user"]
        assert user["roles"] == ["user"]
        assert "admin" not in user["roles"]
        response = client.get("/api/aggregate/releases")
        assert response.status_code == 200, response.text
        assert response.json()["erp_error"] is not None
        assert client.get("/api/aggregate/release/audit").status_code == 403
        with TestClient(app) as anonymous:
            assert anonymous.get("/api/aggregate/releases").status_code == 401
    finally:
        conn = get_connection()
        try:
            with conn.cursor() as cur:
                delete_release_rows(cur, origin=ORIGIN)
            conn.commit()
        finally:
            conn.close()
