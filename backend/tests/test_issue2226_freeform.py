"""Issue #2226 proof: fixed phrases for failed pushes, on every
public surface.

Two stand-ins for the ERPs' web servers — ``httpx.MockTransport``
behind the real clients — so the clients' own error texts are at
work.  One item has an accepted reorder point at an Acumatica site
and at an Odoo site; each case breaks one thing, pushes through
``POST /api/parameter-writeback/confirm``, and reads the same fixed
phrase in the answer's ``reason`` and in the newest history row.
Every error body the stand-ins send carries the word SECRET and
wording that sounds like other reasons, and no answer of the app
contains it.  ``GET /api/exceptions`` then names each failed push's
item, site, requested values and phrase; a stop shows 0, a large
value stays whole, and a failed release names no item.  The proof
also runs as a non-admin: the confirm is refused, the reads the
user may make answer, and no token is unauthenticated.
"""

import json
import re
from collections import Counter
from datetime import date

import httpx
from fastapi.testclient import TestClient

import app.feed.acumatica_client as acumatica_client
import app.feed.odoo_client as odoo_client
from app.db.connection import get_connection
from app.main import app
from tests.factories import (
    insert_item_site,
    insert_parameter_writeback,
    insert_plan_release,
    insert_planner_decision,
)

ITEM = "ITEM-2226"
ACU_SITE = "ACU-2226"
ODOO_SITE = "ODOO-2226"
TAG = "2226"
AS_OF = date(2026, 12, 1)

ACU_BASE_URL = "https://acumatica.example.com/Instance"
ACU_TENANT = "AIERP"
ACU_USERNAME = "svc-2226"
ACU_PASSWORD = "pw-2226"
ACU_VERSION = "25.200.001"
LOGIN_PATH = "/Instance/entity/auth/login"
LOGOUT_PATH = "/Instance/entity/auth/logout"
ITEM_WAREHOUSE_PATH = f"/Instance/entity/Default/{ACU_VERSION}/ItemWarehouse"

ODOO_BASE_URL = "https://odoo.example.com"
ODOO_DB = "testdb"
ODOO_LOGIN = "user-2226"
ODOO_API_KEY = "odoo-key-2226"
ODOO_UID = 9

ADMIN_HEADERS = {"Authorization": "Bearer dev-secret-token:admin"}
USER_HEADERS = {"Authorization": "Bearer dev-secret-token:user"}

CONFIRM_URL = "/api/parameter-writeback/confirm"
HISTORY_URL = "/api/parameter-writeback/history"
PREVIEW_URL = "/api/parameter-writeback/preview"
EXCEPTIONS_URL = "/api/exceptions"

# Every error body the stand-ins send: SECRET, plus wording that
# sounds like the other phrases.
SECRET_BODY = (
    "SECRET failure: malformed not valid JSON, no reorder rule for "
    "ITEM-2226, more than one match, failed with ConnectError, "
    "HTTP 500, returned a JSON-RPC error, WritesDisabledError"
)

_FILTER_RE = re.compile(
    r"InventoryID eq '(?P<item>[^']*)' and WarehouseID eq '(?P<warehouse>[^']*)'"
)

_ALL_VARS = (
    "ACUMATICA_BASE_URL",
    "ACUMATICA_TENANT",
    "ACUMATICA_USERNAME",
    "ACUMATICA_PASSWORD",
    "ACUMATICA_ENDPOINT_VERSION",
    "ACUMATICA_CA_BUNDLE",
    "ACUMATICA_TIMEOUT_SECONDS",
    "ACUMATICA_ALLOW_INSECURE",
    "ACUMATICA_ALLOW_WRITES",
    "ODOO_BASE_URL",
    "ODOO_DB",
    "ODOO_LOGIN",
    "ODOO_API_KEY",
    "ODOO_CA_BUNDLE",
    "ODOO_TIMEOUT_SECONDS",
    "ODOO_ALLOW_INSECURE",
    "ODOO_ALLOW_WRITES",
)


