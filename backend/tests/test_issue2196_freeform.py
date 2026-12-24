"""Issue #2196 proof: long supplier codes, poison Odoo records.

A stand-in Odoo server holds a good product, one with a negative
cost, one with a negative delivery time, one whose code is 65
characters and one whose code is exactly 64, beside a product with
no code, with stock, shipments, receipts, open purchase lines,
open sales lines and prices for every coded product, all under one
vendor whose name is longer than 64 characters.  A whole
``run_sync`` stores the vendor's whole name, both filters take it,
``OrderPlanReleaseIn`` takes it, the negative values read as null,
the 65-character product appears in no list and the 64-character
one in all of them, and the sync logs the one warning.  A downgrade
to ``0058_parameter_writeback_pending`` with no value over 64
characters succeeds, keeps a code of exactly 64 whole and deletes
no row, while one with the whole name stored in any one of the
three tables fails, leaves the schema at the new head and changes
no row.  An Acumatica receipt line without a vendor is counted as
``missing_vendor`` and the other receipt is stored.
"""

import json
import logging
import os
from datetime import UTC, date, datetime, timedelta

import httpx
import pytest
from alembic import command as alembic_command
from alembic.config import Config as AlembicConfig
from pydantic import ValidationError

from app.db.connection import get_connection
from app.feed.odoo_client import OdooClient
from app.supply.plan_models import OrderPlanReleaseIn
from app.sync.acumatica import run_sync as run_acumatica_sync
from app.sync.odoo import run_sync as run_odoo_sync
from tests.migration_head import CURRENT_HEAD

_BACKEND_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

BASE_URL = "https://odoo.acme.example"
DB = "acme_prod"
LOGIN = "aierp@acme.example"
API_KEY = "s3cret-odoo-api-key"
AS_OF = "2026-12-23T00:00:00Z"
SITE = "WH-1"
VENDOR_NAME = (
    "Acme Industrial Supply Company Limited Wholesale Division "
    "North America Branch Office"
)
GOOD = "GOOD-1"
NEG_PRICE = "NEGPRICE-1"
NEG_DELAY = "NEGDELAY-1"
LONG_CODE = "L" * 65
EDGE_CODE = "E" * 64
KEPT_CODES = {GOOD, NEG_PRICE, NEG_DELAY, EDGE_CODE}

_FIELDS = {
    "stock.quant": {"id", "product_id", "location_id", "quantity"},
    "product.product": {
        "id",
        "default_code",
        "name",
        "uom_id",
        "standard_price",
        "seller_ids",
        "type",
        "product_tmpl_id",
        "is_storable",
        "active",
    },
    "stock.location": {"id", "warehouse_id", "usage", "active"},
    "stock.warehouse": {"id", "code", "in_type_id", "active"},
    "stock.warehouse.orderpoint": {
        "id",
        "product_id",
        "warehouse_id",
        "product_min_qty",
        "product_max_qty",
        "active",
    },
    "stock.move": {
        "id",
        "state",
        "product_id",
        "location_id",
        "location_dest_id",
        "quantity",
        "date",
        "purchase_line_id",
        "uom_id",
    },
    "purchase.order.line": {
        "id",
        "product_id",
        "product_qty",
        "qty_received",
        "date_planned",
        "date_promised",
        "order_id",
        "uom_id",
        "move_ids",
    },
    "purchase.order": {
        "id",
        "name",
        "date_approve",
        "date_order",
        "partner_id",
        "picking_type_id",
        "state",
    },
    "stock.picking.type": {"id", "warehouse_id"},
    "res.partner": {"id", "ref", "name", "active"},
    "sale.order.line": {
        "id",
        "order_id",
        "product_id",
        "product_uom_qty",
        "qty_delivered",
        "warehouse_id",
        "display_type",
        "product_uom_id",
        "move_ids",
    },
    "sale.order": {"id", "state", "commitment_date", "expected_date"},
    "res.company": {"id", "currency_id"},
    "product.supplierinfo": {
        "id",
        "product_id",
        "product_tmpl_id",
        "partner_id",
        "min_qty",
        "delay",
        "product_uom_id",
        "date_start",
        "date_end",
    },
    "uom.uom": {"id", "active", "factor"},
}

