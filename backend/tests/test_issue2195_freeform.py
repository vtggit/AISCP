"""Issue #2195 proof: production issues in the demand read.

The stand-in Odoo server holds a company that makes tables, applies
the domains it is sent, leaves archived records out of its answers
and refuses a read that names a field it does not have. Whole
``run_sync`` calls write to the database, once from a server without
the Manufacturing app and once from one with it, and the result is
read through the API: ``GET /api/demand-events`` gives the same rows
both times. Components used up in production, in dozens for an item
kept in pieces, and components that went to production without an
order are production issues, also at a second production location;
shipments stay shipments. No row appears for a product taken apart,
for what comes out of production, for what is scrapped, moved to
another warehouse or only planned, for stock used at a place
without a warehouse, or for a move whose destination usage the
destination lookup cannot resolve. A component that is only used in production
has status ``ok`` in ``GET /api/recommendations/by-key``, with the
daily demand and reorder point its moves give.
"""

import json
from datetime import UTC, date, datetime, timedelta

import httpx
import pytest

from app.feed import odoo_client as odoo_client_module
from app.sync.odoo import run_sync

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
    ("stock.move", "location_id"): "stock.location",
    ("stock.move", "location_dest_id"): "stock.location",
    ("stock.quant", "location_id"): "stock.location",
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
    11: "Table",
    12: "Leg",
    13: "Top",
    14: "Screw",
    15: "Archived",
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


def _product(product_id, code, price, *, unit=1, storable=True, active=True):
    return {
        "id": product_id,
        "default_code": code,
        "name": _PRODUCT_NAMES[product_id],
        "type": "product",
        "uom_id": [unit, "Units" if unit == 1 else "Dozens"],
        "standard_price": price,
        "seller_ids": [1001],
        "product_tmpl_id": [product_id, _PRODUCT_NAMES[product_id]],
        "is_storable": storable,
        "active": active,
    }


def _move(
    move_id,
    product_id,
    source_id,
    dest_id,
    quantity,
    day,
    *,
    unit=1,
    state="done",
    unbuild_id=False,
    manufacturing=False,
):
    record = {
        "id": move_id,
        "state": state,
        "product_id": [product_id, _PRODUCT_NAMES[product_id]],
        "location_id": [source_id, "Source"],
        "location_dest_id": [dest_id, "Destination"],
        "quantity": quantity,
        "date": f"{day.isoformat()} 10:00:00",
        "purchase_line_id": False,
        "uom_id": [unit, "Units" if unit == 1 else "Dozens"],
    }
    if manufacturing:
        record["unbuild_id"] = unbuild_id
    return record


