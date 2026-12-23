"""Issue #2192 proof: draft purchase orders on Odoo 18, 19 and 20.

The stand-in Odoo server is fully mocked with an ``httpx.MockTransport``
(no network, no database). It names a purchase line's unit as the
given version does, names a stock move's unit ``product_uom`` as in
Odoo 18 and 19, and refuses a create that names any other unit field
for a purchase line.

Proved here:

  * on each of Odoo 18, 19 and 20, drafts for a product kept in
    pieces and one kept in dozens are created with the product's
    own unit under the version's name, the quantity, the price and
    a ``discount`` of 0, and ``purchase.order.line`` is asked once
    for the client's lifetime;
  * a second client that finds an existing order, and a preview of
    another, ask no further question and create nothing;
  * a server whose purchase lines have none of the three unit names,
    and one that refuses the question, raise ``OdooError`` naming
    ``purchase.order.line`` and create nothing.
  * Odoo 18's ``factor_inv`` ("Bigger Ratio": how many reference
    units one unit is) is used as read: two dozens of a product
    kept in pieces read as 24 pieces, and 24 pieces of a product
    kept in dozens read as 2 dozens, both when the piece is the
    reference unit (a dozen answers 12) and when a pack of four is
    (a piece answers 0.25, below 1, and a dozen 3).
"""

import json
from urllib.parse import quote

import httpx
import pytest

from app.feed.odoo_client import OdooClient, OdooError

BASE_URL = "https://odoo.acme.example"
DB = "acme_prod"
LOGIN = "aierp@acme.example"
API_KEY = "s3cret-odoo-api-key"
UID = 9

SITE_CODE = "WH-1"
SUPPLIER_CODE = "VENDOR-9"
PARTNER_ID = 501
PICKING_TYPE_ID = 301

PIECES = {"id": 11, "default_code": "PIECES-1", "uom_id": [1, "Units"]}
DOZENS = {"id": 12, "default_code": "DOZENS-1", "uom_id": [3, "Dozens"]}
PARTNER = {"id": PARTNER_ID, "ref": SUPPLIER_CODE, "name": "Vendor Nine"}
WAREHOUSE = {"id": 201, "code": SITE_CODE, "in_type_id": PICKING_TYPE_ID}
LOCATION = {"id": 101, "warehouse_id": [WAREHOUSE["id"], SITE_CODE]}
_MOVES = [
    {
        "id": 101,
        "product_id": [PIECES["id"], "Pieces"],
        "location_id": [LOCATION["id"], "WH/Stock"],
        "quantity": 2.0,
        "date": "2026-01-10 10:00:00",
        "product_uom": [3, "Dozens"],
        "product_uom_id": [3, "Dozens"],
        "uom_id": [3, "Dozens"],
    },
    {
        "id": 102,
        "product_id": [DOZENS["id"], "Dozens"],
        "location_id": [LOCATION["id"], "WH/Stock"],
        "quantity": 24.0,
        "date": "2026-01-11 10:00:00",
        "product_uom": [1, "Units"],
        "product_uom_id": [1, "Units"],
        "uom_id": [1, "Units"],
    },
]

# The unit fields a version names for a purchase line, in the order
# the sync's reads try them.
_PURCHASE_LINE_UNIT_FIELDS = {
    18: ("product_uom",),
    19: ("product_uom_id", "product_uom"),
    20: ("uom_id", "product_uom_id"),
}
_EXPECTED_UNIT_FIELD = {18: "product_uom", 19: "product_uom_id", 20: "uom_id"}
_UNIT_FIELDS = ("uom_id", "product_uom_id", "product_uom")
# Odoo 18's ``uom.uom`` has ``factor_inv``; Odoo 19 and 20 have only
# ``factor``.
_FACTOR_FIELD = {18: "factor_inv", 19: "factor", 20: "factor"}
# A unit's size in reference units, as Odoo 18's ``factor_inv`` and
# Odoo 19 and 20's ``factor`` answer it: with the piece as the
# reference a dozen is 12; with a pack of four as the reference a
# piece is 0.25 and a dozen 3.
_UNIT_FACTORS = {1: 1.0, 3: 12.0}
_PACK_FACTORS = {1: 0.25, 3: 3.0}


def _origin(item_code):
    return (
        "AIERP:replenishment:"
        + quote(item_code, safe="")
        + ":"
        + quote(SITE_CODE, safe="")
    )


