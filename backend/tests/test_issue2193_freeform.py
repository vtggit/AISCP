"""Issue #2193 proof: supplier terms by date, vendor and unit.

One stand-in Odoo server holds one company's products, vendors and
prices. It names a price's unit as the given version does, refuses a
read naming a field the version does not have, leaves archived
records out of its answers, and answers the prices in its own
order. A whole ``run_sync`` on Odoo 18, 19 and 20 stores the same
terms through ``GET /api/supplier-terms``, and a vendor archived
between two syncs loses its rows.
"""

import json
from datetime import UTC, datetime, timedelta

import httpx
import pytest

from app.feed.odoo_client import OdooClient
from app.repositories.supplier_terms_postgres_repository import (
    SupplierTermsPostgresRepository,
)
from app.sync.odoo import run_sync

BASE_URL = "https://odoo.acme.example"
DB = "acme_prod"
LOGIN = "aierp@acme.example"
API_KEY = "s3cret-odoo-api-key"
AS_OF = "2026-12-23T00:00:00Z"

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
    ("stock.quant", "location_id"): "stock.location",
    ("stock.move", "location_id"): "stock.location",
    ("stock.move", "location_dest_id"): "stock.location",
    ("purchase.order.line", "order_id"): "purchase.order",
    ("purchase.order.line", "product_id"): "product.product",
    ("sale.order.line", "order_id"): "sale.order",
    ("sale.order.line", "product_id"): "product.product",
    ("purchase.order", "partner_id"): "res.partner",
    ("purchase.order", "picking_type_id"): "stock.picking.type",
    ("stock.location", "warehouse_id"): "stock.warehouse",
    ("stock.warehouse", "in_type_id"): "stock.picking.type",
}


def _field_names(version, model):
    names = set(_BASE_FIELDS.get(model, set()))
    if model in _UNIT_FIELDS[version]:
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
    ):
        return "float"
    return "char"


def _unit_dict(unit_id, version, model):
    if model == "purchase.order.line":
        fields = ("uom_id",)
    else:
        fields = _UNIT_FIELDS[version][model]
    return {field: [unit_id, UNIT_NAMES.get(unit_id, "Unknown")] for field in fields}


def _ref(record):
    if isinstance(record, (list, tuple)) and record and isinstance(record[0], int):
        return record[0]
    if isinstance(record, int) and not isinstance(record, bool):
        return record
    return None


def _product(product_id, tmpl_id, code, name, unit_id):
    return {
        "id": product_id,
        "product_tmpl_id": [tmpl_id, f"Template {tmpl_id}"],
        "default_code": code,
        "name": name,
        "type": "product",
        "uom_id": [unit_id, UNIT_NAMES[unit_id]],
        "standard_price": 1.0,
        "seller_ids": False,
    }


