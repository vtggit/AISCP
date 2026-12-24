"""Issue #2200 proof: open lines follow their stock moves.

A stand-in Odoo server holds order lines of ten pieces and their
stock moves, and evaluates the domains it is sent, including the
``any`` term over ``move_ids``.  Whole syncs, each with a snapshot
time of its own, write three stages of the story: first every rest
has a transfer to come, then two purchase lines and two sales lines
have given up their rest — one of each with a return on its way —
and finally everything has arrived, so the sync names no line at
all.  In between, a sync with an older snapshot that names nothing
closes nothing and one that names the lines reopens none, and an
open purchase line and an open sales line of Acumatica are as they
were at the end.
"""

import json
from datetime import UTC, date, datetime, timedelta
from uuid import uuid4

import httpx

from app.db.connection import get_connection
from app.feed.odoo_client import OdooClient
from app.repositories.open_purchase_lines_postgres_repository import (
    OpenPurchaseLinePostgresRepository,
)
from app.repositories.open_sales_lines_postgres_repository import (
    OpenSalesLinePostgresRepository,
)
from app.sync.odoo import run_sync
from tests.factories import (
    insert_ddmrp_buffer,
    insert_demand_events,
    insert_lead_times,
    insert_open_purchase_line,
)

BASE_URL = "https://odoo.acme.example"
LOGIN = "aierp@acme.example"
API_KEY = "s3cret-odoo-api-key"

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

    def set_move(self, move_id, **changes):
        move = self._lookup("stock.move", move_id)
        assert move is not None, move_id
        move.update(changes)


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


def _purchase_by_key():
    return {
        row["business_key"]: row
        for row in OpenPurchaseLinePostgresRepository().list_latest()
    }


def _sales_by_key():
    return {
        row["business_key"]: row
        for row in OpenSalesLinePostgresRepository().list_latest()
    }


def _plan_rows(client):
    return {
        (row["item_code"], row["site_code"]): row
        for row in _get(client, "/api/ddmrp/plan")["rows"]
    }


