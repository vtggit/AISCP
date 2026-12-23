"""Issue #2191 proof: open purchase orders count for the draft-PO tag.

The Odoo server is fully mocked with an ``httpx.MockTransport``
stand-in whose ``purchase.order`` search implements ``ilike`` as
case-insensitive substring pattern matching (``%`` matches any
sequence, ``_`` any single character) over the three open states,
so the client's whole-token post-filter and wildcard behaviour are
exercised through ``POST /api/replenishment/actions/draft-po``.
The item code carries an underscore and a slash, so its origin tag
carries both ``_`` and ``%``.

Proved here:

  * an existing order in each of ``draft``, ``sent`` and
    ``to approve``, alone and merged with two other origins, is
    returned by both preview and confirm with no create;
  * a merged order with another quantity, another supplier, no
    line of the item, or two lines of the item answers 409 with
    the whole state-specific message on confirm (preview still
    returns it under ``existing`` with 200) and creates nothing;
  * two orders for the item-site answer 409 with both names
    sorted, on preview and on confirm;
  * ``purchase``, ``done`` and ``cancel`` orders, and open orders
    whose origins the ``ilike`` search finds although they belong
    to another item or site, do not count and one draft is created;
  * one audit row is written per confirm asked for and none for
    a preview.
"""

import json
import re
from urllib.parse import quote

import httpx
import psycopg2
import psycopg2.extras
from fastapi.testclient import TestClient

import app.api.replenishment_actions as replenishment_actions
from app.db.connection import get_connection
from app.feed.odoo_client import OdooClient
from app.main import app
from tests.odoo_names import fields_get_result

BASE_URL = "https://odoo.acme.example"
DB = "acme_prod"
LOGIN = "aierp@acme.example"
API_KEY = "s3cret-odoo-api-key"
UID = 9

CONFIG_VARS = ("ODOO_BASE_URL", "ODOO_DB", "ODOO_LOGIN", "ODOO_API_KEY")
CLEAN_VARS = (*CONFIG_VARS, "ODOO_CA_BUNDLE", "ODOO_TIMEOUT_SECONDS")

URL = "/api/replenishment/actions/draft-po"
ITEM_CODE = "WID_GET/1"  # underscore and slash: the tag holds _ and %
SITE_CODE = "WH-1"
SUPPLIER_CODE = "VENDOR-9"
PRODUCT_ID = 11
OTHER_PRODUCT_ID = 12
PARTNER_ID = 501
OTHER_PARTNER_ID = 502
PICKING_TYPE_ID = 301
PRODUCT = {"id": PRODUCT_ID, "default_code": ITEM_CODE, "uom_id": [1, "Units"]}
OTHER_PRODUCT = {
    "id": OTHER_PRODUCT_ID,
    "default_code": "OTHER-9",
    "uom_id": [1, "Units"],
}
PARTNER = {"id": PARTNER_ID, "ref": SUPPLIER_CODE, "name": "Vendor Nine"}
OTHER_PARTNER = {"id": OTHER_PARTNER_ID, "ref": "VENDOR-3", "name": "Vendor Three"}
WAREHOUSE = {"id": 201, "code": SITE_CODE, "in_type_id": PICKING_TYPE_ID}
DEFAULT_TAG = (
    "AIERP:replenishment:" + quote(ITEM_CODE, safe="") + ":" + quote(SITE_CODE, safe="")
)
assert DEFAULT_TAG == "AIERP:replenishment:WID_GET%2F1:WH-1"
OPEN_STATES = ["draft", "sent", "to approve"]
RESOLVED = {
    "product_id": PRODUCT_ID,
    "partner_id": PARTNER_ID,
    "picking_type_id": PICKING_TYPE_ID,
}
TARGET_CODES = {
    "item_code": ITEM_CODE,
    "site_code": SITE_CODE,
    "supplier_code": SUPPLIER_CODE,
}


def _ilike_matches(value: str, pattern: str) -> bool:
    """Case-insensitive substring pattern match, as Odoo's ``ilike``.

    ``%`` matches any sequence (including none), ``_`` matches any
    single character, and every other character matches itself; the
    pattern may match anywhere in the value.
    """
    regex = "".join(
        ".*" if char == "%" else "." if char == "_" else re.escape(char)
        for char in pattern
    )
    return re.search(regex, value, re.IGNORECASE | re.DOTALL) is not None


