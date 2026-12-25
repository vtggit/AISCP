"""Issue #2398 proof: Odoo releases read back, merged orders followed.

``refresh_odoo_plan_release_readbacks()`` reads stored Odoo
``plan_releases`` rows back through a stand-in Odoo server, one
release at a time, and stores the state and lines Odoo holds now.
Proved through that function and the repository rows it stores:

  * an unconfigured Odoo is skipped with no call, and with nothing
    to read no call is made;
  * a direct order stores its state, lines and its own number in
    ``erp_order_nbr``, and an Acumatica row of the same number is
    left as it is;
  * an order Odoo no longer has is marked ``Missing``, keeping its
    last-read lines, while a present cancelled order is stored as
    ``Canceled`` and not marked missing;
  * a merged order is followed by origin tag and confirmed by
    lines, hop by hop through a second merge whose terminal order
    carries only the intermediate's tag, keeping the creation
    number in ``order_nbr``, storing the survivor's state and only
    the release's own lines in ``erp_order_nbr`` / ``erp_lines``;
  * among several non-cancelled orders carrying one tag, the
    line-matching order answers, the lowest id only breaking a
    tie between identical matching line sets;
  * a transient read failure leaves only its own release's stored
    state and lines untouched, the others update, and the failure
    is reported for that release alone.
"""

import json
import re
from datetime import UTC, datetime, timezone
from decimal import Decimal

import httpx

from app.db.connection import get_connection, get_cursor
from app.feed.odoo_client import OdooClient
from app.supply.release_readback import refresh_odoo_plan_release_readbacks
from tests.factories import delete_release_rows, insert_plan_release

BASE_URL = "https://odoo2398.example"
DB = "acme_prod"
LOGIN = "aierp@acme.example"
API_KEY = "s3cret-odoo-api-key"
UID = 9
OLD_CHECKED_AT = datetime(2026, 1, 1, tzinfo=UTC)

_FIELDS = {
    "purchase.order": {
        "id",
        "name",
        "state",
        "origin",
        "date_order",
        "date_approve",
        "create_date",
        "picking_type_id",
    },
    "purchase.order.line": {
        "id",
        "order_id",
        "product_id",
        "product_qty",
        "product_uom_qty",
        "qty_received",
        "date_planned",
        "sequence",
        "move_ids",
    },
    "product.product": {"id", "default_code", "name", "type", "active"},
    "stock.picking.type": {"id", "warehouse_id", "active"},
    "stock.warehouse": {"id", "code", "active"},
    "stock.location": {"id", "usage", "warehouse_id", "active"},
    "stock.move": {"id", "state", "location_id", "location_dest_id", "product_id"},
}

_RELATIONS = {
    ("purchase.order.line", "order_id"): "purchase.order",
    ("purchase.order.line", "move_ids"): "stock.move",
    ("purchase.order.line", "product_id"): "product.product",
    ("purchase.order", "picking_type_id"): "stock.picking.type",
    ("stock.picking.type", "warehouse_id"): "stock.warehouse",
    ("stock.move", "location_id"): "stock.location",
    ("stock.move", "location_dest_id"): "stock.location",
}


def _ref_id(value):
    if isinstance(value, (list, tuple)) and value and isinstance(value[0], int):
        return value[0]
    if isinstance(value, int) and not isinstance(value, bool):
        return value
    return None


def _ilike_matches(value, pattern):
    regex = "".join(
        ".*" if char == "%" else "." if char == "_" else re.escape(char)
        for char in pattern
    )
    return re.search(regex, value, re.IGNORECASE | re.DOTALL) is not None


