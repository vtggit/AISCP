"""Issue #2199 proof: batch draft purchase orders in the Odoo client.

A stateful stand-in Odoo over ``httpx.MockTransport`` evaluates the
domains it is sent, names a purchase line's unit ``product_uom_id``,
and refuses an order carrying a field it does not know. Each scenario
gets a fresh stand-in, so no state leaks between cases.
"""

import json
import math
import re

import httpx
import pytest

from app.feed.odoo_client import (
    OdooAuthError,
    OdooClient,
    OdooError,
    OdooWritesDisabledError,
)

BASE_URL = "https://odoo.acme.example"
DB = "acme_prod"
LOGIN = "aierp@acme.example"
API_KEY = "s3cret-odoo-api-key"


def _set_env(monkeypatch, *, writes=None):
    monkeypatch.setenv("ODOO_BASE_URL", BASE_URL)
    monkeypatch.setenv("ODOO_DB", DB)
    monkeypatch.setenv("ODOO_LOGIN", LOGIN)
    monkeypatch.setenv("ODOO_API_KEY", API_KEY)
    monkeypatch.delenv("ODOO_ALLOW_INSECURE", raising=False)
    if writes is None:
        monkeypatch.delenv("ODOO_ALLOW_WRITES", raising=False)
    else:
        monkeypatch.setenv("ODOO_ALLOW_WRITES", "1" if writes else "0")


def _valid_entry(origin="ORD-VALID", **overrides):
    entry = {
        "site_code": "WH1",
        "supplier_code": "SUP-1",
        "origin": origin,
        "lines": [{"item_code": "ITEM-1", "quantity": 2, "unit_cost": 10.0}],
    }
    entry.update(overrides)
    return entry