def _records_for(version, today):
    def day(offset):
        return (today + timedelta(days=offset)).isoformat()

    def price(
        price_id,
        product_id,
        tmpl_id,
        partner_id,
        min_qty,
        unit_id,
        delay,
        sequence,
        date_start,
        date_end,
    ):
        return {
            "id": price_id,
            "product_id": product_id,
            "product_tmpl_id": tmpl_id,
            "partner_id": partner_id,
            "min_qty": min_qty,
            "delay": delay,
            "sequence": sequence,
            "date_start": date_start,
            "date_end": date_end,
            **_unit_dict(unit_id, version, "product.supplierinfo"),
        }

    factor = _FACTOR_FIELD[version]
    return {
        "stock.quant": [],
        "stock.move": [],
        "purchase.order.line": [],
        "sale.order.line": [],
        "purchase.order": [],
        "sale.order": [],
        "stock.location": [],
        "stock.warehouse": [],
        "stock.warehouse.orderpoint": [],
        "stock.picking.type": [],
        "product.product": [
            _product(11, 21, "PIECES-1", "Pieces Widget", 1),
            _product(12, 22, "DOZENS-1", "Dozens Widget", 3),
            _product(13, 31, "BRACKET-A", "Bracket A", 1),
            _product(14, 31, "BRACKET-B", "Bracket B", 3),
            _product(15, 31, False, "Bracket Uncoded", 1),
            _product(16, 32, "SOLO-1", "Solo Widget", 1),
            _product(17, 33, "DEFAULT-1", "Default Widget", 1),
            _product(18, 34, "MIN-1", "Min Widget", 1),
            _product(19, 35, "ARCHIVE-1", "Archive Widget", 1),
            _product(20, 36, "BADUNIT-1", "Bad Unit Widget", 1),
            _product(21, 37, "ZERO-1", "Zero Widget", 1),
        ],
        "res.partner": [
            {"id": 51, "ref": "VEN-1", "name": "Vendor One", "active": True},
            {"id": 52, "ref": False, "name": "Acme Fasteners", "active": True},
            {"id": 53, "ref": "VEN-ARCH", "name": "Archived Vendor", "active": False},
            {"id": 54, "ref": False, "name": False, "active": True},
            {"id": 55, "ref": "VEN-2", "name": "Vendor Two", "active": True},
            {
                "id": 57,
                "ref": "VEN-ARCHIVE",
                "name": "Archive Between",
                "active": True,
            },
        ],
        "res.company": [{"id": 1, "currency_id": [1, "USD"]}],
        "uom.uom": [
            {"id": 1, "active": True, factor: UNIT_VALUES[1]},
            {"id": 3, "active": True, factor: UNIT_VALUES[3]},
        ],
        "product.supplierinfo": [
            # PIECES-1 in Units: first price in dozens, first day counts.
            price(1001, 11, 21, 51, 2, 3, 7, 9, day(0), None),
            price(1002, 11, 21, 51, 30, 1, 8, 1, day(-1), day(1)),
            # Last day counts; vendor 52 falls back to its name.
            price(1003, 11, 21, 52, 10, 1, 9, 2, None, day(0)),
            # Datetime bounds count by their date part.
            price(
                1029,
                11,
                21,
                51,
                30,
                1,
                50,
                1,
                f"{day(-1)}T10:00:00Z",
                f"{day(0)} 23:59:59",
            ),
            # DOZENS-1 in Dozens: first price in pieces.
            price(1004, 12, 22, 51, 24, 1, 4, 3, None, False),
            price(1005, 12, 22, 51, 5, 3, 5, 2, False, None),
            # Template 31: two coded variants and one uncoded variant.
            price(1006, False, 31, 52, 12, 1, 6, 4, None, None),
            # A price for the uncoded variant gives no row, and none for
            # the template's coded variants either.
            price(1032, 15, 31, 55, 6, 1, 14, 5, None, None),
            # Template 32: one coded variant.
            price(1007, False, 32, 51, 3, 1, 2, 1, day(-1), day(1)),
            # MIN-1: the smallest quantity is neither first nor last.
            price(1008, 18, 34, 51, 10, 1, 1, 1, None, None),
            price(1009, 18, 34, 51, 4, 1, 2, 2, None, None),
            price(1010, 18, 34, 51, 7, 1, 3, 3, None, None),
            # DEFAULT-1: first in answer order, the newest price (the
            # highest id), latest start, highest sequence; the lowest
            # sequence is shared by the next two.
            price(1031, 17, 33, 51, 20, 1, 11, 9, day(0), None),
            price(1012, 17, 33, 52, 15, 1, 12, 1, day(-10), None),
            price(1013, 17, 33, 55, 18, 1, 13, 1, day(-5), None),
            # ARCHIVE-1: first price is the vendor archived later.
            price(1014, 19, 35, 57, 9, 1, 21, 1, None, None),
            price(1015, 19, 35, 51, 11, 1, 22, 2, None, None),
            # Unknown unit: the row stays, its quantity is left out.
            price(1016, 20, 36, 51, 5, 99, 31, 1, None, None),
            # Zero minimum is stored as null, also beside a larger
            # minimum of the same vendor.
            price(1024, 21, 37, 51, 0, 1, 41, 1, None, None),
            price(1033, 21, 37, 51, 5, 1, 42, 2, None, None),
            # Excluded prices, each with a quantity that would lower
            # PIECES-1's minimum if it were wrongly kept.
            price(1018, 11, 21, 51, 1, 1, 1, 1, day(1), None),
            price(1019, 11, 21, 51, 1, 1, 1, 1, None, day(-1)),
            price(1020, 11, 21, 51, 1, 1, 1, 1, "not-a-date", None),
            price(1021, 11, 21, 51, 1, 1, 1, 1, None, "2026-02-30"),
            # Trailing garbage or an invalid time makes a bound
            # unparseable, even when its date part alone would count.
            price(1025, 11, 21, 51, 1, 1, 1, 1, day(0) + "junk", None),
            price(1026, 11, 21, 51, 1, 1, 1, 1, f"{day(-1)} 25:99:99", None),
            price(1027, 11, 21, 51, 1, 1, 1, 1, None, day(0) + "junk"),
            price(1028, 11, 21, 51, 1, 1, 1, 1, None, f"{day(0)}T99:00:00Z"),
            price(1022, 11, 21, 53, 1, 1, 1, 1, None, None),
            price(1023, 11, 21, 54, 1, 1, 1, 1, None, None),
        ],
    }


