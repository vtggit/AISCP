"""Issue #2197 proof: the stored purchase order number.

A stand-in Odoo server holds three late purchase orders with four
lines — two lines in one order — and one order with no name.  A
whole ``run_sync`` stores each line with its order's ``name`` as
``order_nbr``, or null for the unnamed order.  ``GET /api/expedite``
answers those numbers with ``order_type`` ``purchase`` and the
last part of the business key as ``line_nbr``, beside an Acumatica
line and the unnamed line, which read as before from the business
key.  ``GET /api/exceptions`` has a key for each line and the
remedy of ``GET /api/stockout?include_remedy=true`` names the
order.  With ``order_nbr`` set to null in the table, the lines read
as before, from the business key; the next sync brings the numbers
back, including a renamed order's new number.  Downgrading to
``0059_long_supplier_codes`` and upgrading again keeps every row.
Every row the proof creates is removed in a ``finally``, under
unique business keys.
"""

import json
import os
from datetime import UTC, date, datetime, timedelta
from uuid import uuid4

import httpx
from alembic import command as alembic_command
from alembic.config import Config as AlembicConfig

from app.db.connection import get_connection
from app.feed.odoo_client import OdooClient
from app.repositories.open_purchase_lines_postgres_repository import (
    OpenPurchaseLinePostgresRepository,
)
from app.sync.odoo import run_sync
from tests.factories import (
    delete_seeded,
    insert_demand_events,
    insert_item_site,
    insert_lead_times,
    insert_on_hand,
)
from tests.migration_head import CURRENT_HEAD

_BACKEND_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE_URL = "https://odoo.acme.example"
LOGIN = "aierp@acme.example"
API_KEY = "s3cret-odoo-api-key"

_FIELDS_GET = {
    "stock.move": {"uom_id": {"type": "many2one"}},
    "purchase.order.line": {
        "uom_id": {"type": "many2one"},
        "date_promised": {"type": "datetime"},
    },
    "sale.order.line": {"product_uom_id": {"type": "many2one"}},
    "product.supplierinfo": {"product_uom_id": {"type": "many2one"}},
    "uom.uom": {"factor": {"type": "float"}},
    "purchase.order": {
        "name": {"type": "char"},
        "date_order": {"type": "datetime"},
        "partner_id": {"type": "many2one"},
        "picking_type_id": {"type": "many2one"},
        "state": {"type": "selection"},
    },
}


class _Server:
    """MockTransport stand-in answering authenticate, fields_get and
    search_read from its records, returning each model's records."""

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
                result = dict(_FIELDS_GET.get(model, {}))
            else:
                assert args[4] == "search_read", f"unexpected method {args[4]}"
                records = self.records.get(model, [])
                if model == "purchase.order.line":
                    domain = args[5][0]
                    records = [
                        record
                        for record in records
                        if self._matches_purchase_line(record, domain)
                    ]
                result = [dict(record) for record in records]
        return httpx.Response(
            200,
            content=json.dumps(
                {"jsonrpc": "2.0", "id": body["id"], "result": result}
            ).encode("utf-8"),
            headers={"Content-Type": "application/json"},
        )

    def _ref_id(self, value):
        if isinstance(value, (list, tuple)) and value and isinstance(value[0], int):
            return value[0]
        if isinstance(value, int) and not isinstance(value, bool):
            return value
        return None

    def _lookup(self, model, record_id):
        for record in self.records.get(model, []):
            if record["id"] == record_id:
                return record
        return None

    def _matches_purchase_line(self, record, domain):
        for term in domain:
            field, operator, expected = term
            if operator == "any":
                matched = False
                for move_id in record.get(field) or []:
                    move = self._lookup("stock.move", self._ref_id(move_id))
                    if move is None:
                        continue
                    if all(
                        self._move_term(move, sub_field, sub_operator, sub_expected)
                        for sub_field, sub_operator, sub_expected in expected
                    ):
                        matched = True
                        break
                if not matched:
                    return False
                continue
            if field == "order_id.state":
                order = self._lookup(
                    "purchase.order", self._ref_id(record.get("order_id"))
                )
                value = order.get("state") if order else None
            else:
                value = record.get(field)
            if operator == "=" and value != expected:
                return False
            if operator == "!=" and value == expected:
                return False
            if operator == "in" and value not in expected:
                return False
            if operator == "not in" and value in expected:
                return False
            assert operator in ("=", "!=", "in", "not in"), f"unexpected {operator!r}"
        return True

    def _move_term(self, move, field, operator, expected):
        if field == "state":
            value = move.get("state")
        elif field in ("location_id.usage", "location_dest_id.usage"):
            key = field.split(".")[0]
            location = self._lookup("stock.location", self._ref_id(move.get(key)))
            value = location.get("usage") if location else None
        else:
            raise AssertionError(f"unexpected move field {field!r}")
        if operator == "=":
            return value == expected
        if operator == "!=":
            return value != expected
        if operator == "in":
            return value in expected
        if operator == "not in":
            return value not in expected
        raise AssertionError(f"unexpected operator {operator!r}")

    def client(self):
        return httpx.Client(transport=httpx.MockTransport(self))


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


