"""Issue #2194 proof: sold-out item-sites are reconciled from Odoo.

A stand-in Odoo server holds a small company, applies the domains it
is sent and leaves archived records out of its answers. Whole
``run_sync`` calls write to the database and the result is read
through ``GET /api/on-hand``, ``GET /api/item-sites`` and
``GET /api/stockout``: a sold-out item, a purchase-line-only pair and
a pair in another warehouse gain item-sites with zero on hand, a
non-storable item gains none, a pair another ERP holds keeps its
figures, a second sync refreshes a sold-out item and zeroes a
scrapped one while an archived item keeps its first-sync stock, a
refused sold-out read changes nothing, stock arriving between the
first two reads counts, and a read without pairs asks Odoo nothing.
"""

import json
from datetime import UTC, date, datetime, timedelta

import httpx
import psycopg2
import pytest

from app.db.connection import get_connection_params
from app.feed.odoo_client import OdooClient, OdooError
from app.sync.odoo import run_sync
from tests.factories import insert_item_site

BASE_URL = "https://odoo.acme.example"
DB = "acme_prod"
LOGIN = "aierp@acme.example"
API_KEY = "s3cret-odoo-api-key"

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
        "product_uom_id",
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
    ("sale.order.line", "order_id"): "sale.order",
    ("sale.order.line", "move_ids"): "stock.move",
    ("sale.order.line", "product_id"): "product.product",
    ("purchase.order", "partner_id"): "res.partner",
    ("purchase.order", "picking_type_id"): "stock.picking.type",
    ("stock.location", "warehouse_id"): "stock.warehouse",
    ("stock.warehouse", "in_type_id"): "stock.picking.type",
}

_PRODUCT_NAMES = {
    11: "Sold Out",
    12: "Purchase Only",
    13: "Warehouse Two",
    14: "Non Storable",
    15: "Held",
    16: "Stock",
    17: "Scrap",
    18: "Archived",
    19: "Sales Only",
}


def _field_type(name):
    if name in ("active", "display_type", "is_storable"):
        return "boolean"
    if name.endswith("_id"):
        return "many2one"
    if name in ("date_start", "date_end", "commitment_date", "expected_date"):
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


def _product(product_id, code, price, *, storable=True):
    return {
        "id": product_id,
        "default_code": code,
        "name": _PRODUCT_NAMES[product_id],
        "type": "product",
        "uom_id": [1, "Units"],
        "standard_price": price,
        "seller_ids": [1001],
        "product_tmpl_id": [product_id, _PRODUCT_NAMES[product_id]],
        "is_storable": storable,
        "active": True,
    }


def _orderpoint(record_id, product_id, warehouse_id, minimum, maximum):
    return {
        "id": record_id,
        "product_id": [product_id, _PRODUCT_NAMES[product_id]],
        "warehouse_id": [warehouse_id, "WH-1" if warehouse_id == 31 else "WH-2"],
        "product_min_qty": float(minimum),
        "product_max_qty": float(maximum),
        "active": True,
    }