class _Server:
    """A stand-in Odoo server answering through MockTransport."""

    def __init__(self, records):
        self.records = records
        self.calls = []
        self.fail_by_name = set()

    def client(self):
        return httpx.Client(transport=httpx.MockTransport(self))

    def _ok(self, body, result):
        return httpx.Response(
            200,
            content=json.dumps(
                {"jsonrpc": "2.0", "id": body["id"], "result": result}
            ).encode("utf-8"),
            headers={"Content-Type": "application/json"},
        )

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

    def __call__(self, request):
        body = json.loads(request.content)
        service = body["params"]["service"]
        method = body["params"]["method"]
        args = body["params"]["args"]
        self.calls.append((service, method, args))
        if service == "common" and method == "authenticate":
            assert args == [DB, LOGIN, API_KEY, {}]
            return self._ok(body, UID)
        assert service == "object" and method == "execute_kw"
        model = args[3]
        if args[4] == "fields_get":
            return self._ok(
                body,
                {
                    name: {"type": "many2one" if name.endswith("_id") else "char"}
                    for name in sorted(_FIELDS.get(model, set()))
                },
            )
        assert args[4] == "search_read", f"unexpected method {args[4]}"
        domain = args[5][0]
        if model == "purchase.order":
            for term in domain:
                if (
                    isinstance(term, list)
                    and len(term) == 3
                    and term[0] == "name"
                    and isinstance(term[2], str)
                    and term[2] in self.fail_by_name
                ):
                    return self._error(body, f"order {term[2]} refused")
        fields = args[6]["fields"]
        for field in fields:
            if field not in _FIELDS.get(model, set()):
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
            row = {"id": record["id"]} if "id" in record else {}
            for field in fields:
                if field in record:
                    row[field] = record[field]
            rows.append(row)
        rows.sort(key=lambda row: row.get("id", 0))
        return self._ok(body, rows)

    def _lookup(self, model, record_id):
        for record in self.records.get(model, []):
            if record.get("id") == record_id:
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
            field, operator, expected = term
            if operator == "any":
                related_model = _RELATIONS.get((model, field))
                move_ids = record.get(field) or []
                if not isinstance(move_ids, (list, tuple)):
                    move_ids = [move_ids]
                stack.append(
                    any(
                        related is not None
                        and self._matches(related, related_model, expected)
                        for related in (
                            self._lookup(related_model, _ref_id(item))
                            for item in move_ids
                        )
                    )
                )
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
            elif operator == "ilike":
                stack.append(
                    isinstance(value, str)
                    and isinstance(expected, str)
                    and _ilike_matches(value, expected)
                )
            else:
                raise AssertionError(f"unexpected operator {operator!r}")
        return all(stack)


def _order(order_id, name, state, origin, date="2026-01-10 09:00:00"):
    return {
        "id": order_id,
        "name": name,
        "state": state,
        "origin": origin,
        "date_order": date,
        "date_approve": False,
        "create_date": date,
        "picking_type_id": [301, "Receipts"],
    }


def _line(line_id, order_id, product_id, quantity, sequence=10):
    return {
        "id": line_id,
        "order_id": [order_id, f"PO{order_id}"],
        "product_id": [product_id, f"P{product_id}"],
        "product_qty": float(quantity),
        "product_uom_qty": float(quantity),
        "qty_received": 0.0,
        "date_planned": "2026-02-01",
        "sequence": sequence,
        "move_ids": [],
    }


def _product(product_id, code):
    return {
        "id": product_id,
        "default_code": code,
        "name": code,
        "type": "product",
        "active": True,
    }


def _released_line(item_code, quantity):
    return {
        "item_code": item_code,
        "quantity": quantity,
        "unit_cost": "10.00",
        "value": float(quantity * 10),
    }


def _erp_line(item_code, quantity):
    return {
        "item_code": item_code,
        "warehouse_code": "WH-1",
        "order_qty": float(quantity),
        "received_qty": 0.0,
        "completed": False,
        "cancelled": False,
        "promised": "2026-02-01",
    }


