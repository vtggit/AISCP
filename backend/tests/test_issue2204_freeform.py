"""Issue #2204 proof: an order or transfer the ERP leaves out is
stored ``Missing`` and no longer counts as in flight.

Against the test database, with one pinned ``today`` (2026-11-10):
three items with demand and little stock at two sites, three
released orders (two on hold, one completed, each line ordered on a
buffer's signal), two released transfers and a completed one, and
the reads of Acumatica replaced.

  * The ERP has them all: the orders' and transfers' units are in
    ``on_order_units``, the order plan does not buy the two
    receiving items, both on-hold orders wait in Exceptions, and
    the scorecard counts three orders, and three buffer lines,
    read back and unchanged.
  * The first order is deleted and the completed one is left out
    too: one read of ``GET /api/aggregate/releases`` stores
    ``Missing`` for the first, keeping its lines and the time of
    the read, and leaves the completed one as it was; its units
    are gone, the order plan buys its item again, only the second
    order waits, and the scorecard counts two of three unchanged,
    orders and buffer lines alike.
  * The ERP cannot be read: the first order is still ``missing``
    and three reads leave every stored row as it was.
  * The maintenance read, with the first back and the second
    deleted: it asks for both, and the two change places in the
    units, the order plan, Exceptions and the scorecard.
  * A transfer is deleted: its units are gone at both sites, it
    no longer waits in Exceptions and the plan summary's
    ``transfers_in_flight`` has one fewer; the completed transfer,
    which every read asks for and no answer holds, stays as it was.
    Read again while it is still missing, it gets the time of that
    read.  When it is back, it counts again.
"""

import copy
import os
from datetime import UTC, date, datetime, timedelta

import app.aggregate.tracking as tracking
import app.api.exceptions as exceptions_module
from app.db.connection import get_connection
from app.feed.acumatica_client import AcumaticaClient, AcumaticaError
from app.repositories.plan_releases_postgres_repository import (
    PlanReleasePostgresRepository,
)
from app.repositories.transfer_releases_postgres_repository import (
    TransferReleasePostgresRepository,
)
from app.supply.release_readback import refresh_plan_release_readbacks
from app.supply.transfer_release import refresh_transfer_release_statuses
from tests.factories import (
    delete_release_rows,
    delete_seeded,
    insert_demand_events,
    insert_item_site,
    insert_lead_times,
    insert_on_hand,
    insert_plan_release,
    insert_transfer_release,
)

ACUMATICA_VARS = (
    "ACUMATICA_BASE_URL",
    "ACUMATICA_TENANT",
    "ACUMATICA_USERNAME",
    "ACUMATICA_PASSWORD",
    "ACUMATICA_ENDPOINT_VERSION",
    "ACUMATICA_CA_BUNDLE",
    "ACUMATICA_TIMEOUT_SECONDS",
    "ACUMATICA_ALLOW_INSECURE",
    "ACUMATICA_ALLOW_WRITES",
)

TODAY = date(2026, 11, 10)
NOW = datetime(2026, 11, 10, 12, 0, 0, tzinfo=UTC)
OLD = datetime(2026, 11, 6, 9, 0, 0, tzinfo=UTC)
FIRST_DAY = TODAY - timedelta(days=359)
MONTH = "2026-11"
SITE_A = "ST-2204-A"
SITE_B = "ST-2204-B"
ITEM_A = "I-2204-A"
ITEM_B = "I-2204-B"
ITEM_C = "I-2204-C"
SUPPLIER = "SUP-2204"
ORDER_ONE = "PO-2204-1"
ORDER_TWO = "PO-2204-2"
ORDER_DONE = "PO-2204-3"
REF_A = "TR-2204-A"
REF_B = "TR-2204-B"
REF_DONE = "TR-2204-C"
ORIGIN = "issue-2204"
TAG = "2204"


class _FixedDate(date):
    """date with today() fixed at the pinned day."""

    @classmethod
    def today(cls) -> date:
        return cls(2026, 11, 10)


def _erp_line(
    item_code, order_qty, received_qty=0.0, completed=False, promised="2026-12-01"
):
    return {
        "item_code": item_code,
        "warehouse_code": SITE_A,
        "order_qty": order_qty,
        "received_qty": received_qty,
        "completed": completed,
        "cancelled": False,
        "promised": promised,
    }