def _records_for(today: date):
    moves = []
    move_id = 1000
    for product_id, source_id, dest_id in (
        (11, 101, 201),
        (13, 102, 202),
        (16, 101, 201),
        # SCRAP-1 (17) sells nothing: once its stock is scrapped, only
        # its stored item-site names it.
        (18, 101, 201),
    ):
        for offset in range(13, -1, -1):
            day = today - timedelta(days=offset)
            move_id += 1
            moves.append(
                {
                    "id": move_id,
                    "state": "done",
                    "product_id": [product_id, _PRODUCT_NAMES[product_id]],
                    "location_id": [source_id, "Stock"],
                    "location_dest_id": [dest_id, "Customers"],
                    "quantity": 2.0,
                    "date": f"{day.isoformat()} 10:00:00",
                    "purchase_line_id": False,
                    "uom_id": [1, "Units"],
                    "product_uom_id": [1, "Units"],
                }
            )
    for product_id, line_id, source_id, dest_id in (
        (11, 508, 401, 101),
        (16, 502, 401, 101),
        (13, 505, 402, 102),
    ):
        for offset in (8, 5, 2):
            day = today - timedelta(days=offset)
            move_id += 1
            moves.append(
                {
                    "id": move_id,
                    "state": "done",
                    "product_id": [product_id, _PRODUCT_NAMES[product_id]],
                    "location_id": [source_id, "Suppliers"],
                    "location_dest_id": [dest_id, "Stock"],
                    "quantity": 10.0,
                    "date": f"{day.isoformat()} 10:00:00",
                    "purchase_line_id": [line_id, "P00001"],
                    "uom_id": [1, "Units"],
                    "product_uom_id": [1, "Units"],
                }
            )
    planned = today + timedelta(days=7)
    ordered = today - timedelta(days=13)
    for pending_id, product_id, line_id, source_id, dest_id in (
        (9001, 12, 501, 401, 101),
        (9002, 16, 502, 401, 101),
        (9003, 13, 505, 402, 102),
        (9004, 15, 506, 401, 101),
        (9005, 14, 507, 401, 101),
        (9006, 11, 508, 401, 101),
        (9007, 19, 801, 101, 201),
    ):
        moves.append(
            {
                "id": pending_id,
                "state": "confirmed",
                "product_id": [product_id, _PRODUCT_NAMES[product_id]],
                "location_id": [source_id, "Suppliers"],
                "location_dest_id": [dest_id, "Stock"],
                "quantity": 10.0,
                "date": f"{planned.isoformat()} 10:00:00",
                "purchase_line_id": (
                    [line_id, "P00001"]
                    if line_id in (501, 502, 505, 506, 507, 508)
                    else False
                ),
                "uom_id": [1, "Units"],
                "product_uom_id": [1, "Units"],
            }
        )
    return {
        "stock.quant": [
            {
                "id": 901,
                "product_id": [16, _PRODUCT_NAMES[16]],
                "location_id": [101, "Stock"],
                "quantity": 10.0,
            },
            {
                "id": 902,
                "product_id": [17, _PRODUCT_NAMES[17]],
                "location_id": [101, "Stock"],
                "quantity": 8.0,
            },
            {
                "id": 903,
                "product_id": [18, _PRODUCT_NAMES[18]],
                "location_id": [101, "Stock"],
                "quantity": 7.0,
            },
        ],
        "product.product": [
            _product(11, "SOLDOUT-1", 12.5),
            _product(12, "PURCHASE-ONLY-1", 8.0),
            _product(13, "WH2-1", 20.0),
            _product(14, "NONSTORABLE-1", 3.0, storable=False),
            _product(15, "HELD-1", 99.0),
            _product(16, "STOCK-1", 15.0),
            _product(17, "SCRAP-1", 7.5),
            _product(18, "ARCHIVED-1", 11.0),
            _product(19, "SALES-ONLY-1", 6.0),
        ],
        "stock.location": [
            {"id": 101, "warehouse_id": [31, "WH-1"], "usage": "internal"},
            {"id": 102, "warehouse_id": [32, "WH-2"], "usage": "internal"},
            {"id": 201, "warehouse_id": [31, "WH-1"], "usage": "customer"},
            {"id": 202, "warehouse_id": [32, "WH-2"], "usage": "customer"},
            {"id": 401, "warehouse_id": [31, "WH-1"], "usage": "supplier"},
            {"id": 402, "warehouse_id": [32, "WH-2"], "usage": "supplier"},
        ],
        "stock.warehouse": [
            {"id": 31, "code": "WH-1", "in_type_id": [301, "Receipts"], "active": True},
            {"id": 32, "code": "WH-2", "in_type_id": [302, "Receipts"], "active": True},
        ],
        "stock.warehouse.orderpoint": [
            _orderpoint(1, 11, 31, 10, 30),
            _orderpoint(2, 12, 31, 5, 25),
            _orderpoint(3, 13, 32, 4, 20),
            _orderpoint(4, 14, 31, 5, 20),
            _orderpoint(5, 15, 31, 9, 27),
            _orderpoint(6, 16, 31, 6, 18),
            _orderpoint(7, 17, 31, 3, 15),
            _orderpoint(8, 18, 31, 2, 10),
            _orderpoint(9, 19, 31, 7, 21),
        ],
        "stock.move": moves,
        "purchase.order.line": [
            {
                "id": 501,
                "product_id": [12, _PRODUCT_NAMES[12]],
                "product_qty": 10.0,
                "qty_received": 0.0,
                "date_planned": planned.isoformat(),
                "date_promised": False,
                "order_id": [401, "P00001"],
                "uom_id": [1, "Units"],
                "move_ids": [9001],
            },
            {
                "id": 502,
                "product_id": [16, _PRODUCT_NAMES[16]],
                "product_qty": 10.0,
                "qty_received": 10.0,
                "date_planned": ordered.isoformat(),
                "date_promised": False,
                "order_id": [401, "P00001"],
                "uom_id": [1, "Units"],
                "move_ids": [9002],
            },
            {
                "id": 505,
                "product_id": [13, _PRODUCT_NAMES[13]],
                "product_qty": 10.0,
                "qty_received": 10.0,
                "date_planned": ordered.isoformat(),
                "date_promised": False,
                "order_id": [402, "P00002"],
                "uom_id": [1, "Units"],
                "move_ids": [9003],
            },
            {
                "id": 506,
                "product_id": [15, _PRODUCT_NAMES[15]],
                "product_qty": 10.0,
                "qty_received": 0.0,
                "date_planned": planned.isoformat(),
                "date_promised": False,
                "order_id": [401, "P00001"],
                "uom_id": [1, "Units"],
                "move_ids": [9004],
            },
            {
                "id": 507,
                "product_id": [14, _PRODUCT_NAMES[14]],
                "product_qty": 5.0,
                "qty_received": 0.0,
                "date_planned": planned.isoformat(),
                "date_promised": False,
                "order_id": [401, "P00001"],
                "uom_id": [1, "Units"],
                "move_ids": [9005],
            },
            {
                "id": 508,
                "product_id": [11, _PRODUCT_NAMES[11]],
                "product_qty": 10.0,
                "qty_received": 10.0,
                "date_planned": ordered.isoformat(),
                "date_promised": False,
                "order_id": [401, "P00001"],
                "uom_id": [1, "Units"],
                "move_ids": [9006],
            },
        ],
        "purchase.order": [
            {
                "id": 401,
                "date_approve": False,
                "date_order": ordered.isoformat(),
                "partner_id": [601, "Vendor One"],
                "picking_type_id": [301, "Receipts"],
                "state": "purchase",
            },
            {
                "id": 402,
                "date_approve": False,
                "date_order": ordered.isoformat(),
                "partner_id": [601, "Vendor One"],
                "picking_type_id": [302, "Receipts"],
                "state": "purchase",
            },
        ],
        "stock.picking.type": [
            {"id": 301, "warehouse_id": [31, "WH-1"]},
            {"id": 302, "warehouse_id": [32, "WH-2"]},
        ],
        "res.partner": [
            {"id": 601, "ref": "VEN-1", "name": "Vendor One", "active": True}
        ],
        "sale.order.line": [
            {
                "id": 801,
                "order_id": [701, "S00001"],
                "product_id": [19, _PRODUCT_NAMES[19]],
                "product_uom_qty": 5.0,
                "qty_delivered": 0.0,
                "warehouse_id": [31, "WH-1"],
                "display_type": False,
                "product_uom_id": [1, "Units"],
                "move_ids": [9007],
            }
        ],
        "sale.order": [
            {
                "id": 701,
                "state": "sale",
                "commitment_date": f"{(today + timedelta(days=10)).isoformat()} 09:00:00",
                "expected_date": False,
            }
        ],
        "res.company": [{"id": 1, "currency_id": [1, "USD"]}],
        "product.supplierinfo": [
            {
                "id": 1001,
                "product_id": [11, _PRODUCT_NAMES[11]],
                "product_tmpl_id": [11, _PRODUCT_NAMES[11]],
                "partner_id": [601, "Vendor One"],
                "min_qty": 10.0,
                "delay": 5.0,
                "product_uom_id": [1, "Units"],
                "date_start": False,
                "date_end": False,
            }
        ],
        "uom.uom": [{"id": 1, "active": True, "factor": 1.0}],
    }