def _records_for(today: date, *, manufacturing: bool):
    moves = [
        # Kept: shipments.
        _move(
            1001,
            11,
            101,
            201,
            2.0,
            today - timedelta(days=1),
            manufacturing=manufacturing,
        ),
        _move(1007, 11, 102, 202, 1.0, today, manufacturing=manufacturing),
        # Kept: legs issued to production, two dozens each for an
        # item kept in pieces (24 pieces per move).
        _move(1002, 12, 101, 401, 2.0, today, unit=3, manufacturing=manufacturing),
        _move(
            1003,
            12,
            101,
            401,
            2.0,
            today - timedelta(days=1),
            unit=3,
            manufacturing=manufacturing,
        ),
        _move(
            1004,
            12,
            101,
            401,
            2.0,
            today - timedelta(days=2),
            unit=3,
            manufacturing=manufacturing,
        ),
        # Kept: a top issued to production without an order, 24
        # pieces for an item kept in dozens (2 dozens).
        _move(
            1005,
            13,
            101,
            401,
            24.0,
            today - timedelta(days=1),
            manufacturing=manufacturing,
        ),
        # Kept: screws issued to the second production location.
        _move(
            1006,
            14,
            102,
            402,
            5.0,
            today - timedelta(days=3),
            manufacturing=manufacturing,
        ),
        # No row: what comes out of production.
        _move(2001, 13, 401, 101, 3.0, today, unit=3, manufacturing=manufacturing),
        # No row: scrapped.
        _move(2002, 12, 101, 501, 4.0, today, manufacturing=manufacturing),
        # No row: moved to another warehouse.
        _move(2003, 11, 101, 102, 1.0, today, manufacturing=manufacturing),
        # No row: only planned.
        _move(
            2004,
            12,
            101,
            401,
            2.0,
            today,
            unit=3,
            state="draft",
            manufacturing=manufacturing,
        ),
        # No row: stock used at a place without a warehouse.
        _move(2005, 12, 502, 401, 2.0, today, unit=3, manufacturing=manufacturing),
        # No row: the destination location does not resolve.
        _move(2006, 12, 101, 999, 2.0, today, unit=3, manufacturing=manufacturing),
        # No row: the destination is an archived production location.
        # The domain traversal still sees its production usage, so the
        # move reaches the client, but the destination lookup leaves
        # archived records out, so its usage does not resolve and the
        # move must be skipped rather than counted as a shipment.
        _move(2008, 12, 101, 403, 2.0, today, unit=3, manufacturing=manufacturing),
        # No row: an archived product.
        _move(2007, 15, 101, 201, 1.0, today, manufacturing=manufacturing),
    ]
    if manufacturing:
        # The product of a disassembly order, taken apart in
        # production: the Manufacturing app names unbuild_id, so
        # the read excludes it; without the app there is no such
        # move at all.
        moves.append(
            _move(
                3001,
                11,
                101,
                401,
                1.0,
                today,
                unbuild_id=[900, "UNB/2026/0001"],
                manufacturing=True,
            )
        )
    return {
        "stock.quant": [
            {
                "id": 901,
                "product_id": [12, "Leg"],
                "location_id": [101, "Stock"],
                "quantity": 10.0,
            },
            {
                "id": 902,
                "product_id": [11, "Table"],
                "location_id": [101, "Stock"],
                "quantity": 5.0,
            },
            {
                "id": 903,
                "product_id": [13, "Top"],
                "location_id": [102, "Stock"],
                "quantity": 3.0,
            },
            {
                "id": 904,
                "product_id": [14, "Screw"],
                "location_id": [102, "Stock"],
                "quantity": 20.0,
            },
            {
                "id": 905,
                "product_id": [15, "Archived"],
                "location_id": [101, "Stock"],
                "quantity": 7.0,
            },
        ],
        "product.product": [
            _product(11, "TABLE-1", 100.0),
            _product(12, "LEG-1", 5.0),
            _product(13, "TOP-1", 20.0, unit=3),
            _product(14, "SCREW-1", 0.5),
            _product(15, "OLD-1", 9.0, active=False),
        ],
        "stock.location": [
            {
                "id": 101,
                "warehouse_id": [31, "WH-1"],
                "usage": "internal",
                "active": True,
            },
            {
                "id": 102,
                "warehouse_id": [32, "WH-2"],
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
                "id": 202,
                "warehouse_id": [32, "WH-2"],
                "usage": "customer",
                "active": True,
            },
            {
                "id": 401,
                "warehouse_id": [31, "WH-1"],
                "usage": "production",
                "active": True,
            },
            {
                "id": 402,
                "warehouse_id": [32, "WH-2"],
                "usage": "production",
                "active": True,
            },
            {
                "id": 403,
                "warehouse_id": [31, "WH-1"],
                "usage": "production",
                "active": False,
            },
            {"id": 501, "warehouse_id": [31, "WH-1"], "usage": "scrap", "active": True},
            {"id": 502, "warehouse_id": False, "usage": "internal", "active": True},
        ],
        "stock.warehouse": [
            {"id": 31, "code": "WH-1", "in_type_id": [301, "Receipts"], "active": True},
            {"id": 32, "code": "WH-2", "in_type_id": [302, "Receipts"], "active": True},
        ],
        "stock.warehouse.orderpoint": [
            {
                "id": 1,
                "product_id": [12, "Leg"],
                "warehouse_id": [31, "WH-1"],
                "product_min_qty": 5.0,
                "product_max_qty": 20.0,
                "active": True,
            },
            {
                "id": 2,
                "product_id": [11, "Table"],
                "warehouse_id": [31, "WH-1"],
                "product_min_qty": 1.0,
                "product_max_qty": 4.0,
                "active": True,
            },
            {
                "id": 3,
                "product_id": [13, "Top"],
                "warehouse_id": [32, "WH-2"],
                "product_min_qty": 1.0,
                "product_max_qty": 4.0,
                "active": True,
            },
            {
                "id": 4,
                "product_id": [14, "Screw"],
                "warehouse_id": [32, "WH-2"],
                "product_min_qty": 5.0,
                "product_max_qty": 20.0,
                "active": True,
            },
        ],
        "stock.move": moves,
        "purchase.order.line": [],
        "purchase.order": [],
        "stock.picking.type": [
            {"id": 301, "warehouse_id": [31, "WH-1"]},
            {"id": 302, "warehouse_id": [32, "WH-2"]},
        ],
        "res.partner": [
            {"id": 501, "ref": "V-1", "name": "Vendor One", "active": True}
        ],
        "sale.order.line": [],
        "sale.order": [],
        "res.company": [{"id": 1, "currency_id": [1, "USD"]}],
        "product.supplierinfo": [
            {
                "id": 1001,
                "product_id": [12, "Leg"],
                "product_tmpl_id": [12, "Leg"],
                "partner_id": [501, "Vendor One"],
                "min_qty": 0.0,
                "delay": 10.0,
                "product_uom_id": [1, "Units"],
                "date_start": False,
                "date_end": False,
            }
        ],
        "uom.uom": [
            {"id": 1, "active": True, "factor": 1.0},
            {"id": 3, "active": True, "factor": 12.0},
        ],
    }