_RELATIONS = {
    ("stock.quant", "location_id"): "stock.location",
    ("stock.move", "location_id"): "stock.location",
    ("stock.move", "location_dest_id"): "stock.location",
    ("purchase.order.line", "order_id"): "purchase.order",
    ("purchase.order.line", "move_ids"): "stock.move",
    ("purchase.order.line", "product_id"): "product.product",
    ("purchase.order", "partner_id"): "res.partner",
    ("purchase.order", "picking_type_id"): "stock.picking.type",
    ("sale.order.line", "order_id"): "sale.order",
    ("sale.order.line", "move_ids"): "stock.move",
    ("sale.order.line", "product_id"): "product.product",
    ("stock.location", "warehouse_id"): "stock.warehouse",
}


def _field_type(name):
    if name in ("active", "display_type", "is_storable"):
        return "boolean"
    if name.endswith("_id"):
        return "many2one"
    if name in (
        "date_start",
        "date_end",
        "commitment_date",
        "expected_date",
        "date_order",
        "date_planned",
    ):
        return "date"
    if name in (
        "factor",
        "quantity",
        "product_qty",
        "qty_received",
        "product_uom_qty",
        "qty_delivered",
        "standard_price",
        "product_min_qty",
        "product_max_qty",
        "delay",
        "min_qty",
    ):
        return "float"
    return "char"


def _ref(record):
    if isinstance(record, (list, tuple)) and record and isinstance(record[0], int):
        return record[0]
    if isinstance(record, int) and not isinstance(record, bool):
        return record
    return None


