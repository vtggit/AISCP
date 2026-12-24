"""Issue #2190 proof: one sync against Odoo 18, 19 and 20.

The stand-in server holds one company, names each model's fields
as the given version does, applies the domains it is sent, and
refuses a read naming a field the version does not have. The
optional ``product.supplierinfo`` model is not installed, so its
search_read is refused and the supplier-terms read is skipped,
although its unit field is named as the given version does. A whole
``run_sync``
on each version completes with no required read refused and gives
the same rows, with a service line on a sales order giving none.
"""

import json

import httpx
import pytest

from app.feed.odoo_client import OdooClient, OdooError
from app.sync.odoo import run_sync

BASE_URL = "https://odoo.acme.example"
DB = "acme_prod"
LOGIN = "aierp@acme.example"
API_KEY = "s3cret-odoo-api-key"
AS_OF = "2026-12-01T00:00:00Z"

UNIT_NAMES = {1: "Units", 3: "Dozens"}
UNIT_VALUES = {1: 1.0, 3: 12.0}

_UNIT_FIELDS = {
    18: {
        "stock.move": ("product_uom",),
        "sale.order.line": ("product_uom",),
        "product.supplierinfo": ("product_uom",),
    },
    19: {
        "stock.move": ("product_uom_id", "product_uom"),
        "sale.order.line": ("product_uom_id", "product_uom"),
        "product.supplierinfo": ("product_uom_id", "product_uom"),
    },
    20: {
        "stock.move": ("uom_id", "product_uom_id"),
        "sale.order.line": ("product_uom_id",),
        "product.supplierinfo": ("product_uom_id",),
    },
}
_FACTOR_FIELD = {18: "factor_inv", 19: "factor_inv", 20: "factor"}

_BASE_FIELDS = {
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
    },
    "stock.location": {"id", "warehouse_id", "usage"},
    "stock.warehouse": {"id", "code", "in_type_id"},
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
    "res.partner": {"id", "ref", "name"},
    "sale.order.line": {
        "id",
        "order_id",
        "product_id",
        "product_uom_qty",
        "qty_delivered",
        "warehouse_id",
        "display_type",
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
        "date_start",
        "date_end",
    },
    "uom.uom": {"id", "active"},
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


def _field_names(version, model, stock_no_unit=False):
    names = set(_BASE_FIELDS.get(model, set()))
    if model in _UNIT_FIELDS[version]:
        if not (stock_no_unit and model == "stock.move"):
            names.update(_UNIT_FIELDS[version][model])
    if model == "uom.uom":
        names.add(_FACTOR_FIELD[version])
    return names


def _field_type(name):
    if name in ("active", "display_type"):
        return "boolean"
    if name.endswith("_id") or name == "product_uom":
        return "many2one"
    if name in ("date_start", "date_end"):
        return "date"
    if name in (
        "factor",
        "factor_inv",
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
        "sequence",
        "rounding",
    ):
        return "float"
    return "char"


def _unit_dict(unit_id, version, model):
    if model == "purchase.order.line":
        fields = ("uom_id",)
    else:
        fields = _UNIT_FIELDS[version][model]
    return {field: [unit_id, UNIT_NAMES[unit_id]] for field in fields}


def _ref(record):
    if isinstance(record, (list, tuple)) and record and isinstance(record[0], int):
        return record[0]
    if isinstance(record, int) and not isinstance(record, bool):
        return record
    return None