class _StandinOdoo:
    """Stateful Odoo stand-in answering ``/jsonrpc`` POSTs.

    Search domains are evaluated with Odoo-like loose semantics
    (``=``/``in`` against many2one ``[id, name]`` pairs, ``|``/``&``/
    ``!`` prefix operators, ``ilike`` wildcards), fields are projected
    to exactly the requested set, and ``purchase.order`` creates are
    saved to the pool later reads see.
    """

    def __init__(self):
        self.requests = []
        self.bodies = []
        self.warehouses = [
            {
                "id": 1,
                "code": "WH1",
                "in_type_id": [101, "Receipt WH1"],
                "company_id": [1, "Main"],
            },
            {
                "id": 2,
                "code": "WH2",
                "in_type_id": [102, "Receipt WH2"],
                "company_id": [2, "Second"],
            },
            {
                "id": 3,
                "code": "WHNOPICK",
                "in_type_id": False,
                "company_id": [1, "Main"],
            },
            {
                "id": 4,
                "code": "WHDUP",
                "in_type_id": [104, "Receipt 4"],
                "company_id": [1, "Main"],
            },
            {
                "id": 5,
                "code": "WHDUP",
                "in_type_id": [105, "Receipt 5"],
                "company_id": [1, "Main"],
            },
        ]
        self.partners = [
            {
                "id": 11,
                "ref": "SUP-1",
                "name": "Acme Supplies",
                "property_purchase_currency_id": [11, "EUR"],
            },
            {
                "id": 12,
                "ref": False,
                "name": "Beta Goods",
                "property_purchase_currency_id": False,
            },
            {
                "id": 13,
                "ref": "SUPX",
                "name": "Alpha Vendor",
                "property_purchase_currency_id": False,
            },
            {
                "id": 14,
                "ref": "BETAREF",
                "name": "SUPX",
                "property_purchase_currency_id": False,
            },
            {
                "id": 15,
                "ref": "SUPDUP",
                "name": "Dup One",
                "property_purchase_currency_id": False,
            },
            {
                "id": 16,
                "ref": "SUPDUP",
                "name": "Dup Two",
                "property_purchase_currency_id": False,
            },
            {
                "id": 17,
                "ref": "SUPGBP",
                "name": "GBP Vendor",
                "property_purchase_currency_id": [12, "GBP"],
            },
            {
                "id": 18,
                "ref": "SUPMISSINGCUR",
                "name": "Missing Currency Vendor",
                "property_purchase_currency_id": [99, "XXX"],
            },
        ]
        self.products = [
            {"id": 21, "default_code": "ITEM-1", "uom_id": [1, "Units"]},
            {"id": 22, "default_code": "ITEM-2", "uom_id": [2, "Kg"]},
            {"id": 23, "default_code": "ITEM-NOUOM", "uom_id": False},
            {"id": 24, "default_code": "ITEM-DUP", "uom_id": [1, "Units"]},
            {"id": 25, "default_code": "ITEM-DUP", "uom_id": [1, "Units"]},
            {"id": False, "default_code": "ITEM-NOID", "uom_id": [1, "Units"]},
            {"id": 27, "default_code": "ITEM-3", "uom_id": [1, "Units"]},
        ]
        self.companies = [
            {"id": 1, "currency_id": [10, "USD"]},
            {"id": 2, "currency_id": [11, "EUR"]},
        ]
        self.currencies = [
            {"id": 10, "name": "USD", "rate": 1.0},
            {"id": 11, "name": "EUR", "rate": 0.9},
            {"id": 12, "name": "GBP", "rate": False},
        ]
        self.purchase_orders = [
            {
                "id": 900,
                "name": "PO-EXIST-1",
                "state": "purchase",
                "origin": "OTHER, ORD-EXIST, TAIL",
            },
            {
                "id": 901,
                "name": "PO-CANCELLED",
                "state": "cancel",
                "origin": "ORD-CANCELLED",
            },
            {"id": 902, "name": "PO-CASE", "state": "draft", "origin": "ord-case"},
            {"id": 903, "name": "PO-WILD", "state": "draft", "origin": "ORDABCWILD"},
            {
                "id": 904,
                "name": "PO-DUP-A",
                "state": "draft",
                "origin": "ORD-DUP-EXIST",
            },
            {"id": 905, "name": "PO-DUP-B", "state": "sent", "origin": "ORD-DUP-EXIST"},
            {"id": 906, "name": "PO-DONE", "state": "done", "origin": "ORD-DONE"},
            # One order from a merge of two that both carried
            # ORD-TWICE: its origin lists that part twice.
            {
                "id": 907,
                "name": "PO-TWICE",
                "state": "draft",
                "origin": "ORD-TWICE, ORD-TWICE",
            },
            # An origin that starts with ORD-PREFIX but is not it.
            {
                "id": 908,
                "name": "PO-PREFIX-2",
                "state": "draft",
                "origin": "ORD-PREFIX-2",
            },
        ]
        self.created = []
        self.fail_auth = False
        self.fail_models = set()
        self.existence_unanswered_once = False
        self.existence_error_once = False
        self.refuse_create_origins = set()
        self.fail_create_once = {}
        self.readback_fail_once_ids = set()
        self.readback_unanswered_once_ids = set()
        self.fields_get_unanswered_once = False
        self._next_id = 1001

    def client(self):
        return httpx.Client(transport=httpx.MockTransport(self.handle))

    @staticmethod
    def _result(request_id, result):
        return httpx.Response(
            200, json={"jsonrpc": "2.0", "id": request_id, "result": result}
        )

    @staticmethod
    def _error(request_id):
        return httpx.Response(
            200,
            json={
                "jsonrpc": "2.0",
                "id": request_id,
                "error": {"code": 1, "message": "stub upstream failure"},
            },
        )

    def handle(self, request):
        self.requests.append(request)
        envelope = json.loads(request.content)
        self.bodies.append(envelope)
        params = envelope["params"]
        service, method, args = params["service"], params["method"], params["args"]
        if service == "common" and method == "authenticate":
            if self.fail_auth:
                return self._error(envelope["id"])
            return self._result(envelope["id"], 7)
        if service != "object" or method != "execute_kw" or len(args) < 5:
            raise AssertionError(f"unexpected call {service}.{method} {args!r}")
        model, kw_method = args[3], args[4]
        if kw_method == "fields_get":
            if self.fields_get_unanswered_once:
                self.fields_get_unanswered_once = False
                raise httpx.ConnectError("simulated network reset")
            if model == "purchase.order.line":
                return self._result(
                    envelope["id"],
                    {
                        "product_id": {"type": "many2one"},
                        "product_qty": {"type": "float"},
                        "price_unit": {"type": "float"},
                        "product_uom_id": {"type": "many2one"},
                        "discount": {"type": "float"},
                    },
                )
            return self._result(envelope["id"], {})
        if kw_method == "search_read":
            domain = args[5][0]
            kwargs = args[6] if len(args) > 6 else {}
            if model == "purchase.order" and domain == [["state", "!=", "cancel"]]:
                if self.existence_unanswered_once:
                    self.existence_unanswered_once = False
                    raise httpx.ReadTimeout("simulated timeout")
                if self.existence_error_once:
                    self.existence_error_once = False
                    return self._error(envelope["id"])
                return self._result(envelope["id"], self._search(model, domain, kwargs))
            if model in self.fail_models:
                return self._error(envelope["id"])
            if (
                model == "purchase.order"
                and isinstance(domain, list)
                and domain
                and isinstance(domain[0], list)
                and len(domain[0]) == 3
                and domain[0][0] == "id"
                and domain[0][1] == "="
            ):
                if domain[0][2] in self.readback_fail_once_ids:
                    self.readback_fail_once_ids.discard(domain[0][2])
                    return self._error(envelope["id"])
                if domain[0][2] in self.readback_unanswered_once_ids:
                    self.readback_unanswered_once_ids.discard(domain[0][2])
                    raise httpx.ConnectError("simulated network reset")
            return self._result(envelope["id"], self._search(model, domain, kwargs))
        if kw_method == "create" and model == "purchase.order":
            values = args[5][0]
            allowed = {
                "partner_id",
                "picking_type_id",
                "company_id",
                "currency_id",
                "origin",
                "order_line",
            }
            if not set(values) <= allowed:
                return self._error(envelope["id"])
            for line_entry in values.get("order_line", []):
                if (
                    not isinstance(line_entry, (list, tuple))
                    or len(line_entry) != 3
                    or not isinstance(line_entry[2], dict)
                ):
                    return self._error(envelope["id"])
                if not set(line_entry[2]) <= {
                    "product_id",
                    "product_qty",
                    "price_unit",
                    "product_uom_id",
                    "discount",
                }:
                    return self._error(envelope["id"])
            origin = values.get("origin")
            if origin in self.refuse_create_origins:
                return self._error(envelope["id"])
            behavior = (
                self.fail_create_once.pop(origin, None)
                if isinstance(origin, str)
                else None
            )
            if behavior == "http502":
                return httpx.Response(502, text="bad gateway")
            if behavior == "connect":
                raise httpx.ConnectError("simulated network reset")
            record = self._save_order(values)
            if behavior == "timeout_after_save":
                raise httpx.ReadTimeout("simulated timeout")
            return self._result(envelope["id"], record["id"])
        raise AssertionError(f"unexpected call {model}.{kw_method} {args!r}")

    def _save_order(self, values):
        new_id = self._next_id
        self._next_id += 1
        record = {
            "id": new_id,
            "name": f"PO-2199-{new_id:04d}",
            "state": "draft",
            **values,
        }
        self.created.append(record)
        self.purchase_orders.append(
            {
                "id": new_id,
                "name": record["name"],
                "state": "draft",
                "origin": values.get("origin"),
                "partner_id": values.get("partner_id"),
                "picking_type_id": values.get("picking_type_id"),
                "company_id": values.get("company_id"),
                "currency_id": values.get("currency_id"),
            }
        )
        return record

    def _pool(self, model):
        pools = {
            "stock.warehouse": self.warehouses,
            "res.partner": self.partners,
            "product.product": self.products,
            "res.company": self.companies,
            "res.currency": self.currencies,
            "purchase.order": self.purchase_orders,
            "purchase.order.line": [],
        }
        if model not in pools:
            raise AssertionError(f"unexpected model {model}")
        return pools[model]

    def _search(self, model, domain, kwargs):
        filtered = [
            record for record in self._pool(model) if self._matches(domain, record)
        ]
        offset = kwargs.get("offset", 0) or 0
        limit = kwargs.get("limit")
        filtered = (
            filtered[offset:] if limit is None else filtered[offset : offset + limit]
        )
        fields = kwargs.get("fields")
        if fields is None:
            return [dict(record) for record in filtered]
        return [
            {field: record.get(field, False) for field in fields} for record in filtered
        ]

    def _matches(self, domain, record):
        if not domain:
            return True
        node, _next = self._parse(domain, 0)
        return self._eval(node, record)

    def _parse(self, domain, pos):
        head = domain[pos]
        if head == "|":
            left, pos = self._parse(domain, pos + 1)
            right, pos = self._parse(domain, pos)
            return ("or", left, right), pos
        if head == "&":
            left, pos = self._parse(domain, pos + 1)
            right, pos = self._parse(domain, pos)
            return ("and", left, right), pos
        if head == "!":
            sub, pos = self._parse(domain, pos + 1)
            return ("not", sub), pos
        return head, pos + 1

    def _eval(self, node, record):
        if isinstance(node, tuple) and node and node[0] in ("or", "and", "not"):
            if node[0] == "or":
                return self._eval(node[1], record) or self._eval(node[2], record)
            if node[0] == "and":
                return self._eval(node[1], record) and self._eval(node[2], record)
            return not self._eval(node[1], record)
        field, op, value = node
        raw = record.get(field, False)
        if op == "=":
            return self._equals(raw, value)
        if op == "!=":
            return not self._equals(raw, value)
        if op == "in":
            return any(self._equals(raw, item) for item in value)
        if op == "not in":
            return not any(self._equals(raw, item) for item in value)
        if op in ("ilike", "like"):
            if not isinstance(raw, str) or not isinstance(value, str):
                return False
            pattern = "".join(
                ".*" if char == "%" else "." if char == "_" else re.escape(char)
                for char in value
            )
            flags = re.IGNORECASE if op == "ilike" else 0
            return re.fullmatch(pattern, raw, flags) is not None
        if op in (">", "<", ">=", "<="):
            left = (
                raw[0]
                if isinstance(raw, (list, tuple))
                and raw
                and isinstance(raw[0], (int, float))
                else raw
            )
            if (
                not isinstance(left, (int, float))
                or isinstance(left, bool)
                or not isinstance(value, (int, float))
            ):
                return False
            return {
                ">": left > value,
                "<": left < value,
                ">=": left >= value,
                "<=": left <= value,
            }[op]
        raise AssertionError(f"unexpected operator {op!r}")

    @staticmethod
    def _equals(raw, value):
        if (
            isinstance(raw, (list, tuple))
            and raw
            and isinstance(raw[0], int)
            and not isinstance(raw[0], bool)
        ):
            if isinstance(value, (list, tuple)) and value:
                return raw[0] == value[0]
            return raw[0] == value
        return raw == value