def _acumatica_row(reorder_point: float, max_qty: float) -> dict:
    return {
        "ReorderPoint": {"value": reorder_point},
        "MaxQty": {"value": max_qty},
        "OverrideReplenishmentSettings": {"value": False},
        "OverrideReorderPoint": {"value": False},
        "OverrideMaxQty": {"value": False},
    }


def _reset_acumatica(state: dict) -> None:
    state["row"] = _acumatica_row(10.0, 40.0)
    state.update(login="ok", read="ok", put="ok", keep_other=False)


def _make_acumatica_server() -> dict:
    state: dict = {"requests": [], "row": _acumatica_row(10.0, 40.0)}
    _reset_acumatica(state)

    def handler(request: httpx.Request) -> httpx.Response:
        state["requests"].append(request)
        path = request.url.path
        if request.method == "POST" and path == LOGIN_PATH:
            if state["login"] == "transport":
                raise httpx.ConnectError(SECRET_BODY)
            if isinstance(state["login"], int):
                return httpx.Response(state["login"], text=SECRET_BODY)
            return httpx.Response(204)
        if request.method == "POST" and path == LOGOUT_PATH:
            return httpx.Response(204)
        if request.method == "GET" and path == ITEM_WAREHOUSE_PATH:
            if state["read"] == "transport":
                raise httpx.ConnectError(SECRET_BODY)
            if state["read"] == "empty":
                return httpx.Response(200, json={"value": []})
            if state["read"] == "garbled":
                row = _acumatica_row(10.0, 40.0)
                row["ReorderPoint"] = {"value": "SECRET-garbled"}
                return httpx.Response(200, json={"value": [row]})
            return httpx.Response(200, json={"value": [state["row"]]})
        if request.method == "PUT" and path == ITEM_WAREHOUSE_PATH:
            if state["put"] == "transport":
                raise httpx.ConnectError(SECRET_BODY)
            if isinstance(state["put"], int):
                return httpx.Response(state["put"], text=SECRET_BODY)
            body = json.loads(request.content)
            row = state["row"]
            if "OverrideReplenishmentSettings" in body:
                for flag in (
                    "OverrideReplenishmentSettings",
                    "OverrideReorderPoint",
                    "OverrideMaxQty",
                ):
                    row[flag] = {"value": body[flag]["value"]}
            if "ReorderPoint" in body and not state["keep_other"]:
                row["ReorderPoint"] = {"value": body["ReorderPoint"]["value"]}
                row["MaxQty"] = {"value": body["MaxQty"]["value"]}
            return httpx.Response(200, json={})
        return httpx.Response(404, text=SECRET_BODY)

    state["handler"] = handler
    return state


def _odoo_rule() -> dict:
    return {
        "id": 900,
        "active": True,
        "product_id": 11,
        "warehouse_id": 201,
        "product_min_qty": 10.0,
        "product_max_qty": 40.0,
    }


def _reset_odoo(state: dict) -> None:
    state["rule"] = _odoo_rule()
    state.update(auth="ok", rule_mode="ok", write="ok")