def _row(key, item_code, supplier_code, min_qty, delay, is_default):
    return {
        "business_key": key,
        "source_system": "odoo",
        "item_code": item_code,
        "supplier_code": supplier_code,
        "min_order_qty": min_qty,
        "max_order_qty": None,
        "lot_size": None,
        "lead_time_days": float(delay),
        "is_default": is_default,
    }


def _expected():
    return {
        f"odoo:{DB}:product.supplierinfo:1001:11": _row(
            f"odoo:{DB}:product.supplierinfo:1001:11",
            "PIECES-1",
            "VEN-1",
            24.0,
            7,
            True,
        ),
        f"odoo:{DB}:product.supplierinfo:1002:11": _row(
            f"odoo:{DB}:product.supplierinfo:1002:11",
            "PIECES-1",
            "VEN-1",
            24.0,
            8,
            False,
        ),
        f"odoo:{DB}:product.supplierinfo:1003:11": _row(
            f"odoo:{DB}:product.supplierinfo:1003:11",
            "PIECES-1",
            "Acme Fasteners",
            10.0,
            9,
            False,
        ),
        f"odoo:{DB}:product.supplierinfo:1029:11": _row(
            f"odoo:{DB}:product.supplierinfo:1029:11",
            "PIECES-1",
            "VEN-1",
            24.0,
            50,
            False,
        ),
        f"odoo:{DB}:product.supplierinfo:1004:12": _row(
            f"odoo:{DB}:product.supplierinfo:1004:12", "DOZENS-1", "VEN-1", 2.0, 4, True
        ),
        f"odoo:{DB}:product.supplierinfo:1005:12": _row(
            f"odoo:{DB}:product.supplierinfo:1005:12",
            "DOZENS-1",
            "VEN-1",
            2.0,
            5,
            False,
        ),
        f"odoo:{DB}:product.supplierinfo:1006:13": _row(
            f"odoo:{DB}:product.supplierinfo:1006:13",
            "BRACKET-A",
            "Acme Fasteners",
            12.0,
            6,
            True,
        ),
        f"odoo:{DB}:product.supplierinfo:1006:14": _row(
            f"odoo:{DB}:product.supplierinfo:1006:14",
            "BRACKET-B",
            "Acme Fasteners",
            1.0,
            6,
            True,
        ),
        f"odoo:{DB}:product.supplierinfo:1007:16": _row(
            f"odoo:{DB}:product.supplierinfo:1007:16", "SOLO-1", "VEN-1", 3.0, 2, True
        ),
        f"odoo:{DB}:product.supplierinfo:1008:18": _row(
            f"odoo:{DB}:product.supplierinfo:1008:18", "MIN-1", "VEN-1", 4.0, 1, True
        ),
        f"odoo:{DB}:product.supplierinfo:1009:18": _row(
            f"odoo:{DB}:product.supplierinfo:1009:18", "MIN-1", "VEN-1", 4.0, 2, False
        ),
        f"odoo:{DB}:product.supplierinfo:1010:18": _row(
            f"odoo:{DB}:product.supplierinfo:1010:18", "MIN-1", "VEN-1", 4.0, 3, False
        ),
        f"odoo:{DB}:product.supplierinfo:1031:17": _row(
            f"odoo:{DB}:product.supplierinfo:1031:17",
            "DEFAULT-1",
            "VEN-1",
            20.0,
            11,
            True,
        ),
        f"odoo:{DB}:product.supplierinfo:1012:17": _row(
            f"odoo:{DB}:product.supplierinfo:1012:17",
            "DEFAULT-1",
            "Acme Fasteners",
            15.0,
            12,
            False,
        ),
        f"odoo:{DB}:product.supplierinfo:1013:17": _row(
            f"odoo:{DB}:product.supplierinfo:1013:17",
            "DEFAULT-1",
            "VEN-2",
            18.0,
            13,
            False,
        ),
        f"odoo:{DB}:product.supplierinfo:1014:19": _row(
            f"odoo:{DB}:product.supplierinfo:1014:19",
            "ARCHIVE-1",
            "VEN-ARCHIVE",
            9.0,
            21,
            True,
        ),
        f"odoo:{DB}:product.supplierinfo:1015:19": _row(
            f"odoo:{DB}:product.supplierinfo:1015:19",
            "ARCHIVE-1",
            "VEN-1",
            11.0,
            22,
            False,
        ),
        f"odoo:{DB}:product.supplierinfo:1016:20": _row(
            f"odoo:{DB}:product.supplierinfo:1016:20",
            "BADUNIT-1",
            "VEN-1",
            None,
            31,
            True,
        ),
        f"odoo:{DB}:product.supplierinfo:1024:21": _row(
            f"odoo:{DB}:product.supplierinfo:1024:21", "ZERO-1", "VEN-1", None, 41, True
        ),
        f"odoo:{DB}:product.supplierinfo:1033:21": _row(
            f"odoo:{DB}:product.supplierinfo:1033:21",
            "ZERO-1",
            "VEN-1",
            None,
            42,
            False,
        ),
    }