def _records_for(today):
    products = [
        # (id, code, standard_price, seller id, delay)
        (11, GOOD, 10.0, 1001, 5.0),
        (12, NEG_PRICE, -3.0, 1002, 6.0),
        (13, NEG_DELAY, 7.5, 1003, -2.0),
        (14, LONG_CODE, 1.0, 1004, 4.0),
        (15, EDGE_CODE, 2.0, 1005, 5.0),
    ]
    product_records = []
    for pid, code, price, seller_id, _delay in products:
        product_records.append(
            {
                "id": pid,
                "default_code": code,
                "name": f"Product {pid}",
                "type": "product",
                "uom_id": [1, "Units"],
                "standard_price": price,
                "seller_ids": [seller_id],
                "product_tmpl_id": [pid, f"Template {pid}"],
                "is_storable": True,
                "active": True,
            }
        )
    product_records.append(
        {
            "id": 16,
            "default_code": False,
            "name": "Uncoded",
            "type": "product",
            "uom_id": [1, "Units"],
            "standard_price": 9.0,
            "seller_ids": False,
            "product_tmpl_id": [16, "Template 16"],
            "is_storable": True,
            "active": True,
        }
    )
    ordered_on = (today - timedelta(days=5)).isoformat()
    quants = []
    shipments = []
    receipts = []
    purchase_orders = []
    purchase_lines = []
    sale_lines = []
    prices = []
    for offset, (pid, _code, _price, seller_id, delay) in enumerate(products):
        quants.append(
            {
                "id": 900 + offset,
                "product_id": [pid, f"Product {pid}"],
                "location_id": [101, "Stock"],
                "quantity": 5.0,
            }
        )
        shipments.append(
            {
                "id": 2000 + offset,
                "state": "done",
                "product_id": [pid, f"Product {pid}"],
                "location_id": [101, "Stock"],
                "location_dest_id": [201, "Customer"],
                "quantity": 2.0,
                "date": f"{today.isoformat()} 10:00:00",
                "purchase_line_id": False,
                "uom_id": [1, "Units"],
            }
        )
        purchase_orders.append(
            {
                "id": 500 + offset,
                "date_approve": False,
                "date_order": ordered_on,
                "partner_id": [51, VENDOR_NAME],
                "picking_type_id": [600, "IN/WH-1"],
                "state": "purchase",
            }
        )
        purchase_lines.append(
            {
                "id": 700 + offset,
                "product_id": [pid, f"Product {pid}"],
                "product_qty": 10.0,
                "qty_received": 1.0,
                "date_planned": today.isoformat(),
                "date_promised": False,
                "order_id": [500 + offset, f"PO-{offset}"],
                "uom_id": [1, "Units"],
                "move_ids": [3000 + offset],
            }
        )
        receipts.append(
            {
                "id": 2100 + offset,
                "state": "done",
                "product_id": [pid, f"Product {pid}"],
                "location_id": [301, "Supplier"],
                "location_dest_id": [101, "Stock"],
                "quantity": 1.0,
                "date": f"{today.isoformat()} 10:00:00",
                "purchase_line_id": [700 + offset, f"Line {offset}"],
                "uom_id": [1, "Units"],
            }
        )
        receipts.append(
            {
                "id": 3000 + offset,
                "state": "confirmed",
                "product_id": [pid, f"Product {pid}"],
                "location_id": [301, "Supplier"],
                "location_dest_id": [101, "Stock"],
                "quantity": 9.0,
                "date": f"{today.isoformat()} 10:00:00",
                "purchase_line_id": [700 + offset, f"Line {offset}"],
                "uom_id": [1, "Units"],
            }
        )
        sale_lines.append(
            {
                "id": 950 + offset,
                "order_id": [800, "SO-1"],
                "product_id": [pid, f"Product {pid}"],
                "product_uom_qty": 4.0,
                "qty_delivered": 1.0,
                "warehouse_id": [31, "WH-1"],
                "display_type": False,
                "product_uom_id": [1, "Units"],
                "move_ids": [3100 + offset],
            }
        )
        shipments.append(
            {
                "id": 3100 + offset,
                "state": "confirmed",
                "product_id": [pid, f"Product {pid}"],
                "location_id": [101, "Stock"],
                "location_dest_id": [201, "Customer"],
                "quantity": 3.0,
                "date": f"{today.isoformat()} 10:00:00",
                "purchase_line_id": False,
                "uom_id": [1, "Units"],
            }
        )
        prices.append(
            {
                "id": seller_id,
                "product_id": pid,
                "product_tmpl_id": pid,
                "partner_id": 51,
                "min_qty": 10.0,
                "delay": delay,
                "product_uom_id": [1, "Units"],
                "date_start": False,
                "date_end": False,
            }
        )
    return {
        "stock.quant": quants,
        "product.product": product_records,
        "stock.location": [
            {
                "id": 101,
                "warehouse_id": [31, "WH-1"],
                "usage": "internal",
                "active": True,
            },
            {
                "id": 201,
                "warehouse_id": [31, "WH-1"],
                "usage": "customer",
                "active": True,
            },
            {
                "id": 301,
                "warehouse_id": [31, "WH-1"],
                "usage": "supplier",
                "active": True,
            },
        ],
        "stock.warehouse": [
            {"id": 31, "code": SITE, "in_type_id": [600, "IN/WH-1"], "active": True}
        ],
        "stock.warehouse.orderpoint": [],
        "stock.move": shipments + receipts,
        "purchase.order.line": purchase_lines,
        "purchase.order": purchase_orders,
        "stock.picking.type": [{"id": 600, "warehouse_id": [31, "WH-1"]}],
        "res.partner": [{"id": 51, "ref": False, "name": VENDOR_NAME, "active": True}],
        "sale.order.line": sale_lines,
        "sale.order": [
            {
                "id": 800,
                "state": "sale",
                "commitment_date": today.isoformat(),
                "expected_date": False,
            }
        ],
        "res.company": [{"id": 1, "currency_id": [1, "USD"]}],
        "product.supplierinfo": prices,
        "uom.uom": [{"id": 1, "active": True, "factor": 1.0}],
    }


