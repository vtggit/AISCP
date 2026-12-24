"""Issue #2201 proof: purchase orders count from confirmation.

A stand-in Odoo server holds confirmed orders of one supplier, with
days counted from the fixed anchor date ``ANCHOR``. Three receipts
each arrive ten days after the order was confirmed — one confirmed
ten days after its
``date_order``, one fifteen days before it, and one with no
``date_approve`` at all — and a fourth receipt arrives before its
order was confirmed. Four orders are still open. One whole sync
stores the lead-time observations, the supplier's average lead time
and the open lines, and the expedite list reads them back.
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
ANCHOR = date(2025, 6, 15)

_FIELDS = {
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


def _ref_id(value):
    if isinstance(value, (list, tuple)) and value and isinstance(value[0], int):
        return value[0]
    if isinstance(value, int) and not isinstance(value, bool):
        return value
    return None


class _Server:
    """A stand-in Odoo server answering through MockTransport."""

    def __init__(self, db, records):
        self.db = db
        self.records = records

    def __call__(self, request):
        body = json.loads(request.content)
        service = body["params"]["service"]
        method = body["params"]["method"]
        args = body["params"]["args"]
        if service == "common" and method == "authenticate":
            assert args == [self.db, LOGIN, API_KEY, {}]
            result = 9
        else:
            assert service == "object" and method == "execute_kw"
            model = args[3]
            if args[4] == "fields_get":
                result = {
                    name: {"type": "many2one" if name.endswith("_id") else "char"}
                    for name in sorted(_FIELDS.get(model, set()))
                }
            else:
                assert args[4] == "search_read", f"unexpected method {args[4]}"
                domain = args[5][0]
                fields = args[6]["fields"]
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
                result = rows
        return httpx.Response(
            200,
            content=json.dumps(
                {"jsonrpc": "2.0", "id": body["id"], "result": result}
            ).encode("utf-8"),
            headers={"Content-Type": "application/json"},
        )

    def client(self):
        return httpx.Client(transport=httpx.MockTransport(self))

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


def _stored_by_key():
    return {
        row["business_key"]: row
        for row in OpenPurchaseLinePostgresRepository().list_latest()
    }


def test_issue2201_freeform(client, monkeypatch):
    tag = uuid4().hex[:8]
    db = f"acme-2201-{tag}"
    site = f"WH-2201-{tag}"
    supplier = f"SUP-2201-{tag}"

    def item(product_id):
        return f"I-2201-{tag}-{product_id}"

    def day(offset):
        return ANCHOR + timedelta(days=offset)

    def stamp(d):
        return f"{d.isoformat()} 10:00:00"

    def order_name(order_id):
        return f"P2201-{tag}-{order_id}"

    # Receipt orders: (order_id, date_order offset, date_approve
    # offset or None, received offset, line_id, product_id).
    receipt_orders = [
        (401, -20, -10, 0, 501, 11),
        (402, -10, -25, -15, 502, 12),
        (403, -10, None, 0, 503, 13),
    ]
    # Open orders: (order_id, date_order offset, date_approve
    # offset or None, date_planned offset, line_id, product_id).
    open_orders = [
        (411, -22, -12, -13, 601, 14),
        (412, -12, -2, -3, 602, 15),
        (413, -14, None, -4, 603, 16),
        (414, -20, -10, 5, 604, 17),
    ]

    def order_record(order_id, date_order_offset, date_approve_offset):
        return {
            "id": order_id,
            "name": order_name(order_id),
            "date_approve": (
                day(date_approve_offset).isoformat()
                if date_approve_offset is not None
                else False
            ),
            "date_order": day(date_order_offset).isoformat(),
            "partner_id": [60, "Vendor 2201"],
            "picking_type_id": [601, "Receipts"],
            "state": "purchase",
        }

    def move_record(move_id, product_id, state, d, line_id):
        return {
            "id": move_id,
            "state": state,
            "product_id": [product_id, item(product_id)],
            "location_id": [301, "Supplier"],
            "location_dest_id": [101, "WH/Stock"],
            "quantity": 10.0,
            "date": stamp(d),
            "purchase_line_id": [line_id, f"Line {line_id}"],
            "uom_id": [1, "Units"],
        }

    receipt_lines = []
    receipt_moves = []
    for index, (
        order_id,
        _date_order,
        _approve,
        received,
        line_id,
        product_id,
    ) in enumerate(receipt_orders):
        move_id = 9001 + index
        receipt_lines.append(
            {
                "id": line_id,
                "product_id": [product_id, item(product_id)],
                "product_qty": 10.0,
                "qty_received": 10.0,
                "date_planned": day(received).isoformat(),
                "date_promised": False,
                "order_id": [order_id, order_name(order_id)],
                "uom_id": [1, "Units"],
                "move_ids": [move_id] + ([9004] if line_id == 501 else []),
            }
        )
        receipt_moves.append(
            move_record(move_id, product_id, "done", day(received), line_id)
        )
    # A receipt before its order's confirmation: fifteen days
    # after the date_order, five days before the date_approve.
    receipt_moves.append(move_record(9004, 11, "done", day(-15), 501))

    open_lines = []
    open_moves = []
    for index, (
        order_id,
        _date_order,
        _approve,
        planned,
        line_id,
        product_id,
    ) in enumerate(open_orders):
        move_id = 9101 + index
        open_lines.append(
            {
                "id": line_id,
                "product_id": [product_id, item(product_id)],
                "product_qty": 10.0,
                "qty_received": 0.0,
                "date_planned": day(planned).isoformat(),
                "date_promised": False,
                "order_id": [order_id, order_name(order_id)],
                "uom_id": [1, "Units"],
                "move_ids": [move_id],
            }
        )
        open_moves.append(
            move_record(move_id, product_id, "confirmed", ANCHOR, line_id)
        )

    records = {
        "stock.quant": [
            {
                "id": 900 + product_id,
                "product_id": [product_id, item(product_id)],
                "location_id": [101, "WH/Stock"],
                "quantity": 5.0,
            }
            for product_id in range(11, 18)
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
            for product_id in range(11, 18)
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
            {"id": 31, "code": site, "in_type_id": [601, "Receipts"], "active": True}
        ],
        "stock.warehouse.orderpoint": [],
        "stock.move": receipt_moves + open_moves,
        "purchase.order.line": receipt_lines + open_lines,
        "purchase.order": [
            order_record(order_id, date_order_offset, approve_offset)
            for order_id, date_order_offset, approve_offset, *_rest in (
                receipt_orders + open_orders
            )
        ],
        "stock.picking.type": [{"id": 601, "warehouse_id": [31, site]}],
        "res.partner": [
            {"id": 60, "ref": supplier, "name": "Vendor 2201", "active": True}
        ],
        "sale.order.line": [],
        "sale.order": [],
        "res.company": [{"id": 1, "currency_id": [1, "USD"]}],
        "product.supplierinfo": [],
        "uom.uom": [{"id": 1, "active": True, "factor": 1.0}],
    }
    server = _Server(db, records)

    _run_sync(monkeypatch, server, f"{ANCHOR.isoformat()}T00:00:00Z")

    # Lead-time observations: ten days from confirmation for each
    # receipt order, including the one confirmed before its
    # date_order and the one with no confirmation day; the receipt
    # before its confirmation gives no row.
    observations = _get(client, "/api/lead-time-observations", params={"limit": 100})
    by_move = {row["business_key"]: row for row in observations}
    expected_observations = {}
    for index, (
        order_id,
        date_order_offset,
        approve_offset,
        received_offset,
        _line_id,
        _product_id,
    ) in enumerate(receipt_orders):
        ordered = day(
            approve_offset if approve_offset is not None else date_order_offset
        )
        expected_observations[f"odoo:{db}:stock.move:{9001 + index}"] = (
            ordered,
            day(received_offset),
        )
    assert set(by_move) == set(expected_observations)
    assert f"odoo:{db}:stock.move:9004" not in by_move
    for key, (ordered, received) in expected_observations.items():
        assert by_move[key]["ordered_on"] == ordered.isoformat()
        assert by_move[key]["received_on"] == received.isoformat()
        assert by_move[key]["lead_time_days"] == 10
        assert by_move[key]["supplier_code"] == supplier

    performance = _get(
        client, "/api/suppliers/performance", params={"as_of": ANCHOR.isoformat()}
    )
    entries = {entry["supplier_code"]: entry for entry in performance["suppliers"]}
    assert entries[supplier]["avg_lead_time_days"] == 10.0
    assert entries[supplier]["receipts"] == 3
    assert entries[supplier]["p90_lead_time_days"] == 10

    # Open lines: each stored ordered_on is the confirmation day,
    # or the date_order for the order without one.
    stored = _stored_by_key()
    assert set(stored) == {
        f"odoo:{db}:purchase.order.line:{line_id}"
        for *_rest, line_id, _product_id in open_orders
    }
    for (
        order_id,
        date_order_offset,
        approve_offset,
        planned_offset,
        line_id,
        _product_id,
    ) in open_orders:
        row = stored[f"odoo:{db}:purchase.order.line:{line_id}"]
        assert row["ordered_on"] == day(
            approve_offset if approve_offset is not None else date_order_offset
        )
        assert row["promised_on"] == day(planned_offset)
        assert row["open_units"] == 10.0

    # Expedite: the default-promise line confirmed twelve days ago
    # is two days past its ten days, the one confirmed two days
    # ago is not listed, and the order without a confirmation day
    # is four days past its planned date.
    expedite = _get(client, "/api/expedite", params={"as_of": ANCHOR.isoformat()})
    by_item = {line["item_code"]: line for line in expedite["lines"]}
    assert set(by_item) == {item(14), item(16)}
    assert item(15) not in by_item
    assert item(17) not in by_item
    late = by_item[item(14)]
    assert late["ordered_on"] == day(-12).isoformat()
    assert late["promised_on"] == day(-13).isoformat()
    assert late["expected_on"] == day(-2).isoformat()
    assert late["days_late"] == 2
    assert late["promise_is_default"] is True
    assert "late" in late["reasons"]
    no_approval = by_item[item(16)]
    assert no_approval["ordered_on"] == day(-14).isoformat()
    assert no_approval["promised_on"] == day(-4).isoformat()
    assert no_approval["expected_on"] == day(-4).isoformat()
    assert no_approval["days_late"] == 4
    assert no_approval["promise_is_default"] is False

    # One day past its planned date, the confirmed order with a
    # supplier promise is expected on that promise, not on the
    # confirmation day plus the average lead time.
    later_expedite = _get(client, "/api/expedite", params={"as_of": day(6).isoformat()})
    later_by_item = {line["item_code"]: line for line in later_expedite["lines"]}
    assert set(later_by_item) == {item(14), item(16), item(17)}
    assert item(15) not in later_by_item
    promised = later_by_item[item(17)]
    assert promised["ordered_on"] == day(-10).isoformat()
    assert promised["promised_on"] == day(5).isoformat()
    assert promised["expected_on"] == day(5).isoformat()
    assert promised["days_late"] == 1
    assert promised["promise_is_default"] is False
    assert "late" in promised["reasons"]
