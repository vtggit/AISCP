"""Issue #2202 proof: promised dates for lead-time observations.

A stand-in Odoo server holds confirmed orders of two vendors, with
days counted back from today. Two whole syncs read them: first from
a server whose order lines have no ``date_promised`` and that
refuses a read naming it, then from one that has the field. After
the first sync the promised date is the planned date, null for a
line with no date, and a promise on the order day counts only as a
default. After the second the promised date stands in its place,
whether the planned date moved later or earlier, a line with no
promised date keeps its planned one, and the performance rates
follow. An open line still stores its planned date.
"""

import json
from datetime import date, timedelta
from uuid import uuid4

import httpx

from app.feed.odoo_client import OdooClient
from app.repositories.open_purchase_lines_postgres_repository import (
    OpenPurchaseLinePostgresRepository,
)
from app.sync.odoo import run_sync

BASE_URL = "https://odoo.acme.example"
LOGIN = "aierp@acme.example"
API_KEY = "s3cret-odoo-api-key"
_SENTINEL = object()

_BASE_FIELDS = {
    "stock.quant": {"id", "product_id", "location_id", "quantity"},
    "product.product": {
        "id",
        "default_code",
        "name",
        "type",
        "uom_id",
        "standard_price",
        "seller_ids",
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
    ("stock.location", "warehouse_id"): "stock.warehouse",
    ("stock.move", "location_id"): "stock.location",
    ("stock.move", "location_dest_id"): "stock.location",
    ("purchase.order.line", "order_id"): "purchase.order",
    ("purchase.order.line", "move_ids"): "stock.move",
    ("purchase.order.line", "product_id"): "product.product",
    ("purchase.order", "partner_id"): "res.partner",
    ("purchase.order", "picking_type_id"): "stock.picking.type",
    ("stock.warehouse", "in_type_id"): "stock.picking.type",
    ("sale.order.line", "order_id"): "sale.order",
    ("sale.order.line", "move_ids"): "stock.move",
    ("sale.order.line", "product_id"): "product.product",
    ("product.supplierinfo", "product_id"): "product.product",
    ("product.supplierinfo", "partner_id"): "res.partner",
}


def _field_names(has_promised, model):
    names = set(_BASE_FIELDS.get(model, set()))
    if has_promised and model == "purchase.order.line":
        names.add("date_promised")
    return names


def _ref_id(value):
    if isinstance(value, (list, tuple)) and value and isinstance(value[0], int):
        return value[0]
    if isinstance(value, int) and not isinstance(value, bool):
        return value
    return None


class _Server:
    """A stand-in Odoo server answering through MockTransport."""

    def __init__(self, db, records, has_promised):
        self.db = db
        self.records = records
        self.has_promised = has_promised
        self.fields_get_calls: dict[str, int] = {}
        self.search_calls: list[dict] = []

    def client(self):
        return httpx.Client(transport=httpx.MockTransport(self))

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
            assert args == [self.db, LOGIN, API_KEY, {}]
            return self._ok(body, 9)
        assert service == "object" and method == "execute_kw"
        model = args[3]
        if args[4] == "fields_get":
            self.fields_get_calls[model] = self.fields_get_calls.get(model, 0) + 1
            return self._ok(
                body,
                {
                    name: {"type": "many2one" if name.endswith("_id") else "char"}
                    for name in sorted(_field_names(self.has_promised, model))
                },
            )
        assert args[4] == "search_read", f"unexpected method {args[4]}"
        domain = args[5][0]
        fields = args[6]["fields"]
        self.search_calls.append(
            {"model": model, "domain": domain, "fields": list(fields)}
        )
        known = _field_names(self.has_promised, model)
        for field in fields:
            if field not in known:
                return self._error(body, f"unknown field {field} on {model}")
        rows = []
        for record in self.records.get(model, []):
            if record.get("active") is False and not any(
                isinstance(term, list) and term and term[0] == "active"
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
            related = self._lookup(related_model, _ref_id(value))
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
                    related = self._lookup(related_model, _ref_id(item))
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
            elif operator == ">":
                stack.append(value > expected)
            elif operator == ">=":
                stack.append(value >= expected)
            elif operator == "<":
                stack.append(value < expected)
            elif operator == "<=":
                stack.append(value <= expected)
            else:
                raise AssertionError(f"unexpected operator {operator!r}")
        return all(stack)


def _run_sync(monkeypatch, server, as_of):
    monkeypatch.setenv("ODOO_BASE_URL", BASE_URL)
    monkeypatch.setenv("ODOO_DB", server.db)
    monkeypatch.setenv("ODOO_LOGIN", LOGIN)
    monkeypatch.setenv("ODOO_API_KEY", API_KEY)
    monkeypatch.delenv("ODOO_CA_BUNDLE", raising=False)
    monkeypatch.delenv("ODOO_ALLOW_INSECURE", raising=False)
    with OdooClient(client=server.client()) as client:
        return run_sync(client=client, as_of=as_of)


def _get(client, path, params=None):
    response = client.get(path, params=params)
    assert response.status_code == 200, response.text
    return response.json()


def _observations(client):
    rows = _get(client, "/api/lead-time-observations", params={"limit": 100})
    return {row["business_key"]: row for row in rows}


def _performance(client, anchor):
    payload = _get(
        client,
        "/api/suppliers/performance",
        params={"as_of": anchor.isoformat()},
    )
    return {entry["supplier_code"]: entry for entry in payload["suppliers"]}


def _open_by_key():
    return {
        row["business_key"]: row
        for row in OpenPurchaseLinePostgresRepository().list_latest()
    }


def _line_read_fields(server):
    for call in server.search_calls:
        if call["model"] == "purchase.order.line" and call["domain"] == [
            ["id", "in", [501, 502, 503, 504, 505]]
        ]:
            return call["fields"]
    raise AssertionError("no purchase-line read over the receipt lines")


def test_issue2202_freeform(client, monkeypatch):
    tag = uuid4().hex[:8]
    db = f"acme-2202-{tag}"
    site = f"WH-2202-{tag}"
    supplier_a = f"SUP-A-2202-{tag}"
    supplier_b = f"SUP-B-2202-{tag}"
    anchor = date.today()

    def day(offset):
        return anchor + timedelta(days=offset)

    def item(product_id):
        return f"I-2202-{tag}-{product_id}"

    def stamp(d):
        return f"{d.isoformat()} 10:00:00"

    def order_record(order_id, partner_id):
        return {
            "id": order_id,
            "name": f"P2202-{tag}-{order_id}",
            "date_approve": day(-20).isoformat(),
            "date_order": day(-22).isoformat(),
            "partner_id": [partner_id, f"Vendor {partner_id}"],
            "picking_type_id": [601, "Receipts"],
            "state": "purchase",
        }

    def receipt_move(move_id, product_id, received_offset, line_id):
        return {
            "id": move_id,
            "state": "done",
            "product_id": [product_id, item(product_id)],
            "location_id": [301, "Supplier"],
            "location_dest_id": [101, "WH/Stock"],
            "quantity": 10.0,
            "date": stamp(day(received_offset)),
            "purchase_line_id": [line_id, f"Line {line_id}"],
            "uom_id": [1, "Units"],
        }

    def receipt_line(line_id, product_id, order_id, move_id, planned, promised):
        record = {
            "id": line_id,
            "product_id": [product_id, item(product_id)],
            "product_qty": 10.0,
            "qty_received": 10.0,
            "date_planned": planned,
            "order_id": [order_id, f"P2202-{tag}-{order_id}"],
            "uom_id": [1, "Units"],
            "move_ids": [move_id],
        }
        if promised is not _SENTINEL:
            record["date_promised"] = promised
        return record

    def records(has_promised):
        if has_promised:
            lines = [
                receipt_line(
                    501, 11, 401, 9001, day(-4).isoformat(), day(-12).isoformat()
                ),
                receipt_line(
                    502, 12, 402, 9002, day(-13).isoformat(), day(-10).isoformat()
                ),
                receipt_line(503, 13, 403, 9003, day(-8).isoformat(), "2026-02-30"),
                receipt_line(504, 14, 404, 9004, False, False),
                receipt_line(
                    505, 15, 405, 9005, day(-20).isoformat(), day(-10).isoformat()
                ),
                {
                    "id": 606,
                    "product_id": [16, item(16)],
                    "product_qty": 10.0,
                    "qty_received": 0.0,
                    "date_planned": day(-5).isoformat(),
                    "date_promised": day(-7).isoformat(),
                    "order_id": [406, f"P2202-{tag}-406"],
                    "uom_id": [1, "Units"],
                    "move_ids": [9101],
                },
            ]
        else:
            lines = [
                receipt_line(501, 11, 401, 9001, day(-10).isoformat(), _SENTINEL),
                receipt_line(502, 12, 402, 9002, day(-10).isoformat(), _SENTINEL),
                receipt_line(503, 13, 403, 9003, day(-8).isoformat(), _SENTINEL),
                receipt_line(504, 14, 404, 9004, False, _SENTINEL),
                receipt_line(505, 15, 405, 9005, day(-20).isoformat(), _SENTINEL),
                {
                    "id": 606,
                    "product_id": [16, item(16)],
                    "product_qty": 10.0,
                    "qty_received": 0.0,
                    "date_planned": day(-5).isoformat(),
                    "order_id": [406, f"P2202-{tag}-406"],
                    "uom_id": [1, "Units"],
                    "move_ids": [9101],
                },
            ]
        return {
            "stock.quant": [
                {
                    "id": 900 + product_id,
                    "product_id": [product_id, item(product_id)],
                    "location_id": [101, "WH/Stock"],
                    "quantity": 5.0,
                }
                for product_id in range(11, 17)
            ],
            "product.product": [
                {
                    "id": product_id,
                    "default_code": item(product_id),
                    "name": item(product_id),
                    "type": "product",
                    "uom_id": [1, "Units"],
                    "standard_price": 2.0,
                    "seller_ids": [],
                    "product_tmpl_id": [product_id, item(product_id)],
                    "is_storable": True,
                    "active": True,
                }
                for product_id in range(11, 17)
            ],
            "stock.location": [
                {
                    "id": 101,
                    "warehouse_id": [31, site],
                    "usage": "internal",
                    "active": True,
                },
                {
                    "id": 201,
                    "warehouse_id": [31, site],
                    "usage": "customer",
                    "active": True,
                },
                {
                    "id": 301,
                    "warehouse_id": [31, site],
                    "usage": "supplier",
                    "active": True,
                },
            ],
            "stock.warehouse": [
                {
                    "id": 31,
                    "code": site,
                    "in_type_id": [601, "Receipts"],
                    "active": True,
                }
            ],
            "stock.warehouse.orderpoint": [],
            "stock.move": [
                receipt_move(9001, 11, -11, 501),
                receipt_move(9002, 12, -11, 502),
                receipt_move(9003, 13, -9, 503),
                receipt_move(9004, 14, -9, 504),
                receipt_move(9005, 15, -11, 505),
                {
                    "id": 9101,
                    "state": "confirmed",
                    "product_id": [16, item(16)],
                    "location_id": [301, "Supplier"],
                    "location_dest_id": [101, "WH/Stock"],
                    "quantity": 10.0,
                    "date": stamp(day(-4)),
                    "purchase_line_id": [606, "Line 606"],
                    "uom_id": [1, "Units"],
                },
            ],
            "purchase.order.line": lines,
            "purchase.order": [
                order_record(401, 61),
                order_record(402, 62),
                order_record(403, 62),
                order_record(404, 62),
                order_record(405, 61),
                order_record(406, 61),
            ],
            "stock.picking.type": [{"id": 601, "warehouse_id": [31, site]}],
            "res.partner": [
                {"id": 61, "ref": supplier_a, "name": "Vendor A", "active": True},
                {"id": 62, "ref": supplier_b, "name": "Vendor B", "active": True},
            ],
            "sale.order.line": [],
            "sale.order": [],
            "res.company": [{"id": 1, "currency_id": [1, "USD"]}],
            "product.supplierinfo": [],
            "uom.uom": [{"id": 1, "active": True, "factor": 1.0}],
        }

    as_of = f"{anchor.isoformat()}T00:00:00Z"

    first = _Server(db, records(has_promised=False), has_promised=False)
    _run_sync(monkeypatch, first, as_of)
    assert first.fields_get_calls["purchase.order.line"] == 1
    assert _line_read_fields(first) == ["order_id", "date_planned"]

    by_move = _observations(client)
    assert set(by_move) == {
        f"odoo:{db}:stock.move:{move_id}" for move_id in range(9001, 9006)
    }
    expected_first = {
        9001: day(-10),
        9002: day(-10),
        9003: day(-8),
        9004: None,
        9005: day(-20),
    }
    for move_id, promised in expected_first.items():
        row = by_move[f"odoo:{db}:stock.move:{move_id}"]
        assert row["ordered_on"] == day(-20).isoformat()
        assert row["promised_on"] == (
            promised.isoformat() if promised is not None else None
        )

    first_performance = _performance(client, anchor)
    assert first_performance[supplier_a]["receipts"] == 2
    assert first_performance[supplier_a]["with_promise"] == 1
    assert first_performance[supplier_a]["default_promise"] == 1
    assert first_performance[supplier_a]["on_time"] == 1
    assert first_performance[supplier_a]["late"] == 0
    assert first_performance[supplier_a]["on_time_rate"] == 1.0
    assert first_performance[supplier_b]["receipts"] == 3
    assert first_performance[supplier_b]["with_promise"] == 2
    assert first_performance[supplier_b]["default_promise"] == 0
    assert first_performance[supplier_b]["on_time"] == 2
    assert first_performance[supplier_b]["late"] == 0
    assert first_performance[supplier_b]["on_time_rate"] == 1.0

    assert _open_by_key()[f"odoo:{db}:purchase.order.line:606"]["promised_on"] == day(
        -5
    )

    second = _Server(db, records(has_promised=True), has_promised=True)
    _run_sync(monkeypatch, second, as_of)
    assert second.fields_get_calls["purchase.order.line"] == 1
    assert _line_read_fields(second) == [
        "order_id",
        "date_planned",
        "date_promised",
    ]

    by_move = _observations(client)
    assert set(by_move) == {
        f"odoo:{db}:stock.move:{move_id}" for move_id in range(9001, 9006)
    }
    expected_second = {
        9001: day(-12),
        9002: day(-10),
        9003: day(-8),
        9004: None,
        9005: day(-10),
    }
    for move_id, promised in expected_second.items():
        row = by_move[f"odoo:{db}:stock.move:{move_id}"]
        assert row["promised_on"] == (
            promised.isoformat() if promised is not None else None
        )

    second_performance = _performance(client, anchor)
    assert second_performance[supplier_a]["receipts"] == 2
    assert second_performance[supplier_a]["with_promise"] == 2
    assert second_performance[supplier_a]["default_promise"] == 0
    assert second_performance[supplier_a]["on_time"] == 1
    assert second_performance[supplier_a]["late"] == 1
    assert second_performance[supplier_a]["on_time_rate"] == 0.5
    assert second_performance[supplier_a]["avg_days_late"] == 1.0
    assert second_performance[supplier_a]["max_days_late"] == 1
    assert second_performance[supplier_b]["receipts"] == 3
    assert second_performance[supplier_b]["with_promise"] == 2
    assert second_performance[supplier_b]["default_promise"] == 0
    assert second_performance[supplier_b]["on_time"] == 2
    assert second_performance[supplier_b]["late"] == 0
    assert second_performance[supplier_b]["on_time_rate"] == 1.0

    risk = _get(client, "/api/supplier-risk")
    risk_by_supplier = {entry["supplier_code"]: entry for entry in risk["suppliers"]}
    assert risk_by_supplier[supplier_a]["late"] is True
    assert risk_by_supplier[supplier_b]["late"] is False

    open_row = _open_by_key()[f"odoo:{db}:purchase.order.line:606"]
    assert open_row["promised_on"] == day(-5)
    assert open_row["open_units"] == 10.0