class _Server:
    """A stand-in Odoo server for Odoo 20, answering through MockTransport."""

    def __init__(self, today: date):
        self.records = _records_for(today)
        self.refuse_code_reads = False
        self.arrival_pending = False
        self.calls = []

    def client(self):
        return httpx.Client(transport=httpx.MockTransport(self))

    def set_product_price(self, product_id, price):
        for record in self.records["product.product"]:
            if record["id"] == product_id:
                record["standard_price"] = price

    def set_orderpoint(self, product_id, warehouse_id, minimum, maximum):
        for record in self.records["stock.warehouse.orderpoint"]:
            if (
                _ref(record["product_id"]) == product_id
                and _ref(record["warehouse_id"]) == warehouse_id
            ):
                record["product_min_qty"] = float(minimum)
                record["product_max_qty"] = float(maximum)

    def remove_quants_for(self, product_id):
        self.records["stock.quant"] = [
            record
            for record in self.records["stock.quant"]
            if _ref(record["product_id"]) != product_id
        ]

    def set_product_active(self, product_id, active):
        for record in self.records["product.product"]:
            if record["id"] == product_id:
                record["active"] = active

    def _error(self, body, reason):
        return httpx.Response(
            200,
            content=json.dumps(
                {
                    "jsonrpc": "2.0",
                    "id": body["id"],
                    "error": {"code": 100, "message": reason},
                }
            ).encode("utf-8"),
            headers={"Content-Type": "application/json"},
        )

    def _ok(self, body, result):
        return httpx.Response(
            200,
            content=json.dumps(
                {"jsonrpc": "2.0", "id": body["id"], "result": result}
            ).encode("utf-8"),
            headers={"Content-Type": "application/json"},
        )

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
        self.calls.append((model, args[4]))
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
        if self.refuse_code_reads and (
            (
                model == "product.product"
                and any(
                    isinstance(term, list) and term and term[0] == "default_code"
                    for term in domain
                )
            )
            or (
                model == "stock.warehouse"
                and any(
                    isinstance(term, list) and term and term[0] == "code"
                    for term in domain
                )
            )
        ):
            return self._error(body, f"refusing the {model} code read")
        known = _FIELDS.get(model, set())
        for field in fields:
            if field not in known:
                return self._error(body, f"unknown field {field} on {model}")
        for term in domain:
            if isinstance(term, list) and term and isinstance(term[0], str):
                if term[0].split(".")[0] not in known:
                    return self._error(body, f"unknown field {term[0]} on {model}")
        if model == "stock.quant" and "quantity" in fields and self.arrival_pending:
            self.arrival_pending = False
            self.records["stock.quant"].append(
                {
                    "id": 999,
                    "product_id": [11, _PRODUCT_NAMES[11]],
                    "location_id": [101, "Stock"],
                    "quantity": 50.0,
                }
            )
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
            assert (
                isinstance(term, list) and len(term) == 3
            ), f"unexpected domain term {term!r}"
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