def _make_odoo_server() -> dict:
    state: dict = {"requests": [], "rule": _odoo_rule()}
    _reset_odoo(state)

    def envelope(request_id, result) -> httpx.Response:
        return httpx.Response(
            200,
            json={"jsonrpc": "2.0", "id": request_id, "result": result},
            headers={"Content-Type": "application/json"},
        )

    def error_envelope(request_id) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "jsonrpc": "2.0",
                "id": request_id,
                "error": {
                    "code": 200,
                    "message": SECRET_BODY,
                    "data": {"name": "SECRET"},
                },
            },
            headers={"Content-Type": "application/json"},
        )

    def handler(request: httpx.Request) -> httpx.Response:
        state["requests"].append(request)
        body = json.loads(request.content)
        request_id = body["id"]
        params = body["params"]
        service = params["service"]
        method = params["method"]
        args = params["args"]
        if service == "common" and method == "authenticate":
            if state["auth"] == "transport":
                raise httpx.ConnectError(SECRET_BODY)
            if isinstance(state["auth"], int):
                return httpx.Response(state["auth"], text=SECRET_BODY)
            if state["auth"] == "html":
                return httpx.Response(
                    200, text=f"<html><body>{SECRET_BODY}</body></html>"
                )
            if state["auth"] == "refused":
                return envelope(request_id, False)
            return envelope(request_id, ODOO_UID)
        if service == "object" and method == "execute_kw":
            model = args[3]
            kw_method = args[4]
            payload = args[5]
            if kw_method == "search_read":
                if model == "product.product":
                    return envelope(request_id, [{"id": 11}])
                if model == "stock.warehouse":
                    return envelope(request_id, [{"id": 201}])
                if model == "stock.warehouse.orderpoint":
                    if state["rule_mode"] == "none":
                        return envelope(request_id, [])
                    if state["rule_mode"] == "two":
                        second = dict(state["rule"])
                        second["id"] = 901
                        return envelope(request_id, [dict(state["rule"]), second])
                    if state["rule_mode"] == "no_id":
                        rule = dict(state["rule"])
                        rule["id"] = None
                        return envelope(request_id, [rule])
                    return envelope(request_id, [dict(state["rule"])])
                raise AssertionError(f"unexpected model {model}")
            if kw_method == "write":
                if state["write"] == "transport":
                    raise httpx.ConnectError(SECRET_BODY)
                if state["write"] == "rpc_error":
                    return error_envelope(request_id)
                if state["write"] != "keep_other":
                    state["rule"].update(payload[1])
                return envelope(request_id, True)
            if kw_method == "read":
                return envelope(
                    request_id,
                    [
                        {
                            "id": state["rule"]["id"],
                            "product_min_qty": state["rule"]["product_min_qty"],
                            "product_max_qty": state["rule"]["product_max_qty"],
                        }
                    ],
                )
            raise AssertionError(f"unexpected method {kw_method}")
        raise AssertionError(f"unexpected call {service}.{method}")

    state["handler"] = handler
    return state


def _set_env_defaults(monkeypatch) -> None:
    for var in _ALL_VARS:
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setenv("ACUMATICA_BASE_URL", ACU_BASE_URL)
    monkeypatch.setenv("ACUMATICA_TENANT", ACU_TENANT)
    monkeypatch.setenv("ACUMATICA_USERNAME", ACU_USERNAME)
    monkeypatch.setenv("ACUMATICA_PASSWORD", ACU_PASSWORD)
    monkeypatch.setenv("ACUMATICA_ALLOW_WRITES", "true")
    monkeypatch.setenv("ODOO_BASE_URL", ODOO_BASE_URL)
    monkeypatch.setenv("ODOO_DB", ODOO_DB)
    monkeypatch.setenv("ODOO_LOGIN", ODOO_LOGIN)
    monkeypatch.setenv("ODOO_API_KEY", ODOO_API_KEY)
    monkeypatch.setenv("ODOO_ALLOW_WRITES", "1")


def _seed() -> None:
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            for site, source in ((ACU_SITE, "acumatica"), (ODOO_SITE, "odoo")):
                insert_item_site(
                    cur,
                    ITEM,
                    site,
                    tag=TAG,
                    unit_cost=1.0,
                    reorder_point=10.0,
                    max_qty=40.0,
                    order_qty=200.0,
                    source_system=source,
                )
                insert_planner_decision(
                    cur,
                    ITEM,
                    site,
                    "accepted",
                    tag=TAG,
                    as_of=AS_OF,
                    recommended_reorder_point_units=1275,
                )
        conn.commit()
    finally:
        conn.close()