class _Server:
    def __init__(self, today):
        self.records = _records_for(today)

    def __call__(self, request):
        body = json.loads(request.content)
        service = body["params"]["service"]
        method = body["params"]["method"]
        args = body["params"]["args"]
        if service == "common" and method == "authenticate":
            assert args == [DB, LOGIN, API_KEY, {}]
            return self._ok(body, 9)
        assert service == "object" and method == "execute_kw"
        model = args[3]
        if args[4] == "fields_get":
            return self._ok(
                body,
                {
                    name: {"type": _field_type(name)}
                    for name in sorted(_FIELDS.get(model, set()))
                },
            )
        assert args[4] == "search_read"
        domain = args[5][0]
        fields = args[6]["fields"]
        known = _FIELDS.get(model, set())
        for field in fields:
            if field not in known:
                return self._error(body, f"unknown field {field} on {model}")
        for term in domain:
            if isinstance(term, list) and term and isinstance(term[0], str):
                if term[0].split(".")[0] not in known:
                    return self._error(body, f"unknown field {term[0]} on {model}")
        rows = []
        for record in self.records.get(model, []):
            if record.get("active") is False and not any(
                isinstance(term, list) and term and term[0].split(".")[0] == "active"
                for term in domain
            ):
                continue
            if not self._matches(record, model, domain):
                continue
            row = {"id": record["id"]}
            for field in fields:
                if field in record:
                    row[field] = record[field]
            rows.append(row)
        rows.sort(key=lambda row: row["id"])
        return self._ok(body, rows)

    def _lookup(self, model, record_id):
        for record in self.records.get(model, []):
            if record["id"] == record_id:
                return record
        return None

    @staticmethod
    def _comparable(value):
        if isinstance(value, (list, tuple)) and value and isinstance(value[0], int):
            return value[0]
        return value

    def _resolve(self, record, model, path):
        parts = path.split(".")
        value = record.get(parts[0])
        current_model = model
        previous = parts[0]
        for part in parts[1:]:
            related_model = _RELATIONS.get((current_model, previous))
            if related_model is None or value in (False, None):
                return None
            related = self._lookup(related_model, _ref(value))
            if related is None:
                return None
            value = related.get(part)
            current_model = related_model
            previous = part
        return self._comparable(value)

    def _matches(self, record, model, domain):
        stack = []
        for term in reversed(domain):
            if isinstance(term, str):
                if term == "|":
                    right = stack.pop()
                    left = stack.pop()
                    stack.append(left or right)
                elif term == "&":
                    right = stack.pop()
                    left = stack.pop()
                    stack.append(left and right)
                elif term == "!":
                    stack.append(not stack.pop())
                else:
                    raise AssertionError(f"unexpected domain operator {term!r}")
                continue
            assert len(term) == 3, f"unexpected domain term {term!r}"
            field, operator, expected = term
            if operator == "any":
                related_model = _RELATIONS.get((model, field))
                assert related_model is not None, f"unexpected any field {field!r}"
                move_ids = record.get(field) or []
                if not isinstance(move_ids, (list, tuple)):
                    move_ids = [move_ids]
                matched = False
                for item in move_ids:
                    related = self._lookup(related_model, _ref(item))
                    if related is not None and self._matches(
                        related, related_model, expected
                    ):
                        matched = True
                        break
                stack.append(matched)
                continue
            value = self._resolve(record, model, field)
            if operator == "=":
                stack.append(value == expected)
            elif operator == "!=":
                stack.append(value != expected)
            elif operator == "in":
                stack.append(value in expected)
            elif operator == "not in":
                stack.append(value not in expected)
            else:
                assert operator in (), f"unexpected operator {operator!r}"
        return all(stack)

    @staticmethod
    def _ok(body, result):
        return httpx.Response(
            200,
            json={"jsonrpc": "2.0", "id": body["id"], "result": result},
        )

    @staticmethod
    def _error(body, message):
        return httpx.Response(
            200,
            json={
                "jsonrpc": "2.0",
                "id": body["id"],
                "error": {"code": 2, "message": message},
            },
        )

    def client(self):
        return httpx.Client(transport=httpx.MockTransport(self))


