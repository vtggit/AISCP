"""Issue #2211 proof: unanswered release attempts are settled first.

Proved with a stand-in for Acumatica's web server behind the client's
``_build_client`` seam (``httpx.MockTransport``): the real client
creates orders, finds them by number or tag, and can be told to lose
a create's answer, end a session mid-batch, or be away.  Three items
of two suppliers run short through ``POST /api/supply-plan/release``
and the month release through ``POST /api/aggregate/release``, and
the standing-grant run goes through ``run_order_plan_grant``:

  * a create whose answer is lost is found by the next preview, so
    the preview has no groups and the row is ``created``; a confirm
    then creates no second order;
  * a 401 mid-batch leaves both rows ``aborted``; the next confirm
    settles the first order and creates only the missing one;
  * with the ERP away and an attempt unanswered, preview and confirm
    both answer 502 and change no row; once the ERP answers, the
    confirm finds the order and has nothing to release;
  * the month release finds a lost order before ``planned_orders``
    is read, in a preview and in a confirm;
  * a standing grant whose first run loses its answer fails with
    0 documents and value 0 while the ERP is away on the second run,
    then finds the order and answers ``nothing_due`` on the third;
  * without a complete configuration a preview asks nobody and
    answers its groups without outcomes.

The admin-only confirms are also refused for a non-admin (403) and
without a token (401), while a non-admin preview still answers.
"""

import json
import re
from datetime import UTC, date, datetime
from decimal import Decimal

import httpx
from fastapi.testclient import TestClient

import app.aggregate.release as release_module
import app.api.supply_plan as supply_plan_module
import app.feed.acumatica_client as acumatica_client
from app.db.connection import get_cursor
from app.feed.acumatica_client import AcumaticaClient
from app.main import app
from app.repositories.open_purchase_lines_postgres_repository import (
    OpenPurchaseLinePostgresRepository,
)
from app.repositories.plan_releases_postgres_repository import (
    PlanReleasePostgresRepository,
)
from app.repositories.supplier_terms_postgres_repository import (
    SupplierTermsPostgresRepository,
)
from app.repositories.suppliers_postgres_repository import (
    SupplierPostgresRepository,
)
from app.supply import standing_release
from tests.factories import (
    insert_demand_events,
    insert_item_site,
    insert_lead_times,
    insert_on_hand,
    insert_open_purchase_line,
    insert_plan_release,
)

URL = "/api/supply-plan/release"
MONTH_URL = "/api/aggregate/release"
AUDIT_URL = "/api/aggregate/release/audit"
BASE_URL = "https://acumatica.example.com/Instance"
TENANT = "AIERP"
USERNAME = "svc-aierp"
PASSWORD = "s3cret-password!"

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
SUPPLIER_A = "4851"
SUPPLIER_B = "4852"
VENDOR_A = "CONPERIPH"
VENDOR_B = "OTHERPERIPH"
SITE_A = "154"
SITE_B = "159"
ITEM_A = "I-2211-A"
ITEM_B = "I-2211-B"
ITEM_C = "I-2211-C"
ITEM_M = "I-2211-M"
TAG = "2211"
HEAD = f"AIERP order plan {AS_OF.isoformat()}"


def _counted(head, tail, count):
    return f"{head} {tail}" if count == 1 else f"{head} ({count}) {tail}"


def _current_month():
    today = date.today()
    return f"{today.year:04d}-{today.month:02d}"