def _push(client, site: str) -> dict:
    response = client.post(
        CONFIRM_URL,
        json={"items": [{"item_code": ITEM, "site_code": site}]},
        headers=ADMIN_HEADERS,
    )
    assert response.status_code == 200, response.text
    assert "SECRET" not in response.text
    return response.json()


def _history_newest(client, site: str, expected: str) -> dict:
    response = client.get(
        HISTORY_URL,
        params={"item_code": ITEM, "site_code": site},
        headers=USER_HEADERS,
    )
    assert response.status_code == 200, response.text
    assert "SECRET" not in response.text
    rows = response.json()
    assert rows, "no history row for the push"
    newest = rows[0]
    assert newest["item_code"] == ITEM
    assert newest["site_code"] == site
    assert newest["outcome"] == "failed"
    assert newest["error"] == expected
    return newest


def _run_case(
    client, monkeypatch, servers: dict, erp: str, expected: str, setup
) -> None:
    _set_env_defaults(monkeypatch)
    _reset_acumatica(servers["acumatica"])
    _reset_odoo(servers["odoo"])
    if setup is not None:
        setup(monkeypatch, servers)
    site = ACU_SITE if erp == "acumatica" else ODOO_SITE
    confirm = _push(client, site)
    assert confirm["failed"] == 1
    assert confirm["written"] == 0
    result = confirm["results"][0]
    assert result["outcome"] == "failed"
    assert result["reason"] == expected
    assert result["before"] is None
    assert result["after"] is None
    _history_newest(client, site, expected)


def _acumatica_switch_off(monkeypatch, servers):
    monkeypatch.delenv("ACUMATICA_ALLOW_WRITES", raising=False)


def _odoo_switch_off(monkeypatch, servers):
    monkeypatch.delenv("ODOO_ALLOW_WRITES", raising=False)


def _acumatica_config_missing(monkeypatch, servers):
    monkeypatch.delenv("ACUMATICA_PASSWORD", raising=False)


def _odoo_config_missing(monkeypatch, servers):
    monkeypatch.delenv("ODOO_API_KEY", raising=False)


def _acumatica_login_transport(monkeypatch, servers):
    servers["acumatica"]["login"] = "transport"


def _odoo_auth_transport(monkeypatch, servers):
    servers["odoo"]["auth"] = "transport"


def _acumatica_write_transport(monkeypatch, servers):
    servers["acumatica"]["put"] = "transport"


def _odoo_write_transport(monkeypatch, servers):
    servers["odoo"]["write"] = "transport"


def _acumatica_keep_other(monkeypatch, servers):
    servers["acumatica"]["keep_other"] = True


def _odoo_keep_other(monkeypatch, servers):
    servers["odoo"]["write"] = "keep_other"


def _acumatica_read_transport(monkeypatch, servers):
    servers["acumatica"]["read"] = "transport"


def _acumatica_login_401(monkeypatch, servers):
    servers["acumatica"]["login"] = 401


def _acumatica_write_403(monkeypatch, servers):
    servers["acumatica"]["put"] = 403


def _acumatica_write_422(monkeypatch, servers):
    servers["acumatica"]["put"] = 422


def _acumatica_write_500(monkeypatch, servers):
    servers["acumatica"]["put"] = 500


def _acumatica_login_503(monkeypatch, servers):
    servers["acumatica"]["login"] = 503


def _acumatica_no_row(monkeypatch, servers):
    servers["acumatica"]["read"] = "empty"


def _acumatica_garbled(monkeypatch, servers):
    servers["acumatica"]["read"] = "garbled"


def _odoo_auth_503(monkeypatch, servers):
    servers["odoo"]["auth"] = 503


def _odoo_auth_html(monkeypatch, servers):
    servers["odoo"]["auth"] = "html"


def _odoo_auth_refused(monkeypatch, servers):
    servers["odoo"]["auth"] = "refused"


def _odoo_no_rule(monkeypatch, servers):
    servers["odoo"]["rule_mode"] = "none"