def _released_line(item_code, quantity):
    return {
        "item_code": item_code,
        "quantity": quantity,
        "unit_cost": "10.00",
        "value": float(quantity * 10),
        "source": "buffer",
    }


def _order_answer(status, item_code, completed=False):
    return {
        "status": status,
        "hold": status == "On Hold",
        "date": OLD.date().isoformat(),
        "promised_on": "2026-11-05" if completed else "2026-12-01",
        "total": 1000.0,
        "lines": [_erp_line(item_code, 100.0, 100.0 if completed else 0.0, completed)],
    }


def test_issue2204_freeform(monkeypatch, client) -> None:
    for var in ACUMATICA_VARS:
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setenv("ACUMATICA_BASE_URL", "https://acumatica.example.com/Instance")
    monkeypatch.setenv("ACUMATICA_TENANT", "AIERP")
    monkeypatch.setenv("ACUMATICA_USERNAME", "svc-aierp")
    monkeypatch.setenv("ACUMATICA_PASSWORD", "s3cret-password!")
    monkeypatch.setattr(tracking, "date", _FixedDate)
    monkeypatch.setattr(exceptions_module, "_utcnow", lambda: NOW)
    monkeypatch.setattr(exceptions_module, "date", _FixedDate)

    order_answers = {
        ORDER_ONE: _order_answer("On Hold", ITEM_A),
        ORDER_TWO: _order_answer("On Hold", ITEM_B),
        ORDER_DONE: _order_answer("Completed", ITEM_C, completed=True),
    }
    transfer_answers = {REF_A: "On Hold", REF_B: "On Hold"}
    order_calls: list[list[str]] = []
    transfer_calls: list[list[str]] = []
    state = {"order_error": None}

    def fake_read_orders(self, order_nbrs):
        order_calls.append(list(order_nbrs))
        if state["order_error"] is not None:
            raise state["order_error"]
        return {
            nbr: copy.deepcopy(order_answers[nbr])
            for nbr in order_nbrs
            if nbr in order_answers
        }

    def fake_read_transfers(self, reference_nbrs):
        transfer_calls.append(list(reference_nbrs))
        return {
            ref: transfer_answers[ref]
            for ref in reference_nbrs
            if ref in transfer_answers
        }

    monkeypatch.setattr(AcumaticaClient, "read_purchase_orders", fake_read_orders)
    monkeypatch.setattr(
        AcumaticaClient, "read_transfer_order_statuses", fake_read_transfers
    )

    def recommendations() -> dict:
        response = client.get(
            "/api/recommendations", params={"as_of": TODAY.isoformat()}
        )
        assert response.status_code == 200, response.text
        return {(row["item_code"], row["site_code"]): row for row in response.json()}

    def plan_pairs() -> set:
        response = client.get("/api/supply-plan")
        assert response.status_code == 200, response.text
        return {
            (line["item_code"], line["site_code"])
            for supplier in response.json()["suppliers"]
            for line in supplier["lines"]
        }

    def exceptions() -> dict:
        response = client.get("/api/exceptions")
        assert response.status_code == 200, response.text
        rows = response.json()["rows"]
        release_waiting = {
            nbr
            for row in rows
            if row["kind"] == "release_awaiting_approval"
            for nbr in (ORDER_ONE, ORDER_TWO, ORDER_DONE)
            if nbr in row["detail"]
        }
        transfer_waiting = {
            ref
            for row in rows
            if row["kind"] == "transfer_awaiting_release"
            for ref in (REF_A, REF_B)
            if ref in row["detail"]
        }
        return {"release": release_waiting, "transfer": transfer_waiting}

    def scorecard_order_release() -> dict:
        response = client.get("/api/work/scorecard")
        assert response.status_code == 200, response.text
        for process in response.json()["processes"]:
            if process["key"] == "order_release":
                return process
        raise AssertionError("no order_release process in the scorecard")

    def scorecard_buffer_order() -> dict:
        response = client.get("/api/work/scorecard")
        assert response.status_code == 200, response.text
        for process in response.json()["processes"]:
            if process["key"] == "buffer_order":
                return process
        raise AssertionError("no buffer_order process in the scorecard")

    def transfers_in_flight() -> int:
        response = client.get("/api/supply-plan/summary")
        assert response.status_code == 200, response.text
        return response.json()["transfers_in_flight"]

    def stored_releases() -> dict:
        return {
            row["order_nbr"]: row
            for row in PlanReleasePostgresRepository().list_newest()
            if row.get("origin") == ORIGIN
        }

    def stored_transfers() -> dict:
        return {
            row["reference_nbr"]: row
            for row in TransferReleasePostgresRepository().list_newest(limit=200)
            if row.get("origin") == ORIGIN
        }

    def readback(row) -> tuple:
        return (row["erp_status"], row["erp_lines"], row["erp_checked_at"])

    conn = get_connection()
    try:
        with conn.cursor() as cur:
            for item_code, site_code in (
                (ITEM_A, SITE_A),
                (ITEM_A, SITE_B),
                (ITEM_B, SITE_A),
                (ITEM_B, SITE_B),
                (ITEM_C, SITE_B),
            ):
                insert_demand_events(
                    cur,
                    item_code,
                    site_code,
                    {FIRST_DAY + timedelta(days=i): 10.0 for i in range(360)},
                    tag=TAG,
                )
                insert_lead_times(
                    cur,
                    item_code,
                    [
                        (TODAY - timedelta(days=20 + i), TODAY - timedelta(days=15 + i))
                        for i in range(3)
                    ],
                    tag=TAG,
                    supplier_code=SUPPLIER,
                    site_code=site_code,
                )
                insert_item_site(
                    cur,
                    item_code,
                    site_code,
                    tag=TAG,
                    unit_cost=10.0,
                    source_system="acumatica",
                )
                insert_on_hand(
                    cur,
                    item_code,
                    site_code,
                    5.0,
                    datetime(2026, 11, 10, tzinfo=UTC),
                    tag=TAG,
                )
            insert_plan_release(
                cur,
                MONTH,
                SITE_A,
                SUPPLIER,
                [_released_line(ITEM_A, 100)],
                origin=ORIGIN,
                order_nbr=ORDER_ONE,
                erp_status="On Hold",
                erp_lines=[_erp_line(ITEM_A, 100.0)],
                erp_checked_at=OLD,
                created_at=OLD,
                updated_at=OLD,
                value=1000.0,
            )
            insert_plan_release(
                cur,
                MONTH,
                SITE_A,
                SUPPLIER,
                [_released_line(ITEM_B, 100)],
                origin=ORIGIN,
                order_nbr=ORDER_TWO,
                erp_status="On Hold",
                erp_lines=[_erp_line(ITEM_B, 100.0)],
                erp_checked_at=OLD,
                created_at=OLD,
                updated_at=OLD,
                value=1000.0,
            )
            insert_plan_release(
                cur,
                MONTH,
                SITE_B,
                SUPPLIER,
                [_released_line(ITEM_C, 100)],
                origin=ORIGIN,
                order_nbr=ORDER_DONE,
                erp_status="Completed",
                erp_lines=[_erp_line(ITEM_C, 100.0, 100.0, True, "2026-11-05")],
                erp_checked_at=OLD,
                created_at=OLD,
                updated_at=OLD,
                value=1000.0,
            )
            insert_transfer_release(
                cur,
                SITE_B,
                SITE_A,
                [{"item_code": ITEM_A, "quantity": 20}],
                origin=ORIGIN,
                reference_nbr=REF_A,
                created_at=OLD,
                updated_at=OLD,
            )
            insert_transfer_release(
                cur,
                SITE_B,
                SITE_A,
                [{"item_code": ITEM_B, "quantity": 20}],
                origin=ORIGIN,
                reference_nbr=REF_B,
                created_at=OLD,
                updated_at=OLD,
            )
            insert_transfer_release(
                cur,
                SITE_B,
                SITE_A,
                [{"item_code": ITEM_C, "quantity": 20}],
                origin=ORIGIN,
                reference_nbr=REF_DONE,
                erp_status="Completed",
                erp_status_checked_at=OLD,
                created_at=OLD,
                updated_at=OLD,
            )
        conn.commit()

        try:
            # -- The ERP has them all -----------------------------------
            order_calls.clear()
            response = client.get("/api/aggregate/releases")
            assert response.status_code == 200, response.text
            payload = response.json()
            assert set(order_calls[0]) == {ORDER_ONE, ORDER_TWO, ORDER_DONE}
            by_nbr = {order["order_nbr"]: order for order in payload["orders"]}
            assert by_nbr[ORDER_ONE]["state"] == "awaiting_approval"
            assert by_nbr[ORDER_TWO]["state"] == "awaiting_approval"
            assert by_nbr[ORDER_DONE]["state"] == "received"
            rows = recommendations()
            assert rows[(ITEM_A, SITE_A)]["on_order_units"] == 120
            assert rows[(ITEM_B, SITE_A)]["on_order_units"] == 120
            assert rows[(ITEM_A, SITE_B)]["on_order_units"] == -20
            assert rows[(ITEM_B, SITE_B)]["on_order_units"] == -20
            assert rows[(ITEM_C, SITE_B)]["on_order_units"] == 0
            in_flight = transfers_in_flight()
            pairs = plan_pairs()
            assert (ITEM_A, SITE_A) not in pairs
            assert (ITEM_B, SITE_A) not in pairs
            assert exceptions() == {
                "release": {ORDER_ONE, ORDER_TWO},
                "transfer": {REF_A, REF_B},
            }
            counts = scorecard_order_release()
            assert (
                counts["decisions"],
                counts["with_proposal"],
                counts["at_proposal"],
            ) == (3, 3, 3)
            counts = scorecard_buffer_order()
            assert (
                counts["decisions"],
                counts["with_proposal"],
                counts["at_proposal"],
            ) == (3, 3, 3)
            done_before = readback(stored_releases()[ORDER_DONE])

            # -- The first order is deleted -----------------------------
            del order_answers[ORDER_ONE]
            del order_answers[ORDER_DONE]
            before = datetime.now(UTC)
            response = client.get("/api/aggregate/releases")
            assert response.status_code == 200, response.text
            by_nbr = {order["order_nbr"]: order for order in response.json()["orders"]}
            assert by_nbr[ORDER_ONE]["state"] == "missing"
            stored = stored_releases()
            assert stored[ORDER_ONE]["erp_status"] == "Missing"
            assert stored[ORDER_ONE]["erp_lines"] == [_erp_line(ITEM_A, 100.0)]
            stamp = stored[ORDER_ONE]["erp_checked_at"]
            if stamp.tzinfo is None:
                stamp = stamp.replace(tzinfo=UTC)
            assert stamp >= before
            assert readback(stored[ORDER_DONE]) == done_before
            rows = recommendations()
            assert rows[(ITEM_A, SITE_A)]["on_order_units"] == 20
            assert rows[(ITEM_B, SITE_A)]["on_order_units"] == 120
            pairs = plan_pairs()
            assert (ITEM_A, SITE_A) in pairs
            assert (ITEM_B, SITE_A) not in pairs
            assert exceptions()["release"] == {ORDER_TWO}
            counts = scorecard_order_release()
            assert (
                counts["decisions"],
                counts["with_proposal"],
                counts["at_proposal"],
            ) == (3, 3, 2)
            counts = scorecard_buffer_order()
            assert (
                counts["decisions"],
                counts["with_proposal"],
                counts["at_proposal"],
            ) == (3, 3, 2)

            # -- The ERP cannot be read ---------------------------------
            state["order_error"] = AcumaticaError(
                "the Acumatica PurchaseOrder read failed with HTTP 503"
            )
            snapshot = {nbr: readback(row) for nbr, row in stored_releases().items()}
            for _ in range(3):
                response = client.get("/api/aggregate/releases")
                assert response.status_code == 200, response.text
                payload = response.json()
                assert payload["erp_error"] == (
                    "the Acumatica PurchaseOrder read failed with HTTP 503"
                )
                by_nbr = {order["order_nbr"]: order for order in payload["orders"]}
                assert by_nbr[ORDER_ONE]["state"] == "missing"
                assert {
                    nbr: readback(row) for nbr, row in stored_releases().items()
                } == snapshot
            state["order_error"] = None

            # -- The maintenance read: first back, second deleted -------
            order_answers.clear()
            order_answers[ORDER_ONE] = _order_answer("On Hold", ITEM_A)
            order_calls.clear()
            before = datetime.now(UTC)
            result = refresh_plan_release_readbacks()
            assert result == {"checked": 2, "updated": 2}
            assert order_calls == [[ORDER_ONE, ORDER_TWO]]
            stored = stored_releases()
            assert stored[ORDER_ONE]["erp_status"] == "On Hold"
            assert stored[ORDER_ONE]["erp_lines"] == [_erp_line(ITEM_A, 100.0)]
            assert stored[ORDER_TWO]["erp_status"] == "Missing"
            assert stored[ORDER_TWO]["erp_lines"] == [_erp_line(ITEM_B, 100.0)]
            rows = recommendations()
            assert rows[(ITEM_A, SITE_A)]["on_order_units"] == 120
            assert rows[(ITEM_B, SITE_A)]["on_order_units"] == 20
            pairs = plan_pairs()
            assert (ITEM_A, SITE_A) not in pairs
            assert (ITEM_B, SITE_A) in pairs
            assert exceptions()["release"] == {ORDER_ONE}
            counts = scorecard_order_release()
            assert (
                counts["decisions"],
                counts["with_proposal"],
                counts["at_proposal"],
            ) == (3, 3, 2)
            counts = scorecard_buffer_order()
            assert (
                counts["decisions"],
                counts["with_proposal"],
                counts["at_proposal"],
            ) == (3, 3, 2)

            # -- A transfer is deleted ----------------------------------
            del transfer_answers[REF_A]
            transfer_calls.clear()
            before = datetime.now(UTC)
            result = refresh_transfer_release_statuses()
            assert result == {"checked": 3, "updated": 2}
            assert transfer_calls == [[REF_A, REF_B, REF_DONE]]
            stored = stored_transfers()
            assert stored[REF_A]["erp_status"] == "Missing"
            stamp = stored[REF_A]["erp_status_checked_at"]
            if isinstance(stamp, str):
                stamp = datetime.fromisoformat(stamp)
            if stamp.tzinfo is None:
                stamp = stamp.replace(tzinfo=UTC)
            assert stamp >= before
            assert stored[REF_B]["erp_status"] == "On Hold"
            # The completed transfer the answer leaves out stays as it was.
            assert stored[REF_DONE]["erp_status"] == "Completed"
            done_stamp = stored[REF_DONE]["erp_status_checked_at"]
            if isinstance(done_stamp, str):
                done_stamp = datetime.fromisoformat(done_stamp)
            if done_stamp.tzinfo is None:
                done_stamp = done_stamp.replace(tzinfo=UTC)
            assert done_stamp == OLD
            rows = recommendations()
            assert rows[(ITEM_A, SITE_A)]["on_order_units"] == 100
            assert rows[(ITEM_A, SITE_B)]["on_order_units"] == 0
            assert rows[(ITEM_B, SITE_A)]["on_order_units"] == 20
            assert rows[(ITEM_B, SITE_B)]["on_order_units"] == -20
            assert exceptions()["transfer"] == {REF_B}
            assert transfers_in_flight() == in_flight - 1

            # -- Read again while it is still missing ------------------
            before = datetime.now(UTC)
            result = refresh_transfer_release_statuses()
            assert result == {"checked": 3, "updated": 2}
            stored = stored_transfers()
            assert stored[REF_A]["erp_status"] == "Missing"
            stamp = stored[REF_A]["erp_status_checked_at"]
            if isinstance(stamp, str):
                stamp = datetime.fromisoformat(stamp)
            if stamp.tzinfo is None:
                stamp = stamp.replace(tzinfo=UTC)
            assert stamp >= before
            assert stored[REF_DONE]["erp_status"] == "Completed"

            # -- The transfer is back -----------------------------------
            transfer_answers[REF_A] = "On Hold"
            result = refresh_transfer_release_statuses()
            assert result == {"checked": 3, "updated": 2}
            assert stored_transfers()[REF_A]["erp_status"] == "On Hold"
            rows = recommendations()
            assert rows[(ITEM_A, SITE_A)]["on_order_units"] == 120
            assert rows[(ITEM_A, SITE_B)]["on_order_units"] == -20
            assert exceptions()["transfer"] == {REF_A, REF_B}
            assert transfers_in_flight() == in_flight
        finally:
            with conn.cursor() as cur:
                delete_release_rows(cur, origin=ORIGIN)
                delete_seeded(cur, tag=TAG)
            conn.commit()
    finally:
        conn.close()