class _Server:
    def __init__(self, today: date, *, manufacturing: bool):
        self.manufacturing = manufacturing
        self.records = _records_for(today, manufacturing=manufacturing)
        self.search_domains: dict[str, list] = {}
        self.search_calls: dict[str, list[dict]] = {}

    def _known_fields(self, model):
        known = set(_FIELDS.get(model, set()))
        if self.manufacturing and model == "stock.move":
            known.add("unbuild_id")
        return known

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
        assert (
            service == "object" and method == "execute_kw"
        ), f"unexpected call {service}.{method}"
        model = args[3]
        if args[4] == "fields_get":
            assert args[5] == []
            assert args[6] == {"attributes": ["type"]}
            return self._ok(
                body,
                {
                    name: {"type": _field_type(name)}
                    for name in sorted(self._known_fields(model))
                },
            )
        assert args[4] == "search_read", f"unexpected method {args[4]}"
        domain = args[5][0]
        fields = args[6]["fields"]
        self.search_domains.setdefault(model, []).append(
            [list(term) if isinstance(term, list) else term for term in domain]
        )
        self.search_calls.setdefault(model, []).append(
            {
                "domain": [
                    list(term) if isinstance(term, list) else term for term in domain
                ],
                "fields": list(fields),
                "kwargs": {**args[6], "fields": list(fields)},
            }
        )
        known = self._known_fields(model)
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


def _run_sync_without_client(monkeypatch, server, today: date):
    monkeypatch.setenv("ODOO_BASE_URL", BASE_URL)
    monkeypatch.setenv("ODOO_DB", DB)
    monkeypatch.setenv("ODOO_LOGIN", LOGIN)
    monkeypatch.setenv("ODOO_API_KEY", API_KEY)
    monkeypatch.delenv("ODOO_CA_BUNDLE", raising=False)
    monkeypatch.delenv("ODOO_ALLOW_INSECURE", raising=False)
    monkeypatch.setattr(
        odoo_client_module,
        "_build_client",
        lambda ca_bundle, timeout: httpx.Client(transport=httpx.MockTransport(server)),
    )
    return run_sync(as_of=_as_of(today))


def _demand_events(client):
    response = client.get("/api/demand-events", params={"limit": 1000})
    assert response.status_code == 200, response.text
    return [
        {
            "business_key": row["business_key"],
            "item_code": row["item_code"],
            "site_code": row["site_code"],
            "quantity": row["quantity"],
            "occurred_on": row["occurred_on"],
            "event_type": row["event_type"],
            "source_system": row["source_system"],
        }
        for row in response.json()
    ]


def _demand_move_domains(server):
    return [
        domain
        for domain in server.search_domains.get("stock.move", [])
        if any(
            isinstance(term, list) and term and term[0] == "location_dest_id.usage"
            for term in domain
        )
    ]


def _looked_up_location_ids(server):
    return {
        location_id
        for domain in server.search_domains.get("stock.location", [])
        for term in domain
        if isinstance(term, list)
        and len(term) == 3
        and term[0] == "id"
        and term[1] == "in"
        for location_id in term[2]
    }


def _destination_usage_calls(server):
    return [
        call
        for call in server.search_calls.get("stock.location", [])
        if call["fields"] == ["usage"]
    ]