def test_issue2211_freeform(monkeypatch, client, admin_token, user_token) -> None:
    for var in ACUMATICA_VARS:
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setenv("ACUMATICA_BASE_URL", BASE_URL)
    monkeypatch.setenv("ACUMATICA_TENANT", TENANT)
    monkeypatch.setenv("ACUMATICA_USERNAME", USERNAME)
    monkeypatch.setenv("ACUMATICA_PASSWORD", PASSWORD)
    monkeypatch.setenv("ACUMATICA_ALLOW_WRITES", "1")

    admin = TestClient(app, headers={"Authorization": f"Bearer {admin_token}"})
    viewer = TestClient(app, headers={"Authorization": f"Bearer {user_token}"})
    anonymous = TestClient(app)
    PlanReleasePostgresRepository()

    # --- The Acumatica web server stand-in. -------------------------
    orders: list[dict] = []
    counter = [0]
    put_count = [0]
    requests_log: list[httpx.Request] = []
    events: list[tuple] = []
    faults = {
        "timeout_next_put": False,
        "fail_second_put": False,
        "po_read_status": None,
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

    def make_order(description, lines, order_nbr=None, vendor_code=VENDOR_A):
        counter[0] += 1
        order = {
            "order_nbr": order_nbr or f"PO2211-{counter[0]:04d}",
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
            "order_nbr": f"PO2211-{counter[0]:04d}",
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
                    "value": [
                        {"BAccountID": 4851, "AcctCD": VENDOR_A, "Type": "VE"},
                        {"BAccountID": 4852, "AcctCD": VENDOR_B, "Type": "VE"},
                    ]
                },
            )
        if request.method == "GET" and path.endswith("/PurchaseOrder"):
            params = httpx.QueryParams(request.url.query)
            terms = parse_terms(params.get("$filter", ""))
            description_values = [
                value for field, value in terms if field == "Description"
            ]
            if description_values:
                events.append(("find", tuple(description_values)))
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
                matched = [
                    order
                    for order in orders
                    if any(
                        order["description"].casefold() == value.casefold()
                        for field, value in terms
                        if field == "Description"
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
        events.clear()
        faults.update(
            {
                "timeout_next_put": False,
                "fail_second_put": False,
                "po_read_status": None,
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

    # --- Seed the plan's inputs: three items, two suppliers. --------
    pairs = [
        (ITEM_A, SITE_A, SUPPLIER_A),
        (ITEM_B, SITE_B, SUPPLIER_B),
        (ITEM_C, SITE_A, SUPPLIER_B),
    ]
    with get_cursor() as cur:
        for item_code, site_code, _supplier in pairs:
            insert_demand_events(
                cur,
                item_code,
                site_code,
                {AS_OF: 10.0},
                tag=TAG,
                source_system="acumatica",
            )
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
                "business_key": f"acumatica:{item_code}:{supplier}",
                "source_system": "acumatica",
                "item_code": item_code,
                "site_code": site_code,
                "supplier_code": supplier,
                "min_order_qty": 0,
                "max_order_qty": None,
                "lot_size": 10,
                "lead_time_days": 10,
                "is_default": True,
            }
            for item_code, site_code, supplier in pairs
        ]
    )
    SupplierPostgresRepository().upsert_many(
        [
            {
                "supplier_code": SUPPLIER_A,
                "vendor_code": "V-2211-A",
                "name": "Supplier 2211 A",
                "source_system": "acumatica",
            },
            {
                "supplier_code": SUPPLIER_B,
                "vendor_code": "V-2211-B",
                "name": "Supplier 2211 B",
                "source_system": "acumatica",
            },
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

    rec_rows = [_row(item_code, site_code) for item_code, site_code, _ in pairs]

    def fake_recommendations(as_of=None):
        events.append(("recommendations",))
        return rec_rows

    monkeypatch.setattr(
        supply_plan_module, "recommendations_for_all", fake_recommendations
    )

    def set_position(item_code, site_code, position):
        for row in rec_rows:
            if row["item_code"] == item_code and row["site_code"] == site_code:
                row["on_hand_units"] = position
                row["on_order_units"] = 0

    def preview(payload=None):
        response = viewer.post(
            URL, json=payload or {"supplier_codes": [SUPPLIER_A, SUPPLIER_B]}
        )
        assert response.status_code == 200, response.text
        return response.json()

    def confirm():
        return admin.post(
            URL, json={"supplier_codes": [SUPPLIER_A, SUPPLIER_B], "confirm": True}
        )

    tag_a = _counted(HEAD, f"site {SITE_A} vendor {SUPPLIER_A}", 1)
    tag_b = _counted(HEAD, f"site {SITE_B} vendor {SUPPLIER_B}", 1)
    _counted(HEAD, f"site {SITE_A} vendor {SUPPLIER_B}", 1)

    # --- Identity: non-admin previews, confirm is refused, no token
    #     is refused. --------------------------------------------------
    reset_server()
    clear_releases()
    set_position(ITEM_A, SITE_A, 0)
    set_position(ITEM_B, SITE_B, 1000)
    set_position(ITEM_C, SITE_A, 1000)
    assert preview()["groups"][0]["outcome"] == "would_create"
    response = viewer.post(URL, json={"supplier_codes": [SUPPLIER_A], "confirm": True})
    assert response.status_code == 403, response.text
    response = viewer.post(MONTH_URL, json={"month": _current_month(), "confirm": True})
    assert response.status_code == 403, response.text
    assert anonymous.post(URL, json={"supplier_codes": [SUPPLIER_A]}).status_code == 401
    assert anonymous.get(AUDIT_URL).status_code == 401
    assert viewer.get(AUDIT_URL).status_code == 403
    assert db_rows() == []

    # --- The create gets no answer; the next day's data arrives. -----
    reset_server()
    clear_releases()
    set_position(ITEM_A, SITE_A, 0)
    set_position(ITEM_B, SITE_B, 1000)
    set_position(ITEM_C, SITE_A, 1000)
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
    events.clear()
    assert preview()["groups"] == []
    # The attempt is looked up before the plan's data is read.
    assert events[0] == ("find", (tag_a,))
    assert ("recommendations",) in events
    [row] = db_rows()
    assert row["outcome"] == "created"
    assert row["order_nbr"] == lost_nbr
    response = confirm()
    assert response.status_code == 200, response.text
    assert response.json()["groups"] == []
    assert len(orders) == 1
    assert len(db_rows()) == 1

    # --- The session ends in the middle of a batch. ------------------
    reset_server()
    clear_releases()
    set_position(ITEM_A, SITE_A, 0)
    set_position(ITEM_B, SITE_B, 0)
    set_position(ITEM_C, SITE_A, 1000)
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
    set_position(ITEM_A, SITE_A, 1000)
    response = confirm()
    assert response.status_code == 200, response.text
    assert len(response.json()["groups"]) == 1
    group = response.json()["groups"][0]
    assert group["site_code"] == SITE_B
    assert group["outcome"] == "created"
    assert group["order_nbr"] == orders[1]["order_nbr"]
    assert len(orders) == 2
    assert orders[0]["description"] == tag_a
    assert orders[1]["description"] == tag_b
    rows = db_rows()
    assert rows[0]["outcome"] == "created"
    assert rows[0]["order_nbr"] == orders[0]["order_nbr"]
    assert rows[1]["outcome"] == "aborted"
    assert rows[2]["outcome"] == "created"
    assert rows[2]["order_nbr"] == orders[1]["order_nbr"]

    # --- The ERP is away while an attempt is unanswered. -------------
    reset_server()
    clear_releases()
    set_position(ITEM_A, SITE_A, 0)
    set_position(ITEM_B, SITE_B, 1000)
    set_position(ITEM_C, SITE_A, 1000)
    with get_cursor() as cur:
        insert_plan_release(
            cur,
            MONTH,
            SITE_A,
            SUPPLIER_A,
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
            error="the release failed",
            value=1000.0,
        )
    make_order(tag_a, [erp_line(ITEM_A, "WHOLESALE", 100)], order_nbr="PO2211-AWAY")
    faults["po_read_status"] = 503
    before = db_rows()
    response = viewer.post(URL, json={"supplier_codes": [SUPPLIER_A]})
    assert response.status_code == 502, response.text
    assert "503" in response.json()["detail"]
    assert db_rows() == before
    response = confirm()
    assert response.status_code == 502, response.text
    assert "503" in response.json()["detail"]
    assert db_rows() == before
    assert len(orders) == 1
    faults["po_read_status"] = None
    set_position(ITEM_A, SITE_A, 1000)
    response = confirm()
    assert response.status_code == 200, response.text
    assert response.json()["groups"] == []
    [row] = db_rows()
    assert row["outcome"] == "created"
    assert row["order_nbr"] == "PO2211-AWAY"
    assert len(orders) == 1

    # --- The month release finds a lost order first. -----------------
    month = _current_month()
    month_origin = f"AIERP plan {month} site {SITE_A} vendor {SUPPLIER_A}"
    month_origin_2 = f"AIERP plan {month} (2) site {SITE_A} vendor {SUPPLIER_A}"

    def fake_planned_orders(
        as_of=None,
        months=6,
        service_level=None,
        demand_multiplier=None,
        lead_time_multiplier=None,
    ):
        events.append(("planned_orders",))
        return [
            {
                "item_code": ITEM_M,
                "site_code": SITE_A,
                "placed_month": month,
                "arrival_month": month,
                "quantity": 10,
                "unit_cost": Decimal("2.0"),
                "value": Decimal("20.0"),
                "d": 1.0,
                "month_end_on_hand": 0,
            }
        ]

    monkeypatch.setattr(release_module, "planned_orders", fake_planned_orders)
    monkeypatch.setattr(
        OpenPurchaseLinePostgresRepository,
        "list_latest",
        lambda self: [
            {
                "item_code": ITEM_M,
                "site_code": SITE_A,
                "supplier_code": SUPPLIER_A,
                "ordered_on": date(2026, 8, 1),
                "business_key": "M-1",
            }
        ],
    )

    def seed_month_attempt(nbr):
        reset_server()
        clear_releases()
        with get_cursor() as cur:
            insert_plan_release(
                cur,
                month,
                SITE_A,
                SUPPLIER_A,
                [
                    {
                        "item_code": ITEM_M,
                        "quantity": 10,
                        "unit_cost": "2.0",
                        "value": "20.0",
                    }
                ],
                origin=month_origin,
                outcome="error",
                error="lost answer",
                value=20.0,
            )
        make_order(
            month_origin,
            [erp_line(ITEM_M, "WHOLESALE", 10)],
            order_nbr=nbr,
        )

    seed_month_attempt("PO2211-M1")
    response = viewer.post(MONTH_URL, json={"month": month})
    assert response.status_code == 200, response.text
    assert events[0] == ("find", (month_origin,))
    assert ("planned_orders",) in events
    assert events.index(("planned_orders",)) > 0
    assert response.json()["groups"][0]["origin"] == month_origin_2
    assert response.json()["groups"][0]["outcome"] == "would_create"
    [row] = db_rows()
    assert row["outcome"] == "created"
    assert row["order_nbr"] == "PO2211-M1"
    assert len(orders) == 1

    seed_month_attempt("PO2211-M2")
    response = admin.post(MONTH_URL, json={"month": month, "confirm": True})
    assert response.status_code == 200, response.text
    assert events[0] == ("find", (month_origin,))
    assert events.index(("planned_orders",)) > 0
    assert response.json()["groups"][0]["origin"] == month_origin_2
    assert response.json()["groups"][0]["outcome"] == "created"
    assert len(orders) == 2
    assert orders[1]["description"] == month_origin_2
    rows = db_rows()
    assert rows[0]["outcome"] == "created"
    assert rows[0]["order_nbr"] == "PO2211-M2"
    assert rows[1]["outcome"] == "created"
    assert rows[1]["order_nbr"] == orders[1]["order_nbr"]

    # --- A standing grant: lost answer, ERP away, then found. --------
    reset_server()
    clear_releases()
    with get_cursor() as cur:
        insert_on_hand(
            cur,
            ITEM_A,
            SITE_A,
            1000.0,
            datetime.now(UTC),
            tag=TAG,
            source_system="acumatica",
        )
        insert_open_purchase_line(
            cur,
            ITEM_A,
            SITE_A,
            "2211-opl-1",
            tag=TAG,
            supplier_code=SUPPLIER_A,
            open_units=0.0,
            as_of=datetime.now(UTC),
            source_system="acumatica",
        )
        insert_lead_times(
            cur,
            ITEM_A,
            [(date(2026, 10, 20), date(2026, 10, 30))],
            tag=TAG,
            supplier_code=SUPPLIER_A,
            site_code=SITE_A,
            source_system="acumatica",
        )
    created = admin.post(
        "/api/standing-grants",
        json={
            "process": "order_plan_release",
            "max_document_value": 2000,
            "max_daily_value": 100000,
            "max_data_age_hours": 24,
        },
    )
    assert created.status_code == 201, created.text
    set_position(ITEM_A, SITE_A, 0)
    set_position(ITEM_B, SITE_B, 1000)
    set_position(ITEM_C, SITE_A, 1000)
    faults["timeout_next_put"] = True
    first = standing_release.run_order_plan_grant(now=datetime.now(UTC))
    assert first["outcome"] == "failed", first
    assert first["documents"] == 1
    assert len(orders) == 1
    [row] = db_rows()
    assert row["outcome"] == "error"
    assert row["order_nbr"] is None
    lost_nbr = orders[0]["order_nbr"]
    faults["po_read_status"] = 503
    before = db_rows()
    second = standing_release.run_order_plan_grant(now=datetime.now(UTC))
    assert second["outcome"] == "failed"
    assert "503" in (second["reason"] or "")
    assert second["documents"] == 0
    assert second["value"] == "0"
    assert second["left_out"] == []
    assert db_rows() == before
    assert len(orders) == 1
    faults["po_read_status"] = None
    set_position(ITEM_A, SITE_A, 1000)
    third = standing_release.run_order_plan_grant(now=datetime.now(UTC))
    assert third["outcome"] == "nothing_due"
    assert third["documents"] == 0
    assert third["value"] == "0"
    [row] = db_rows()
    assert row["outcome"] == "created"
    assert row["order_nbr"] == lost_nbr
    assert len(orders) == 1

    # --- Without a complete configuration, a preview asks nobody. ----
    reset_server()
    clear_releases()
    set_position(ITEM_A, SITE_A, 0)
    set_position(ITEM_B, SITE_B, 1000)
    set_position(ITEM_C, SITE_A, 1000)
    monkeypatch.delenv("ACUMATICA_PASSWORD", raising=False)
    # Also while an attempt is unanswered: nothing is looked up.
    with get_cursor() as cur:
        insert_plan_release(
            cur,
            MONTH,
            SITE_B,
            SUPPLIER_B,
            [
                {
                    "item_code": ITEM_B,
                    "quantity": 100,
                    "unit_cost": "10.00",
                    "value": "1000.00",
                }
            ],
            origin=tag_b,
            outcome="error",
            error="the release failed",
            value=1000.0,
        )
    before = db_rows()
    requests_log.clear()
    response = viewer.post(URL, json={"supplier_codes": [SUPPLIER_A, SUPPLIER_B]})
    assert response.status_code == 200, response.text
    assert response.json()["acumatica_available"] is False
    assert len(response.json()["groups"]) == 1
    assert response.json()["groups"][0].get("outcome") is None
    assert requests_log == []
    assert db_rows() == before
