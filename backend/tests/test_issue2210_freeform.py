"""Issue #2210 proof: orders whose answer was lost are found by tag.

Proved with a stand-in for Acumatica's web server behind the client's
``_build_client`` seam (``httpx.MockTransport``): the real client
creates orders, reads them by number and by tag, answers 404 to a
query over 2,048 characters, and can be told to lose a create's
answer, end a session mid-batch, or be away.  Releases go through
``POST /api/supply-plan/release``:

  * a create whose answer is lost leaves an ``error`` row; the
    released-orders read finds the order by tag and the row becomes
    ``created``;
  * a 401 mid-batch leaves both rows ``aborted``; the look-up finds
    the one order that exists and changes only its row;
  * with the ERP away the released orders are answered as last read,
    with the reason, after one request and no row changes;
  * an order the ERP never made is asked for twice, once more after
    ageing, and never again;
  * which attempt an order belongs to, a single quote in a tag, a
    capitalised description and 60 long tags settle in one
    ``refresh_plan_release_readbacks()`` call, every tag asked once;
  * a batch past ten minutes clears its looked-up stamp on update,
    and without a complete configuration no request is made.
"""

import json
import re
from datetime import UTC, date, datetime, timedelta, timezone
from decimal import Decimal

import httpx
import pytest
from fastapi.testclient import TestClient

import app.api.supply_plan as supply_plan_module
import app.feed.acumatica_client as acumatica_client
from app.db.connection import get_cursor
from app.feed.acumatica_client import AcumaticaClient, AcumaticaError
from app.main import app
from app.repositories.plan_releases_postgres_repository import (
    PlanReleasePostgresRepository,
)
from app.repositories.supplier_terms_postgres_repository import (
    SupplierTermsPostgresRepository,
)
from app.repositories.suppliers_postgres_repository import (
    SupplierPostgresRepository,
)
from app.supply.release_readback import (
    find_unanswered_orders,
    refresh_plan_release_readbacks,
)
from tests.factories import (
    insert_demand_events,
    insert_item_site,
    insert_plan_release,
)

URL = "/api/supply-plan/release"
RELEASES_URL = "/api/aggregate/releases"
BASE_URL = "https://acumatica.example.com/Instance"
TENANT = "AIERP"
USERNAME = "svc-aierp"
PASSWORD = "s3cret-password!"
VERSION = "25.200.001"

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

AS_OF = date(2026, 11, 2)
MONTH = "2026-11"
SUPPLIER = "4851"
VENDOR_CODE = "CONPERIPH"
SITE_A = "154"
SITE_B = "159"
ITEM_A = "I-2210-A"
ITEM_B = "I-2210-B"
TAG = "2210"
HEAD = f"AIERP order plan {AS_OF.isoformat()}"


def _counted(head, tail, count):
    return f"{head} {tail}" if count == 1 else f"{head} ({count}) {tail}"