def _kw_args(standin):
    return [
        body["params"]["args"]
        for body in standin.bodies
        if body["params"]["service"] == "object"
        and body["params"]["method"] == "execute_kw"
    ]


def _search_args(standin, model=None):
    return [
        args
        for args in _kw_args(standin)
        if args[4] == "search_read" and (model is None or args[3] == model)
    ]


def _create_args(standin):
    return [args for args in _kw_args(standin) if args[4] == "create"]


def _distinct(values):
    seen, ordered = set(), []
    for value in values:
        if value not in seen:
            seen.add(value)
            ordered.append(value)
    return ordered


def _main_batch():
    def entry(origin, site="WH1", supplier="SUP-1", lines=None):
        return {
            "site_code": site,
            "supplier_code": supplier,
            "origin": origin,
            "lines": (
                lines
                if lines is not None
                else [{"item_code": "ITEM-1", "quantity": 2, "unit_cost": 10.0}]
            ),
        }

    return [
        entry(
            "ORD-CREATE-1",
            lines=[
                {"item_code": "ITEM-1", "quantity": 2, "unit_cost": 10.0},
                {"item_code": "ITEM-2", "quantity": 3, "unit_cost": 2.5},
            ],
        ),
        entry(
            "ORD-CREATE-2",
            site="WH2",
            supplier="Beta Goods",
            lines=[{"item_code": "ITEM-1", "quantity": 1, "unit_cost": 5.0}],
        ),
        entry(
            "ORD-CREATE-3",
            supplier="SUPX",
            lines=[{"item_code": "ITEM-3", "quantity": 4, "unit_cost": 1.0}],
        ),
        entry("ORD-EXIST", supplier="GONE"),
        entry("ORD-CANCELLED"),
        entry("ORD-CASE"),
        entry("ORD%_WILD"),
        entry("ORD-DONE"),
        entry("ORD-DUP-EXIST"),
        entry("ORD-NOWH", site="WHMISSING"),
        entry("ORD-MULTWH", site="WHDUP"),
        entry("ORD-NOPICK", site="WHNOPICK"),
        entry("ORD-NOVENDOR", supplier="GONE"),
        entry("ORD-MULTVENDOR", supplier="SUPDUP"),
        entry(
            "ORD-NOPRODUCT",
            lines=[{"item_code": "ITEM-MISSING", "quantity": 1, "unit_cost": 1.0}],
        ),
        entry(
            "ORD-MULTPRODUCT",
            lines=[{"item_code": "ITEM-DUP", "quantity": 1, "unit_cost": 1.0}],
        ),
        entry(
            "ORD-NOUOM",
            lines=[{"item_code": "ITEM-NOUOM", "quantity": 1, "unit_cost": 1.0}],
        ),
        entry(
            "ORD-NOID",
            lines=[{"item_code": "ITEM-NOID", "quantity": 1, "unit_cost": 1.0}],
        ),
        entry("ORD-BADCURRENCY", supplier="SUPGBP"),
        entry("ORD-MISSINGCURRENCY", supplier="SUPMISSINGCUR"),
        entry("ORD-REFUSED"),
        entry("ORD-CREATE-AFTER-REFUSAL", site="WH2"),
        entry("ORD-TWICE"),
        # A cost below a cent, and a cost of 0.
        entry(
            "ORD-PREFIX",
            lines=[
                {"item_code": "ITEM-1", "quantity": 1, "unit_cost": 0.123456},
                {"item_code": "ITEM-2", "quantity": 1, "unit_cost": 0},
            ],
        ),
    ]