def test_issue2195_freeform(client, monkeypatch):
    # Fixed anchor for every seeded date: the latest move's date.
    # The recommendation below is asked for this as-of, so no
    # assertion depends on the machine's clock or time zone.
    anchor = date(2026, 1, 15)

    def day(offset):
        return (anchor - timedelta(days=offset)).isoformat()

    expected = [
        {
            "business_key": f"odoo:{DB}:stock.move:1001",
            "item_code": "TABLE-1",
            "site_code": "WH-1",
            "quantity": 2.0,
            "occurred_on": day(1),
            "event_type": "shipment",
            "source_system": "odoo",
        },
        {
            "business_key": f"odoo:{DB}:stock.move:1002",
            "item_code": "LEG-1",
            "site_code": "WH-1",
            "quantity": 24.0,
            "occurred_on": day(0),
            "event_type": "production_issue",
            "source_system": "odoo",
        },
        {
            "business_key": f"odoo:{DB}:stock.move:1003",
            "item_code": "LEG-1",
            "site_code": "WH-1",
            "quantity": 24.0,
            "occurred_on": day(1),
            "event_type": "production_issue",
            "source_system": "odoo",
        },
        {
            "business_key": f"odoo:{DB}:stock.move:1004",
            "item_code": "LEG-1",
            "site_code": "WH-1",
            "quantity": 24.0,
            "occurred_on": day(2),
            "event_type": "production_issue",
            "source_system": "odoo",
        },
        {
            "business_key": f"odoo:{DB}:stock.move:1005",
            "item_code": "TOP-1",
            "site_code": "WH-1",
            "quantity": 2.0,
            "occurred_on": day(1),
            "event_type": "production_issue",
            "source_system": "odoo",
        },
        {
            "business_key": f"odoo:{DB}:stock.move:1006",
            "item_code": "SCREW-1",
            "site_code": "WH-2",
            "quantity": 5.0,
            "occurred_on": day(3),
            "event_type": "production_issue",
            "source_system": "odoo",
        },
        {
            "business_key": f"odoo:{DB}:stock.move:1007",
            "item_code": "TABLE-1",
            "site_code": "WH-2",
            "quantity": 1.0,
            "occurred_on": day(0),
            "event_type": "shipment",
            "source_system": "odoo",
        },
    ]

    # Without the Manufacturing app, stock.move has no unbuild_id
    # field: the sync must not name it, and still gives the rows.
    base_domain = [
        ["state", "=", "done"],
        ["location_dest_id.usage", "in", ["customer", "production"]],
    ]
    # The destinations of every move the domain returns, sorted:
    # customer and production locations, including the archived
    # production location and the one whose source has no warehouse.
    expected_destination_usage_calls = [
        {
            "domain": [["id", "in", [201, 202, 401, 402, 403]]],
            "fields": ["usage"],
            "kwargs": {"fields": ["usage"], "offset": 0, "order": "id asc"},
        }
    ]
    server_without = _Server(anchor, manufacturing=False)
    _run_sync_without_client(monkeypatch, server_without, anchor)
    assert _demand_events(client) == expected
    assert _demand_move_domains(server_without) == [base_domain]
    assert _destination_usage_calls(server_without) == expected_destination_usage_calls
    # Move 2008 reached the client: its archived destination was
    # looked up, and no row for it appears above.
    assert 403 in _looked_up_location_ids(server_without)

    # With the Manufacturing app, the disassembly move is excluded
    # and the rows are the same.
    server_with = _Server(anchor, manufacturing=True)
    _run_sync_without_client(monkeypatch, server_with, anchor)
    assert _demand_events(client) == expected
    assert _demand_move_domains(server_with) == [
        base_domain + [["unbuild_id", "=", False]]
    ]
    assert _destination_usage_calls(server_with) == expected_destination_usage_calls
    assert 403 in _looked_up_location_ids(server_with)

    # LEG-1 is only ever issued to production: three moves of 24
    # pieces in the three days ending on the anchor give a daily
    # demand of
    # 72 / 30 = 2.4, and with the 10-day master lead time a reorder
    # point of 24.
    response = client.get(
        "/api/recommendations/by-key",
        params={
            "item_code": "LEG-1",
            "site_code": "WH-1",
            "as_of": anchor.isoformat(),
        },
    )
    assert response.status_code == 200, response.text
    recommendation = response.json()
    assert recommendation["status"] == "ok"
    assert recommendation["inputs"]["d"] == pytest.approx(2.4)
    assert recommendation["inputs"]["lt"] == pytest.approx(10.0)
    assert recommendation["reorder_point"] == pytest.approx(24.0)
    assert recommendation["reorder_point_units"] == 24