def _run_odoo_sync(monkeypatch, server):
    monkeypatch.setenv("ODOO_BASE_URL", BASE_URL)
    monkeypatch.setenv("ODOO_DB", DB)
    monkeypatch.setenv("ODOO_LOGIN", LOGIN)
    monkeypatch.setenv("ODOO_API_KEY", API_KEY)
    monkeypatch.delenv("ODOO_CA_BUNDLE", raising=False)
    monkeypatch.delenv("ODOO_ALLOW_INSECURE", raising=False)
    with OdooClient(client=server.client()) as client:
        return run_odoo_sync(client=client, as_of=AS_OF)


def _get(client, path, params=None):
    response = client.get(path, params=params)
    assert response.status_code == 200, response.text
    return response.json()


def _alembic_config():
    cfg = AlembicConfig(os.path.join(_BACKEND_ROOT, "alembic.ini"))
    cfg.set_main_option("script_location", os.path.join(_BACKEND_ROOT, "migrations"))
    return cfg


def _revision():
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT version_num FROM alembic_version")
            return cur.fetchone()[0]
    finally:
        conn.close()


def _counts():
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            counts = {}
            for table in (
                "lead_time_observations",
                "open_purchase_lines",
                "supplier_terms",
            ):
                cur.execute(f"SELECT count(*) FROM {table}")
                counts[table] = cur.fetchone()[0]
            return counts
    finally:
        conn.close()


def _supplier_codes(table):
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute(
                f"SELECT DISTINCT supplier_code FROM {table} " "ORDER BY supplier_code"
            )
            return [row[0] for row in cur.fetchall()]
    finally:
        conn.close()


def _error_text(exc):
    parts = []
    seen = set()
    current = exc
    while current is not None and id(current) not in seen:
        seen.add(id(current))
        parts.append(str(current))
        current = current.__cause__ or current.__context__
    return " ".join(parts)


def _acumatica_feed(entity_set):
    if entity_set == "InventoryItem":
        return iter([{"InventoryID": 1, "InventoryCD": "AC-1", "StkItem": True}])
    if entity_set == "POLine":
        return iter(
            [
                {
                    "OrderType": "PO",
                    "OrderNbr": "PO-1",
                    "LineNbr": 1,
                    "InventoryID": 1,
                    "SiteID": 9,
                    "OrderDate": "2026-01-01",
                    "PromisedDate": "2026-01-10",
                    "BaseOpenQty": 5,
                    "LineType": "IN",
                }
            ]
        )
    if entity_set == "POReceiptLine":
        good = {
            "ReceiptType": "RCV",
            "ReceiptNbr": "RCV-1",
            "LineNbr": 1,
            "InventoryID": 1,
            "InvtMult": 1,
            "PONbr": "PO-1",
            "POType": "PO",
            "POLineNbr": 1,
            "ReceiptDate": "2026-01-06",
            "SiteID": 9,
            "VendorID": "7001",
        }
        missing = dict(good)
        missing["ReceiptNbr"] = "RCV-2"
        missing["LineNbr"] = 2
        del missing["VendorID"]
        return iter([good, missing])
    return iter(())