def test_issue2200_freeform(client, monkeypatch):
    tag = uuid4().hex[:8]
    today = datetime.now(UTC).date()
    yesterday = today - timedelta(days=1)
    promised = today - timedelta(days=10)
    ordered = today - timedelta(days=15)
    db = f"acme-2200-{tag}"
    site = f"W-{tag}"
    supplier = f"S-{tag}"
    acumatica_key = f"PO:PO2200-{tag}:1"
    acumatica_as_of = datetime(today.year, today.month, today.day, tzinfo=UTC)

    def item(product_id):
        return f"I-{tag}-{product_id}"

    def purchase_key(line_id):
        return f"odoo:{db}:purchase.order.line:{line_id}"

    def sales_key(line_id):
        return f"odoo:{db}:sale.order.line:{line_id}"

    def product_record(product_id, product_type="product"):
        return {
            "id": product_id,
            "default_code": item(product_id),
            "name": item(product_id),
            "type": product_type,
            "uom_id": [1, "Units"],
            "standard_price": 2.0,
            "seller_ids": [],
            "product_tmpl_id": [product_id, item(product_id)],
            "is_storable": True,
            "active": True,
        }

    def move_record(move_id, product_id, source_id, dest_id):
        return {
            "id": move_id,
            "state": "confirmed",
            "product_id": [product_id, item(product_id)],
            "location_id": [source_id, "Location"],
            "location_dest_id": [dest_id, "Location"],
            "quantity": 10.0,
            "date": f"{today.isoformat()} 10:00:00",
            "purchase_line_id": False,
            "uom_id": [1, "Units"],
            "product_uom_id": [1, "Units"],
        }

    records = {
        "stock.quant": [
            {
                "id": 900 + product_id,
                "product_id": [product_id, item(product_id)],
                "location_id": [101, "WH/Stock"],
                "quantity": 5.0,
            }
            for product_id in range(11, 19)
        ],
        "product.product": [
            product_record(product_id) for product_id in (11, 12, 13, 14, 15, 16, 18)
        ]
        + [product_record(17, "service")],
        "stock.location": [
            {
                "id": 101,
                "warehouse_id": [31, site],
                "usage": "internal",
                "active": True,
            },
            {
                "id": 102,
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
                "id": 401,
                "warehouse_id": [31, site],
                "usage": "supplier",
                "active": True,
            },
            {"id": 501, "warehouse_id": [31, site], "usage": "transit", "active": True},
        ],
        "stock.warehouse": [
            {"id": 31, "code": site, "in_type_id": [301, "Receipts"], "active": True}
        ],
        "stock.warehouse.orderpoint": [
            {
                "id": 100 + product_id,
                "product_id": [product_id, item(product_id)],
                "warehouse_id": [31, site],
                "product_min_qty": 5.0,
                "product_max_qty": 20.0,
                "active": True,
            }
            for product_id in range(11, 19)
        ],
        "stock.move": [
            move_record(9001, 11, 401, 101),
            move_record(9002, 12, 501, 101),
            move_record(9003, 13, 401, 101),
            move_record(9004, 14, 401, 101),
            move_record(9101, 15, 101, 201),
            move_record(9102, 16, 101, 102),
            move_record(9103, 16, 101, 201),
            move_record(9104, 16, 401, 101),
            move_record(9105, 15, 101, 201),
            move_record(9106, 17, 101, 201),
            move_record(9107, 18, 401, 201),
        ],
        "purchase.order.line": [
            {
                "id": line_id,
                "product_id": [product_id, item(product_id)],
                "product_qty": 10.0,
                "qty_received": 0.0,
                "date_planned": promised.isoformat(),
                "date_promised": False,
                "order_id": [order_id, f"P{order_id}"],
                "uom_id": [1, "Units"],
                "move_ids": [9000 + line_id - 600],
            }
            for line_id, product_id, order_id in (
                (601, 11, 401),
                (602, 12, 402),
                (603, 13, 403),
                (604, 14, 404),
            )
        ],
        "purchase.order": [
            {
                "id": order_id,
                "name": f"P{order_id}-{tag}",
                "date_approve": False,
                "date_order": ordered.isoformat(),
                "partner_id": [60, "Vendor 2200"],
                "picking_type_id": [301, "Receipts"],
                "state": "purchase",
            }
            for order_id in (401, 402, 403, 404)
        ],
        "stock.picking.type": [{"id": 301, "warehouse_id": [31, site]}],
        "res.partner": [
            {"id": 60, "ref": supplier, "name": "Vendor 2200", "active": True}
        ],
        "sale.order.line": [
            {
                "id": line_id,
                "order_id": [order_id, f"S{order_id}"],
                "product_id": [product_id, item(product_id)],
                "product_uom_qty": 10.0,
                "qty_delivered": 0.0,
                "warehouse_id": [31, site],
                "display_type": False,
                "product_uom_id": [1, "Units"],
                "move_ids": [9100 + line_id - 800],
            }
            for line_id, product_id, order_id in (
                (801, 15, 701),
                (802, 16, 702),
                (803, 16, 703),
                (804, 16, 704),
                (805, 15, 705),
                (806, 17, 706),
                (807, 18, 707),
            )
        ],
        "sale.order": [
            {
                "id": order_id,
                "state": "sale",
                "commitment_date": f"{yesterday.isoformat()} 09:00:00",
                "expected_date": False,
            }
            for order_id in range(701, 708)
        ],
        "res.company": [{"id": 1, "currency_id": [1, "USD"]}],
        "product.supplierinfo": [],
        "uom.uom": [{"id": 1, "active": True, "factor": 1.0}],
    }
    server = _Server(db, records)

    # Seed the demand, lead times and buffers the plan reads, and an
    # Acumatica open line that must stay as it was.
    received = yesterday - timedelta(days=30)
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            daily = {yesterday - timedelta(days=offset): 2.0 for offset in range(360)}
            for product_id in (11, 12, 15, 16):
                insert_demand_events(cur, item(product_id), site, daily, tag=tag)
                insert_lead_times(
                    cur,
                    item(product_id),
                    (
                        (received - timedelta(days=8), received),
                        (received - timedelta(days=10), received),
                        (received - timedelta(days=12), received),
                    ),
                    tag=tag,
                    supplier_code=supplier,
                    site_code=site,
                )
                insert_ddmrp_buffer(cur, item(product_id), site, tag=tag)
            insert_open_purchase_line(
                cur,
                item(14),
                site,
                acumatica_key,
                tag=tag,
                supplier_code=f"SUP-ACUM-{tag}",
                order_type="po",
                open_units=7.0,
                promised_on=today - timedelta(days=5),
                ordered_on=today - timedelta(days=20),
                as_of=acumatica_as_of,
                source_system="acumatica",
            )
        conn.commit()
    finally:
        conn.close()

    # An open sales line of Acumatica too: no Odoo sync may close it.
    acumatica_sales_key = f"SO:SO2200-{tag}:1"
    OpenSalesLinePostgresRepository().upsert_many(
        [
            {
                "business_key": acumatica_sales_key,
                "item_code": item(14),
                "site_code": site,
                "order_type": "SO",
                "open_units": 4.0,
                "ship_on": today + timedelta(days=3),
                "as_of": acumatica_as_of,
                "source_system": "acumatica",
            }
        ]
    )

    stage1 = f"{today.isoformat()}T00:00:00Z"
    stage2 = f"{today.isoformat()}T01:00:00Z"
    older = f"{today.isoformat()}T00:30:00Z"
    stage3 = f"{today.isoformat()}T02:00:00Z"

    # First sync: every rest has a transfer to come.
    _run_sync(monkeypatch, server, stage1)
    purchases = _purchase_by_key()
    assert {
        key: row["open_units"]
        for key, row in purchases.items()
        if key in {purchase_key(line_id) for line_id in (601, 602, 603, 604)}
    } == {purchase_key(line_id): 10.0 for line_id in (601, 602, 603, 604)}
    sales = _sales_by_key()
    assert {
        key: row["open_units"] for key, row in sales.items() if key.startswith("odoo:")
    } == {sales_key(line_id): 10.0 for line_id in (801, 802, 803, 804, 805)}
    assert sales_key(806) not in sales
    assert sales_key(807) not in sales

    # Two purchase lines and two sales lines have given up their
    # rest, one of each with a return on its way.
    server.set_move(9001, state="done")
    server.set_move(9003, location_dest_id=[401, "Suppliers"])
    server.set_move(9101, state="done")
    server.set_move(
        9105, location_id=[201, "Customers"], location_dest_id=[101, "WH/Stock"]
    )
    _run_sync(monkeypatch, server, stage2)
    purchases = _purchase_by_key()
    assert purchases[purchase_key(601)]["open_units"] == 0.0
    assert purchases[purchase_key(603)]["open_units"] == 0.0
    assert purchases[purchase_key(602)]["open_units"] == 10.0
    assert purchases[purchase_key(604)]["open_units"] == 10.0
    sales = _sales_by_key()
    assert sales[sales_key(801)]["open_units"] == 0.0
    assert sales[sales_key(805)]["open_units"] == 0.0
    for line_id in (802, 803, 804):
        assert sales[sales_key(line_id)]["open_units"] == 10.0

    rows = _plan_rows(client)
    assert rows[(item(11), site)]["open_supply"] == 0.0
    assert rows[(item(12), site)]["open_supply"] == 10.0
    assert rows[(item(15), site)]["qualified_demand"] == 0.0
    assert rows[(item(16), site)]["qualified_demand"] == 30.0

    expedite_items = {
        line["item_code"]
        for line in _get(client, "/api/expedite", params={"as_of": today.isoformat()})[
            "lines"
        ]
    }
    assert item(11) not in expedite_items
    assert item(13) not in expedite_items
    assert item(12) in expedite_items

    # An older snapshot that names nothing closes nothing.
    for move_id in (9001, 9002, 9003, 9004, 9101, 9102, 9103, 9104, 9105, 9106, 9107):
        server.set_move(move_id, state="done")
    _run_sync(monkeypatch, server, older)
    purchases = _purchase_by_key()
    assert purchases[purchase_key(602)]["open_units"] == 10.0
    assert purchases[purchase_key(602)]["as_of"].replace("+00:00", "Z") == stage2
    assert purchases[purchase_key(601)]["open_units"] == 0.0
    assert purchases[purchase_key(601)]["as_of"].replace("+00:00", "Z") == stage2
    sales = _sales_by_key()
    assert sales[sales_key(802)]["open_units"] == 10.0
    assert sales[sales_key(802)]["as_of"].replace("+00:00", "Z") == stage2

    # An older snapshot that names the lines reopens none.
    server.set_move(9001, state="confirmed", location_dest_id=[101, "WH/Stock"])
    server.set_move(9002, state="confirmed")
    server.set_move(9003, state="confirmed", location_dest_id=[101, "WH/Stock"])
    server.set_move(9004, state="confirmed")
    server.set_move(9101, state="confirmed")
    server.set_move(9102, state="confirmed")
    server.set_move(9103, state="confirmed")
    server.set_move(9104, state="confirmed")
    server.set_move(
        9105,
        state="confirmed",
        location_id=[101, "WH/Stock"],
        location_dest_id=[201, "Customers"],
    )
    server.set_move(9106, state="confirmed")
    server.set_move(9107, state="confirmed")
    _run_sync(monkeypatch, server, older)
    purchases = _purchase_by_key()
    assert purchases[purchase_key(601)]["open_units"] == 0.0
    assert purchases[purchase_key(603)]["open_units"] == 0.0
    sales = _sales_by_key()
    assert sales[sales_key(801)]["open_units"] == 0.0
    assert sales[sales_key(805)]["open_units"] == 0.0

    # Everything has arrived: no line of Odoo is open, and the rows
    # are still there.
    for move_id in (9001, 9002, 9003, 9004, 9101, 9102, 9103, 9104, 9105, 9106, 9107):
        server.set_move(move_id, state="done")
    _run_sync(monkeypatch, server, stage3)
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT business_key, open_units FROM open_purchase_lines "
                "WHERE source_system = 'odoo'"
            )
            purchase_rows = dict(cur.fetchall())
            cur.execute(
                "SELECT business_key, open_units FROM open_sales_lines "
                "WHERE source_system = 'odoo'"
            )
            sales_rows = dict(cur.fetchall())
            cur.execute(
                "SELECT open_units, as_of FROM open_purchase_lines "
                "WHERE business_key = %s",
                (acumatica_key,),
            )
            acumatica_row = cur.fetchone()
            cur.execute(
                "SELECT open_units, as_of FROM open_sales_lines "
                "WHERE business_key = %s",
                (acumatica_sales_key,),
            )
            acumatica_sales_row = cur.fetchone()
    finally:
        conn.close()
    assert set(purchase_rows) == {
        purchase_key(line_id) for line_id in (601, 602, 603, 604)
    }
    assert all(units == 0.0 for units in purchase_rows.values())
    assert set(sales_rows) == {
        sales_key(line_id) for line_id in (801, 802, 803, 804, 805)
    }
    assert all(units == 0.0 for units in sales_rows.values())
    assert acumatica_row[0] == 7.0
    assert acumatica_row[1] == acumatica_as_of
    assert acumatica_sales_row[0] == 4.0
    assert acumatica_sales_row[1] == acumatica_as_of
