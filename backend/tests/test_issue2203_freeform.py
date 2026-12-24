"""Issue #2203 proof: released orders read back from Odoo.

A stand-in Odoo server (``httpx.MockTransport``) evaluates the
domains it is sent, hides archived records when the domain carries
no ``active`` term, and refuses a field it does not know. The write
switch is off for every call. The proof checks validation and the
empty list before any request, one call covering every state and
every way an order can answer (by number, by merged origin, with no
source, after its source changed, among two orders sharing a number
or two orders sharing a tag, and gone), the whole answer of a draft
and of a confirmed order with five mixed lines, a return to the
supplier, a confirmed order with no product lines, and a refused
read on each of the five models.
"""

import json
import re

import httpx
import pytest

from app.feed.odoo_client import OdooClient, OdooError

BASE_URL = "https://odoo.acme.example"
DB = "acme_prod"
LOGIN = "aierp@acme.example"
API_KEY = "s3cret-odoo-api-key"
UID = 9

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
        "company_id",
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

_COUNTED_MODELS = {
    "purchase.order",
    "purchase.order.line",
    "product.product",
    "stock.picking.type",
    "stock.warehouse",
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

    def __init__(self, records, fail_models=()):
        self.records = records
        self.fail_models = set(fail_models)
        self.calls = []
        self.search_calls = []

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
        if model in self.fail_models:
            return self._error(body, f"model {model} refused")
        domain = args[5][0]
        fields = args[6]["fields"]
        for field in fields:
            if field not in _FIELDS.get(model, set()):
                return self._error(body, f"unknown field {field} on {model}")
        self.search_calls.append(
            {"model": model, "domain": domain, "fields": list(fields)}
        )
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
        # Odoo sorts by a requested order (by id without one), missing values last.
        order = (args[6].get("order") or "").lower()
        for term in reversed(
            [term.split() for term in order.split(",") if term.strip()]
        ):
            rows.sort(
                key=lambda row, name=term[0]: self._sort_key(model, row, name),
                reverse=term[1:2] == ["desc"],
            )
        return self._ok(body, rows)

    def _sort_key(self, model, row, name):
        value = self._resolve(self._lookup(model, row["id"]), model, name)
        missing = value is None or value is False
        return (missing, 0 if missing else value)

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
            elif operator == "ilike":
                stack.append(
                    isinstance(value, str)
                    and isinstance(expected, str)
                    and _ilike_matches(value, expected)
                )
            else:
                raise AssertionError(f"unexpected operator {operator!r}")
        return all(stack)


def test_issue2203_freeform(monkeypatch):
    for var in (
        "ODOO_CA_BUNDLE",
        "ODOO_TIMEOUT_SECONDS",
        "ODOO_ALLOW_INSECURE",
    ):
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setenv("ODOO_BASE_URL", BASE_URL)
    monkeypatch.setenv("ODOO_DB", DB)
    monkeypatch.setenv("ODOO_LOGIN", LOGIN)
    monkeypatch.setenv("ODOO_API_KEY", API_KEY)
    monkeypatch.setenv("ODOO_ALLOW_WRITES", "0")

    def call(server, released):
        with OdooClient(client=server.client()) as client:
            return client.read_released_orders(released)

    def counted(server):
        return [
            entry for entry in server.search_calls if entry["model"] in _COUNTED_MODELS
        ]

    def make_order(
        order_id,
        name,
        state,
        origin,
        date_order,
        date_approve=False,
        picking_type_id=301,
        company_id=None,
        create_date=None,
    ):
        record = {
            "id": order_id,
            "name": name,
            "state": state,
            "origin": origin,
            "date_order": date_order,
            "date_approve": date_approve,
            # the day it was created; an order nobody confirmed dates from it,
            # not from its deadline (date_order)
            "create_date": create_date or date_order,
            "picking_type_id": (
                [picking_type_id, "Receipts"] if picking_type_id else False
            ),
        }
        if company_id is not None:
            record["company_id"] = [company_id, f"Company {company_id}"]
        return record

    def make_line(
        line_id,
        order_id,
        product_id,
        product_qty,
        product_uom_qty,
        qty_received,
        date_planned,
        sequence,
        move_ids=(),
    ):
        return {
            "id": line_id,
            "order_id": [order_id, f"PO{order_id}"],
            "product_id": [product_id, f"P{product_id}"] if product_id else False,
            "product_qty": product_qty,
            "product_uom_qty": product_uom_qty,
            "qty_received": qty_received,
            "date_planned": date_planned,
            "sequence": sequence,
            "move_ids": list(move_ids),
        }

    def make_product(product_id, default_code, name, type_="product", active=True):
        return {
            "id": product_id,
            "default_code": default_code,
            "name": name,
            "type": type_,
            "active": active,
        }

    def make_move(move_id, state, dest_id):
        return {
            "id": move_id,
            "state": state,
            "location_id": [401, "Supplier"],
            "location_dest_id": [dest_id, "Location"],
            "product_id": [11, "Item 11"],
        }

    def base_records():
        return {
            "product.product": [make_product(11, "ITEM-11", "Item 11")],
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
            "purchase.order": [
                make_order(
                    501,
                    "PO-FAIL",
                    "purchase",
                    "REL:FAIL:WH-1",
                    "2026-01-10",
                    "2026-01-11",
                )
            ],
            "purchase.order.line": [
                make_line(5101, 501, 11, 10.0, 10.0, 10.0, "2026-02-01", 10, [9101])
            ],
            "stock.move": [make_move(9101, "done", 101)],
        }

    # -- Validation and the empty list, each without a request. --
    bad_inputs = [
        "not-a-list",
        None,
        42,
        {"origin": "T1", "order_nbr": "PO-1"},
        ({"origin": "T1", "order_nbr": "PO-1"},),
        [42],
        ["x"],
        [None],
        [{"order_nbr": "PO-1"}],
        [{"origin": 123, "order_nbr": "PO-1"}],
        [{"origin": "", "order_nbr": "PO-1"}],
        [{"origin": None, "order_nbr": "PO-1"}],
        [{"origin": "T1"}],
        [{"origin": "T1", "order_nbr": 123}],
        [{"origin": "T1", "order_nbr": ""}],
        [{"origin": "T1", "order_nbr": "PO-1"}, {"origin": "", "order_nbr": "PO-2"}],
        [{"origin": "T1", "order_nbr": "PO-1"}, "bad"],
        [{"origin": "T1", "order_nbr": "PO-1"}, {"origin": "T1", "order_nbr": "PO-2"}],
    ]
    for bad in bad_inputs:
        server = _Server({})
        with pytest.raises(ValueError):
            call(server, bad)
        assert server.calls == [], bad
    for bad in bad_inputs:
        if (
            isinstance(bad, list)
            and bad
            and all(isinstance(item, dict) for item in bad)
        ):
            server = _Server({})
            with pytest.raises(ValueError) as excinfo:
                call(server, bad)
            assert "released[" in str(excinfo.value), bad
    server = _Server({})
    assert call(server, []) == []
    assert server.calls == []

    # -- One call with an order of every kind. --
    main_records = {
        "product.product": [make_product(11, "ITEM-11", "Item 11")],
        "stock.picking.type": [
            {"id": 301, "warehouse_id": [31, "WH-1"], "active": True},
            {"id": 302, "warehouse_id": [32, "WH-ARCH"], "active": False},
        ],
        "stock.warehouse": [
            {"id": 31, "code": "WH-1", "active": True},
            {"id": 32, "code": "WH-ARCH", "active": False},
        ],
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
        "stock.move": [
            make_move(9001, "confirmed", 101),
            make_move(9002, "done", 101),
            make_move(9003, "done", 101),
        ],
        "purchase.order": [
            make_order(
                101, "PO-DRAFT", "draft", "REL:DRAFT:WH-1", "2026-01-10 09:00:00"
            ),
            make_order(102, "PO-SENT", "sent", "REL:SENT:WH-1", "2026-01-11 09:00:00"),
            make_order(
                103,
                "PO-APPROVE",
                "to approve",
                "REL:APPROVE:WH-1",
                "2026-01-12 09:00:00",
            ),
            make_order(
                104,
                "PO-PURCHASE",
                "purchase",
                "REL:PURCHASE:WH-1",
                "2026-01-01",
                "2026-01-05 10:00:00",
            ),
            make_order(
                105,
                "PO-DONE",
                "done",
                "REL:DONE:WH-1",
                "2026-01-01",
                "2026-01-04 10:00:00",
                picking_type_id=302,
            ),
            make_order(
                106, "PO-CANCEL", "cancel", "REL:CANCEL:WH-1", "2026-01-13 09:00:00"
            ),
            make_order(
                107,
                "PO-MERGED-REAL",
                "draft",
                "OTHER:1, REL:MERGED:WH-1, OTHER:2",
                "2026-01-14 09:00:00",
            ),
            make_order(108, "PO-NOSOURCE", "sent", False, "2026-01-15 09:00:00"),
            make_order(
                109, "PO-TAG-1", "draft", "REL:SHARED:WH-1", "2026-01-16 09:00:00"
            ),
            make_order(
                110, "PO-TAG-2", "draft", "REL:SHARED:WH-1", "2026-01-17 09:00:00"
            ),
            make_order(
                111,
                "PO-CHANGED",
                "purchase",
                "CHANGED:AWAY",
                "2026-01-01",
                "2026-01-06 10:00:00",
            ),
            make_order(
                112,
                "PO-SHARED-NBR",
                "purchase",
                "OTHER:COMPANY",
                "2026-01-01",
                "2026-01-03 10:00:00",
                company_id=1,
            ),
            make_order(
                113,
                "PO-SHARED-NBR",
                "draft",
                "REL:SHAREDNBR:WH-1",
                "2026-02-02 09:00:00",
                company_id=2,
                create_date="2026-01-30 08:00:00",
            ),
            make_order(
                114,
                "PO-CANCELLED-NBR",
                "cancel",
                "REL:FALLBACK:WH-1",
                "2026-01-18 09:00:00",
            ),
            make_order(
                115,
                "PO-FALLBACK-LOW",
                "draft",
                "REL:FALLBACK:WH-1",
                "2026-03-01 09:00:00",
                create_date="2026-02-25 08:00:00",
            ),
            make_order(
                116,
                "PO-FALLBACK-HIGH",
                "purchase",
                "OTHER, REL:FALLBACK:WH-1",
                "2026-01-01",
                "2026-01-07 10:00:00",
            ),
            # Tags that match only loosely (other letters, a longer tag) never answer.
            make_order(
                99, "PO-LOOSE-CASE", "draft", "rel:fallback:wh-1", "2026-01-08 09:00:00"
            ),
            make_order(
                100,
                "PO-LOOSE-LONGER",
                "draft",
                "REL:FALLBACK:WH-12",
                "2026-01-09 09:00:00",
            ),
            make_order(117, "PO-V80", "draft", "REL:V80:WH-1", "2026-01-19 09:00:00"),
            make_order(
                118, "PO-V8-REAL", "draft", "REL:V8:WH-1", "2026-01-20 09:00:00"
            ),
            make_order(
                119, "PO-PCT-DECOY", "draft", "REL:AXBYC:WH-1", "2026-01-21 09:00:00"
            ),
            make_order(
                120, "PO-PCT-REAL", "draft", "REL:A_B%C:WH-1", "2026-01-22 09:00:00"
            ),
            make_order(
                121, "PO-CASE-DECOY", "draft", "REL:tagcase:WH-1", "2026-01-23 09:00:00"
            ),
            make_order(
                122, "PO-CASE-REAL", "draft", "REL:TagCase:WH-1", "2026-01-24 09:00:00"
            ),
        ],
        "purchase.order.line": [
            make_line(2001, 101, 11, 10.0, 10.0, 0.0, "2026-01-20", 10),
            make_line(2002, 102, 11, 10.0, 10.0, 0.0, "2026-01-21", 10),
            make_line(2003, 103, 11, 10.0, 10.0, 0.0, "2026-01-22", 10),
            make_line(2004, 104, 11, 10.0, 10.0, 0.0, "2026-02-01", 10, [9001]),
            make_line(2005, 105, 11, 10.0, 10.0, 10.0, "2026-02-02", 10, [9002]),
            make_line(2006, 106, 11, 10.0, 10.0, 0.0, "2026-02-03", 10),
            make_line(2007, 107, 11, 10.0, 10.0, 0.0, "2026-02-04", 10),
            make_line(2008, 108, 11, 10.0, 10.0, 0.0, "2026-02-05", 10),
            make_line(2010, 110, 11, 10.0, 10.0, 0.0, "2026-02-06", 10),
            make_line(2011, 111, 11, 10.0, 10.0, 10.0, "2026-02-07", 10, [9003]),
            make_line(2013, 113, 11, 10.0, 10.0, 0.0, "2026-02-08", 10),
            make_line(2015, 115, 11, 10.0, 10.0, 0.0, "2026-03-02", 10),
            make_line(2018, 118, 11, 10.0, 10.0, 0.0, "2026-02-09", 10),
            make_line(2020, 120, 11, 10.0, 10.0, 0.0, "2026-02-10", 10),
            make_line(2022, 122, 11, 10.0, 10.0, 0.0, "2026-02-11", 10),
        ],
    }
    main_released = [
        {"origin": "REL:DRAFT:WH-1", "order_nbr": "PO-DRAFT"},
        {"origin": "REL:SENT:WH-1", "order_nbr": "PO-SENT"},
        {"origin": "REL:APPROVE:WH-1", "order_nbr": "PO-APPROVE"},
        {"origin": "REL:PURCHASE:WH-1", "order_nbr": "PO-PURCHASE"},
        {"origin": "REL:DONE:WH-1", "order_nbr": "PO-DONE"},
        {"origin": "REL:CANCEL:WH-1", "order_nbr": "PO-CANCEL"},
        {"origin": "REL:MERGED:WH-1", "order_nbr": "PO-GONE-MERGED"},
        {"origin": "REL:NOSOURCE:WH-1", "order_nbr": "PO-NOSOURCE"},
        {"origin": "REL:SHARED:WH-1", "order_nbr": "PO-TAG-2"},
        {"origin": "REL:CHANGED:WH-1", "order_nbr": "PO-CHANGED"},
        {"origin": "REL:SHAREDNBR:WH-1", "order_nbr": "PO-SHARED-NBR"},
        {"origin": "REL:FALLBACK:WH-1", "order_nbr": "PO-CANCELLED-NBR"},
        {"origin": "REL:MISSING:WH-1", "order_nbr": "PO-MISSING"},
        {"origin": "REL:V8:WH-1", "order_nbr": "PO-GONE-V8"},
        {"origin": "REL:A_B%C:WH-1", "order_nbr": "PO-GONE-PCT"},
        {"origin": "REL:TagCase:WH-1", "order_nbr": "PO-GONE-CASE"},
    ]
    expected = [
        ("PO-DRAFT", "On Hold"),
        ("PO-SENT", "On Hold"),
        ("PO-APPROVE", "Pending Approval"),
        ("PO-PURCHASE", "Open"),
        ("PO-DONE", "Completed"),
        ("PO-CANCEL", "Canceled"),
        ("PO-MERGED-REAL", "On Hold"),
        ("PO-NOSOURCE", "On Hold"),
        ("PO-TAG-2", "On Hold"),
        ("PO-CHANGED", "Completed"),
        ("PO-SHARED-NBR", "On Hold"),
        ("PO-FALLBACK-LOW", "On Hold"),
        None,
        ("PO-V8-REAL", "On Hold"),
        ("PO-PCT-REAL", "On Hold"),
        ("PO-CASE-REAL", "On Hold"),
    ]
    main_server = _Server(main_records)
    answers = call(main_server, main_released)
    assert len(answers) == len(expected)
    for answer, want in zip(answers, expected):
        if want is None:
            assert answer is None
        else:
            assert answer is not None
            assert set(answer) == {
                "order_nbr",
                "status",
                "hold",
                "date",
                "promised_on",
                "lines",
            }
            assert "total" not in answer
            assert (answer["order_nbr"], answer["status"]) == want
            assert answer["hold"] == (want[1] == "On Hold")
    assert answers[4]["lines"][0]["warehouse_code"] == "WH-ARCH"
    assert answers[10]["date"] == "2026-01-30"
    assert answers[11]["date"] == "2026-02-25"
    assert len(counted(main_server)) <= 7
    assert (
        sum(1 for entry in counted(main_server) if entry["model"] == "purchase.order")
        == 2
    )
    # The second read of the orders goes by origin (criterion 1).
    second_read = [
        entry for entry in counted(main_server) if entry["model"] == "purchase.order"
    ][1]
    assert any(
        isinstance(term, list) and term[0] == "origin" for term in second_read["domain"]
    )

    # -- Orders that all stand take one read of the orders. --
    stand_server = _Server(
        {
            "product.product": [make_product(11, "ITEM-11", "Item 11")],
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
                }
            ],
            "stock.move": [make_move(9201, "done", 101)],
            "purchase.order": [
                make_order(401, "PO-A", "draft", "REL:A:WH-1", "2026-01-10 09:00:00"),
                make_order(402, "PO-B", "sent", "REL:B:WH-1", "2026-01-11 09:00:00"),
                make_order(
                    403,
                    "PO-C",
                    "purchase",
                    "REL:C:WH-1",
                    "2026-01-01",
                    "2026-01-05 10:00:00",
                ),
            ],
            "purchase.order.line": [
                make_line(4001, 401, 11, 10.0, 10.0, 0.0, "2026-02-01", 10),
                make_line(4002, 402, 11, 10.0, 10.0, 0.0, "2026-02-02", 10),
                make_line(4003, 403, 11, 10.0, 10.0, 10.0, "2026-02-03", 10, [9201]),
            ],
        }
    )
    stand_answers = call(
        stand_server,
        [
            {"origin": "REL:A:WH-1", "order_nbr": "PO-A"},
            {"origin": "REL:B:WH-1", "order_nbr": "PO-B"},
            {"origin": "REL:C:WH-1", "order_nbr": "PO-C"},
        ],
    )
    assert [(answer["order_nbr"], answer["status"]) for answer in stand_answers] == [
        ("PO-A", "On Hold"),
        ("PO-B", "On Hold"),
        ("PO-C", "Completed"),
    ]
    assert (
        sum(1 for entry in counted(stand_server) if entry["model"] == "purchase.order")
        == 1
    )

    # -- The whole answer of a draft. --
    draft_server = _Server(
        {
            "product.product": [
                make_product(11, "ITEM-11", "Item 11"),
                make_product(12, "ITEM-12", "Item 12"),
                make_product(13, False, "Draft Uncoded"),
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
                }
            ],
            "purchase.order": [
                make_order(
                    301,
                    "PO-DRAFT-WHOLE",
                    "draft",
                    "REL:DRAFT-WHOLE",
                    "2026-01-10 09:00:00",
                    create_date="2026-01-06 08:00:00",
                )
            ],
            "purchase.order.line": [
                make_line(601, 301, 11, 2.0, 24.0, 0.0, "2026-02-01", 20),
                make_line(602, 301, 12, 5.0, 5.0, 0.0, "2026-01-20", 10),
                make_line(603, 301, 13, 1.0, 1.0, 0.0, "2026-01-25 10:00:00", 10),
            ],
        }
    )
    assert call(
        draft_server,
        [{"origin": "REL:DRAFT-WHOLE", "order_nbr": "PO-DRAFT-WHOLE"}],
    ) == [
        {
            "order_nbr": "PO-DRAFT-WHOLE",
            "status": "On Hold",
            "hold": True,
            "date": "2026-01-06",
            "promised_on": "2026-01-20",
            "lines": [
                {
                    "item_code": "ITEM-12",
                    "warehouse_code": "WH-1",
                    "order_qty": 5.0,
                    "received_qty": 0.0,
                    "completed": False,
                    "cancelled": False,
                    "promised": "2026-01-20",
                },
                {
                    "item_code": "Draft Uncoded",
                    "warehouse_code": "WH-1",
                    "order_qty": 1.0,
                    "received_qty": 0.0,
                    "completed": False,
                    "cancelled": False,
                    "promised": "2026-01-25",
                },
                {
                    "item_code": "ITEM-11",
                    "warehouse_code": "WH-1",
                    "order_qty": 24.0,
                    "received_qty": 0.0,
                    "completed": False,
                    "cancelled": False,
                    "promised": "2026-02-01",
                },
            ],
        }
    ]

    # -- A confirmed order with five lines in a mixed order. --
    conf_server = _Server(
        {
            "product.product": [
                make_product(21, "DOZ-1", "Dozen item"),
                make_product(22, "ARCH-1", "Archived item", active=False),
                make_product(23, False, "Uncoded Widget"),
                make_product(24, "SVC-1", "Service", type_="service"),
                make_product(25, "ZERO-1", "Zero item"),
            ],
            "stock.picking.type": [
                {"id": 301, "warehouse_id": [31, "WH-ARCH"], "active": False}
            ],
            "stock.warehouse": [{"id": 31, "code": "WH-ARCH", "active": False}],
            "stock.location": [
                {
                    "id": 101,
                    "usage": "internal",
                    "warehouse_id": [31, "WH-ARCH"],
                    "active": True,
                },
                {
                    "id": 401,
                    "usage": "supplier",
                    "warehouse_id": [31, "WH-ARCH"],
                    "active": True,
                },
            ],
            "stock.move": [
                make_move(9001, "confirmed", 101),
                make_move(9002, "done", 101),
                make_move(9003, "cancel", 101),
                make_move(9004, "cancel", 101),
                make_move(9005, "confirmed", 401),
            ],
            "purchase.order": [
                make_order(
                    201,
                    "PO-CONF5",
                    "purchase",
                    "REL:CONF5:WH-1",
                    "2026-01-20 09:00:00",
                    "2026-01-22 10:00:00",
                )
            ],
            "purchase.order.line": [
                make_line(504, 201, 24, 3.0, 3.0, 0.0, "2026-02-25", 40),
                make_line(505, 201, 25, 0.0, 0.0, 0.0, "2026-02-01", 50, [9005]),
                make_line(
                    502, 201, 22, 10.0, 10.0, 4.0, "2026-02-20", 10, [9002, 9003]
                ),
                make_line(
                    501, 201, 21, 2.0, 24.0, 1.0, "2026-03-05 08:00:00", 30, [9001]
                ),
                make_line(503, 201, 23, 5.0, 5.0, 0.0, "2026-02-15", 20, [9004]),
            ],
        }
    )
    conf_answer = call(
        conf_server, [{"origin": "REL:CONF5:WH-1", "order_nbr": "PO-CONF5"}]
    )[0]
    assert conf_answer == {
        "order_nbr": "PO-CONF5",
        "status": "Open",
        "hold": False,
        "date": "2026-01-22",
        "promised_on": "2026-02-20",
        "lines": [
            {
                "item_code": "ARCH-1",
                "warehouse_code": "WH-ARCH",
                "order_qty": 10.0,
                "received_qty": 4.0,
                "completed": True,
                "cancelled": False,
                "promised": "2026-02-20",
            },
            {
                "item_code": "Uncoded Widget",
                "warehouse_code": "WH-ARCH",
                "order_qty": 5.0,
                "received_qty": 0.0,
                "completed": False,
                "cancelled": True,
                "promised": "2026-02-15",
            },
            {
                "item_code": "DOZ-1",
                "warehouse_code": "WH-ARCH",
                "order_qty": 24.0,
                "received_qty": 12.0,
                "completed": False,
                "cancelled": False,
                "promised": "2026-03-05",
            },
            {
                "item_code": "SVC-1",
                "warehouse_code": "WH-ARCH",
                "order_qty": 3.0,
                "received_qty": 0.0,
                "completed": True,
                "cancelled": False,
                "promised": "2026-02-25",
            },
            {
                "item_code": "ZERO-1",
                "warehouse_code": "WH-ARCH",
                "order_qty": 0.0,
                "received_qty": 0.0,
                "completed": False,
                "cancelled": True,
                "promised": "2026-02-01",
            },
        ],
    }
    assert "total" not in conf_answer

    # -- A return to the supplier still on its way is not a receipt. --
    return_server = _Server(
        {
            "product.product": [make_product(11, "ITEM-11", "Item 11")],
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
            "stock.move": [make_move(9101, "confirmed", 401)],
            "purchase.order": [
                make_order(
                    501,
                    "PO-RETURN",
                    "purchase",
                    "REL:RETURN:WH-1",
                    "2026-01-10",
                    "2026-01-11",
                )
            ],
            "purchase.order.line": [
                make_line(5101, 501, 11, 8.0, 8.0, 0.0, "2026-04-01", 10, [9101])
            ],
        }
    )
    return_answer = call(
        return_server, [{"origin": "REL:RETURN:WH-1", "order_nbr": "PO-RETURN"}]
    )[0]
    assert return_answer["status"] == "Completed"
    assert return_answer["lines"] == [
        {
            "item_code": "ITEM-11",
            "warehouse_code": "WH-1",
            "order_qty": 8.0,
            "received_qty": 0.0,
            "completed": False,
            "cancelled": True,
            "promised": "2026-04-01",
        }
    ]

    # -- A confirmed order with no product lines, and a missing
    #    ``product_qty``. --
    no_product_server = _Server(
        {
            "product.product": [make_product(11, "ITEM-11", "Item 11")],
            "stock.picking.type": [
                {"id": 301, "warehouse_id": [31, "WH-1"], "active": True}
            ],
            "stock.warehouse": [{"id": 31, "code": "WH-1", "active": True}],
            "stock.location": [],
            "purchase.order": [
                make_order(
                    601,
                    "PO-NOPRODUCT",
                    "purchase",
                    "REL:NOPRODUCT:WH-1",
                    "2026-01-10",
                    "2026-01-11",
                )
            ],
            "purchase.order.line": [
                {
                    "id": 6101,
                    "order_id": [601, "PO601"],
                    "product_id": False,
                    "product_qty": 5.0,
                    "product_uom_qty": 5.0,
                    "qty_received": 0.0,
                    "date_planned": "2026-02-01",
                    "sequence": 10,
                    "move_ids": [],
                }
            ],
        }
    )
    assert call(
        no_product_server,
        [{"origin": "REL:NOPRODUCT:WH-1", "order_nbr": "PO-NOPRODUCT"}],
    ) == [
        {
            "order_nbr": "PO-NOPRODUCT",
            "status": "Completed",
            "hold": False,
            "date": "2026-01-11",
            "promised_on": None,
            "lines": [],
        }
    ]

    missing_qty_server = _Server(
        {
            "product.product": [make_product(11, "ITEM-11", "Item 11")],
            "stock.picking.type": [
                {"id": 301, "warehouse_id": [31, "WH-1"], "active": True}
            ],
            "stock.warehouse": [{"id": 31, "code": "WH-1", "active": True}],
            "stock.location": [],
            "purchase.order": [
                make_order(
                    701,
                    "PO-MISSINGQTY",
                    "purchase",
                    "REL:MISSINGQTY:WH-1",
                    "2026-01-10",
                    "2026-01-11",
                )
            ],
            "purchase.order.line": [
                {
                    "id": 7101,
                    "order_id": [701, "PO701"],
                    "product_id": [11, "Item 11"],
                    "product_uom_qty": 7.0,
                    "qty_received": 2.0,
                    "date_planned": "2026-02-01",
                    "sequence": 10,
                    "move_ids": [],
                }
            ],
        }
    )
    missing_answer = call(
        missing_qty_server,
        [{"origin": "REL:MISSINGQTY:WH-1", "order_nbr": "PO-MISSINGQTY"}],
    )[0]
    assert missing_answer["lines"] == [
        {
            "item_code": "ITEM-11",
            "warehouse_code": "WH-1",
            "order_qty": 7.0,
            "received_qty": 0.0,
            "completed": False,
            "cancelled": True,
            "promised": "2026-02-01",
        }
    ]

    # -- Each of the five models refused: the call raises. --
    for model in sorted(_COUNTED_MODELS):
        server = _Server(base_records(), fail_models={model})
        with pytest.raises(OdooError):
            call(server, [{"origin": "REL:FAIL:WH-1", "order_nbr": "PO-FAIL"}])