def _records():
    return {
        "product.product": [
            _product(11, "ITEM-A"),
            _product(12, "ITEM-B"),
            _product(13, "ITEM-C"),
            _product(14, "ITEM-D"),
        ],
        "stock.picking.type": [
            {"id": 301, "warehouse_id": [31, "WH-1"], "active": True}
        ],
        "stock.warehouse": [{"id": 31, "code": "WH-1", "active": True}],
        "stock.location": [
            {
                "id": 101,
                "usage": "internal",
                "warehouse_id": [31, "WH-1"],
                "active": True,
            },
            {
                "id": 401,
                "usage": "supplier",
                "warehouse_id": [31, "WH-1"],
                "active": True,
            },
        ],
        "stock.move": [],
        "purchase.order": [
            _order(1001, "PO2398-DIRECT", "draft", "TAG-DIRECT"),
            _order(1003, "PO2398-CANCELLED", "cancel", "TAG-CANCELLED"),
            _order(1010, "PO2398-ORIG1", "cancel", "TAG-ORIG1"),
            _order(1011, "PO2398-SURV1", "draft", "TAG-ORIG1, TAG-OTHER1"),
            _order(1020, "PO2398-A", "cancel", "TAG-A"),
            _order(1021, "PO2398-B", "cancel", "TAG-A, TAG-B"),
            _order(1022, "PO2398-C", "draft", "TAG-B, TAG-OTHER2"),
            _order(1031, "PO2398-SHARED-LOW", "draft", "TAG-SHARED"),
            _order(1032, "PO2398-SHARED-HIGH", "draft", "TAG-SHARED"),
            _order(1041, "PO2398-TIE-LOW", "draft", "TAG-TIE"),
            _order(1042, "PO2398-TIE-HIGH", "draft", "TAG-TIE"),
            _order(1051, "PO2398-GOOD", "sent", "TAG-GOOD"),
            _order(1061, "PO2398-SPLIT-SURV", "draft", "TAG-SPLIT, TAG-SPLIT-OTHER"),
            _order(1062, "PO2398-TOL-SURV", "draft", "TAG-TOL, TAG-TOL-OTHER"),
        ],
        "purchase.order.line": [
            _line(2001, 1001, 11, 4),
            _line(2003, 1003, 12, 3),
            _line(2011, 1011, 11, 4, 10),
            _line(2012, 1011, 13, 7, 20),
            _line(2022, 1022, 14, 5, 10),
            _line(2023, 1022, 12, 2, 20),
            _line(2024, 1022, 13, 9, 30),
            _line(2031, 1031, 11, 99, 10),
            _line(2032, 1032, 11, 6, 10),
            _line(2033, 1032, 13, 3, 20),
            _line(2041, 1041, 12, 2, 10),
            _line(2042, 1041, 13, 1, 20),
            _line(2043, 1042, 12, 2, 10),
            _line(2044, 1042, 14, 1, 20),
            _line(2051, 1051, 11, 1),
            _line(2061, 1061, 11, 3, 10),
            _line(2062, 1061, 11, 1, 20),
            _line(2063, 1061, 13, 8, 30),
            _line(2064, 1062, 11, 4.004, 10),
            _line(2065, 1062, 13, 5, 20),
        ],
    }


def _row_by_origin(origin):
    with get_cursor() as cur:
        cur.execute("SELECT * FROM plan_releases WHERE origin = %s", (origin,))
        rows = cur.fetchall()
        assert len(rows) == 1, f"expected one row for {origin}, got {len(rows)}"
        return dict(rows[0])


def _row_state(origin):
    return tuple(_row_by_origin(origin).values())