def test_issue2210_freeform(monkeypatch, client, admin_token) -> None:
    for var in ACUMATICA_VARS:
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setenv("ACUMATICA_BASE_URL", BASE_URL)
    monkeypatch.setenv("ACUMATICA_TENANT", TENANT)
    monkeypatch.setenv("ACUMATICA_USERNAME", USERNAME)
    monkeypatch.setenv("ACUMATICA_PASSWORD", PASSWORD)
    monkeypatch.setenv("ACUMATICA_ALLOW_WRITES", "1")

    admin = TestClient(app, headers={"Authorization": f"Bearer {admin_token}"})
    repo = PlanReleasePostgresRepository()

    # --- The Acumatica web server stand-in. -------------------------
    orders: list[dict] = []
    counter = [0]
    put_count = [0]
    requests_log: list[httpx.Request] = []
    faults = {
        "timeout_next_put": False,
        "fail_second_put": False,
        "po_read_status": None,
        "sloppy_description": False,
    }

    def erp_line(item, warehouse, qty, promised="2026-11-07T00:00:00"):
        return {
            "item_code": item,
            "warehouse_code": warehouse,
            "order_qty": float(qty),
            "received_qty": 0.0,
            "completed": False,
            "cancelled": False,
            "promised": promised,
        }

    def parsed_line(item, warehouse, qty):
        return {
            "item_code": item,
            "warehouse_code": warehouse,
            "order_qty": float(qty),
            "received_qty": 0.0,
            "completed": False,
            "cancelled": False,
            "promised": "2026-11-07",
        }

    def make_order(description, lines, order_nbr=None, vendor_code=VENDOR_CODE):
        counter[0] += 1
        order = {
            "order_nbr": order_nbr or f"PO2210-{counter[0]:04d}",
            "description": description,
            "vendor_code": vendor_code,
            "status": "On Hold",
            "hold": True,
            "date": "2026-11-02T00:00:00",
            "promised_on": "2026-11-05T00:00:00",
            "total": sum(line["order_qty"] * 10.0 for line in lines),
            "lines": [dict(line) for line in lines],
        }
        orders.append(order)
        return order

    def to_wire(order):
        return {
            "id": f"PO-{order['order_nbr']}",
            "rowNumber": 0,
            "note": None,
            "custom": {},
            "OrderNbr": {"value": order["order_nbr"]},
            "Description": {"value": order["description"]},
            "VendorID": {"value": order["vendor_code"]},
            "Status": {"value": order["status"]},
            "Hold": {"value": order["hold"]},
            "Date": {"value": order["date"]},
            "PromisedOn": {"value": order["promised_on"]},
            "OrderTotal": {"value": order["total"]},
            "Details": [
                {
                    "InventoryID": {"value": line["item_code"]},
                    "WarehouseID": {"value": line["warehouse_code"]},
                    "OrderQty": {"value": line["order_qty"]},
                    "QtyOnReceipts": {"value": line["received_qty"]},
                    "Completed": {"value": line["completed"]},
                    "Cancelled": {"value": line["cancelled"]},
                    "Promised": {"value": line["promised"]},
                }
                for line in order["lines"]
            ],
        }

    def parse_terms(filter_text):
        found = []
        for field, raw in re.findall(
            r"(OrderNbr|Description) eq '((?:[^']|'')*)'", filter_text or ""
        ):
            found.append((field, raw.replace("''", "'")))
        return found

    def store_from_payload(payload):
        counter[0] += 1
        lines = []
        total = 0.0
        for detail in payload["Details"]:
            qty = detail["OrderQty"]["value"]
            unit_cost = detail["UnitCost"]["value"]
            total += qty * unit_cost
            lines.append(
                erp_line(
                    detail["InventoryID"]["value"],
                    detail["WarehouseID"]["value"],
                    qty,
                )
            )
        order = {
            "order_nbr": f"PO2210-{counter[0]:04d}",
            "description": payload["Description"]["value"],
            "vendor_code": payload["VendorID"]["value"],
            "status": "On Hold",
            "hold": True,
            "date": "2026-11-02T00:00:00",
            "promised_on": "2026-11-05T00:00:00",
            "total": total,
            "lines": lines,
        }
        orders.append(order)
        return order

    def handler(request):
        requests_log.append(request)
        if len(request.url.query) > 2048:
            return httpx.Response(404, text="query too long")
        path = request.url.path
        if request.method == "POST" and path.endswith("/entity/auth/login"):
            put_count[0] = 0
            return httpx.Response(204)
        if request.method == "POST" and path.endswith("/entity/auth/logout"):
            return httpx.Response(204)
        if request.method == "GET" and path.endswith("/INSite"):
            return httpx.Response(
                200,
                json={
                    "value": [
                        {"SiteID": 154, "SiteCD": "WHOLESALE"},
                        {"SiteID": 159, "SiteCD": "RETAIL"},
                    ]
                },
            )
        if request.method == "GET" and path.endswith("/BAccount"):
            return httpx.Response(
                200,
                json={
                    "value": [{"BAccountID": 4851, "AcctCD": VENDOR_CODE, "Type": "VE"}]
                },
            )
        if request.method == "GET" and path.endswith("/PurchaseOrder"):
            params = httpx.QueryParams(request.url.query)
            terms = parse_terms(params.get("$filter", ""))
            if "$select" in params:
                matched = [
                    order
                    for order in orders
                    if any(
                        field == "Description"
                        and order["description"].casefold() == value.casefold()
                        for field, value in terms
                    )
                ]
                return httpx.Response(
                    200,
                    json=[
                        {
                            "OrderNbr": {"value": order["order_nbr"]},
                            "Status": {"value": order["status"]},
                        }
                        for order in matched
                    ],
                )
            if faults["po_read_status"] is not None:
                return httpx.Response(faults["po_read_status"], text="away")
            if any(field == "OrderNbr" for field, _ in terms):
                matched = [
                    order
                    for order in orders
                    if order["order_nbr"]
                    in [value for field, value in terms if field == "OrderNbr"]
                ]
            elif any(field == "Description" for field, _ in terms):
                wanted = [value for field, value in terms if field == "Description"]
                if faults["sloppy_description"]:
                    matched = [
                        order
                        for order in orders
                        if any(
                            value.casefold() in order["description"].casefold()
                            for value in wanted
                        )
                    ]
                else:
                    matched = [
                        order
                        for order in orders
                        if any(
                            order["description"].casefold() == value.casefold()
                            for value in wanted
                        )
                    ]
            else:
                matched = []
            return httpx.Response(200, json=[to_wire(order) for order in matched])
        if request.method == "PUT" and path.endswith("/PurchaseOrder"):
            put_count[0] += 1
            if faults["timeout_next_put"] and put_count[0] == 1:
                faults["timeout_next_put"] = False
                store_from_payload(json.loads(request.content))
                raise httpx.ReadTimeout("timed out", request=request)
            if faults["fail_second_put"] and put_count[0] == 2:
                faults["fail_second_put"] = False
                return httpx.Response(401, text="unauthorized")
            created = store_from_payload(json.loads(request.content))
            return httpx.Response(
                200,
                json={
                    "OrderNbr": {"value": created["order_nbr"]},
                    "Status": {"value": created["status"]},
                },
            )
        return httpx.Response(404, text="unexpected request")

    monkeypatch.setattr(
        acumatica_client,
        "_build_client",
        lambda ca_bundle, timeout: httpx.Client(transport=httpx.MockTransport(handler)),
    )

    def reset_server():
        orders.clear()
        counter[0] = 0
        put_count[0] = 0
        requests_log.clear()
        faults.update(
            {
                "timeout_next_put": False,
                "fail_second_put": False,
                "po_read_status": None,
                "sloppy_description": False,
            }
        )

    def clear_releases():
        with get_cursor() as cur:
            cur.execute("DELETE FROM plan_releases")

    def db_rows():
        with get_cursor() as cur:
            cur.execute("SELECT * FROM plan_releases ORDER BY id")
            return [dict(row) for row in cur.fetchall()]

    def po_requests(start=0):
        return [
            request
            for request in requests_log[start:]
            if request.method == "GET" and request.url.path.endswith("/PurchaseOrder")
        ]

    def description_terms(requests):
        counts = {}
        for request in requests:
            params = httpx.QueryParams(request.url.query)
            if "$select" in params:
                continue
            for field, value in parse_terms(params.get("$filter", "")):
                if field == "Description":
                    counts[value] = counts.get(value, 0) + 1
        return counts

    # --- Seed the plan's inputs. --------------------------------------
    with get_cursor() as cur:
        insert_demand_events(cur, ITEM_A, SITE_A, {AS_OF: 10.0}, tag=TAG)
        insert_demand_events(cur, ITEM_B, SITE_B, {AS_OF: 10.0}, tag=TAG)
        for item_code, site_code in ((ITEM_A, SITE_A), (ITEM_B, SITE_B)):
            insert_item_site(
                cur,
                item_code,
                site_code,
                tag=TAG,
                unit_cost=10.0,
                source_system="acumatica",
            )
    SupplierTermsPostgresRepository().upsert_many(
        [
            {
                "business_key": f"acumatica:{item_code}:{SUPPLIER}",
                "source_system": "acumatica",
                "item_code": item_code,
                "site_code": site_code,
                "supplier_code": SUPPLIER,
                "min_order_qty": 0,
                "max_order_qty": None,
                "lot_size": 10,
                "lead_time_days": 10,
                "is_default": True,
            }
            for item_code, site_code in ((ITEM_A, SITE_A), (ITEM_B, SITE_B))
        ]
    )
    SupplierPostgresRepository().upsert_many(
        [
            {
                "supplier_code": SUPPLIER,
                "vendor_code": "V-2210",
                "name": "Supplier 2210",
                "source_system": "acumatica",
            }
        ]
    )

    def _row(item_code, site_code):
        return {
            "item_code": item_code,
            "site_code": site_code,
            "as_of": AS_OF,
            "status": "ok",
            "reorder_point": 100.0,
            "reorder_point_units": 100,
            "safety_stock_units": 25,
            "inputs": {
                "d": 10.0,
                "sd_d": 1.0,
                "lt": 10.0,
                "sd_lt": 1.0,
                "z": 1.6449,
                "service_level": 0.95,
            },
            "on_hand_units": 1000,
            "on_order_units": 0,
            "unit_cost": 10.0,
            "suggested_order_quantity": 0,
            "order_quantity": {
                "basis": "eoq",
                "clamped": None,
                "order_quantity": 100.0,
                "order_quantity_units": 100,
                "cover_days": 10.0,
                "annual_demand": 3650.0,
                "order_cost": 50.0,
                "holding_rate": 0.25,
                "unit_cost": 10.0,
                "arithmetic": "EOQ",
                "recommended_max_units": 400,
                "current_order_qty": None,
                "current_max_qty": None,
            },
        }

    rec_rows = [_row(ITEM_A, SITE_A), _row(ITEM_B, SITE_B)]
    monkeypatch.setattr(
        supply_plan_module,
        "recommendations_for_all",
        lambda as_of=None: rec_rows,
    )

    def set_position(item_code, site_code, position):
        for row in rec_rows:
            if row["item_code"] == item_code and row["site_code"] == site_code:
                row["on_hand_units"] = position
                row["on_order_units"] = 0

    def preview():
        response = client.post(URL, json={"supplier_codes": [SUPPLIER]})
        assert response.status_code == 200, response.text
        return response.json()

    def confirm():
        return admin.post(URL, json={"supplier_codes": [SUPPLIER], "confirm": True})

    acumatica = AcumaticaClient()

    # --- Client: by number, by tag without regard to case. ------------
    reset_server()
    clear_releases()
    tag_a = _counted(HEAD, f"site {SITE_A} vendor {SUPPLIER}", 1)
    make_order(tag_a, [erp_line(ITEM_A, "WHOLESALE", 100)], order_nbr="PO2210-0002")
    make_order(tag_a, [erp_line(ITEM_A, "WHOLESALE", 100)], order_nbr="PO2210-0001")
    make_order(
        tag_a.upper(), [erp_line(ITEM_A, "WHOLESALE", 100)], order_nbr="PO2210-0003"
    )
    by_number = acumatica.read_purchase_orders(["PO2210-0002", "PO2210-9999"])
    assert list(by_number) == ["PO2210-0002"]
    assert by_number["PO2210-0002"]["status"] == "On Hold"
    assert "vendor_code" not in by_number["PO2210-0002"]
    found = acumatica.find_purchase_orders([tag_a.lower()])
    assert list(found) == [tag_a.lower()]
    assert [order["order_nbr"] for order in found[tag_a.lower()]] == [
        "PO2210-0001",
        "PO2210-0002",
        "PO2210-0003",
    ]
    assert found[tag_a.lower()][0]["vendor_code"] == VENDOR_CODE
    assert found[tag_a.lower()][0]["lines"] == [parsed_line(ITEM_A, "WHOLESALE", 100)]
    # A quote in a tag is doubled on the wire and still found.
    make_order(
        "O'Brien tag", [erp_line(ITEM_A, "WHOLESALE", 5)], order_nbr="PO2210-0010"
    )
    requests_log.clear()
    assert list(acumatica.find_purchase_orders(["O'Brien tag"])) == ["O'Brien tag"]
    filter_text = httpx.QueryParams(po_requests()[0].url.query)["$filter"]
    assert filter_text == "Description eq 'O''Brien tag'"
    # Sloppy replies: a near-match is dropped, exact ones are kept.
    faults["sloppy_description"] = True
    make_order(
        tag_a + " extra", [erp_line(ITEM_A, "WHOLESALE", 100)], order_nbr="PO2210-0011"
    )
    found = acumatica.find_purchase_orders([tag_a])
    assert [order["order_nbr"] for order in found[tag_a]] == [
        "PO2210-0001",
        "PO2210-0002",
        "PO2210-0003",
    ]
    faults["sloppy_description"] = False
    # Hostile and empty inputs make no request.
    requests_log.clear()
    assert acumatica.find_purchase_orders([]) == {}
    for hostile in (tag_a, ["ok", ""], ["ok", 123], [None]):
        with pytest.raises(ValueError):
            acumatica.find_purchase_orders(hostile)
    assert requests_log == []
    # Reads do not consult the write switch.
    monkeypatch.delenv("ACUMATICA_ALLOW_WRITES", raising=False)
    assert acumatica.find_purchase_orders([tag_a])[tag_a]
    monkeypatch.setenv("ACUMATICA_ALLOW_WRITES", "1")
    # Packing keeps every request's encoded filter within 1,800.
    reset_server()
    long_tags = [
        f"AIERP order plan 2026-11-02 site 154 vendor {'LONGCODE' * 6}-{i:02d}"
        for i in range(60)
    ]
    result = acumatica.find_purchase_orders(long_tags)
    assert not any(result.values())
    assert len(po_requests()) > 1
    for request in po_requests():
        assert len(request.url.query) <= 2048
        from urllib.parse import quote as _quote

        assert (
            len(_quote(httpx.QueryParams(request.url.query)["$filter"], safe=""))
            <= 1800
        )
    assert description_terms(po_requests()) == {tag: 1 for tag in long_tags}
    # One oversized tag is sent alone; over 2,048 it fails as a read.
    requests_log.clear()
    assert not any(acumatica.find_purchase_orders(["H" * 1900]).values())
    assert len(po_requests()) == 1
    with pytest.raises(AcumaticaError):
        acumatica.find_purchase_orders(["H" * 2100])

    # --- The create gets no answer. -----------------------------------
    reset_server()
    clear_releases()
    set_position(ITEM_A, SITE_A, 0)
    set_position(ITEM_B, SITE_B, 1000)
    plan = preview()
    assert len(plan["groups"]) == 1
    assert plan["groups"][0]["origin"] == tag_a
    assert plan["groups"][0]["outcome"] == "would_create"
    faults["timeout_next_put"] = True
    response = confirm()
    assert response.status_code == 200, response.text
    group = response.json()["groups"][0]
    assert group["outcome"] == "error"
    assert group["order_nbr"] is None
    assert "ReadTimeout" in (group["error"] or "")
    assert len(orders) == 1
    [row] = db_rows()
    assert row["outcome"] == "error"
    assert row["order_nbr"] is None
    lost_nbr = orders[0]["order_nbr"]
    set_position(ITEM_A, SITE_A, 1000)
    response = client.get(RELEASES_URL)
    assert response.status_code == 200, response.text
    [tracked] = response.json()["orders"]
    assert tracked["order_nbr"] == lost_nbr
    assert tracked["state"] == "awaiting_approval"
    [row] = db_rows()
    assert row["outcome"] == "created"
    assert row["order_nbr"] == lost_nbr
    assert preview()["groups"] == []

    # --- The session ends in the middle of a batch. -------------------
    reset_server()
    clear_releases()
    set_position(ITEM_A, SITE_A, 0)
    set_position(ITEM_B, SITE_B, 0)
    plan = preview()
    assert [group["site_code"] for group in plan["groups"]] == [SITE_A, SITE_B]
    faults["fail_second_put"] = True
    response = confirm()
    assert response.status_code == 502, response.text
    assert len(orders) == 1
    before = db_rows()
    assert [row["outcome"] for row in before] == ["aborted", "aborted"]
    assert all(row["order_nbr"] is None for row in before)
    assert all("401" in (row["error"] or "") for row in before)
    # The look-up alone first, so the row holds what the look-up stores.
    assert find_unanswered_orders() == 1
    after = db_rows()
    first_before, second_before = before
    first_after, second_after = after
    assert first_after["erp_checked_at"] is not None
    expected_first = dict(first_before)
    expected_first.update(
        {
            "outcome": "created",
            "order_nbr": orders[0]["order_nbr"],
            "warehouse_code": "WHOLESALE",
            "vendor_code": VENDOR_CODE,
            "error": None,
            "erp_status": "On Hold",
            "erp_lines": [parsed_line(ITEM_A, "WHOLESALE", 100)],
        }
    )
    assert {k: v for k, v in first_after.items() if k != "erp_checked_at"} == {
        k: v for k, v in expected_first.items() if k != "erp_checked_at"
    }
    assert first_after["updated_at"] == first_before["updated_at"]
    assert second_after == second_before
    response = client.get(RELEASES_URL)
    assert response.status_code == 200, response.text
    assert [order["order_nbr"] for order in response.json()["orders"]] == [
        orders[0]["order_nbr"]
    ]

    # --- The ERP is away. ---------------------------------------------
    reset_server()
    clear_releases()
    set_position(ITEM_A, SITE_A, 1000)
    set_position(ITEM_B, SITE_B, 1000)
    away_line = parsed_line(ITEM_A, "WHOLESALE", 100)
    with get_cursor() as cur:
        insert_plan_release(
            cur,
            MONTH,
            SITE_A,
            SUPPLIER,
            [
                {
                    "item_code": ITEM_A,
                    "quantity": 100,
                    "unit_cost": "10.00",
                    "value": "1000.00",
                }
            ],
            origin=tag_a,
            order_nbr="PO2210-AWAY",
            outcome="created",
            erp_status="On Hold",
            erp_lines=[away_line],
            erp_checked_at=datetime(2026, 11, 2, 9, 0, tzinfo=UTC),
            value=1000.0,
        )
        insert_plan_release(
            cur,
            MONTH,
            SITE_B,
            SUPPLIER,
            [
                {
                    "item_code": ITEM_B,
                    "quantity": 100,
                    "unit_cost": "10.00",
                    "value": "1000.00",
                }
            ],
            origin=_counted(HEAD, f"site {SITE_B} vendor {SUPPLIER}", 1),
            outcome="error",
            error="the release failed",
            value=1000.0,
        )
    make_order(tag_a, [erp_line(ITEM_A, "WHOLESALE", 100)], order_nbr="PO2210-AWAY")
    faults["po_read_status"] = 503
    before = db_rows()
    with pytest.raises(AcumaticaError):
        find_unanswered_orders()
    assert db_rows() == before
    requests_log.clear()
    response = client.get(RELEASES_URL)
    assert response.status_code == 200, response.text
    payload = response.json()
    assert (
        payload["erp_error"] == "the Acumatica PurchaseOrder read failed with HTTP 503"
    )
    assert [order["order_nbr"] for order in payload["orders"]] == ["PO2210-AWAY"]
    assert payload["orders"][0]["state"] == "awaiting_approval"
    assert len(po_requests()) == 1
    assert db_rows() == before
    faults["po_read_status"] = None

    # --- An order the ERP never made. ---------------------------------
    reset_server()
    clear_releases()
    with get_cursor() as cur:
        insert_plan_release(
            cur,
            MONTH,
            SITE_A,
            SUPPLIER,
            [
                {
                    "item_code": ITEM_A,
                    "quantity": 100,
                    "unit_cost": "10.00",
                    "value": "1000.00",
                }
            ],
            origin=tag_a,
            outcome="error",
            error="the ERP refused the order",
            value=1000.0,
        )

    def count_asks():
        start = len(requests_log)
        assert find_unanswered_orders() == 0
        return len(po_requests(start))

    assert count_asks() == 1
    [row] = db_rows()
    assert row["erp_checked_at"] is None
    assert count_asks() == 1
    [row] = db_rows()
    assert row["erp_checked_at"] is None
    with get_cursor() as cur:
        cur.execute(
            "UPDATE plan_releases SET updated_at = now() - INTERVAL '11 minutes'"
        )
    aged_updated_at = db_rows()[0]["updated_at"]
    assert count_asks() == 1
    [row] = db_rows()
    assert row["erp_checked_at"] is not None
    assert row["updated_at"] == aged_updated_at
    assert row["outcome"] == "error"
    assert row["error"] == "the ERP refused the order"
    assert count_asks() == 0

    # --- Which attempt an order belongs to; one refresh settles all. -
    reset_server()
    clear_releases()
    aged = datetime.now(UTC) - timedelta(minutes=11)
    attempts = []

    def seed_attempt(origin, item, qty, outcome="error", error="lost answer"):
        with get_cursor() as cur:
            insert_plan_release(
                cur,
                MONTH,
                SITE_A,
                SUPPLIER,
                [
                    {
                        "item_code": item,
                        "quantity": qty,
                        "unit_cost": "10.00",
                        "value": str(qty * 10),
                    }
                ],
                origin=origin,
                outcome=outcome,
                error=error,
                updated_at=aged,
                value=float(qty * 10),
            )
        attempts.append({"origin": origin, "item": item, "qty": qty})
        return attempts[-1]

    def seed_stored(origin, nbr, item, qty):
        with get_cursor() as cur:
            insert_plan_release(
                cur,
                MONTH,
                SITE_A,
                SUPPLIER,
                [
                    {
                        "item_code": item,
                        "quantity": qty,
                        "unit_cost": "10.00",
                        "value": str(qty * 10),
                    }
                ],
                origin=origin,
                order_nbr=nbr,
                outcome="created",
                erp_status="Completed",
                erp_lines=[parsed_line(item, "WHOLESALE", qty)],
                value=float(qty * 10),
            )

    # Second of three attempts sent the lines.
    tag_s = "AIERP order plan 2026-12-01 site 154 vendor 4851"
    seed_attempt(tag_s, "I-2210-S1", 10)
    seed_attempt(tag_s, "I-2210-S2", 20)
    seed_attempt(tag_s, "I-2210-S3", 30)
    make_order(tag_s, [erp_line("I-2210-S2", "WHOLESALE", 20)], order_nbr="PO2210-S02")
    # Lines changed in the ERP: fallback to the oldest attempt.
    tag_c = "AIERP order plan 2026-12-01 site 154 vendor 4852"
    seed_attempt(tag_c, "I-2210-C1", 10)
    make_order(tag_c, [erp_line("I-2210-C1", "WHOLESALE", 99)], order_nbr="PO2210-C01")
    # Two attempts and two orders under one tag.
    tag_t = "AIERP order plan 2026-12-01 site 154 vendor 4853"
    seed_attempt(tag_t, "I-2210-T1", 10)
    seed_attempt(tag_t, "I-2210-T2", 20)
    make_order(tag_t, [erp_line("I-2210-T2", "WHOLESALE", 20)], order_nbr="PO2210-T01")
    make_order(tag_t, [erp_line("I-2210-T1", "WHOLESALE", 10)], order_nbr="PO2210-T02")
    # The first order has other lines, the second the first attempt's very
    # lines: the very lines are matched first, then the oldest attempt left.
    tag_v = "AIERP order plan 2026-12-01 site 154 vendor 4859"
    seed_attempt(tag_v, "I-2210-V1", 10)
    seed_attempt(tag_v, "I-2210-V2", 20)
    make_order(tag_v, [erp_line("I-2210-V2", "WHOLESALE", 99)], order_nbr="PO2210-V01")
    make_order(tag_v, [erp_line("I-2210-V1", "WHOLESALE", 10)], order_nbr="PO2210-V02")
    # A further attempt beside an order that is stored already.
    tag_st = "AIERP order plan 2026-12-01 site 154 vendor 4854"
    seed_stored(tag_st, "PO2210-ST01", "I-2210-ST1", 10)
    seed_attempt(tag_st, "I-2210-ST1", 10, outcome="aborted")
    make_order(
        tag_st, [erp_line("I-2210-ST1", "WHOLESALE", 10)], order_nbr="PO2210-ST01"
    )
    # Two orders with the same lines under one tag, one of them stored.
    tag_d = "AIERP order plan 2026-12-01 site 154 vendor 4855"
    seed_stored(tag_d, "PO2210-D01", "I-2210-D1", 10)
    seed_attempt(tag_d, "I-2210-D1", 10)
    make_order(tag_d, [erp_line("I-2210-D1", "WHOLESALE", 10)], order_nbr="PO2210-D01")
    make_order(tag_d, [erp_line("I-2210-D1", "WHOLESALE", 10)], order_nbr="PO2210-D02")
    # A copy of an order with other lines.
    tag_p = "AIERP order plan 2026-12-01 site 154 vendor 4856"
    seed_attempt(tag_p, "I-2210-P1", 10)
    seed_attempt(tag_p, "I-2210-P2", 20)
    make_order(tag_p, [erp_line("I-2210-P1", "WHOLESALE", 10)], order_nbr="PO2210-P01")
    make_order(tag_p, [erp_line("I-2210-P2", "WHOLESALE", 20)], order_nbr="PO2210-P02")
    # A tag with a single quote.
    tag_q = "AIERP order plan 2026-12-01 site 154 vendor O'Brien"
    seed_attempt(tag_q, "I-2210-Q1", 10)
    make_order(tag_q, [erp_line("I-2210-Q1", "WHOLESALE", 10)], order_nbr="PO2210-Q01")
    # A description in capitals that is not the tag: not found.
    tag_n = "AIERP order plan 2026-12-01 site 154 vendor 4857"
    seed_attempt(tag_n, "I-2210-N1", 10)
    make_order(
        tag_n.upper() + " EXTRA",
        [erp_line("I-2210-N1", "WHOLESALE", 10)],
        order_nbr="PO2210-N01",
    )
    # A capitalised description that is the tag, ignoring case: found.
    tag_k = "AIERP order plan 2026-12-01 site 154 vendor 4858"
    seed_attempt(tag_k, "I-2210-K1", 10)
    make_order(
        tag_k.upper(), [erp_line("I-2210-K1", "WHOLESALE", 10)], order_nbr="PO2210-K01"
    )
    # Sixty tags with longer codes and without an order.
    for index in range(60):
        long_tag = (
            f"AIERP order plan 2026-12-01 site 154 vendor {'LONGCODE' * 8}-{index:02d}"
        )
        seed_attempt(long_tag, f"I-2210-L{index:02d}", 10)
    # Map each attempt (in order) to its expected order number by
    # walking the scenario list in the order seeded.
    wanted = [
        None,
        "PO2210-S02",
        None,
        "PO2210-C01",
        "PO2210-T02",
        "PO2210-T01",
        "PO2210-V02",
        "PO2210-V01",
        None,
        "PO2210-D02",
        "PO2210-P01",
        "PO2210-P02",
        "PO2210-Q01",
        None,
        "PO2210-K01",
    ] + [None] * 60
    assert len(wanted) == len(attempts)
    before = db_rows()
    assert len(before) == len(attempts) + 2
    faults["sloppy_description"] = True
    requests_log.clear()
    result = refresh_plan_release_readbacks()
    faults["sloppy_description"] = False
    assert result["checked"] == 11
    assert all(len(request.url.query) <= 2048 for request in po_requests())
    asked = description_terms(po_requests())
    assert asked == {attempt["origin"]: 1 for attempt in attempts}
    after = db_rows()
    assert len(after) == len(before)
    # The orders whose lines were changed in the ERP, with their quantity.
    changed_qty = {"PO2210-C01": 99, "PO2210-V01": 99}
    for before_row, after_row, attempt, expected_nbr in zip(
        [row for row in before if row["order_nbr"] is None],
        [
            row
            for row in after
            if row["id"] in {row["id"] for row in before if row["order_nbr"] is None}
        ],
        attempts,
        wanted,
    ):
        assert after_row["id"] == before_row["id"]
        assert after_row["updated_at"] == before_row["updated_at"]
        assert after_row["erp_checked_at"] is not None
        if expected_nbr is None:
            assert after_row["outcome"] == before_row["outcome"]
            assert after_row["order_nbr"] is None
            assert after_row["error"] == before_row["error"]
        else:
            assert after_row["outcome"] == "created"
            assert after_row["order_nbr"] == expected_nbr
            assert after_row["warehouse_code"] == "WHOLESALE"
            assert after_row["vendor_code"] == VENDOR_CODE
            assert after_row["error"] is None
            assert after_row["erp_status"] == "On Hold"
            assert after_row["erp_lines"] == [
                parsed_line(
                    attempt["item"],
                    "WHOLESALE",
                    changed_qty.get(expected_nbr, attempt["qty"]),
                )
            ]
    # Stored rows are untouched.
    for before_row in before:
        if before_row["order_nbr"] is not None:
            assert (
                next(row for row in after if row["id"] == before_row["id"])
                == before_row
            )

    # --- A batch of more than ten minutes. -----------------------------
    reset_server()
    clear_releases()
    pending_id = repo.insert_pending(
        month=MONTH,
        site_code=SITE_A,
        supplier_code=SUPPLIER,
        origin=tag_a,
        lines=[
            {
                "item_code": ITEM_A,
                "quantity": 100,
                "unit_cost": Decimal("10.00"),
                "value": Decimal("1000.00"),
            }
        ],
        value=Decimal("1000.00"),
        actor="admin",
    )
    with get_cursor() as cur:
        cur.execute(
            "UPDATE plan_releases SET updated_at = now() - INTERVAL '11 minutes' WHERE id = %s",
            (pending_id,),
        )
    assert find_unanswered_orders() == 0
    assert db_rows()[0]["erp_checked_at"] is not None
    assert repo.update_outcome(pending_id, outcome="created", order_nbr="PO2210-OLD")
    row = db_rows()[0]
    assert row["outcome"] == "created"
    assert row["order_nbr"] == "PO2210-OLD"
    assert row["erp_checked_at"] is None

    # --- Without a complete configuration. ----------------------------
    clear_releases()
    with get_cursor() as cur:
        insert_plan_release(
            cur,
            MONTH,
            SITE_A,
            SUPPLIER,
            [
                {
                    "item_code": ITEM_A,
                    "quantity": 100,
                    "unit_cost": "10.00",
                    "value": "1000.00",
                }
            ],
            origin=tag_a,
            order_nbr="PO2210-CFG",
            outcome="created",
            erp_status="On Hold",
            erp_lines=[parsed_line(ITEM_A, "WHOLESALE", 100)],
            value=1000.0,
        )
    requests_log.clear()
    monkeypatch.delenv("ACUMATICA_PASSWORD", raising=False)
    assert refresh_plan_release_readbacks() == {
        "checked": 0,
        "updated": 0,
        "skipped": "not configured",
    }
    assert requests_log == []
    response = client.get(RELEASES_URL)
    assert response.status_code == 200, response.text
    assert response.json()["erp_error"] == "Acumatica configuration is incomplete"
    assert [order["order_nbr"] for order in response.json()["orders"]] == ["PO2210-CFG"]
    assert requests_log == []
    monkeypatch.setenv("ACUMATICA_PASSWORD", PASSWORD)