def _result(origin, outcome, nbr, status, warehouse, vendor, line_count, error):
    return {
        "origin": origin,
        "outcome": outcome,
        "order_nbr": nbr,
        "status": status,
        "warehouse_code": warehouse,
        "vendor_code": vendor,
        "line_count": line_count,
        "error": error,
    }


def _expected_create():
    return [
        _result(
            "ORD-CREATE-1", "created", "PO-2199-1001", "draft", "WH1", "SUP-1", 2, None
        ),
        _result(
            "ORD-CREATE-2",
            "created",
            "PO-2199-1002",
            "draft",
            "WH2",
            "Beta Goods",
            1,
            None,
        ),
        _result(
            "ORD-CREATE-3", "created", "PO-2199-1003", "draft", "WH1", "SUPX", 1, None
        ),
        _result(
            "ORD-EXIST", "exists", "PO-EXIST-1", "purchase", "WH1", "GONE", 1, None
        ),
        _result(
            "ORD-CANCELLED", "created", "PO-2199-1004", "draft", "WH1", "SUP-1", 1, None
        ),
        _result(
            "ORD-CASE", "created", "PO-2199-1005", "draft", "WH1", "SUP-1", 1, None
        ),
        _result(
            "ORD%_WILD", "created", "PO-2199-1006", "draft", "WH1", "SUP-1", 1, None
        ),
        _result("ORD-DONE", "exists", "PO-DONE", "done", "WH1", "SUP-1", 1, None),
        _result(
            "ORD-DUP-EXIST",
            "error",
            None,
            None,
            "WH1",
            "SUP-1",
            1,
            "Several purchase orders already exist for this item-site: PO-DUP-A, PO-DUP-B. Cancel all but one in Odoo, then try again.",
        ),
        _result(
            "ORD-NOWH",
            "error",
            None,
            None,
            "WHMISSING",
            "SUP-1",
            1,
            "no warehouse matches site code 'WHMISSING'",
        ),
        _result(
            "ORD-MULTWH",
            "error",
            None,
            None,
            "WHDUP",
            "SUP-1",
            1,
            "multiple warehouses match site code 'WHDUP'",
        ),
        _result(
            "ORD-NOPICK",
            "error",
            None,
            None,
            "WHNOPICK",
            "SUP-1",
            1,
            "the warehouse matching site code 'WHNOPICK' has no receipt operation (in_type_id)",
        ),
        _result(
            "ORD-NOVENDOR",
            "error",
            None,
            None,
            "WH1",
            "GONE",
            1,
            "no vendor matches supplier code 'GONE'",
        ),
        _result(
            "ORD-MULTVENDOR",
            "error",
            None,
            None,
            "WH1",
            "SUPDUP",
            1,
            "multiple vendors match supplier code 'SUPDUP'",
        ),
        _result(
            "ORD-NOPRODUCT",
            "error",
            None,
            None,
            "WH1",
            "SUP-1",
            1,
            "no product matches item code 'ITEM-MISSING'",
        ),
        _result(
            "ORD-MULTPRODUCT",
            "error",
            None,
            None,
            "WH1",
            "SUP-1",
            1,
            "multiple products match item code 'ITEM-DUP'",
        ),
        _result(
            "ORD-NOUOM",
            "error",
            None,
            None,
            "WH1",
            "SUP-1",
            1,
            "item 'ITEM-NOUOM' has no unit of measure in Odoo",
        ),
        _result(
            "ORD-NOID",
            "error",
            None,
            None,
            "WH1",
            "SUP-1",
            1,
            "the product matching item code 'ITEM-NOID' has no id",
        ),
        _result(
            "ORD-BADCURRENCY",
            "error",
            None,
            None,
            "WH1",
            "SUPGBP",
            1,
            "currency 12 has no usable rate in Odoo",
        ),
        _result(
            "ORD-MISSINGCURRENCY",
            "error",
            None,
            None,
            "WH1",
            "SUPMISSINGCUR",
            1,
            "no currency matches currency id 99",
        ),
        _result(
            "ORD-REFUSED",
            "error",
            None,
            None,
            "WH1",
            "SUP-1",
            1,
            "Odoo request for model 'purchase.order' returned a JSON-RPC error",
        ),
        _result(
            "ORD-CREATE-AFTER-REFUSAL",
            "created",
            "PO-2199-1007",
            "draft",
            "WH2",
            "SUP-1",
            1,
            None,
        ),
        _result("ORD-TWICE", "exists", "PO-TWICE", "draft", "WH1", "SUP-1", 1, None),
        _result(
            "ORD-PREFIX", "created", "PO-2199-1008", "draft", "WH1", "SUP-1", 2, None
        ),
    ]