def _conflict_detail(name: str, state: str) -> str:
    """The whole conflict message for one existing order."""
    if state == "draft":
        prefix = f"Draft purchase order {name}"
    elif state == "sent":
        prefix = f"Purchase order {name} (sent to the supplier)"
    elif state == "to approve":
        prefix = f"Purchase order {name} (waiting for approval)"
    else:  # pragma: no cover - only open states reach the conflict
        prefix = f"Purchase order {name} ({state})"
    return (
        f"{prefix} already exists for this item-site with a different "
        "supplier, item or quantity. Change or cancel it in Odoo, "
        "then confirm again."
    )


def _project(record: dict, fields) -> dict:
    return {field: record.get(field) for field in fields} if fields else dict(record)


class _OdooStub:
    """MockTransport handler answering the Odoo JSON-RPC endpoint."""

    def __init__(self, orders=(), order_lines=()):
        self.products = [PRODUCT, OTHER_PRODUCT]
        self.partners = [PARTNER, OTHER_PARTNER]
        self.warehouses = [WAREHOUSE]
        self.orders = list(orders)
        self.order_lines = list(order_lines)
        self.created = []
        self.calls = []
        self._next_id = 700

    def handle(self, request: httpx.Request) -> httpx.Response:
        assert str(request.url) == f"{BASE_URL}/jsonrpc", f"request to {request.url}"
        assert request.method == "POST"
        envelope = json.loads(request.content)
        params = envelope["params"]
        service, method, args = params["service"], params["method"], params["args"]
        if (
            service == "object"
            and method == "execute_kw"
            and len(args) > 4
            and args[4] == "fields_get"
        ):
            return self._result(envelope["id"], fields_get_result(args[3]))
        self.calls.append((service, method, args))
        if service == "common" and method == "authenticate":
            assert args == [DB, LOGIN, API_KEY, {}], f"unexpected authenticate {args}"
            return self._result(envelope["id"], UID)
        if service == "object" and method == "execute_kw":
            model, kw_method, payload = args[3], args[4], args[5]
            if kw_method == "search_read":
                kwargs = args[6] if len(args) > 6 else {}
                return self._result(
                    envelope["id"],
                    self._search(model, payload[0], kwargs.get("fields")),
                )
            if kw_method == "create" and model == "purchase.order":
                values = payload[0]
                self._next_id += 1
                self.created.append(
                    {
                        "id": self._next_id,
                        "name": f"PO/2026/{self._next_id:04d}",
                        "state": "draft",
                        **values,
                    }
                )
                for _op, _sequence, line_values in values.get("order_line", []):
                    self.order_lines.append(
                        {
                            "order_id": self._next_id,
                            "product_id": line_values["product_id"],
                            "product_qty": line_values["product_qty"],
                            "partner_id": values["partner_id"],
                        }
                    )
                return self._result(envelope["id"], self._next_id)
        raise AssertionError(
            f"forbidden or unexpected call {service}.{method} {args[3:]}"
        )

    @staticmethod
    def _result(request_id, result):
        return httpx.Response(
            200, json={"jsonrpc": "2.0", "id": request_id, "result": result}
        )

    def _search(self, model, domain, fields):
        key, op, value = domain[0]
        if model == "product.product":
            assert key == "default_code" and op == "="
            return [record for record in self.products if record.get(key) == value]
        if model == "res.partner":
            assert key in ("ref", "name") and op == "="
            return [record for record in self.partners if record.get(key) == value]
        if model == "stock.warehouse":
            assert key == "code" and op == "="
            return [record for record in self.warehouses if record.get(key) == value]
        if model == "purchase.order":
            pool = self.orders + self.created
            if key == "id":
                assert op == "=" and len(domain) == 1
                return [
                    _project(record, fields)
                    for record in pool
                    if record.get("id") == value
                ]
            assert domain == [
                ["origin", "ilike", DEFAULT_TAG],
                ["state", "in", OPEN_STATES],
            ]
            assert fields == ["id", "name", "state", "origin"]
            return [
                _project(record, fields)
                for record in pool
                if isinstance(record.get("origin"), str)
                and _ilike_matches(record["origin"], value)
                and record.get("state") in OPEN_STATES
            ]
        if model == "purchase.order.line":
            assert key == "order_id" and op == "="
            return [
                record for record in self.order_lines if record.get("order_id") == value
            ]
        raise AssertionError(f"unexpected model {model}")


def _line(order_id, product_id=PRODUCT_ID, quantity=12, partner_id=PARTNER_ID):
    return {
        "order_id": order_id,
        "product_id": product_id,
        "product_qty": quantity,
        "partner_id": partner_id,
    }


def _order(order_id, name, state, origin):
    return {"id": order_id, "name": name, "state": state, "origin": origin}