def _records_for(version):
    factor = _FACTOR_FIELD[version]
    return {
        "stock.quant": [
            {
                "id": 901,
                "product_id": [11, "Pieces"],
                "location_id": [101, "WH/Stock"],
                "quantity": 10.0,
            },
            {
                "id": 902,
                "product_id": [12, "Dozens"],
                "location_id": [101, "WH/Stock"],
                "quantity": 5.0,
            },
        ],
        "product.product": [
            {
                "id": 11,
                "default_code": "PIECES-1",
                "name": "Pieces",
                "type": "product",
                "uom_id": [1, "Units"],
                "standard_price": 2.5,
                "seller_ids": False,
                "product_tmpl_id": [11, "Pieces"],
            },
            {
                "id": 12,
                "default_code": "DOZENS-1",
                "name": "Dozens",
                "type": "consu",
                "uom_id": [3, "Dozens"],
                "standard_price": 10.0,
                "seller_ids": False,
                "product_tmpl_id": [12, "Dozens"],
            },
            {
                "id": 13,
                "default_code": "SERVICE-1",
                "name": "Service",
                "type": "service",
                "uom_id": [1, "Units"],
                "standard_price": 5.0,
                "seller_ids": False,
                "product_tmpl_id": [13, "Service"],
            },
        ],
        "stock.location": [
            {"id": 101, "warehouse_id": [31, "WH-1"], "usage": "internal"},
            {"id": 201, "warehouse_id": [31, "WH-1"], "usage": "customer"},
            {"id": 301, "warehouse_id": [31, "WH-1"], "usage": "supplier"},
        ],
        "stock.warehouse": [
            {"id": 31, "code": "WH-1", "in_type_id": [301, "Receipts"]}
        ],
        "stock.warehouse.orderpoint": [
            {
                "id": 1,
                "product_id": [11, "Pieces"],
                "warehouse_id": [31, "WH-1"],
                "product_min_qty": 2.0,
                "product_max_qty": 10.0,
                "active": True,
            }
        ],
        "stock.move": [
            {
                "id": 101,
                "state": "done",
                "product_id": [11, "Pieces"],
                "location_id": [101, "WH/Stock"],
                "location_dest_id": [201, "Customers"],
                "quantity": 2.0,
                "date": "2026-01-10 10:00:00",
                "purchase_line_id": False,
                **_unit_dict(3, version, "stock.move"),
            },
            {
                "id": 102,
                "state": "done",
                "product_id": [12, "Dozens"],
                "location_id": [101, "WH/Stock"],
                "location_dest_id": [201, "Customers"],
                "quantity": 24.0,
                "date": "2026-01-11 10:00:00",
                "purchase_line_id": False,
                **_unit_dict(1, version, "stock.move"),
            },
            {
                "id": 201,
                "state": "done",
                "product_id": [11, "Pieces"],
                "location_id": [301, "Suppliers"],
                "location_dest_id": [101, "WH/Stock"],
                "quantity": 1.0,
                "date": "2026-02-10 10:00:00",
                "purchase_line_id": [501, "P00001"],
                **_unit_dict(1, version, "stock.move"),
            },
            {
                "id": 301,
                "state": "confirmed",
                "product_id": [11, "Pieces"],
                "location_id": [301, "Suppliers"],
                "location_dest_id": [101, "WH/Stock"],
                "quantity": 1.0,
                "date": "2026-02-05 10:00:00",
                "purchase_line_id": [501, "P00001"],
                **_unit_dict(1, version, "stock.move"),
            },
            {
                "id": 302,
                "state": "confirmed",
                "product_id": [11, "Pieces"],
                "location_id": [301, "Suppliers"],
                "location_dest_id": [101, "WH/Stock"],
                "quantity": 2.0,
                "date": "2026-02-01 10:00:00",
                "purchase_line_id": [601, "P00002"],
                **_unit_dict(3, version, "stock.move"),
            },
            {
                "id": 303,
                "state": "confirmed",
                "product_id": [12, "Dozens"],
                "location_id": [301, "Suppliers"],
                "location_dest_id": [101, "WH/Stock"],
                "quantity": 24.0,
                "date": "2026-02-02 10:00:00",
                "purchase_line_id": [602, "P00002"],
                **_unit_dict(1, version, "stock.move"),
            },
            {
                "id": 304,
                "state": "confirmed",
                "product_id": [11, "Pieces"],
                "location_id": [101, "WH/Stock"],
                "location_dest_id": [201, "Customers"],
                "quantity": 2.0,
                "date": "2026-03-01 10:00:00",
                "purchase_line_id": False,
                **_unit_dict(3, version, "stock.move"),
            },
            {
                "id": 305,
                "state": "confirmed",
                "product_id": [12, "Dozens"],
                "location_id": [101, "WH/Stock"],
                "location_dest_id": [201, "Customers"],
                "quantity": 24.0,
                "date": "2026-03-01 10:00:00",
                "purchase_line_id": False,
                **_unit_dict(1, version, "stock.move"),
            },
            {
                "id": 306,
                "state": "confirmed",
                "product_id": [13, "Service"],
                "location_id": [101, "WH/Stock"],
                "location_dest_id": [201, "Customers"],
                "quantity": 5.0,
                "date": "2026-03-01 10:00:00",
                "purchase_line_id": False,
                **_unit_dict(1, version, "stock.move"),
            },
        ],
        "purchase.order.line": [
            {
                "id": 501,
                "product_id": [11, "Pieces"],
                "product_qty": 1.0,
                "qty_received": 1.0,
                "date_planned": "2026-02-05",
                "order_id": [401, "P00001"],
                "uom_id": [1, "Units"],
                "move_ids": [301],
            },
            {
                "id": 601,
                "product_id": [11, "Pieces"],
                "product_qty": 2.0,
                "qty_received": 0.0,
                "date_planned": "2026-02-01",
                "order_id": [402, "P00002"],
                "uom_id": [3, "Dozens"],
                "move_ids": [302],
            },
            {
                "id": 602,
                "product_id": [12, "Dozens"],
                "product_qty": 24.0,
                "qty_received": 12.0,
                "date_planned": "2026-02-02",
                "order_id": [402, "P00002"],
                "uom_id": [1, "Units"],
                "move_ids": [303],
            },
        ],
        "purchase.order": [
            {
                "id": 401,
                "date_approve": False,
                "date_order": "2026-02-01",
                "partner_id": [601, "Vendor One"],
                "picking_type_id": [301, "Receipts"],
                "state": "purchase",
            },
            {
                "id": 402,
                "date_approve": False,
                "date_order": "2026-01-15",
                "partner_id": [601, "Vendor One"],
                "picking_type_id": [301, "Receipts"],
                "state": "purchase",
            },
        ],
        "stock.picking.type": [{"id": 301, "warehouse_id": [31, "WH-1"]}],
        "res.partner": [{"id": 601, "ref": "V-1", "name": "Vendor One"}],
        "sale.order.line": [
            {
                "id": 801,
                "order_id": [701, "S00001"],
                "product_id": [11, "Pieces"],
                "product_uom_qty": 2.0,
                "qty_delivered": 0.5,
                "warehouse_id": [31, "WH-1"],
                "display_type": False,
                "move_ids": [304],
                **_unit_dict(3, version, "sale.order.line"),
            },
            {
                "id": 802,
                "order_id": [701, "S00001"],
                "product_id": [12, "Dozens"],
                "product_uom_qty": 24.0,
                "qty_delivered": 12.0,
                "warehouse_id": [31, "WH-1"],
                "display_type": False,
                "move_ids": [305],
                **_unit_dict(1, version, "sale.order.line"),
            },
            {
                "id": 803,
                "order_id": [701, "S00001"],
                "product_id": [13, "Service"],
                "product_uom_qty": 5.0,
                "qty_delivered": 0.0,
                "warehouse_id": [31, "WH-1"],
                "display_type": False,
                "move_ids": [306],
                **_unit_dict(1, version, "sale.order.line"),
            },
        ],
        "sale.order": [
            {
                "id": 701,
                "state": "sale",
                "commitment_date": "2026-03-01 09:00:00",
                "expected_date": False,
            }
        ],
        "res.company": [{"id": 1, "currency_id": [1, "USD"]}],
        "uom.uom": [
            {"id": 1, "active": True, factor: UNIT_VALUES[1]},
            {"id": 3, "active": True, factor: UNIT_VALUES[3]},
        ],
    }