def _line(product_id, qty, price, uom_id):
    return [
        0,
        0,
        {
            "product_id": product_id,
            "product_qty": qty,
            "price_unit": price,
            "product_uom_id": uom_id,
            "discount": 0,
        },
    ]


def _expected_created():
    def order(new_id, partner, picking, company, currency, origin, lines):
        return {
            "id": new_id,
            "name": f"PO-2199-{new_id:04d}",
            "state": "draft",
            "partner_id": partner,
            "picking_type_id": picking,
            "company_id": company,
            "currency_id": currency,
            "origin": origin,
            "order_line": lines,
        }

    return [
        order(
            1001,
            11,
            101,
            1,
            11,
            "ORD-CREATE-1",
            [_line(21, 2, 9.0, 1), _line(22, 3, 2.25, 2)],
        ),
        order(1002, 12, 102, 2, 11, "ORD-CREATE-2", [_line(21, 1, 4.5, 1)]),
        order(1003, 13, 101, 1, 10, "ORD-CREATE-3", [_line(27, 4, 1.0, 1)]),
        order(1004, 11, 101, 1, 11, "ORD-CANCELLED", [_line(21, 2, 9.0, 1)]),
        order(1005, 11, 101, 1, 11, "ORD-CASE", [_line(21, 2, 9.0, 1)]),
        order(1006, 11, 101, 1, 11, "ORD%_WILD", [_line(21, 2, 9.0, 1)]),
        order(1007, 11, 102, 2, 11, "ORD-CREATE-AFTER-REFUSAL", [_line(21, 2, 9.0, 1)]),
        # 0.123456 at a rate of 0.9 is 0.1111104: six decimals keep 0.11111.
        order(
            1008,
            11,
            101,
            1,
            11,
            "ORD-PREFIX",
            [_line(21, 1, 0.11111, 1), _line(22, 1, 0.0, 2)],
        ),
    ]


def _assert_bulk_reads(standin, batch, *, purchase_order_searches):
    for model in (
        "stock.warehouse",
        "res.partner",
        "product.product",
        "res.company",
        "res.currency",
    ):
        assert len(_search_args(standin, model)) == 1, model
    existence = [
        args
        for args in _search_args(standin, "purchase.order")
        if args[5] == [[["state", "!=", "cancel"]]]
    ]
    assert len(existence) == 1
    assert existence[0][6] == {"fields": ["id", "name", "state", "origin"]}
    # Count every purchase.order read, not just the bulk one: any
    # per-entry lookup would appear here as a domain that is neither
    # the bulk existence read nor a read-back by id.
    purchase_order_reads = _search_args(standin, "purchase.order")
    assert len(purchase_order_reads) == purchase_order_searches
    for args in purchase_order_reads:
        if args[5] == [[["state", "!=", "cancel"]]]:
            continue
        assert args[5][0][0][:2] == ["id", "="]
        assert isinstance(args[5][0][0][2], int) and not isinstance(
            args[5][0][0][2], bool
        )
        assert args[6] == {"fields": ["id", "name", "state"], "offset": 0}
    assert _search_args(standin, "stock.warehouse")[0][5] == [
        [["code", "in", _distinct([e["site_code"] for e in batch])]]
    ]
    assert _search_args(standin, "stock.warehouse")[0][6] == {
        "fields": ["id", "code", "in_type_id", "company_id"],
        "offset": 0,
    }
    suppliers = _distinct([e["supplier_code"] for e in batch])
    assert _search_args(standin, "res.partner")[0][5] == [
        ["|", ["ref", "in", suppliers], ["name", "in", suppliers]]
    ]
    assert _search_args(standin, "res.partner")[0][6] == {
        "fields": ["id", "ref", "name", "property_purchase_currency_id"],
        "offset": 0,
    }
    assert _search_args(standin, "product.product")[0][5] == [
        [
            [
                "default_code",
                "in",
                _distinct([line["item_code"] for e in batch for line in e["lines"]]),
            ]
        ]
    ]
    assert _search_args(standin, "product.product")[0][6] == {
        "fields": ["id", "default_code", "uom_id"],
        "offset": 0,
    }
    assert _search_args(standin, "res.company")[0][5] == [[]]
    assert _search_args(standin, "res.currency")[0][5] == [[]]