def _odoo_two_rules(monkeypatch, servers):
    servers["odoo"]["rule_mode"] = "two"


def _odoo_no_id(monkeypatch, servers):
    servers["odoo"]["rule_mode"] = "no_id"


def _odoo_write_rpc_error(monkeypatch, servers):
    servers["odoo"]["write"] = "rpc_error"


def test_issue2226_freeform(client, monkeypatch) -> None:
    _set_env_defaults(monkeypatch)
    acumatica = _make_acumatica_server()
    odoo = _make_odoo_server()
    servers = {"acumatica": acumatica, "odoo": odoo}
    monkeypatch.setattr(
        acumatica_client,
        "_build_client",
        lambda ca_bundle, timeout: httpx.Client(
            transport=httpx.MockTransport(acumatica["handler"])
        ),
    )
    monkeypatch.setattr(
        odoo_client,
        "_build_client",
        lambda ca_bundle, timeout: httpx.Client(
            transport=httpx.MockTransport(odoo["handler"])
        ),
    )
    _seed()

    # Both ERPs: the switch off, a setting missing, no answer while
    # signing in, no answer to the write, other values kept.
    cases = [
        ("acumatica", "writes to the ERP are switched off", _acumatica_switch_off),
        ("odoo", "writes to the ERP are switched off", _odoo_switch_off),
        (
            "acumatica",
            "the connection to the ERP is not set up",
            _acumatica_config_missing,
        ),
        (
            "odoo",
            "the connection to the ERP is not set up",
            _odoo_config_missing,
        ),
        ("acumatica", "the ERP did not answer", _acumatica_login_transport),
        ("odoo", "the ERP did not answer", _odoo_auth_transport),
        ("acumatica", "the ERP did not answer", _acumatica_write_transport),
        ("odoo", "the ERP did not answer", _odoo_write_transport),
        ("acumatica", "the ERP kept other values", _acumatica_keep_other),
        ("odoo", "the ERP kept other values", _odoo_keep_other),
        # Acumatica only.
        ("acumatica", "the ERP did not answer", _acumatica_read_transport),
        (
            "acumatica",
            "the ERP refused the connection's user",
            _acumatica_login_401,
        ),
        (
            "acumatica",
            "the ERP refused the connection's user",
            _acumatica_write_403,
        ),
        ("acumatica", "the ERP refused the request", _acumatica_write_422),
        ("acumatica", "the ERP answered with an error", _acumatica_write_500),
        ("acumatica", "the ERP answered with an error", _acumatica_login_503),
        (
            "acumatica",
            "the ERP has no reorder settings for this item at this site",
            _acumatica_no_row,
        ),
        (
            "acumatica",
            "the ERP's answer could not be read",
            _acumatica_garbled,
        ),
        # Odoo only.
        ("odoo", "the ERP answered with an error", _odoo_auth_503),
        ("odoo", "the ERP's answer could not be read", _odoo_auth_html),
        ("odoo", "the ERP refused the connection's user", _odoo_auth_refused),
        (
            "odoo",
            "the ERP has no reorder settings for this item at this site",
            _odoo_no_rule,
        ),
        (
            "odoo",
            "the ERP has more than one match for this item at this site",
            _odoo_two_rules,
        ),
        ("odoo", "writer_error", _odoo_no_id),
        ("odoo", "the ERP refused the request", _odoo_write_rpc_error),
    ]
    for erp, expected, setup in cases:
        _run_case(client, monkeypatch, servers, erp, expected, setup)

    # The exceptions list: every failed push, with its item, site,
    # requested values and phrase.
    response = client.get(EXCEPTIONS_URL, headers=USER_HEADERS)
    assert response.status_code == 200, response.text
    assert "SECRET" not in response.text
    push_rows = [
        row
        for row in response.json()["rows"]
        if row["kind"] == "erp_push_failed" and row["item_code"] == ITEM
    ]
    expected_details = Counter()
    for erp, expected, _setup in cases:
        expected_details[
            f"push to {erp} failed (reorder point 1,275, max 1,475): {expected}"
        ] += 1
    assert Counter(row["detail"] for row in push_rows) == expected_details
    for row in push_rows:
        assert row["site_code"] in (ACU_SITE, ODOO_SITE)
        assert row["severity"] == "high"

    # A stop shows 0; a large value stays whole; a failed release
    # names no item.
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            insert_parameter_writeback(
                cur,
                "ITEM-2226-STOP",
                "SITE-2226-STOP",
                tag=TAG,
                source_system="acumatica",
                requested_reorder_point=0,
                requested_max_qty=0,
                error=(
                    "AcumaticaError: the Acumatica ItemWarehouse write "
                    "failed with ConnectError"
                ),
                basis="excess",
            )
            insert_parameter_writeback(
                cur,
                "ITEM-2226-LARGE",
                "SITE-2226-LARGE",
                tag=TAG,
                source_system="odoo",
                requested_reorder_point=1234567.5,
                requested_max_qty=1234567.5,
                error=(
                    "OdooError: Odoo request for model "
                    "'stock.warehouse.orderpoint' failed with ConnectError"
                ),
            )
            insert_plan_release(
                cur,
                "2026-12",
                "SITE-2226",
                "SUP-2226",
                [{"item_code": ITEM, "quantity": 1}],
                origin="2226-release",
                outcome="error",
            )
        conn.commit()
    finally:
        conn.close()

    response = client.get(EXCEPTIONS_URL, headers=USER_HEADERS)
    assert response.status_code == 200, response.text
    assert "SECRET" not in response.text
    rows = response.json()["rows"]
    by_item = {
        row["item_code"]: row for row in rows if row["kind"] == "erp_push_failed"
    }
    assert by_item["ITEM-2226-STOP"]["site_code"] == "SITE-2226-STOP"
    assert (
        by_item["ITEM-2226-STOP"]["detail"]
        == "push to acumatica failed (reorder point 0, max 0): "
        "the ERP did not answer"
    )
    assert by_item["ITEM-2226-LARGE"]["site_code"] == "SITE-2226-LARGE"
    assert (
        by_item["ITEM-2226-LARGE"]["detail"]
        == "push to odoo failed (reorder point 1,234,567.5, "
        "max 1,234,567.5): the ERP did not answer"
    )
    release_rows = [row for row in rows if row["kind"] == "release_failed"]
    assert release_rows
    assert any(
        row["detail"] == "release to SUP-2226 failed"
        and row["item_code"] is None
        and row["site_code"] is None
        for row in release_rows
    )

    # Identity: a non-admin is refused the confirm but may read;
    # no token is unauthenticated.
    user_client = TestClient(app, headers=USER_HEADERS)
    anon_client = TestClient(app)
    history_before = user_client.get(HISTORY_URL, headers=USER_HEADERS).json()
    requests_before = len(acumatica["requests"]) + len(odoo["requests"])
    refused = user_client.post(
        CONFIRM_URL,
        json={"items": [{"item_code": ITEM, "site_code": ACU_SITE}]},
        headers=USER_HEADERS,
    )
    assert refused.status_code == 403, refused.text
    assert len(acumatica["requests"]) + len(odoo["requests"]) == requests_before
    assert user_client.get(HISTORY_URL, headers=USER_HEADERS).json() == history_before
    assert user_client.get(PREVIEW_URL, headers=USER_HEADERS).status_code == 200
    assert user_client.get(EXCEPTIONS_URL, headers=USER_HEADERS).status_code == 200
    assert (
        anon_client.post(
            CONFIRM_URL,
            json={"items": [{"item_code": ITEM, "site_code": ACU_SITE}]},
        ).status_code
        == 401
    )
    assert anon_client.get(HISTORY_URL).status_code == 401
    assert anon_client.get(EXCEPTIONS_URL).status_code == 401
    user_client.close()
    anon_client.close()