class _VersionServer:
    """MockTransport handler for one Odoo version."""

    def __init__(self, version, mode="normal"):
        self.version = version
        self.mode = mode
        self.products = [PIECES, DOZENS]
        self.orders = []
        self.order_lines = []
        self.created = []
        self.events = []
        self.fields_get_counts = {}
        self._next_id = 700

    def handle(self, request: httpx.Request) -> httpx.Response:
        assert str(request.url) == f"{BASE_URL}/jsonrpc", f"request to {request.url}"
        assert request.method == "POST"
        envelope = json.loads(request.content)
        params = envelope["params"]
        service, method, args = params["service"], params["method"], params["args"]
        if service == "common" and method == "authenticate":
            assert args == [DB, LOGIN, API_KEY, {}], f"unexpected authenticate {args}"
            self.events.append(("authenticate", None))
            return self._ok(envelope["id"], UID)
        assert service == "object" and method == "execute_kw"
        model, kw_method, payload = args[3], args[4], args[5]
        self.events.append((kw_method, model))
        if kw_method == "fields_get":
            return self._fields_get(envelope["id"], model, args)
        if kw_method == "search_read":
            kwargs = args[6] if len(args) > 6 else {}
            return self._ok(
                envelope["id"],
                self._search(model, payload[0], kwargs.get("fields")),
            )
        if kw_method == "create" and model == "purchase.order":
            return self._create(envelope["id"], payload[0])
        raise AssertionError(f"unexpected call {kw_method} on {model}")

    def _fields_get(self, request_id, model, args):
        assert args[5] == []
        assert args[6] == {"attributes": ["type"]}
        self.fields_get_counts[model] = self.fields_get_counts.get(model, 0) + 1
        if model == "purchase.order.line" and self.mode == "refuse":
            return httpx.Response(
                200,
                json={
                    "jsonrpc": "2.0",
                    "id": request_id,
                    "error": {"code": 1, "message": "fields_get refused"},
                },
            )
        if model == "purchase.order.line":
            fields = {"discount": {"type": "float"}}
            if self.mode != "no_unit":
                for name in _PURCHASE_LINE_UNIT_FIELDS[self.version]:
                    fields[name] = {"type": "many2one"}
            return self._ok(request_id, fields)
        if model == "stock.move":
            return self._ok(request_id, {"product_uom": {"type": "many2one"}})
        if model == "uom.uom":
            return self._ok(
                request_id, {_FACTOR_FIELD[self.version]: {"type": "float"}}
            )
        return self._ok(request_id, {})

    def _create(self, request_id, values):
        assert values["partner_id"] == PARTNER_ID
        assert values["picking_type_id"] == PICKING_TYPE_ID
        lines = values["order_line"]
        assert len(lines) == 1 and lines[0][0] == 0 and lines[0][1] == 0
        line = lines[0][2]
        named = [name for name in _UNIT_FIELDS if name in line]
        if named != [_EXPECTED_UNIT_FIELD[self.version]]:
            return httpx.Response(
                200,
                json={
                    "jsonrpc": "2.0",
                    "id": request_id,
                    "error": {
                        "code": 1,
                        "message": "unknown unit field on purchase.order.line",
                    },
                },
            )
        self._next_id += 1
        self.created.append(values)
        self.orders.append(
            {
                "id": self._next_id,
                "name": f"PO/2026/{self._next_id:04d}",
                "state": "draft",
                **values,
            }
        )
        for _op, _sequence, line_values in lines:
            self.order_lines.append(
                {
                    "order_id": self._next_id,
                    "product_id": line_values["product_id"],
                    "product_qty": line_values["product_qty"],
                    "partner_id": values["partner_id"],
                }
            )
        return self._ok(request_id, self._next_id)

    def _search(self, model, domain, fields):
        if model == "stock.move":
            assert domain == [
                ["state", "=", "done"],
                ["location_dest_id.usage", "in", ["customer", "production"]],
            ]
            return [self._project(record, fields) for record in _MOVES]
        if model == "stock.location":
            assert domain[0][0] == "id" and domain[0][1] == "in"
            return (
                [self._project(LOCATION, fields)]
                if LOCATION["id"] in domain[0][2]
                else []
            )
        if model == "uom.uom":
            assert domain[0][0] == "id" and domain[0][1] == "in"
            assert domain[1] == ["active", "in", [True, False]]
            assert fields == [_FACTOR_FIELD[self.version]]
            factors = _PACK_FACTORS if self.mode == "pack_reference" else _UNIT_FACTORS
            return [
                {"id": unit_id, fields[0]: factors[unit_id]}
                for unit_id in sorted(domain[0][2])
                if unit_id in factors
            ]
        key, op, value = domain[0]
        if model == "product.product":
            if key == "id":
                assert op == "in"
                return [
                    self._project(record, fields)
                    for record in self.products
                    if record["id"] in value
                ]
            assert key == "default_code" and op == "="
            return [
                self._project(record, fields)
                for record in self.products
                if record.get(key) == value
            ]
        if model == "res.partner":
            assert key in ("ref", "name") and op == "="
            return [
                self._project(record, fields)
                for record in [PARTNER]
                if record.get(key) == value
            ]
        if model == "stock.warehouse":
            if key == "id":
                assert op == "in"
                return (
                    [self._project(WAREHOUSE, fields)]
                    if WAREHOUSE["id"] in value
                    else []
                )
            assert key == "code" and op == "="
            return [
                self._project(record, fields)
                for record in [WAREHOUSE]
                if record.get(key) == value
            ]
        if model == "purchase.order":
            if key == "id":
                assert op == "=" and len(domain) == 1
                return [
                    self._project(record, fields)
                    for record in self.orders
                    if record.get("id") == value
                ]
            assert key == "origin" and op == "ilike"
            assert domain[1] == ["state", "in", ["draft", "sent", "to approve"]]
            return [
                self._project(record, fields)
                for record in self.orders
                if isinstance(record.get("origin"), str)
                and value.lower() in record["origin"].lower()
                and record.get("state") in ("draft", "sent", "to approve")
            ]
        if model == "purchase.order.line":
            assert key == "order_id" and op == "="
            return [
                record for record in self.order_lines if record.get("order_id") == value
            ]
        raise AssertionError(f"unexpected model {model}")

    @staticmethod
    def _project(record, fields):
        if fields:
            projected = {"id": record["id"]} if "id" in record else {}
            projected.update({field: record.get(field) for field in fields})
            return projected
        return dict(record)

    @staticmethod
    def _ok(request_id, result):
        return httpx.Response(
            200, json={"jsonrpc": "2.0", "id": request_id, "result": result}
        )