def test_issue2199_freeform(monkeypatch):
    # 1. The write switch comes first, even for an empty list.
    _set_env(monkeypatch, writes=False)
    standin = _StandinOdoo()
    with OdooClient(client=standin.client()) as client:
        with pytest.raises(OdooWritesDisabledError):
            client.create_draft_purchase_orders([_valid_entry()])
        with pytest.raises(OdooWritesDisabledError):
            client.create_draft_purchase_orders([])
        # The switch precedes validation too: invalid input still
        # gets OdooWritesDisabledError, not ValueError, and no request.
        for invalid in (
            "not a list",
            [_valid_entry(site_code="")],
            [
                _valid_entry(
                    lines=[{"item_code": "ITEM-1", "quantity": True, "unit_cost": 1.0}]
                )
            ],
            [_valid_entry("ORD-DUP"), _valid_entry("ORD-DUP")],
        ):
            with pytest.raises(OdooWritesDisabledError):
                client.create_draft_purchase_orders(invalid)
        assert client.preview_draft_purchase_orders([]) == []
        # The preview never asks for the switch, so invalid input
        # there is still a ValueError with writes off.
        with pytest.raises(ValueError) as excinfo:
            client.preview_draft_purchase_orders([_valid_entry(site_code="")])
        assert "orders[0]" in str(excinfo.value)
    assert standin.requests == []

    # 2. Every validation fault names its index and makes no request,
    #    for both methods.
    _set_env(monkeypatch, writes=True)
    standin = _StandinOdoo()
    bad_entries = [
        "not a dict",
        _valid_entry(site_code=123),
        _valid_entry(site_code=""),
        _valid_entry(supplier_code=None),
        _valid_entry(supplier_code=""),
        _valid_entry(origin=42),
        _valid_entry(origin=""),
        _valid_entry(origin="ORD, BAD"),
        {k: v for k, v in _valid_entry().items() if k != "lines"},
        _valid_entry(lines=[]),
        _valid_entry(lines="nope"),
        _valid_entry(lines=["not a dict"]),
        _valid_entry(lines=[{"quantity": 1, "unit_cost": 1.0}]),
        _valid_entry(lines=[{"item_code": "", "quantity": 1, "unit_cost": 1.0}]),
        _valid_entry(lines=[{"item_code": 7, "quantity": 1, "unit_cost": 1.0}]),
        _valid_entry(
            lines=[{"item_code": "ITEM-1", "quantity": True, "unit_cost": 1.0}]
        ),
        _valid_entry(lines=[{"item_code": "ITEM-1", "quantity": 0, "unit_cost": 1.0}]),
        _valid_entry(lines=[{"item_code": "ITEM-1", "quantity": -1, "unit_cost": 1.0}]),
        _valid_entry(
            lines=[{"item_code": "ITEM-1", "quantity": math.nan, "unit_cost": 1.0}]
        ),
        _valid_entry(
            lines=[{"item_code": "ITEM-1", "quantity": math.inf, "unit_cost": 1.0}]
        ),
        _valid_entry(
            lines=[{"item_code": "ITEM-1", "quantity": "2", "unit_cost": 1.0}]
        ),
        _valid_entry(
            lines=[{"item_code": "ITEM-1", "quantity": 1, "unit_cost": False}]
        ),
        _valid_entry(lines=[{"item_code": "ITEM-1", "quantity": 1, "unit_cost": -0.1}]),
        _valid_entry(
            lines=[{"item_code": "ITEM-1", "quantity": 1, "unit_cost": math.nan}]
        ),
        _valid_entry(lines=[{"item_code": "ITEM-1", "quantity": 1, "unit_cost": "x"}]),
    ]
    with OdooClient(client=standin.client()) as client:
        for bad in bad_entries:
            for method in (
                client.create_draft_purchase_orders,
                client.preview_draft_purchase_orders,
            ):
                standin.requests.clear()
                standin.bodies.clear()
                with pytest.raises(ValueError) as excinfo:
                    # A distinct origin for the first entry, so the
                    # duplicate-origin check cannot mask the fault in
                    # the second entry (notably its line faults).
                    method([_valid_entry("ORD-FIRST"), bad])
                assert "orders[1]" in str(excinfo.value)
                assert standin.requests == []
        # Line faults name the line field, proving the line checks
        # themselves ran rather than an earlier entry-level check.
        for bad, needle in (
            (_valid_entry(lines=[]), "lines"),
            (_valid_entry(lines=["not a dict"]), "lines[0]"),
            (
                _valid_entry(lines=[{"quantity": 1, "unit_cost": 1.0}]),
                "item_code",
            ),
            (
                _valid_entry(
                    lines=[{"item_code": "ITEM-1", "quantity": True, "unit_cost": 1.0}]
                ),
                "quantity",
            ),
            (
                _valid_entry(
                    lines=[{"item_code": "ITEM-1", "quantity": 1, "unit_cost": -1}]
                ),
                "unit_cost",
            ),
        ):
            for method in (
                client.create_draft_purchase_orders,
                client.preview_draft_purchase_orders,
            ):
                standin.requests.clear()
                with pytest.raises(ValueError) as excinfo:
                    method([_valid_entry("ORD-FIRST"), bad])
                assert "orders[1]" in str(excinfo.value)
                assert needle in str(excinfo.value)
                assert standin.requests == []
        # A duplicate origin names the second entry.
        for method in (
            client.create_draft_purchase_orders,
            client.preview_draft_purchase_orders,
        ):
            standin.requests.clear()
            with pytest.raises(ValueError) as excinfo:
                method([_valid_entry("ORD-SAME"), _valid_entry("ORD-SAME")])
            assert "orders[1]" in str(excinfo.value)
            assert standin.requests == []
        # A fault in the first entry names orders[0].
        with pytest.raises(ValueError) as excinfo:
            client.create_draft_purchase_orders([_valid_entry(site_code="")])
        assert "orders[0]" in str(excinfo.value)
        for bad_orders in (
            "not a list",
            None,
            42,
            {"site_code": "WH1"},
            (_valid_entry(),),
        ):
            standin.requests.clear()
            with pytest.raises(ValueError):
                client.create_draft_purchase_orders(bad_orders)
            with pytest.raises(ValueError):
                client.preview_draft_purchase_orders(bad_orders)
            assert standin.requests == []

    # 3. An empty list makes no request, with writes on.
    standin.requests.clear()
    with OdooClient(client=standin.client()) as client:
        assert client.create_draft_purchase_orders([]) == []
        assert client.preview_draft_purchase_orders([]) == []
    assert standin.requests == []

    batch = _main_batch()

    # 4. Preview with writes off: identical bulk reads, would_create
    #    where the create would create, and nothing created.
    _set_env(monkeypatch, writes=False)
    preview_standin = _StandinOdoo()
    preview_expected = []
    for expected in _expected_create():
        copied = dict(expected)
        if copied["outcome"] == "created" or copied["origin"] == "ORD-REFUSED":
            copied.update(
                outcome="would_create", order_nbr=None, status=None, error=None
            )
        preview_expected.append(copied)
    with OdooClient(client=preview_standin.client()) as client:
        preview_results = client.preview_draft_purchase_orders(batch)
    assert preview_results == preview_expected
    assert preview_standin.created == []
    assert _create_args(preview_standin) == []
    assert [args for args in _kw_args(preview_standin) if args[4] == "fields_get"] == []
    # Exactly one purchase.order read: the bulk existence lookup,
    # with no per-entry lookups and no read-backs.
    _assert_bulk_reads(preview_standin, batch, purchase_order_searches=1)

    # 5. Create with writes on: the whole result and every whole
    #    created order, one read per model, one fields_get.
    _set_env(monkeypatch, writes=True)
    standin = _StandinOdoo()
    standin.refuse_create_origins = {"ORD-REFUSED"}
    with OdooClient(client=standin.client()) as client:
        results = client.create_draft_purchase_orders(batch)
    assert results == _expected_create()
    assert standin.created == _expected_created()
    # One bulk existence read plus eight read-backs by id, and no
    # other purchase.order read.
    _assert_bulk_reads(standin, batch, purchase_order_searches=9)
    assert len([args for args in _kw_args(standin) if args[4] == "fields_get"]) == 1
    readbacks = [
        args
        for args in _search_args(standin, "purchase.order")
        if args[5] and args[5][0][0][0] == "id"
    ]
    assert len(readbacks) == 8

    # 6. The same batch again creates nothing and finds its orders.
    with OdooClient(client=standin.client()) as client:
        again = client.create_draft_purchase_orders(batch)
    second_expected = []
    for expected in _expected_create():
        copied = dict(expected)
        if copied["outcome"] == "created":
            copied.update(outcome="exists")
        second_expected.append(copied)
    assert again == second_expected
    assert standin.created == _expected_created()
    # Nine create attempts in the first call (eight created plus the
    # refused one), and only the refused one again in the second.
    assert len(_create_args(standin)) == 10
    # The second call adds exactly one purchase.order read, the bulk
    # existence lookup: no per-entry lookups and no read-backs.
    assert len(_search_args(standin, "purchase.order")) == 10
    assert (
        len(
            [
                args
                for args in _search_args(standin, "purchase.order")
                if args[5] == [[["state", "!=", "cancel"]]]
            ]
        )
        == 2
    )

    # 7. Each of the five bulk reads, and the sign-in, refused:
    #    the call raises and nothing is created.
    for model in (
        "stock.warehouse",
        "res.partner",
        "product.product",
        "res.company",
        "res.currency",
    ):
        for method_name in (
            "create_draft_purchase_orders",
            "preview_draft_purchase_orders",
        ):
            failing = _StandinOdoo()
            failing.fail_models = {model}
            with OdooClient(client=failing.client()) as client, pytest.raises(
                OdooError
            ) as excinfo:
                getattr(client, method_name)([_valid_entry()])
            assert type(excinfo.value) is OdooError
            assert failing.created == []
    for method_name in (
        "create_draft_purchase_orders",
        "preview_draft_purchase_orders",
    ):
        failing = _StandinOdoo()
        failing.fail_auth = True
        with OdooClient(client=failing.client()) as client, pytest.raises(
            OdooAuthError
        ) as excinfo:
            getattr(client, method_name)([_valid_entry()])
        assert type(excinfo.value) is OdooAuthError
        assert failing.created == []

    # 8. An unanswered bulk existence lookup raises for the whole
    #    batch before any create; an answered one raises too.
    for unanswered, attr in (
        (True, "existence_unanswered_once"),
        (False, "existence_error_once"),
    ):
        failing = _StandinOdoo()
        setattr(failing, attr, True)
        with OdooClient(client=failing.client()) as client, pytest.raises(
            OdooError
        ) as excinfo:
            client.create_draft_purchase_orders([_valid_entry()])
        assert type(excinfo.value) is OdooError
        assert excinfo.value.answered is (not unanswered)
        assert failing.created == []
        assert _create_args(failing) == []

    # 9. An answered read-back failure is a per-entry error and the
    #    next entry still creates; an unanswered one raises.
    readback_standin = _StandinOdoo()
    readback_standin.readback_fail_once_ids = {1001}
    with OdooClient(client=readback_standin.client()) as client:
        readback_results = client.create_draft_purchase_orders(
            [_valid_entry("ORD-RB-1"), _valid_entry("ORD-RB-2")]
        )
    assert readback_results == [
        _result(
            "ORD-RB-1",
            "error",
            None,
            None,
            "WH1",
            "SUP-1",
            1,
            "Odoo request for model 'purchase.order' returned a JSON-RPC error",
        ),
        _result(
            "ORD-RB-2", "created", "PO-2199-1002", "draft", "WH1", "SUP-1", 1, None
        ),
    ]
    assert len(readback_standin.created) == 2

    failing = _StandinOdoo()
    failing.readback_unanswered_once_ids = {1001}
    with OdooClient(client=failing.client()) as client, pytest.raises(
        OdooError
    ) as excinfo:
        client.create_draft_purchase_orders(
            [_valid_entry("ORD-RB-U-1"), _valid_entry("ORD-RB-U-2")]
        )
    assert excinfo.value.answered is False
    assert len(_create_args(failing)) == 1

    # 10. A create that times out after saving ends the batch with
    #    tail errors; the next call finds the saved order.
    timeout_standin = _StandinOdoo()
    timeout_standin.fail_create_once = {"ORD-TIMEOUT": "timeout_after_save"}
    with OdooClient(client=timeout_standin.client()) as client:
        timed_out = client.create_draft_purchase_orders(
            [_valid_entry("ORD-TIMEOUT"), _valid_entry("ORD-AFTER-TIMEOUT")]
        )
    assert timed_out[0]["outcome"] == "error"
    assert "ReadTimeout" in timed_out[0]["error"]
    assert timed_out[1] == _result(
        "ORD-AFTER-TIMEOUT",
        "error",
        None,
        None,
        "WH1",
        "SUP-1",
        1,
        "batch aborted after an unanswered request for orders[0]: "
        "Odoo request for model 'purchase.order' failed with ReadTimeout",
    )
    assert len(_create_args(timeout_standin)) == 1
    with OdooClient(client=timeout_standin.client()) as client:
        found = client.create_draft_purchase_orders(
            [_valid_entry("ORD-TIMEOUT"), _valid_entry("ORD-AFTER-TIMEOUT")]
        )
    assert found == [
        _result(
            "ORD-TIMEOUT", "exists", "PO-2199-1001", "draft", "WH1", "SUP-1", 1, None
        ),
        _result(
            "ORD-AFTER-TIMEOUT",
            "created",
            "PO-2199-1002",
            "draft",
            "WH1",
            "SUP-1",
            1,
            None,
        ),
    ]

    # 11. An HTTP 502 create ends the batch the same way, and the
    #    next call creates both orders.
    gateway_standin = _StandinOdoo()
    gateway_standin.fail_create_once = {"ORD-502": "http502"}
    with OdooClient(client=gateway_standin.client()) as client:
        gated = client.create_draft_purchase_orders(
            [_valid_entry("ORD-502"), _valid_entry("ORD-AFTER-502")]
        )
    assert gated[0]["outcome"] == "error"
    assert "HTTP 502" in gated[0]["error"]
    assert gated[1]["outcome"] == "error"
    assert len(_create_args(gateway_standin)) == 1
    assert gateway_standin.created == []
    with OdooClient(client=gateway_standin.client()) as client:
        recovered = client.create_draft_purchase_orders(
            [_valid_entry("ORD-502"), _valid_entry("ORD-AFTER-502")]
        )
    assert recovered == [
        _result("ORD-502", "created", "PO-2199-1001", "draft", "WH1", "SUP-1", 1, None),
        _result(
            "ORD-AFTER-502", "created", "PO-2199-1002", "draft", "WH1", "SUP-1", 1, None
        ),
    ]

    # 12. An unanswered unit-field lookup ends the batch before any
    #     create, as a lost create does; the next call creates both.
    unit_standin = _StandinOdoo()
    unit_standin.fields_get_unanswered_once = True
    with OdooClient(client=unit_standin.client()) as client:
        lost = client.create_draft_purchase_orders(
            [_valid_entry("ORD-UNIT"), _valid_entry("ORD-AFTER-UNIT")]
        )
    assert [result["outcome"] for result in lost] == ["error", "error"]
    assert "ConnectError" in lost[0]["error"]
    assert lost[1]["error"].startswith(
        "batch aborted after an unanswered request for orders[0]: "
    )
    assert _create_args(unit_standin) == []
    assert (
        len([args for args in _kw_args(unit_standin) if args[4] == "fields_get"]) == 1
    )
    with OdooClient(client=unit_standin.client()) as client:
        recreated = client.create_draft_purchase_orders(
            [_valid_entry("ORD-UNIT"), _valid_entry("ORD-AFTER-UNIT")]
        )
    assert [result["outcome"] for result in recreated] == ["created", "created"]

    # 13. The single-order create keeps its own requests and shape.
    single = _StandinOdoo()
    with OdooClient(client=single.client()) as client:
        assert client.create_draft_purchase_order(
            item_code="ITEM-1",
            site_code="WH1",
            supplier_code="SUP-1",
            quantity=2,
            unit_price=10.0,
            origin="ORD-SINGLE",
        ) == {
            "odoo_id": 1001,
            "name": "PO-2199-1001",
            "state": "draft",
            "already_existed": False,
        }
    assert set(single.created[0]) == {
        "id",
        "name",
        "state",
        "partner_id",
        "picking_type_id",
        "origin",
        "order_line",
    }
    assert single.created[0]["order_line"][0][2]["product_uom_id"] == 1