class _VersionServer:
    def __init__(self, version, today):
        self.version = version
        self.records = _records_for(version, today)
        self.refuse_supplierinfo = False

    def client(self):
        return httpx.Client(transport=httpx.MockTransport(self))

    def set_partner_active(self, partner_id, active):
        for record in self.records["res.partner"]:
            if record["id"] == partner_id:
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
        if args[4] == "fields_get":
            return self._ok(
                body,
                {
                    name: {"type": _field_type(name)}
                    for name in sorted(_field_names(self.version, model))
                },
            )
        assert args[4] == "search_read"
        domain = args[5][0]
        fields = args[6]["fields"]
        if model == "product.supplierinfo" and self.refuse_supplierinfo:
            return self._error(body, "product.supplierinfo is refused")
        known = _field_names(self.version, model)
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
        for term in domain:
            assert (
                isinstance(term, list) and len(term) == 3
            ), f"unexpected domain term {term!r}"
            field, operator, expected = term
            value = self._resolve(record, model, field)
            if operator == "=" and value != expected:
                return False
            if operator == "!=" and value == expected:
                return False
            if operator == "in" and value not in expected:
                return False
            if operator == "not in" and value in expected:
                return False
            assert operator in (
                "=",
                "!=",
                "in",
                "not in",
            ), f"unexpected operator {operator!r}"
        return True