def _as_of(day: date) -> str:
    return datetime(day.year, day.month, day.day, tzinfo=UTC).strftime(
        "%Y-%m-%dT%H:%M:%SZ"
    )


def _run_sync(monkeypatch, server, as_of):
    monkeypatch.setenv("ODOO_BASE_URL", BASE_URL)
    monkeypatch.setenv("ODOO_DB", DB)
    monkeypatch.setenv("ODOO_LOGIN", LOGIN)
    monkeypatch.setenv("ODOO_API_KEY", API_KEY)
    monkeypatch.delenv("ODOO_CA_BUNDLE", raising=False)
    monkeypatch.delenv("ODOO_ALLOW_INSECURE", raising=False)
    with OdooClient(client=server.client()) as client:
        return run_sync(client=client, as_of=as_of)


def _item_sites(client):
    response = client.get("/api/item-sites", params={"limit": 1000})
    assert response.status_code == 200, response.text
    return {(row["item_code"], row["site_code"]): row for row in response.json()}


def _on_hand(client):
    response = client.get("/api/on-hand", params={"limit": 1000})
    assert response.status_code == 200, response.text
    rows = {}
    for row in response.json():
        if isinstance(row.get("as_of"), str) and row["as_of"].endswith("+00:00"):
            row["as_of"] = row["as_of"][:-6] + "Z"
        rows[(row["item_code"], row["site_code"])] = row
    return rows


def _stockout_pairs(client):
    response = client.get("/api/stockout", params={"limit": 1000})
    assert response.status_code == 200, response.text
    return {(row["item_code"], row["site_code"]) for row in response.json()}


def _assert_item_site(
    sites,
    item_code,
    site_code,
    *,
    unit_cost,
    reorder_point,
    max_qty,
    order_qty,
    lead_time,
):
    row = sites[(item_code, site_code)]
    assert row["unit_cost"] == unit_cost
    assert row["reorder_point"] == reorder_point
    assert row["max_qty"] == max_qty
    assert row["order_qty"] == order_qty
    assert row["master_lead_time_days"] == lead_time
    assert row["safety_stock"] is None
    assert row["source_system"] == "odoo"