class _Repo:
    def __init__(self, table):
        self.table = table
        self.calls = []
        self.replace_calls = []

    def upsert_many(self, rows):
        self.calls.append(rows)
        return {"inserted": len(rows), "updated": 0, "table": self.table}

    def replace_for(self, source_system, rows):
        self.calls.append(rows)
        self.replace_calls.append((source_system, rows))
        return {"inserted": len(rows), "updated": 0, "removed": 0}


class _CurrenciesRepo:
    def __init__(self):
        self.calls = []

    def replace_for(self, source, codes):
        self.calls.append((source, list(codes)))


class _VersionServer:
    def __init__(self, version, stock_fields_get="normal"):
        self.version = version
        self.stock_fields_get = stock_fields_get
        self.records = _records_for(version)
        self.fields_get_calls: dict[str, int] = {}
        self.calls: list[tuple[str, str]] = []
        self.search_calls: list[dict] = []
        self.refusals: list[tuple[str, str]] = []

    def client(self):
        return httpx.Client(transport=httpx.MockTransport(self))

    def _error(self, body, reason):
        self.refusals.append((self._last_model, reason))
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
        self._last_model = model
        if args[4] == "fields_get":
            self.calls.append(("fields_get", model))
            self.fields_get_calls[model] = self.fields_get_calls.get(model, 0) + 1
            assert args[5] == []
            assert args[6] == {"attributes": ["type"]}
            if model == "stock.move" and self.stock_fields_get == "refuse":
                return self._error(body, "fields_get refused")
            if model == "stock.move" and self.stock_fields_get == "list":
                return self._ok(body, [])
            if model == "stock.move" and self.stock_fields_get == "null":
                return self._ok(body, None)
            names = _field_names(
                self.version, model, stock_no_unit=self.stock_fields_get == "none"
            )
            return self._ok(
                body, {name: {"type": _field_type(name)} for name in sorted(names)}
            )
        assert args[4] == "search_read", f"unexpected method {args[4]}"
        self.calls.append(("search_read", model))
        domain = args[5][0]
        kwargs = args[6]
        fields = kwargs["fields"]
        self.search_calls.append(
            {"model": model, "domain": domain, "fields": list(fields)}
        )
        if model == "product.supplierinfo":
            return self._error(body, "product.supplierinfo is not installed")
        known = _field_names(self.version, model)
        for field in fields:
            if field not in known:
                return self._error(body, f"unknown field {field} on {model}")
        for term in domain:
            if isinstance(term, list) and term and isinstance(term[0], str):
                if term[0].split(".")[0] not in known:
                    return self._error(body, f"unknown field {term[0]} on {model}")
        rows = [
            record
            for record in self.records.get(model, [])
            if self._matches(record, model, domain)
        ]
        rows.sort(key=lambda record: record["id"])
        projected = []
        for record in rows:
            row = {"id": record["id"]}
            for field in fields:
                if field in record:
                    row[field] = record[field]
            projected.append(row)
        return self._ok(body, projected)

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