def _run_sync(monkeypatch, server):
    monkeypatch.setenv("ODOO_BASE_URL", BASE_URL)
    monkeypatch.setenv("ODOO_DB", DB)
    monkeypatch.setenv("ODOO_LOGIN", LOGIN)
    monkeypatch.setenv("ODOO_API_KEY", API_KEY)
    monkeypatch.delenv("ODOO_CA_BUNDLE", raising=False)
    monkeypatch.delenv("ODOO_ALLOW_INSECURE", raising=False)
    with OdooClient(client=server.client()) as client:
        return run_sync(client=client, as_of=AS_OF)


def _snapshot(client):
    response = client.get("/api/supplier-terms")
    assert response.status_code == 200, response.text
    rows = {}
    for row in response.json():
        assert isinstance(row["supplier_code"], str) and row["supplier_code"]
        rows[row["business_key"]] = {
            key: row[key]
            for key in (
                "business_key",
                "source_system",
                "item_code",
                "supplier_code",
                "min_order_qty",
                "max_order_qty",
                "lot_size",
                "lead_time_days",
                "is_default",
            )
        }
    return rows


def _odoo_rows(snapshot):
    return {key: row for key, row in snapshot.items() if row["source_system"] == "odoo"}


def test_issue2193_freeform(client, monkeypatch):
    today = datetime.now(UTC).date()
    expected = _expected()
    repo = SupplierTermsPostgresRepository()

    # A row an earlier sync left under the old key, and another
    # ERP's row that must stay.
    repo.upsert_many(
        [
            {
                "business_key": f"odoo:{DB}:product.supplierinfo:999",
                "source_system": "odoo",
                "item_code": "STALE-1",
                "supplier_code": "VEN-1",
                "min_order_qty": 99.0,
                "max_order_qty": None,
                "lot_size": None,
                "lead_time_days": 1.0,
                "is_default": True,
            },
            {
                "business_key": "POVendorInventory:R-1",
                "source_system": "acumatica",
                "item_code": "OTHER-1",
                "supplier_code": "7001",
                "min_order_qty": 25.0,
                "max_order_qty": 25.0,
                "lot_size": 25.0,
                "lead_time_days": 22.0,
                "is_default": True,
            },
        ]
    )

    snapshots = {}
    for version in (18, 19, 20):
        result = _run_sync(monkeypatch, _VersionServer(version, today))
        if version == 18:
            assert result["supplier_terms"] == {
                "inserted": len(expected),
                "updated": 0,
                "removed": 1,
            }
        else:
            assert result["supplier_terms"] == {
                "inserted": 0,
                "updated": len(expected),
                "removed": 0,
            }
        snapshot = _snapshot(client)
        snapshots[version] = snapshot
        assert _odoo_rows(snapshot) == expected
        assert f"odoo:{DB}:product.supplierinfo:999" not in snapshot
        assert snapshot["POVendorInventory:R-1"] == {
            "business_key": "POVendorInventory:R-1",
            "source_system": "acumatica",
            "item_code": "OTHER-1",
            "supplier_code": "7001",
            "min_order_qty": 25.0,
            "max_order_qty": 25.0,
            "lot_size": 25.0,
            "lead_time_days": 22.0,
            "is_default": True,
        }
        items_response = client.get("/api/inventory-items")
        assert items_response.status_code == 200, items_response.text
        descriptions = {
            row["item_code"]: row["description"] for row in items_response.json()
        }
        assert descriptions["PIECES-1"] == "Pieces Widget"
        assert descriptions["BRACKET-A"] == "Bracket A"
        assert descriptions["BRACKET-B"] == "Bracket B"
        currencies_response = client.get("/api/erp-currencies")
        assert currencies_response.status_code == 200, currencies_response.text
        assert ("odoo", "USD") in {
            (row["source_system"], row["currency_code"])
            for row in currencies_response.json()["sources"]
        }
    assert snapshots[18] == snapshots[19] == snapshots[20]

    # Spot-check the rules the expected table encodes.
    assert expected[f"odoo:{DB}:product.supplierinfo:1001:11"]["min_order_qty"] == 24.0
    assert expected[f"odoo:{DB}:product.supplierinfo:1004:12"]["min_order_qty"] == 2.0
    assert expected[f"odoo:{DB}:product.supplierinfo:1009:18"]["min_order_qty"] == 4.0
    assert expected[f"odoo:{DB}:product.supplierinfo:1031:17"]["is_default"] is True
    assert expected[f"odoo:{DB}:product.supplierinfo:1012:17"]["is_default"] is False
    # Bounds with trailing garbage or an invalid time give no row,
    # while wholly valid datetime bounds do.
    assert not any(
        f"odoo:{DB}:product.supplierinfo:{bad_id}:11" in snapshots[20]
        for bad_id in (1025, 1026, 1027, 1028)
    )
    assert f"odoo:{DB}:product.supplierinfo:1029:11" in snapshots[20]
    assert all(row["supplier_code"] for row in expected.values())
    assert "VEN-ARCH" not in {row["supplier_code"] for row in expected.values()}

    # A vendor archived between two syncs loses its rows, and the
    # next price becomes the default.
    server = _VersionServer(20, today)
    server.set_partner_active(57, False)
    _run_sync(monkeypatch, server)
    after_archive = _snapshot(client)
    expected_after_archive = dict(expected)
    del expected_after_archive[f"odoo:{DB}:product.supplierinfo:1014:19"]
    expected_after_archive[f"odoo:{DB}:product.supplierinfo:1015:19"] = {
        **expected_after_archive[f"odoo:{DB}:product.supplierinfo:1015:19"],
        "is_default": True,
    }
    assert _odoo_rows(after_archive) == expected_after_archive
    assert "VEN-ARCHIVE" not in {row["supplier_code"] for row in after_archive.values()}

    # A refused read goes on without the supplier terms and the
    # stored ones stay.
    server.refuse_supplierinfo = True
    refused_result = _run_sync(monkeypatch, server)
    assert "supplier_terms" not in refused_result
    assert _snapshot(client) == after_archive

    # A failed write changes nothing: first a row for another source
    # system, then a row missing a required column.
    with pytest.raises(ValueError):
        repo.replace_for(
            "odoo",
            [
                {
                    "business_key": "should-not-appear",
                    "source_system": "acumatica",
                    "item_code": "OTHER-1",
                    "supplier_code": "7001",
                    "min_order_qty": 1.0,
                    "max_order_qty": None,
                    "lot_size": None,
                    "lead_time_days": 1.0,
                    "is_default": False,
                }
            ],
        )
    assert _snapshot(client) == after_archive
    with pytest.raises(Exception):
        repo.replace_for(
            "odoo",
            [
                {
                    "business_key": f"odoo:{DB}:product.supplierinfo:2000:11",
                    "source_system": "odoo",
                    "supplier_code": "VEN-1",
                    "min_order_qty": 1.0,
                    "max_order_qty": None,
                    "lot_size": None,
                    "lead_time_days": 1.0,
                    "is_default": False,
                }
            ],
        )
    assert _snapshot(client) == after_archive

    # When Odoo has no price left, no row of its is left.
    server.refuse_supplierinfo = False
    server.records["product.supplierinfo"] = []
    empty_result = _run_sync(monkeypatch, server)
    assert empty_result["supplier_terms"] == {
        "inserted": 0,
        "updated": 0,
        "removed": len(expected_after_archive),
    }
    final_snapshot = _snapshot(client)
    assert _odoo_rows(final_snapshot) == {}
    assert "POVendorInventory:R-1" in final_snapshot