def test_issue2194_freeform(client, monkeypatch):
    today = datetime.now(UTC).date()
    as_of_1 = _as_of(today)
    as_of_2 = _as_of(today + timedelta(days=1))
    as_of_refused = _as_of(today + timedelta(days=2))
    as_of_3 = _as_of(today + timedelta(days=3))

    conn = psycopg2.connect(**get_connection_params())
    try:
        with conn.cursor() as cur:
            insert_item_site(
                cur,
                "HELD-1",
                "WH-1",
                tag="2194",
                unit_cost=42.0,
                reorder_point=9.0,
                max_qty=27.0,
                order_qty=18.0,
                master_lead_time_days=4.0,
                source_system="acumatica",
            )
        conn.commit()
    finally:
        conn.close()

    server = _Server(today)

    # First sync: sold-out, purchase-only, other-warehouse and
    # sales-only pairs gain item-sites with zero on hand.
    _run_sync(monkeypatch, server, as_of_1)
    sites = _item_sites(client)
    hand = _on_hand(client)
    assert ("SOLDOUT-1", "WH-1") in _stockout_pairs(client)
    _assert_item_site(
        sites,
        "SOLDOUT-1",
        "WH-1",
        unit_cost=12.5,
        reorder_point=10.0,
        max_qty=30.0,
        order_qty=20.0,
        lead_time=5.0,
    )
    assert hand[("SOLDOUT-1", "WH-1")]["quantity_on_hand"] == 0.0
    assert hand[("SOLDOUT-1", "WH-1")]["as_of"] == as_of_1
    _assert_item_site(
        sites,
        "PURCHASE-ONLY-1",
        "WH-1",
        unit_cost=8.0,
        reorder_point=5.0,
        max_qty=25.0,
        order_qty=20.0,
        lead_time=5.0,
    )
    assert hand[("PURCHASE-ONLY-1", "WH-1")]["quantity_on_hand"] == 0.0
    assert hand[("PURCHASE-ONLY-1", "WH-1")]["as_of"] == as_of_1
    _assert_item_site(
        sites,
        "WH2-1",
        "WH-2",
        unit_cost=20.0,
        reorder_point=4.0,
        max_qty=20.0,
        order_qty=16.0,
        lead_time=5.0,
    )
    assert hand[("WH2-1", "WH-2")]["quantity_on_hand"] == 0.0
    assert hand[("WH2-1", "WH-2")]["as_of"] == as_of_1
    _assert_item_site(
        sites,
        "SALES-ONLY-1",
        "WH-1",
        unit_cost=6.0,
        reorder_point=7.0,
        max_qty=21.0,
        order_qty=14.0,
        lead_time=5.0,
    )
    assert hand[("SALES-ONLY-1", "WH-1")]["quantity_on_hand"] == 0.0
    assert hand[("SALES-ONLY-1", "WH-1")]["as_of"] == as_of_1
    assert ("NONSTORABLE-1", "WH-1") not in sites
    assert ("NONSTORABLE-1", "WH-1") not in hand
    held = sites[("HELD-1", "WH-1")]
    assert held["source_system"] == "acumatica"
    assert held["unit_cost"] == 42.0
    assert held["reorder_point"] == 9.0
    assert held["max_qty"] == 27.0
    assert held["order_qty"] == 18.0
    assert held["master_lead_time_days"] == 4.0
    assert ("HELD-1", "WH-1") not in hand
    assert hand[("STOCK-1", "WH-1")]["quantity_on_hand"] == 10.0
    assert hand[("SCRAP-1", "WH-1")]["quantity_on_hand"] == 8.0
    assert hand[("ARCHIVED-1", "WH-1")]["quantity_on_hand"] == 7.0
    # Exactly the pairs Odoo has: no item lands in a warehouse it was
    # not named for.
    assert {pair for pair, row in sites.items() if row["source_system"] == "odoo"} == {
        ("STOCK-1", "WH-1"),
        ("SCRAP-1", "WH-1"),
        ("ARCHIVED-1", "WH-1"),
        ("SOLDOUT-1", "WH-1"),
        ("PURCHASE-ONLY-1", "WH-1"),
        ("WH2-1", "WH-2"),
        ("SALES-ONLY-1", "WH-1"),
    }

    # Second sync: STOCK-1 sells out with a new cost and reorder
    # rule, SCRAP-1 is scrapped, and ARCHIVED-1 is archived.
    server.set_product_price(16, 18.5)
    server.set_orderpoint(16, 31, 12, 36)
    server.remove_quants_for(16)
    server.remove_quants_for(17)
    server.set_product_active(18, False)
    _run_sync(monkeypatch, server, as_of_2)
    sites = _item_sites(client)
    hand = _on_hand(client)
    _assert_item_site(
        sites,
        "STOCK-1",
        "WH-1",
        unit_cost=18.5,
        reorder_point=12.0,
        max_qty=36.0,
        order_qty=24.0,
        lead_time=5.0,
    )
    assert hand[("STOCK-1", "WH-1")]["quantity_on_hand"] == 0.0
    assert hand[("STOCK-1", "WH-1")]["as_of"] == as_of_2
    assert ("STOCK-1", "WH-1") in _stockout_pairs(client)
    assert hand[("SCRAP-1", "WH-1")]["quantity_on_hand"] == 0.0
    assert hand[("SCRAP-1", "WH-1")]["as_of"] == as_of_2
    assert hand[("ARCHIVED-1", "WH-1")]["quantity_on_hand"] == 7.0
    assert hand[("ARCHIVED-1", "WH-1")]["as_of"] == as_of_1
    archived = sites[("ARCHIVED-1", "WH-1")]
    assert archived["unit_cost"] == 11.0
    assert archived["reorder_point"] == 2.0
    assert archived["max_qty"] == 10.0
    assert sites[("HELD-1", "WH-1")]["unit_cost"] == 42.0

    # A sync in which Odoo refuses the new read changes nothing.
    before_sites = _item_sites(client)
    before_hand = _on_hand(client)
    server.refuse_code_reads = True
    with pytest.raises(OdooError):
        _run_sync(monkeypatch, server, as_of_refused)
    server.refuse_code_reads = False
    assert _item_sites(client) == before_sites
    assert _on_hand(client) == before_hand

    # Stock arriving between the first two reads counts: the
    # sold-out pair keeps its on-hand row and leaves the stockout list.
    server.arrival_pending = True
    _run_sync(monkeypatch, server, as_of_3)
    hand = _on_hand(client)
    assert hand[("SOLDOUT-1", "WH-1")]["quantity_on_hand"] == 50.0
    assert hand[("SOLDOUT-1", "WH-1")]["as_of"] == as_of_3
    assert ("SOLDOUT-1", "WH-1") not in _stockout_pairs(client)
    assert hand[("STOCK-1", "WH-1")]["quantity_on_hand"] == 0.0
    assert hand[("STOCK-1", "WH-1")]["as_of"] == as_of_3

    # A duplicate storable product for one code, and then a duplicate
    # warehouse for one code, are ambiguous: each sync raises and
    # changes nothing, rather than picking a record.
    duplicate_product = dict(
        next(
            record for record in server.records["product.product"] if record["id"] == 16
        )
    )
    duplicate_product["id"] = 99
    server.records["product.product"].append(duplicate_product)
    before_sites = _item_sites(client)
    before_hand = _on_hand(client)
    with pytest.raises(OdooError):
        _run_sync(monkeypatch, server, _as_of(today + timedelta(days=4)))
    assert _item_sites(client) == before_sites
    assert _on_hand(client) == before_hand
    server.records["product.product"].remove(duplicate_product)
    duplicate_warehouse = dict(
        next(
            record for record in server.records["stock.warehouse"] if record["id"] == 31
        )
    )
    duplicate_warehouse["id"] = 99
    server.records["stock.warehouse"].append(duplicate_warehouse)
    with pytest.raises(OdooError):
        _run_sync(monkeypatch, server, _as_of(today + timedelta(days=5)))
    assert _item_sites(client) == before_sites
    assert _on_hand(client) == before_hand
    server.records["stock.warehouse"].remove(duplicate_warehouse)

    # Without a pair there is no request, and the answer is [].
    calls_before = len(server.calls)
    with OdooClient(client=server.client()) as odoo:
        assert odoo.read_sold_out_item_sites(set()) == []
    assert server.calls[calls_before:] == []