_TABLES = (
    "item_sites",
    "on_hand",
    "demand_events",
    "lead_time_observations",
    "open_purchase_lines",
    "open_sales_lines",
    "supplier_terms",
    "inventory_items",
)


def _run(monkeypatch, version, stock_fields_get="normal"):
    monkeypatch.setenv("ODOO_BASE_URL", BASE_URL)
    monkeypatch.setenv("ODOO_DB", DB)
    monkeypatch.setenv("ODOO_LOGIN", LOGIN)
    monkeypatch.setenv("ODOO_API_KEY", API_KEY)
    monkeypatch.delenv("ODOO_CA_BUNDLE", raising=False)
    monkeypatch.delenv("ODOO_ALLOW_INSECURE", raising=False)
    server = _VersionServer(version, stock_fields_get)
    repos = {table: _Repo(table) for table in _TABLES}
    currencies = _CurrenciesRepo()
    with OdooClient(client=server.client()) as client:
        result = run_sync(
            client=client,
            as_of=AS_OF,
            item_sites_repo=repos["item_sites"],
            on_hand_repo=repos["on_hand"],
            demand_events_repo=repos["demand_events"],
            lead_time_observations_repo=repos["lead_time_observations"],
            open_purchase_lines_repo=repos["open_purchase_lines"],
            open_sales_lines_repo=repos["open_sales_lines"],
            supplier_terms_repo=repos["supplier_terms"],
            inventory_items_repo=repos["inventory_items"],
            currencies_repo=currencies,
        )
    return server, result, repos, currencies


def _stored(repos):
    return {table: repos[table].calls[0] for table in _TABLES if repos[table].calls}