def _stored_by_key():
    return {
        row["business_key"]: row
        for row in OpenPurchaseLinePostgresRepository().list_latest()
    }


def _expedite_by_item(client, as_of):
    payload = _get(client, "/api/expedite", params={"as_of": as_of.isoformat()})
    return {line["item_code"]: line for line in payload["lines"]}


def _business_keys_present():
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT business_key FROM open_purchase_lines")
            return {row[0] for row in cur.fetchall()}
    finally:
        conn.close()


def test_issue2197_freeform(client, monkeypatch):
    tag = uuid4().hex[:8]
    today = datetime.now(UTC).date()
    promised = today - timedelta(days=10)
    ordered = promised - timedelta(days=5)
    sync_as_of = f"{today.isoformat()}T00:00:00Z"
    db = f"acme-2197-{tag}"
    site = f"SITE2197-{tag}"
    item_a = f"ITEM2197-{tag}-A"
    item_b = f"ITEM2197-{tag}-B"
    item_c = f"ITEM2197-{tag}-C"
    item_d = f"ITEM2197-{tag}-D"
    item_e = f"ITEM2197-{tag}-E"
    supplier = f"SUP2197-{tag}"
    name_a = f"P2197-{tag}-A"
    name_b = f"P2197-{tag}-B"
    renamed_b = f"P2197-{tag}-B2"
    acumatica_key = f"PO:PO2197-{tag}:1"
    odoo_keys = [
        f"odoo:{db}:purchase.order.line:{line_id}" for line_id in (601, 602, 603, 604)
    ]
    all_keys = odoo_keys + [acumatica_key]

    records = {
        "stock.quant": [],
        "stock.location": [
            {"id": 101, "warehouse_id": 31, "usage": "internal"},
            {"id": 401, "warehouse_id": 31, "usage": "supplier"},
        ],
        "stock.move": [
            {
                "id": 901,
                "state": "confirmed",
                "product_id": 11,
                "location_id": 401,
                "location_dest_id": 101,
                "quantity": 10,
                "purchase_line_id": 601,
                "uom_id": [1, "Units"],
            },
            {
                "id": 902,
                "state": "confirmed",
                "product_id": 12,
                "location_id": 401,
                "location_dest_id": 101,
                "quantity": 8,
                "purchase_line_id": 602,
                "uom_id": [1, "Units"],
            },
            {
                "id": 903,
                "state": "confirmed",
                "product_id": 13,
                "location_id": 401,
                "location_dest_id": 101,
                "quantity": 6,
                "purchase_line_id": 603,
                "uom_id": [1, "Units"],
            },
            {
                "id": 904,
                "state": "confirmed",
                "product_id": 14,
                "location_id": 401,
                "location_dest_id": 101,
                "quantity": 4,
                "purchase_line_id": 604,
                "uom_id": [1, "Units"],
            },
        ],
        "sale.order.line": [],
        "product.supplierinfo": [],
        "res.company": [{"id": 1, "currency_id": [1, "USD"]}],
        "product.product": [
            {
                "id": product_id,
                "default_code": code,
                "name": code,
                "uom_id": [1, "Units"],
                "is_storable": False,
                "standard_price": 2.0,
                "seller_ids": [],
            }
            for product_id, code in (
                (11, item_a),
                (12, item_b),
                (13, item_c),
                (14, item_d),
            )
        ],
        "purchase.order.line": [
            {
                "id": 601,
                "product_id": 11,
                "product_qty": 10,
                "qty_received": 0,
                "date_planned": f"{promised.isoformat()} 09:30:00",
                "date_promised": False,
                "order_id": 401,
                "uom_id": [1, "Units"],
                "move_ids": [901],
            },
            {
                "id": 602,
                "product_id": 12,
                "product_qty": 8,
                "qty_received": 0,
                "date_planned": f"{promised.isoformat()} 09:30:00",
                "date_promised": False,
                "order_id": 401,
                "uom_id": [1, "Units"],
                "move_ids": [902],
            },
            {
                "id": 603,
                "product_id": 13,
                "product_qty": 6,
                "qty_received": 0,
                "date_planned": f"{promised.isoformat()} 09:30:00",
                "date_promised": False,
                "order_id": 402,
                "uom_id": [1, "Units"],
                "move_ids": [903],
            },
            {
                "id": 604,
                "product_id": 14,
                "product_qty": 4,
                "qty_received": 0,
                "date_planned": f"{promised.isoformat()} 09:30:00",
                "date_promised": False,
                "order_id": 403,
                "uom_id": [1, "Units"],
                "move_ids": [904],
            },
        ],
        "purchase.order": [
            {
                "id": 401,
                "name": name_a,
                "date_approve": False,
                "date_order": f"{ordered.isoformat()} 14:00:00",
                "partner_id": 60,
                "picking_type_id": 41,
                "state": "purchase",
            },
            {
                "id": 402,
                "name": name_b,
                "date_approve": False,
                "date_order": f"{ordered.isoformat()} 14:00:00",
                "partner_id": 60,
                "picking_type_id": 41,
                "state": "purchase",
            },
            {
                "id": 403,
                "name": False,
                "date_approve": False,
                "date_order": f"{ordered.isoformat()} 14:00:00",
                "partner_id": 60,
                "picking_type_id": 41,
                "state": "purchase",
            },
        ],
        "stock.picking.type": [{"id": 41, "warehouse_id": 31}],
        "stock.warehouse": [{"id": 31, "code": site}],
        "res.partner": [{"id": 60, "ref": supplier, "name": "Vendor 2197"}],
    }
    server = _Server(db, records)

    try:
        _run_sync(monkeypatch, server, sync_as_of)

        stored = _stored_by_key()
        assert stored[odoo_keys[0]]["order_nbr"] == name_a
        assert stored[odoo_keys[1]]["order_nbr"] == name_a
        assert stored[odoo_keys[2]]["order_nbr"] == name_b
        assert stored[odoo_keys[3]]["order_nbr"] is None

        assert OpenPurchaseLinePostgresRepository().upsert_many(
            [
                {
                    "business_key": acumatica_key,
                    "item_code": item_e,
                    "site_code": site,
                    "supplier_code": supplier,
                    "order_type": "PO",
                    "open_units": 7.0,
                    "promised_on": promised,
                    "ordered_on": ordered,
                    "as_of": sync_as_of,
                    "source_system": "acumatica",
                }
            ]
        ) == {"inserted": 1, "updated": 0}

        conn = get_connection()
        try:
            with conn.cursor() as cur:
                insert_demand_events(
                    cur,
                    item_a,
                    site,
                    {today - timedelta(days=offset): 10.0 for offset in range(360)},
                    tag=tag,
                    source_system="odoo",
                )
                insert_lead_times(
                    cur,
                    item_a,
                    [
                        (
                            ordered + timedelta(days=offset),
                            ordered + timedelta(days=offset + 5),
                        )
                        for offset in range(3)
                    ],
                    tag=tag,
                    supplier_code=supplier,
                    source_system="odoo",
                )
                insert_item_site(
                    cur,
                    item_a,
                    site,
                    tag=tag,
                    unit_cost=2.0,
                    reorder_point=120.0,
                    safety_stock=5.0,
                    max_qty=400.0,
                    order_qty=50.0,
                    source_system="odoo",
                )
                insert_on_hand(
                    cur,
                    item_a,
                    site,
                    30.0,
                    datetime(today.year, today.month, today.day, tzinfo=UTC),
                    tag=tag,
                    source_system="odoo",
                )
            conn.commit()
        finally:
            conn.close()

        lines = _expedite_by_item(client, today)
        assert lines[item_a]["order_type"] == "purchase"
        assert lines[item_a]["order_nbr"] == name_a
        assert lines[item_a]["line_nbr"] == "601"
        assert lines[item_b]["order_type"] == "purchase"
        assert lines[item_b]["order_nbr"] == name_a
        assert lines[item_b]["line_nbr"] == "602"
        assert lines[item_c]["order_type"] == "purchase"
        assert lines[item_c]["order_nbr"] == name_b
        assert lines[item_c]["line_nbr"] == "603"
        assert lines[item_d]["order_type"] == "purchase.order.line"
        assert lines[item_d]["order_nbr"] == db
        assert lines[item_d]["line_nbr"] == "604"
        assert lines[item_e]["order_type"] == "PO"
        assert lines[item_e]["order_nbr"] == f"PO2197-{tag}"
        assert lines[item_e]["line_nbr"] == "1"

        exception_keys = {row["key"] for row in _get(client, "/api/exceptions")["rows"]}
        assert f"expedite_late:{name_a}/601" in exception_keys
        assert f"expedite_late:{name_a}/602" in exception_keys
        assert f"expedite_late:{name_b}/603" in exception_keys
        assert f"expedite_late:{db}/604" in exception_keys
        assert f"expedite_late:PO2197-{tag}/1" in exception_keys

        stockout_rows = _get(
            client, "/api/stockout", params={"include_remedy": "true", "limit": 100}
        )
        row_a = next(row for row in stockout_rows if row["item_code"] == item_a)
        assert row_a["remedy"] is not None
        assert row_a["remedy"]["kind"] == "expedite"
        assert row_a["remedy"]["order_type"] == "purchase"
        assert row_a["remedy"]["order_nbr"] == name_a
        assert row_a["remedy"]["line_nbr"] == "601"

        conn = get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE open_purchase_lines SET order_nbr = NULL "
                    "WHERE business_key = ANY(%s)",
                    (odoo_keys,),
                )
            conn.commit()
        finally:
            conn.close()

        lines = _expedite_by_item(client, today)
        assert lines[item_a]["order_type"] == "purchase.order.line"
        assert lines[item_a]["order_nbr"] == db
        assert lines[item_a]["line_nbr"] == "601"
        assert lines[item_b]["order_type"] == "purchase.order.line"
        assert lines[item_b]["order_nbr"] == db
        assert lines[item_b]["line_nbr"] == "602"
        assert lines[item_c]["order_type"] == "purchase.order.line"
        assert lines[item_c]["order_nbr"] == db
        assert lines[item_c]["line_nbr"] == "603"
        assert lines[item_d]["order_type"] == "purchase.order.line"
        assert lines[item_d]["order_nbr"] == db
        assert lines[item_d]["line_nbr"] == "604"
        assert lines[item_e]["order_type"] == "PO"
        assert lines[item_e]["order_nbr"] == f"PO2197-{tag}"
        assert lines[item_e]["line_nbr"] == "1"

        server.records["purchase.order"][1]["name"] = renamed_b
        _run_sync(monkeypatch, server, sync_as_of)
        stored = _stored_by_key()
        assert stored[odoo_keys[0]]["order_nbr"] == name_a
        assert stored[odoo_keys[1]]["order_nbr"] == name_a
        assert stored[odoo_keys[2]]["order_nbr"] == renamed_b
        assert stored[odoo_keys[3]]["order_nbr"] is None
        lines = _expedite_by_item(client, today)
        assert lines[item_c]["order_type"] == "purchase"
        assert lines[item_c]["order_nbr"] == renamed_b
        assert lines[item_c]["line_nbr"] == "603"

        # An order that has lost its name: the next sync writes null over
        # the number it had, and its line reads as before.
        server.records["purchase.order"][1]["name"] = False
        _run_sync(monkeypatch, server, sync_as_of)
        stored = _stored_by_key()
        assert stored[odoo_keys[0]]["order_nbr"] == name_a
        assert stored[odoo_keys[2]]["order_nbr"] is None
        lines = _expedite_by_item(client, today)
        assert lines[item_c]["order_type"] == "purchase.order.line"
        assert lines[item_c]["order_nbr"] == db
        assert lines[item_c]["line_nbr"] == "603"

        alembic_command.downgrade(_alembic_config(), "0059_long_supplier_codes")
        assert _revision() == "0059_long_supplier_codes"
        assert _business_keys_present() == set(all_keys)
        alembic_command.upgrade(_alembic_config(), "head")
        assert _revision() == CURRENT_HEAD
        assert _business_keys_present() == set(all_keys)
    finally:
        try:
            try:
                if _revision() != CURRENT_HEAD:
                    alembic_command.upgrade(_alembic_config(), "head")
            except Exception:
                pass
            conn = get_connection()
            try:
                with conn.cursor() as cur:
                    cur.execute(
                        "DELETE FROM open_purchase_lines "
                        "WHERE business_key = ANY(%s)",
                        (all_keys,),
                    )
                    delete_seeded(cur, tag=tag)
                    for table in ("exception_acks", "exception_first_seen"):
                        cur.execute(
                            f"DELETE FROM {table} WHERE key LIKE %s",
                            (f"%{tag}%",),
                        )
                    cur.execute(
                        "DELETE FROM exception_ack_events WHERE key LIKE %s",
                        (f"%{tag}%",),
                    )
                conn.commit()
            finally:
                conn.close()
        except Exception:
            pass