def test_issue2196_freeform(client, monkeypatch, caplog):
    today = datetime.now(UTC).date()
    server = _Server(today)
    assert len(VENDOR_NAME) > 64

    # A whole Odoo sync succeeds and logs the one warning.
    with caplog.at_level(logging.WARNING, logger="app.feed.odoo_client"):
        result = _run_odoo_sync(monkeypatch, server)
    warnings = [
        record
        for record in caplog.records
        if record.name == "app.feed.odoo_client" and record.levelno == logging.WARNING
    ]
    assert len(warnings) == 1
    message = warnings[0].getMessage()
    assert "left out" in message
    assert "1" in message
    assert LONG_CODE in message
    assert "supplier_terms" in result
    assert "inventory_items" in result
    caplog.clear()

    # The 65-character product is in none of the lists; the
    # 64-character one is in all of them.
    items = _get(client, "/api/inventory-items")
    assert {row["item_code"] for row in items} == KEPT_CODES

    item_sites = {row["item_code"]: row for row in _get(client, "/api/item-sites")}
    assert set(item_sites) == KEPT_CODES
    assert item_sites[GOOD]["unit_cost"] == 10.0
    assert item_sites[GOOD]["master_lead_time_days"] == 5.0
    assert item_sites[NEG_PRICE]["unit_cost"] is None
    assert item_sites[NEG_PRICE]["master_lead_time_days"] == 6.0
    assert item_sites[NEG_DELAY]["unit_cost"] == 7.5
    assert item_sites[NEG_DELAY]["master_lead_time_days"] is None
    assert item_sites[EDGE_CODE]["unit_cost"] == 2.0
    assert item_sites[EDGE_CODE]["master_lead_time_days"] == 5.0

    assert {row["item_code"] for row in _get(client, "/api/on-hand")} == KEPT_CODES
    assert {
        row["item_code"] for row in _get(client, "/api/demand-events")
    } == KEPT_CODES

    lead_times = _get(client, "/api/lead-time-observations")
    assert {row["item_code"] for row in lead_times} == KEPT_CODES
    assert {row["supplier_code"] for row in lead_times} == {VENDOR_NAME}
    filtered = _get(
        client, "/api/lead-time-observations", params={"supplier_code": VENDOR_NAME}
    )
    assert {row["item_code"] for row in filtered} == KEPT_CODES
    assert (
        client.get(
            "/api/lead-time-observations", params={"supplier_code": "x" * 256}
        ).status_code
        == 422
    )
    assert (
        client.get(
            "/api/lead-time-observations", params={"item_code": "x" * 65}
        ).status_code
        == 422
    )

    terms = {row["item_code"]: row for row in _get(client, "/api/supplier-terms")}
    assert set(terms) == KEPT_CODES
    assert {row["supplier_code"] for row in terms.values()} == {VENDOR_NAME}
    assert terms[GOOD]["lead_time_days"] == 5.0
    assert terms[NEG_PRICE]["lead_time_days"] == 6.0
    assert terms[NEG_DELAY]["lead_time_days"] is None
    assert terms[EDGE_CODE]["lead_time_days"] == 5.0
    filtered_terms = _get(
        client, "/api/supplier-terms", params={"supplier_code": VENDOR_NAME}
    )
    assert {row["item_code"] for row in filtered_terms} == KEPT_CODES
    assert (
        client.get(
            "/api/supplier-terms", params={"supplier_code": "x" * 256}
        ).status_code
        == 422
    )
    assert (
        client.get("/api/supplier-terms", params={"item_code": "x" * 65}).status_code
        == 422
    )

    conn = get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT item_code, supplier_code FROM open_purchase_lines "
                "ORDER BY item_code"
            )
            open_lines = cur.fetchall()
    finally:
        conn.close()
    assert {row[0] for row in open_lines} == KEPT_CODES
    assert {row[1] for row in open_lines} == {VENDOR_NAME}

    # The order-plan release body takes the whole name.
    OrderPlanReleaseIn(supplier_codes=[VENDOR_NAME])
    OrderPlanReleaseIn(
        supplier_codes=[VENDOR_NAME],
        top_ups=[
            {
                "supplier_code": VENDOR_NAME,
                "item_code": GOOD,
                "site_code": SITE,
            }
        ],
    )
    OrderPlanReleaseIn(supplier_codes=["x" * 255])
    with pytest.raises(ValidationError):
        OrderPlanReleaseIn(supplier_codes=["x" * 256])
    with pytest.raises(ValidationError):
        OrderPlanReleaseIn(
            supplier_codes=[VENDOR_NAME],
            top_ups=[
                {"supplier_code": VENDOR_NAME, "item_code": "x" * 65, "site_code": SITE}
            ],
        )

    # A downgrade with no value over 64 characters succeeds and
    # deletes no row; a code of exactly 64 characters stays whole.
    before_counts = _counts()
    assert all(count > 0 for count in before_counts.values())
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            for table in (
                "lead_time_observations",
                "open_purchase_lines",
                "supplier_terms",
            ):
                cur.execute(
                    f"UPDATE {table} SET supplier_code = left(supplier_code, 64) "
                    "WHERE length(supplier_code) > 64"
                )
        conn.commit()
    finally:
        conn.close()
    alembic_command.downgrade(_alembic_config(), "0058_parameter_writeback_pending")
    assert _revision() == "0058_parameter_writeback_pending"
    assert _counts() == before_counts
    for table in (
        "lead_time_observations",
        "open_purchase_lines",
        "supplier_terms",
    ):
        assert _supplier_codes(table) == [VENDOR_NAME[:64]]
    alembic_command.upgrade(_alembic_config(), "head")
    assert _revision() == CURRENT_HEAD

    # The next sync stores the whole name again.
    _run_odoo_sync(monkeypatch, server)
    for table in (
        "lead_time_observations",
        "open_purchase_lines",
        "supplier_terms",
    ):
        assert _supplier_codes(table) == [VENDOR_NAME]

    # A downgrade while the whole name is stored fails, leaves the
    # schema at the new head and changes no row.
    counts_before_failed = _counts()
    with pytest.raises(Exception) as excinfo:
        alembic_command.downgrade(_alembic_config(), "0058_parameter_writeback_pending")
    error_text = _error_text(excinfo.value)
    assert "supplier_code" in error_text
    assert "64" in error_text
    assert _revision() == CURRENT_HEAD
    assert _counts() == counts_before_failed
    for table in (
        "lead_time_observations",
        "open_purchase_lines",
        "supplier_terms",
    ):
        assert _supplier_codes(table) == [VENDOR_NAME]

    # All three tables are looked at before anything changes: with the
    # whole name left in only one of them, the downgrade still fails,
    # by the check and not by the type change, and changes no row.
    synced_tables = (
        "lead_time_observations",
        "open_purchase_lines",
        "supplier_terms",
    )
    for long_table in synced_tables:
        conn = get_connection()
        try:
            with conn.cursor() as cur:
                for table in synced_tables:
                    if table == long_table:
                        continue
                    cur.execute(
                        f"UPDATE {table} SET supplier_code = left(supplier_code, 64)"
                    )
            conn.commit()
        finally:
            conn.close()
        counts_before_one = _counts()
        with pytest.raises(Exception) as excinfo:
            alembic_command.downgrade(
                _alembic_config(), "0058_parameter_writeback_pending"
            )
        error_text = _error_text(excinfo.value)
        assert long_table in error_text, error_text
        assert "value too long" not in error_text, error_text
        assert _revision() == CURRENT_HEAD
        assert _counts() == counts_before_one
        assert _supplier_codes(long_table) == [VENDOR_NAME]
        _run_odoo_sync(monkeypatch, server)

    # After the failed downgrade, the next sync stores the whole name.
    _run_odoo_sync(monkeypatch, server)
    for table in (
        "lead_time_observations",
        "open_purchase_lines",
        "supplier_terms",
    ):
        assert _supplier_codes(table) == [VENDOR_NAME]

    # The Acumatica receipt line without a vendor is counted as
    # missing_vendor, and the other receipt is stored.
    class _Collect(logging.Handler):
        def __init__(self):
            super().__init__(level=logging.WARNING)
            self.records = []

        def emit(self, record):
            self.records.append(record)

    collector = _Collect()
    acumatica_logger = logging.getLogger("app.sync.acumatica")
    acumatica_logger.addHandler(collector)
    try:
        acumatica_result = run_acumatica_sync(
            iter_entities=_acumatica_feed, as_of="2026-01-10T00:00:00Z"
        )
    finally:
        acumatica_logger.removeHandler(collector)
    assert collector.records
    assert acumatica_result["skipped"]["missing_vendor"] == 1
    stored = [
        row
        for row in _get(client, "/api/lead-time-observations")
        if row["business_key"].startswith("RCV:")
    ]
    assert [row["business_key"] for row in stored] == ["RCV:RCV-1:1"]
    assert stored[0]["supplier_code"] == "7001"