def test_issue2190_freeform(monkeypatch):
    expected_demand = [
        {
            "business_key": f"odoo:{DB}:stock.move:101",
            "item_code": "PIECES-1",
            "site_code": "WH-1",
            "quantity": 24.0,
            "occurred_on": "2026-01-10",
            "event_type": "shipment",
            "source_system": "odoo",
        },
        {
            "business_key": f"odoo:{DB}:stock.move:102",
            "item_code": "DOZENS-1",
            "site_code": "WH-1",
            "quantity": 2.0,
            "occurred_on": "2026-01-11",
            "event_type": "shipment",
            "source_system": "odoo",
        },
    ]
    expected_lead_time = [
        {
            "business_key": f"odoo:{DB}:stock.move:201",
            "supplier_code": "V-1",
            "item_code": "PIECES-1",
            "site_code": "WH-1",
            "ordered_on": "2026-02-01",
            "received_on": "2026-02-10",
            "promised_on": "2026-02-05",
            "source_system": "odoo",
        }
    ]
    expected_purchase = [
        {
            "business_key": f"odoo:{DB}:purchase.order.line:601",
            "item_code": "PIECES-1",
            "site_code": "WH-1",
            "supplier_code": "V-1",
            "order_type": "purchase",
            "order_nbr": None,
            "open_units": 24.0,
            "promised_on": "2026-02-01",
            "ordered_on": "2026-01-15",
            "as_of": AS_OF,
            "source_system": "odoo",
        },
        {
            "business_key": f"odoo:{DB}:purchase.order.line:602",
            "item_code": "DOZENS-1",
            "site_code": "WH-1",
            "supplier_code": "V-1",
            "order_type": "purchase",
            "order_nbr": None,
            "open_units": 1.0,
            "promised_on": "2026-02-02",
            "ordered_on": "2026-01-15",
            "as_of": AS_OF,
            "source_system": "odoo",
        },
    ]
    expected_sales = [
        {
            "business_key": f"odoo:{DB}:sale.order.line:801",
            "item_code": "PIECES-1",
            "site_code": "WH-1",
            "order_type": "SO",
            "open_units": 18.0,
            "ship_on": "2026-03-01",
            "as_of": AS_OF,
            "source_system": "odoo",
        },
        {
            "business_key": f"odoo:{DB}:sale.order.line:802",
            "item_code": "DOZENS-1",
            "site_code": "WH-1",
            "order_type": "SO",
            "open_units": 1.0,
            "ship_on": "2026-03-01",
            "as_of": AS_OF,
            "source_system": "odoo",
        },
    ]

    snapshots = {}
    for version in (18, 19, 20):
        server, result, repos, currencies = _run(monkeypatch, version)
        stored = _stored(repos)
        snapshots[version] = (result, stored, currencies.calls)
        assert set(result) == {
            "item_sites",
            "on_hand",
            "demand_events",
            "lead_time_observations",
            "open_purchase_lines",
            "open_sales_lines",
            "inventory_items",
            "currencies",
        }
        assert result["currencies"] == ["USD"]
        assert currencies.calls == [("odoo", ["USD"])]
        assert repos["supplier_terms"].calls == []
        for table in _TABLES:
            if table != "supplier_terms":
                assert len(repos[table].calls) == 1, (version, table)
        assert stored["demand_events"] == expected_demand
        assert stored["lead_time_observations"] == expected_lead_time
        assert stored["open_purchase_lines"] == expected_purchase
        assert stored["open_sales_lines"] == expected_sales
        assert {
            row["item_code"]: row["quantity_on_hand"] for row in stored["on_hand"]
        } == {"PIECES-1": 10.0, "DOZENS-1": 5.0}
        assert server.fields_get_calls == {
            "stock.move": 1,
            "purchase.order.line": 1,
            "sale.order.line": 1,
            "product.supplierinfo": 1,
            "uom.uom": 1,
        }

        def _primary_search_index(model):
            seen = 0
            for index, (kind, called) in enumerate(server.calls):
                if kind != "search_read":
                    continue
                call = server.search_calls[seen]
                seen += 1
                if called != model:
                    continue
                if model == "stock.move" and call["domain"] == [
                    ["state", "=", "done"],
                    ["location_dest_id.usage", "in", ["customer", "production"]],
                ]:
                    return index
                if model == "purchase.order.line" and call["domain"] == [
                    ["order_id.state", "in", ["purchase", "done"]],
                    [
                        "move_ids",
                        "any",
                        [
                            ["state", "not in", ["done", "cancel"]],
                            ["location_dest_id.usage", "!=", "supplier"],
                        ],
                    ],
                ]:
                    return index
                if model == "sale.order.line" and call["domain"][:1] == [
                    ["order_id.state", "in", ["sale", "done", "cancel"]]
                ]:
                    return index
                if model == "uom.uom":
                    return index
            raise AssertionError(f"no primary read for {model}")

        for model in (
            "stock.move",
            "purchase.order.line",
            "sale.order.line",
            "uom.uom",
        ):
            assert server.calls.index(("fields_get", model)) < _primary_search_index(
                model
            ), (version, model)
        assert all(
            model == "product.supplierinfo" for model, _reason in server.refusals
        )
        assert len(server.refusals) == 1
        assert {row["business_key"] for row in stored["open_sales_lines"]} == {
            f"odoo:{DB}:sale.order.line:801",
            f"odoo:{DB}:sale.order.line:802",
        }
        assert all(
            row["item_code"] != "SERVICE-1" for row in stored["open_sales_lines"]
        )

    assert snapshots[18] == snapshots[19] == snapshots[20]

    for mode, expected in (
        ("none", "Odoo model 'stock.move' has no unit of measure field"),
        ("list", "Odoo request for model 'stock.move' returned a malformed result"),
        ("null", "Odoo request for model 'stock.move' returned a malformed result"),
    ):
        monkeypatch.setenv("ODOO_BASE_URL", BASE_URL)
        monkeypatch.setenv("ODOO_DB", DB)
        monkeypatch.setenv("ODOO_LOGIN", LOGIN)
        monkeypatch.setenv("ODOO_API_KEY", API_KEY)
        monkeypatch.delenv("ODOO_CA_BUNDLE", raising=False)
        monkeypatch.delenv("ODOO_ALLOW_INSECURE", raising=False)
        server = _VersionServer(20, mode)
        repos = {table: _Repo(table) for table in _TABLES}
        currencies = _CurrenciesRepo()
        with (
            OdooClient(client=server.client()) as client,
            pytest.raises(OdooError) as exc_info,
        ):
            run_sync(
                client=client,
                as_of=AS_OF,
                item_sites_repo=repos["item_sites"],
                on_hand_repo=repos["on_hand"],
                demand_events_repo=repos["demand_events"],
                lead_time_observations_repo=repos["lead_time_observations"],
                open_purchase_lines_repo=repos["open_purchase_lines"],
                open_sales_lines_repo=repos["open_sales_lines"],
                supplier_terms_repo=repos["supplier_terms"],
                inventory_items_repo=repos["inventory_items"],
                currencies_repo=currencies,
            )
        assert str(exc_info.value) == expected
        assert all(call["model"] != "stock.move" for call in server.search_calls)
        assert all(repo.calls == [] for repo in repos.values())
        assert currencies.calls == []

    monkeypatch.setenv("ODOO_BASE_URL", BASE_URL)
    monkeypatch.setenv("ODOO_DB", DB)
    monkeypatch.setenv("ODOO_LOGIN", LOGIN)
    monkeypatch.setenv("ODOO_API_KEY", API_KEY)
    monkeypatch.delenv("ODOO_CA_BUNDLE", raising=False)
    monkeypatch.delenv("ODOO_ALLOW_INSECURE", raising=False)
    server = _VersionServer(20, "refuse")
    repos = {table: _Repo(table) for table in _TABLES}
    currencies = _CurrenciesRepo()
    with (
        OdooClient(client=server.client()) as client,
        pytest.raises(OdooError) as exc_info,
    ):
        run_sync(
            client=client,
            as_of=AS_OF,
            item_sites_repo=repos["item_sites"],
            on_hand_repo=repos["on_hand"],
            demand_events_repo=repos["demand_events"],
            lead_time_observations_repo=repos["lead_time_observations"],
            open_purchase_lines_repo=repos["open_purchase_lines"],
            open_sales_lines_repo=repos["open_sales_lines"],
            supplier_terms_repo=repos["supplier_terms"],
            inventory_items_repo=repos["inventory_items"],
            currencies_repo=currencies,
        )
    assert "stock.move" in str(exc_info.value)
    assert "JSON-RPC error" in str(exc_info.value)
    assert all(call["model"] != "stock.move" for call in server.search_calls)
    assert all(repo.calls == [] for repo in repos.values())
    assert currencies.calls == []