def test_issue2398_freeform(monkeypatch):
    for var in (
        "ODOO_CA_BUNDLE",
        "ODOO_TIMEOUT_SECONDS",
        "ODOO_ALLOW_INSECURE",
        "ODOO_ALLOW_WRITES",
    ):
        monkeypatch.delenv(var, raising=False)

    def seed(origin, **kwargs):
        conn = get_connection()
        try:
            with conn.cursor() as cur:
                insert_plan_release(
                    cur,
                    "2026-11",
                    "154",
                    "SUP2398",
                    kwargs.pop("lines", [_released_line("ITEM-A", 1)]),
                    origin=origin,
                    **kwargs,
                )
            conn.commit()
        finally:
            conn.close()
        all_origins.append(origin)

    all_origins = []
    server = _Server(_records())

    def refresh():
        with OdooClient(client=server.client()) as client:
            return refresh_odoo_plan_release_readbacks(client=client)

    try:
        # -- Nothing to read: no call at all. --
        monkeypatch.setenv("ODOO_BASE_URL", BASE_URL)
        monkeypatch.setenv("ODOO_DB", DB)
        monkeypatch.setenv("ODOO_LOGIN", LOGIN)
        monkeypatch.setenv("ODOO_API_KEY", API_KEY)
        seed(
            "2398-nothing-acu",
            order_nbr="PO2398-DIRECT",
            source_system="acumatica",
            erp_status="Open",
        )
        seed(
            "2398-nothing-pending",
            order_nbr=None,
            outcome="pending",
            source_system="odoo",
        )
        assert refresh() == {"checked": 0, "updated": 0, "errors": []}
        assert server.calls == []

        # -- Odoo not configured: skipped, nothing changes. --
        for var in ("ODOO_BASE_URL", "ODOO_DB", "ODOO_LOGIN", "ODOO_API_KEY"):
            monkeypatch.delenv(var, raising=False)
        seed(
            "2398-nocfg",
            order_nbr="PO2398-DIRECT",
            source_system="odoo",
            lines=[_released_line("ITEM-A", 4)],
        )
        assert refresh_odoo_plan_release_readbacks() == {
            "checked": 0,
            "updated": 0,
            "skipped": "not configured",
        }
        nocfg = _row_by_origin("2398-nocfg")
        assert nocfg["erp_status"] is None
        assert nocfg["erp_lines"] is None
        assert nocfg["erp_order_nbr"] is None
        assert nocfg["erp_checked_at"] is None
        conn = get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "DELETE FROM plan_releases WHERE origin = %s", ("2398-nocfg",)
                )
            conn.commit()
        finally:
            conn.close()
        all_origins.remove("2398-nocfg")

        # -- The main readback. --
        monkeypatch.setenv("ODOO_BASE_URL", BASE_URL)
        monkeypatch.setenv("ODOO_DB", DB)
        monkeypatch.setenv("ODOO_LOGIN", LOGIN)
        monkeypatch.setenv("ODOO_API_KEY", API_KEY)

        seed(
            "TAG-DIRECT",
            order_nbr="PO2398-DIRECT",
            source_system="odoo",
            lines=[_released_line("ITEM-A", 4)],
        )
        seed(
            "TAG-MISSING",
            order_nbr="PO2398-MISSING",
            source_system="odoo",
            erp_status="On Hold",
            erp_lines=[_erp_line("ITEM-A", 2)],
            erp_checked_at=OLD_CHECKED_AT,
            erp_order_nbr="PO2398-MISSING",
        )
        seed(
            "TAG-CANCELLED",
            order_nbr="PO2398-CANCELLED",
            source_system="odoo",
            lines=[_released_line("ITEM-B", 3)],
        )
        seed(
            "TAG-ORIG1",
            order_nbr="PO2398-ORIG1",
            source_system="odoo",
            lines=[_released_line("ITEM-A", 4)],
        )
        seed(
            "TAG-A",
            order_nbr="PO2398-A",
            source_system="odoo",
            lines=[_released_line("ITEM-D", 5)],
        )
        seed(
            "TAG-B",
            order_nbr="PO2398-B",
            source_system="odoo",
            lines=[_released_line("ITEM-B", 2)],
        )
        seed(
            "TAG-SHARED",
            order_nbr="PO2398-SHARED-GONE",
            source_system="odoo",
            lines=[_released_line("ITEM-A", 6)],
        )
        seed(
            "TAG-TIE",
            order_nbr="PO2398-TIE-GONE",
            source_system="odoo",
            lines=[_released_line("ITEM-B", 2)],
        )
        acu_before = _row_state("2398-nothing-acu")

        result = refresh()
        assert result["checked"] == 8
        assert result["updated"] == 8
        assert result["errors"] == []

        direct = _row_by_origin("TAG-DIRECT")
        assert direct["erp_status"] == "On Hold"
        assert direct["erp_lines"] == [_erp_line("ITEM-A", 4)]
        assert direct["erp_order_nbr"] == "PO2398-DIRECT"
        assert direct["order_nbr"] == "PO2398-DIRECT"
        assert direct["erp_checked_at"] is not None

        missing = _row_by_origin("TAG-MISSING")
        assert missing["erp_status"] == "Missing"
        assert missing["erp_lines"] == [_erp_line("ITEM-A", 2)]
        assert missing["erp_order_nbr"] is None
        assert missing["erp_checked_at"] != OLD_CHECKED_AT

        cancelled = _row_by_origin("TAG-CANCELLED")
        assert cancelled["erp_status"] == "Canceled"
        assert cancelled["erp_status"] != "Missing"
        assert cancelled["erp_lines"] == [_erp_line("ITEM-B", 3)]
        assert cancelled["erp_order_nbr"] == "PO2398-CANCELLED"

        merged = _row_by_origin("TAG-ORIG1")
        assert merged["erp_status"] == "On Hold"
        assert merged["order_nbr"] == "PO2398-ORIG1"
        assert merged["erp_order_nbr"] == "PO2398-SURV1"
        assert merged["erp_lines"] == [_erp_line("ITEM-A", 4)]

        first_hop = _row_by_origin("TAG-A")
        assert first_hop["order_nbr"] == "PO2398-A"
        assert first_hop["erp_order_nbr"] == "PO2398-C"
        assert first_hop["erp_lines"] == [_erp_line("ITEM-D", 5)]
        second_hop = _row_by_origin("TAG-B")
        assert second_hop["order_nbr"] == "PO2398-B"
        assert second_hop["erp_order_nbr"] == "PO2398-C"
        assert second_hop["erp_lines"] == [_erp_line("ITEM-B", 2)]
        # The two releases on one survivor count their own units
        # once between them, not the survivor's full line set.
        assert (
            sum(
                line["order_qty"]
                for row in (first_hop, second_hop)
                for line in row["erp_lines"]
            )
            == 7
        )

        shared = _row_by_origin("TAG-SHARED")
        assert shared["erp_order_nbr"] == "PO2398-SHARED-HIGH"
        assert shared["erp_lines"] == [_erp_line("ITEM-A", 6)]
        tie = _row_by_origin("TAG-TIE")
        assert tie["erp_order_nbr"] == "PO2398-TIE-LOW"
        assert tie["erp_lines"] == [_erp_line("ITEM-B", 2)]

        assert _row_state("2398-nothing-acu") == acu_before

        # -- A transient failure affects only its own release. --
        seed(
            "TAG-FAIL",
            order_nbr="PO2398-FAIL",
            source_system="odoo",
            erp_status="Open",
            erp_lines=[_erp_line("ITEM-A", 9)],
            erp_checked_at=OLD_CHECKED_AT,
            erp_order_nbr="PO2398-FAIL",
        )
        seed(
            "TAG-GOOD",
            order_nbr="PO2398-GOOD",
            source_system="odoo",
            lines=[_released_line("ITEM-A", 1)],
        )
        fail_before = _row_state("TAG-FAIL")
        server.fail_by_name = {"PO2398-FAIL"}
        result = refresh()
        assert result["checked"] == 10
        assert result["updated"] == 9
        assert len(result["errors"]) == 1
        assert result["errors"][0]["order_nbr"] == "PO2398-FAIL"
        assert result["errors"][0]["origin"] == "TAG-FAIL"
        assert result["errors"][0]["error"]
        assert _row_state("TAG-FAIL") == fail_before
        good = _row_by_origin("TAG-GOOD")
        assert good["erp_status"] == "On Hold"
        assert good["erp_lines"] == [_erp_line("ITEM-A", 1)]
        assert good["erp_order_nbr"] == "PO2398-GOOD"

        # -- Split duplicate-item lines and a line within tolerance. --
        # The split release's two ITEM-A lines total 4, held by the
        # survivor as 3 + 1; both survivor lines are its own, and
        # the survivor's ITEM-C line is another release's.
        seed(
            "TAG-SPLIT",
            order_nbr="PO2398-SPLIT-GONE",
            source_system="odoo",
            lines=[_released_line("ITEM-A", 2), _released_line("ITEM-A", 2)],
        )
        # The tolerance release holds 4 of ITEM-A; the survivor
        # holds 4.004, within the client's match tolerance.
        seed(
            "TAG-TOL",
            order_nbr="PO2398-TOL-GONE",
            source_system="odoo",
            lines=[_released_line("ITEM-A", 4)],
        )
        result = refresh()
        assert result["checked"] == 12
        assert result["updated"] == 11
        assert len(result["errors"]) == 1
        assert result["errors"][0]["order_nbr"] == "PO2398-FAIL"
        split = _row_by_origin("TAG-SPLIT")
        assert split["erp_status"] == "On Hold"
        assert split["order_nbr"] == "PO2398-SPLIT-GONE"
        assert split["erp_order_nbr"] == "PO2398-SPLIT-SURV"
        assert split["erp_lines"] == [
            _erp_line("ITEM-A", 3),
            _erp_line("ITEM-A", 1),
        ]
        tol = _row_by_origin("TAG-TOL")
        assert tol["erp_status"] == "On Hold"
        assert tol["order_nbr"] == "PO2398-TOL-GONE"
        assert tol["erp_order_nbr"] == "PO2398-TOL-SURV"
        assert tol["erp_lines"] == [_erp_line("ITEM-A", 4.004)]

        # -- A Decimal release-line quantity is accepted as sent. --
        with OdooClient(client=server.client()) as client:
            decimal_answer = client.read_released_orders(
                [
                    {
                        "origin": "TAG-DIRECT",
                        "order_nbr": "PO2398-DIRECT",
                        "lines": [{"item_code": "ITEM-A", "quantity": Decimal("4")}],
                    }
                ]
            )
        assert len(decimal_answer) == 1
        assert decimal_answer[0]["order_nbr"] == "PO2398-DIRECT"
        assert decimal_answer[0]["status"] == "On Hold"
        assert decimal_answer[0]["lines"] == [_erp_line("ITEM-A", 4)]
    finally:
        conn = get_connection()
        try:
            with conn.cursor() as cur:
                for origin in all_origins:
                    delete_release_rows(cur, origin=origin)
            conn.commit()
        finally:
            conn.close()