def test_issue2191_freeform(monkeypatch, client):
    for var in (*CLEAN_VARS, "ODOO_ALLOW_INSECURE", "ODOO_ALLOW_WRITES"):
        monkeypatch.delenv(var, raising=False)
    for var in CONFIG_VARS:
        monkeypatch.setenv(
            var,
            {
                "ODOO_BASE_URL": BASE_URL,
                "ODOO_DB": DB,
                "ODOO_LOGIN": LOGIN,
                "ODOO_API_KEY": API_KEY,
            }[var],
        )
    monkeypatch.setenv("ODOO_ALLOW_WRITES", "1")

    admin = TestClient(app, headers={"Authorization": "Bearer dev-secret-token:admin"})
    confirm_count = 0

    def stored_rows():
        conn = get_connection()
        try:
            with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
                cur.execute("SELECT * FROM draft_po_actions ORDER BY created_at, id")
                return [dict(row) for row in cur.fetchall()]
        finally:
            conn.close()

    def post(stub, *, confirm, quantity=12, unit_price=4.25):
        nonlocal confirm_count
        if confirm:
            confirm_count += 1
        http_client = httpx.Client(transport=httpx.MockTransport(stub.handle))
        monkeypatch.setattr(
            replenishment_actions,
            "OdooClient",
            lambda: OdooClient(client=http_client),
        )
        try:
            return (admin if confirm else client).post(
                URL,
                json={
                    "item_code": ITEM_CODE,
                    "site_code": SITE_CODE,
                    "supplier_code": SUPPLIER_CODE,
                    "quantity": quantity,
                    "unit_price": unit_price,
                    "confirm": confirm,
                },
            )
        finally:
            http_client.close()

    def check_existing_preview_and_confirm(stub, existing):
        before = len(stored_rows())
        response = post(stub, confirm=False)
        assert response.status_code == 200, response.text
        assert response.json() == {
            "dry_run": True,
            "would_create": False,
            "origin": DEFAULT_TAG,
            "resolved": RESOLVED,
            "existing": existing,
            "target": TARGET_CODES,
        }
        assert len(stored_rows()) == before
        assert stub.created == []
        response = post(stub, confirm=True)
        assert response.status_code == 200, response.text
        assert response.json() == {
            "dry_run": False,
            "odoo_id": existing["odoo_id"],
            "name": existing["name"],
            "state": existing["state"],
            "already_existed": True,
            "target": TARGET_CODES,
        }
        assert len(stored_rows()) == before + 1
        assert stored_rows()[-1]["outcome"] == "already_existed"
        assert stub.created == []

    merged_first = f"{DEFAULT_TAG}, AIERP:replenishment:OTHER:WH-1, MANUAL:123"
    merged_middle = f"AIERP:replenishment:OTHER:WH-1, {DEFAULT_TAG}, MANUAL:123"

    # 1. Alone in each open state: preview and confirm return it.
    for index, state in enumerate(OPEN_STATES):
        order_id = 42 + index
        name = f"P000{order_id}"
        stub = _OdooStub(
            orders=[_order(order_id, name, state, DEFAULT_TAG)],
            order_lines=[_line(order_id)],
        )
        check_existing_preview_and_confirm(
            stub, {"odoo_id": order_id, "name": name, "state": state}
        )

    # 2. Merged with two others in each open state: the matching
    #    line counts and lines of other items do not matter.
    for index, state in enumerate(OPEN_STATES):
        order_id = 50 + index
        name = f"P000{order_id}"
        origin = merged_first if index % 2 == 0 else merged_middle
        stub = _OdooStub(
            orders=[_order(order_id, name, state, origin)],
            order_lines=[
                _line(order_id),
                _line(order_id, product_id=OTHER_PRODUCT_ID, quantity=5),
                _line(
                    order_id,
                    product_id=OTHER_PRODUCT_ID,
                    quantity=7,
                    partner_id=OTHER_PARTNER_ID,
                ),
            ],
        )
        check_existing_preview_and_confirm(
            stub, {"odoo_id": order_id, "name": name, "state": state}
        )

    # 3. Merged orders that do not match: 409 on confirm, 200 on
    #    preview, nothing created, in each open state.
    variants = [
        ("quantity", lambda oid: [_line(oid, quantity=6)]),
        ("supplier", lambda oid: [_line(oid, partner_id=OTHER_PARTNER_ID)]),
        ("no item line", lambda oid: [_line(oid, product_id=OTHER_PRODUCT_ID)]),
        (
            "two item lines",
            lambda oid: [_line(oid, quantity=6), _line(oid, quantity=6)],
        ),
        (
            "two item lines, one of them matching",
            lambda oid: [_line(oid), _line(oid, quantity=6)],
        ),
    ]
    next_id = 100
    for state in OPEN_STATES:
        for _label, make_lines in variants:
            order_id = next_id
            next_id += 1
            name = f"P{order_id:05d}"
            stub = _OdooStub(
                orders=[_order(order_id, name, state, merged_first)],
                order_lines=make_lines(order_id),
            )
            before = len(stored_rows())
            response = post(stub, confirm=False)
            assert response.status_code == 200, response.text
            assert response.json()["existing"] == {
                "odoo_id": order_id,
                "name": name,
                "state": state,
            }
            assert len(stored_rows()) == before
            response = post(stub, confirm=True)
            assert response.status_code == 409, response.text
            assert response.json() == {"detail": _conflict_detail(name, state)}
            assert len(stored_rows()) == before + 1
            assert stored_rows()[-1]["outcome"] == "error"
            assert stored_rows()[-1]["error_class"] == "OdooDraftConflictError"
            assert stub.created == []

    # 4. Two orders for the item-site: 409 with both names sorted,
    #    on preview and on confirm.
    several_detail = (
        "Several purchase orders already exist for this item-site: "
        "P00042, P00057. Cancel all but one in Odoo, then try again."
    )
    stub = _OdooStub(
        orders=[
            _order(57, "P00057", "sent", merged_middle),
            _order(42, "P00042", "draft", DEFAULT_TAG),
        ],
        order_lines=[_line(42), _line(57)],
    )
    before = len(stored_rows())
    response = post(stub, confirm=False)
    assert response.status_code == 409, response.text
    assert response.json() == {"detail": several_detail}
    assert len(stored_rows()) == before
    response = post(stub, confirm=True)
    assert response.status_code == 409, response.text
    assert response.json() == {"detail": several_detail}
    assert len(stored_rows()) == before + 1
    assert stub.created == []

    # 5. Confirmed, done and cancelled orders carrying the tag do
    #    not count: preview would create and one draft is created.
    stub = _OdooStub(
        orders=[
            _order(61, "P00061", "purchase", DEFAULT_TAG),
            _order(62, "P00062", "done", DEFAULT_TAG),
            _order(63, "P00063", "cancel", DEFAULT_TAG),
        ],
        order_lines=[_line(61), _line(62), _line(63)],
    )
    before = len(stored_rows())
    response = post(stub, confirm=False)
    assert response.status_code == 200, response.text
    assert response.json()["would_create"] is True
    assert response.json()["existing"] is None
    assert len(stored_rows()) == before
    response = post(stub, confirm=True)
    assert response.status_code == 200, response.text
    assert response.json() == {
        "dry_run": False,
        "odoo_id": 701,
        "name": "PO/2026/0701",
        "state": "draft",
        "already_existed": False,
        "target": TARGET_CODES,
    }
    assert len(stored_rows()) == before + 1
    assert len(stub.created) == 1

    # 6. Open orders whose origins the ilike search finds although
    #    they belong to another item or site do not count: the
    #    wildcard, case and substring matches are rejected by the
    #    whole-token post-filter, and one draft is created.
    false_positive_origins = [
        ("draft", "AIERP:replenishment:WIDxGET%2F1:WH-1"),
        ("sent", "AIERP:replenishment:WID_GETXYZ2F1:WH-1"),
        ("to approve", "AIERP:REPLENISHMENT:WID_GET%2F1:WH-1"),
        ("draft", "AIERP:replenishment:WID_GET%2F1:WH-11"),
        ("sent", f"XX{DEFAULT_TAG}YY"),
        ("to approve", f"{DEFAULT_TAG}X, MANUAL:1"),
    ]
    stub = _OdooStub(
        orders=[
            _order(71 + index, f"P000{71 + index}", state, origin)
            for index, (state, origin) in enumerate(false_positive_origins)
        ],
        order_lines=[_line(71 + index) for index in range(len(false_positive_origins))],
    )
    before = len(stored_rows())
    response = post(stub, confirm=False)
    assert response.status_code == 200, response.text
    assert response.json()["would_create"] is True
    assert response.json()["existing"] is None
    assert len(stored_rows()) == before
    response = post(stub, confirm=True)
    assert response.status_code == 200, response.text
    assert response.json()["already_existed"] is False
    assert len(stored_rows()) == before + 1
    assert len(stub.created) == 1

    # One audit row per confirm asked for, and none for a preview.
    assert confirm_count > 0
    assert len(stored_rows()) == confirm_count