def test_issue2192_freeform(monkeypatch):
    for var in ("ODOO_CA_BUNDLE", "ODOO_TIMEOUT_SECONDS", "ODOO_ALLOW_INSECURE"):
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setenv("ODOO_BASE_URL", BASE_URL)
    monkeypatch.setenv("ODOO_DB", DB)
    monkeypatch.setenv("ODOO_LOGIN", LOGIN)
    monkeypatch.setenv("ODOO_API_KEY", API_KEY)
    monkeypatch.setenv("ODOO_ALLOW_WRITES", "1")

    def make_client(server):
        http_client = httpx.Client(transport=httpx.MockTransport(server.handle))
        return OdooClient(client=http_client), http_client

    for version in (18, 19, 20):
        unit_field = _EXPECTED_UNIT_FIELD[version]
        server = _VersionServer(version)
        client, http_client = make_client(server)
        with client:
            pieces = client.create_draft_purchase_order(
                item_code=PIECES["default_code"],
                site_code=SITE_CODE,
                supplier_code=SUPPLIER_CODE,
                quantity=12,
                unit_price=2.5,
            )
            dozens = client.create_draft_purchase_order(
                item_code=DOZENS["default_code"],
                site_code=SITE_CODE,
                supplier_code=SUPPLIER_CODE,
                quantity=24,
                unit_price=10.0,
            )
        http_client.close()
        assert pieces == {
            "odoo_id": 701,
            "name": "PO/2026/0701",
            "state": "draft",
            "already_existed": False,
        }
        assert dozens == {
            "odoo_id": 702,
            "name": "PO/2026/0702",
            "state": "draft",
            "already_existed": False,
        }
        assert server.created == [
            {
                "partner_id": PARTNER_ID,
                "picking_type_id": PICKING_TYPE_ID,
                "origin": _origin(PIECES["default_code"]),
                "order_line": [
                    [
                        0,
                        0,
                        {
                            "product_id": 11,
                            "product_qty": 12,
                            "price_unit": 2.5,
                            unit_field: 1,
                            "discount": 0,
                        },
                    ]
                ],
            },
            {
                "partner_id": PARTNER_ID,
                "picking_type_id": PICKING_TYPE_ID,
                "origin": _origin(DOZENS["default_code"]),
                "order_line": [
                    [
                        0,
                        0,
                        {
                            "product_id": 12,
                            "product_qty": 24,
                            "price_unit": 10.0,
                            unit_field: 3,
                            "discount": 0,
                        },
                    ]
                ],
            },
        ]
        assert server.fields_get_counts == {"purchase.order.line": 1}
        first_create = server.events.index(("create", "purchase.order"))
        assert server.events[first_create - 1] == ("fields_get", "purchase.order.line")

        second, second_http = make_client(server)
        with second:
            found = second.create_draft_purchase_order(
                item_code=PIECES["default_code"],
                site_code=SITE_CODE,
                supplier_code=SUPPLIER_CODE,
                quantity=12,
                unit_price=2.5,
            )
            preview = second.preview_draft_purchase_order(
                item_code=DOZENS["default_code"],
                site_code=SITE_CODE,
                supplier_code=SUPPLIER_CODE,
            )
        second_http.close()
        assert found == {
            "odoo_id": 701,
            "name": "PO/2026/0701",
            "state": "draft",
            "already_existed": True,
        }
        assert preview == {
            "resolved": {
                "product_id": 12,
                "partner_id": PARTNER_ID,
                "picking_type_id": PICKING_TYPE_ID,
            },
            "origin": _origin(DOZENS["default_code"]),
            "existing": {"odoo_id": 702, "name": "PO/2026/0702", "state": "draft"},
        }
        assert server.fields_get_counts == {"purchase.order.line": 1}
        assert len(server.created) == 2

    for mode in ("no_unit", "refuse"):
        server = _VersionServer(20, mode)
        client, http_client = make_client(server)
        with client, pytest.raises(OdooError) as exc_info:
            client.create_draft_purchase_order(
                item_code=PIECES["default_code"],
                site_code=SITE_CODE,
                supplier_code=SUPPLIER_CODE,
                quantity=12,
                unit_price=2.5,
            )
        http_client.close()
        assert "purchase.order.line" in str(exc_info.value)
        assert server.created == []

    # Odoo 18's ``factor_inv`` is used as read: with the piece as the
    # reference unit a dozen answers 12, so two dozens of a product
    # kept in pieces read as 24, and 24 pieces of a product kept in
    # dozens read as 2.
    server = _VersionServer(18)
    client, http_client = make_client(server)
    with client:
        rows = client.read_demand_events()
    http_client.close()
    assert rows == [
        {
            "business_key": f"odoo:{DB}:stock.move:101",
            "item_code": PIECES["default_code"],
            "site_code": SITE_CODE,
            "quantity": 24.0,
            "occurred_on": "2026-01-10",
            "event_type": "shipment",
            "source_system": "odoo",
        },
        {
            "business_key": f"odoo:{DB}:stock.move:102",
            "item_code": DOZENS["default_code"],
            "site_code": SITE_CODE,
            "quantity": 2.0,
            "occurred_on": "2026-01-11",
            "event_type": "shipment",
            "source_system": "odoo",
        },
    ]
    assert server.fields_get_counts == {"stock.move": 1, "uom.uom": 1}

    # A ``factor_inv`` below 1 is used as read too: with a pack of
    # four as the reference unit a piece answers 0.25 and a dozen 3,
    # and the same two dozens read as 24 and the same 24 pieces as 2.
    server = _VersionServer(18, "pack_reference")
    client, http_client = make_client(server)
    with client:
        rows = client.read_demand_events()
    http_client.close()
    assert rows == [
        {
            "business_key": f"odoo:{DB}:stock.move:101",
            "item_code": PIECES["default_code"],
            "site_code": SITE_CODE,
            "quantity": 24.0,
            "occurred_on": "2026-01-10",
            "event_type": "shipment",
            "source_system": "odoo",
        },
        {
            "business_key": f"odoo:{DB}:stock.move:102",
            "item_code": DOZENS["default_code"],
            "site_code": SITE_CODE,
            "quantity": 2.0,
            "occurred_on": "2026-01-11",
            "event_type": "shipment",
            "source_system": "odoo",
        },
    ]
    assert server.fields_get_counts == {"stock.move": 1, "uom.uom": 1}
