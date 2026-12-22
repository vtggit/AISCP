"""Issue #2209 proof: the push resolves a site's number to its code first.

The feed names a site by its NUMBER, but the Acumatica ``ItemWarehouse``
entity knows a warehouse by its CODE.  The stand-in for Acumatica's web
server is an ``httpx.MockTransport`` behind the client's ``_build_client``,
so the real client is at work: the server fills its ``INSite`` codes up
with spaces, and it finds an ``ItemWarehouse`` row only under the exact
code.

One item has an accepted reorder point at three sites — ``154``
(``WHOLESALE``), ``159`` (``RETAIL``) and ``170``, which the ERP no
longer has.  Two more warehouses there carry the codes ``154`` and
``170``, and the item has settings in them, so a push that took a
number for a code would land on the wrong warehouse.  The pushes go
through ``POST /api/parameter-writeback/confirm``.

Proved, in order:

  * ``INSite`` cannot be read — all three pairs are ``failed`` and
    nothing is written: no ``ItemWarehouse`` request is made, the
    item-sites keep their values, and the ERP's rows are untouched;
  * ``INSite`` can be read — the values of ``154`` and ``159`` reach
    ``WHOLESALE`` and ``RETAIL`` (the codes, without the spaces the
    server filled them up with), ``170`` is ``failed`` with a stored
    error that names the site's number, the item-sites of the two
    written sites hold the after values, and the settings of the
    warehouses ``154`` and ``170`` stay as they were;
  * the preview then lists only ``170``;
  * with the write switch off the push is ``failed`` and the server
    gets no request at all;
  * a site given by its code (``RETAIL``, straight to the client) is
    written without a read of ``INSite``;
  * a write the server rejects with a 500 whose body carries the
    whole long password fails with an error that names the status
    and the redaction — no prefix of that long password reaches it,
    the rest of the server's words stay readable — and the
    warehouse's row stays as it was.
"""

import json
import re
from datetime import date

import httpx
import pytest

import app.feed.acumatica_client as acumatica_client
from app.db.connection import get_connection
from app.feed.acumatica_client import AcumaticaClient
from tests.factories import insert_item_site, insert_planner_decision

BASE_URL = "https://acumatica.example.com/Instance"
TENANT = "AIERP"
USERNAME = "svc-2209"
PASSWORD = "pw-2209-secret"
# Longer than the 300-character body snippet: cut first, the body would
# show a part of it that no longer reads as the password.
LONG_PASSWORD = "pw-2209-long-" + "x" * 492
VERSION = "25.200.001"

LOGIN_PATH = "/Instance/entity/auth/login"
LOGOUT_PATH = "/Instance/entity/auth/logout"
INSITE_PATH = f"/Instance/odatav4/{TENANT}/INSite"
ITEM_WAREHOUSE_PATH = f"/Instance/entity/Default/{VERSION}/ItemWarehouse"

ITEM = "ITM-2209"
TAG = "2209"
AS_OF = date(2026, 12, 1)

ADMIN_HEADERS = {"Authorization": "Bearer dev-secret-token:admin"}

# site number -> (item-site reorder point, max qty, order qty); the
# ERP warehouse code of each site the ERP still has.
SITES = {
    "154": (10.0, 40.0, 30.0),  # WHOLESALE
    "159": (5.0, 25.0, 20.0),  # RETAIL
    "170": (3.0, 13.0, 10.0),  # the ERP no longer has this site
}
RECOMMENDED = {"154": 40, "159": 25, "170": 15}

_FILTER_RE = re.compile(
    r"InventoryID eq '(?P<item>[^']*)' and WarehouseID eq '(?P<warehouse>[^']*)'"
)


def _row(reorder_point: float, max_qty: float) -> dict:
    """One enveloped ItemWarehouse row, override flags off."""
    return {
        "ReorderPoint": {"value": reorder_point},
        "MaxQty": {"value": max_qty},
        "OverrideReplenishmentSettings": {"value": False},
        "OverrideReorderPoint": {"value": False},
        "OverrideMaxQty": {"value": False},
    }


def _make_server() -> dict:
    """The stand-in for Acumatica's web server.

    Its ``INSite`` codes are filled up with spaces, and it finds an
    ``ItemWarehouse`` row only under the exact code — a padded code,
    or a code the row was not stored under, answers row-less. Told
    to fail, it answers a PUT with a 500 whose body carries the
    whole long password.
    """
    state: dict = {
        "insite_ok": False,
        "put_fail": False,
        "requests": [],
        "rows": {
            (ITEM, "WHOLESALE"): _row(10.0, 40.0),
            (ITEM, "RETAIL"): _row(5.0, 25.0),
            (ITEM, "154"): _row(12.0, 50.0),  # a warehouse whose code is a number
            (ITEM, "170"): _row(8.0, 20.0),  # a warehouse whose code is a number
        },
    }

    def handler(request: httpx.Request) -> httpx.Response:
        state["requests"].append(request)
        path = request.url.path
        if request.method == "POST" and path == LOGIN_PATH:
            return httpx.Response(204)
        if request.method == "POST" and path == LOGOUT_PATH:
            return httpx.Response(204)
        if request.method == "GET" and path == INSITE_PATH:
            if not state["insite_ok"]:
                return httpx.Response(
                    500, json={"error": "the INSite set is unavailable"}
                )
            return httpx.Response(
                200,
                json={
                    "value": [
                        {"SiteID": "154", "SiteCD": "  WHOLESALE  "},
                        {"SiteID": "159", "SiteCD": "  RETAIL  "},
                    ]
                },
            )
        if request.method == "GET" and path == ITEM_WAREHOUSE_PATH:
            match = _FILTER_RE.fullmatch(
                httpx.QueryParams(request.url.query)["$filter"]
            )
            assert match is not None, request.url
            row = state["rows"].get((match["item"], match["warehouse"]))
            return httpx.Response(200, json={"value": [row] if row else []})
        if request.method == "PUT" and path == ITEM_WAREHOUSE_PATH:
            if state["put_fail"]:
                return httpx.Response(500, text=f"the write exploded: {LONG_PASSWORD}")
            body = json.loads(request.content)
            row = state["rows"].get(
                (body["InventoryID"]["value"], body["WarehouseID"]["value"])
            )
            if row is None:
                return httpx.Response(404, text="no such item-warehouse row")
            if "OverrideReplenishmentSettings" in body:
                for flag in (
                    "OverrideReplenishmentSettings",
                    "OverrideReorderPoint",
                    "OverrideMaxQty",
                ):
                    row[flag] = {"value": body[flag]["value"]}
            if "ReorderPoint" in body:
                row["ReorderPoint"] = {"value": body["ReorderPoint"]["value"]}
                row["MaxQty"] = {"value": body["MaxQty"]["value"]}
            return httpx.Response(200, json={})
        return httpx.Response(404, text="unexpected request")

    state["handler"] = handler
    return state


def _seed() -> None:
    """The item's three item-sites and their accepted decisions."""
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            for site, (reorder, max_qty, order_qty) in SITES.items():
                insert_item_site(
                    cur,
                    ITEM,
                    site,
                    tag=TAG,
                    unit_cost=1.0,
                    reorder_point=reorder,
                    max_qty=max_qty,
                    order_qty=order_qty,
                    source_system="acumatica",
                )
            for site, units in RECOMMENDED.items():
                insert_planner_decision(
                    cur,
                    ITEM,
                    site,
                    "accepted",
                    tag=TAG,
                    as_of=AS_OF,
                    recommended_reorder_point_units=units,
                )
        conn.commit()
    finally:
        conn.close()


def _item_site(site: str):
    """The item-site's (reorder_point, max_qty, order_qty)."""
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT reorder_point, max_qty, order_qty FROM item_sites "
                "WHERE item_code = %s AND site_code = %s",
                (ITEM, site),
            )
            return cur.fetchone()
    finally:
        conn.close()


def _audit_rows(site: str) -> list[dict]:
    """The item-site's parameter_writebacks rows, oldest first."""
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT outcome, error, after_reorder_point, after_max_qty "
                "FROM parameter_writebacks "
                "WHERE item_code = %s AND site_code = %s "
                "ORDER BY written_at, id",
                (ITEM, site),
            )
            return [
                {
                    "outcome": row[0],
                    "error": row[1],
                    "after_reorder_point": row[2],
                    "after_max_qty": row[3],
                }
                for row in cur.fetchall()
            ]
    finally:
        conn.close()


def _push(client, *sites: str) -> dict:
    """One confirm of the named sites, as the admin."""
    response = client.post(
        "/api/parameter-writeback/confirm",
        json={"items": [{"item_code": ITEM, "site_code": site} for site in sites]},
        headers=ADMIN_HEADERS,
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_issue2209_freeform(client, monkeypatch) -> None:
    for var in (
        "ACUMATICA_BASE_URL",
        "ACUMATICA_TENANT",
        "ACUMATICA_USERNAME",
        "ACUMATICA_PASSWORD",
        "ACUMATICA_ENDPOINT_VERSION",
        "ACUMATICA_CA_BUNDLE",
        "ACUMATICA_TIMEOUT_SECONDS",
        "ACUMATICA_ALLOW_INSECURE",
        "ACUMATICA_ALLOW_WRITES",
    ):
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setenv("ACUMATICA_BASE_URL", BASE_URL)
    monkeypatch.setenv("ACUMATICA_TENANT", TENANT)
    monkeypatch.setenv("ACUMATICA_USERNAME", USERNAME)
    monkeypatch.setenv("ACUMATICA_PASSWORD", PASSWORD)
    monkeypatch.setenv("ACUMATICA_ALLOW_WRITES", "true")

    server = _make_server()
    monkeypatch.setattr(
        acumatica_client,
        "_build_client",
        lambda ca_bundle, timeout: httpx.Client(
            transport=httpx.MockTransport(server["handler"])
        ),
    )
    _seed()
    erp_snapshot = {key: dict(row) for key, row in server["rows"].items()}

    # -- 1. INSite cannot be read: all three fail, nothing is written ----
    confirm = _push(client, "154", "159", "170")
    assert confirm["written"] == 0
    assert confirm["unchanged"] == 0
    assert confirm["failed"] == 3
    assert confirm["skipped"] == 0
    assert [result["outcome"] for result in confirm["results"]] == [
        "failed",
        "failed",
        "failed",
    ]
    # The code was asked for (INSite was read) — and no ItemWarehouse
    # request was made at all, so nothing was written.
    assert any(r.url.path == INSITE_PATH for r in server["requests"])
    assert not any(r.url.path == ITEM_WAREHOUSE_PATH for r in server["requests"])
    for site, (reorder, max_qty, order_qty) in SITES.items():
        assert _item_site(site) == (reorder, max_qty, order_qty)
    for key, row in server["rows"].items():
        assert row == erp_snapshot[key], key

    # -- 2. INSite can be read: the code wins, the number never does -----
    server["insite_ok"] = True
    confirm = _push(client, "154", "159", "170")
    by_site = {result["site_code"]: result for result in confirm["results"]}
    assert confirm["written"] == 2
    assert confirm["failed"] == 1
    # 154 reaches WHOLESALE: the before values are the item-site's, the
    # after values the ERP's read-back.
    assert by_site["154"]["outcome"] == "written"
    assert by_site["154"]["before"] == {
        "reorder_point": 10.0,
        "max_qty": 40.0,
        "order_qty": 30.0,
    }
    assert by_site["154"]["after"] == {
        "reorder_point": 40.0,
        "max_qty": 70.0,
        "order_qty": 30.0,
    }
    # 159 reaches RETAIL.
    assert by_site["159"]["outcome"] == "written"
    assert by_site["159"]["after"] == {
        "reorder_point": 25.0,
        "max_qty": 45.0,
        "order_qty": 20.0,
    }
    # 170 fails: the stored error names the site's number.
    assert by_site["170"]["outcome"] == "failed"
    assert (
        by_site["170"]["reason"]
        == "the ERP has no reorder settings for this item at this site"
    )
    audit_170 = _audit_rows("170")
    assert [row["outcome"] for row in audit_170] == ["failed", "failed"]
    assert any(
        row["error"] is not None
        and "no INSite site matches site id 170" in row["error"]
        for row in audit_170
    )
    # The values landed on the warehouses by their CODE — stripped of
    # the spaces the server filled the codes up with — with the
    # override flags on.
    wholesale = server["rows"][(ITEM, "WHOLESALE")]
    assert wholesale["ReorderPoint"]["value"] == 40.0
    assert wholesale["MaxQty"]["value"] == 70.0
    assert wholesale["OverrideReplenishmentSettings"]["value"] is True
    assert wholesale["OverrideReorderPoint"]["value"] is True
    assert wholesale["OverrideMaxQty"]["value"] is True
    retail = server["rows"][(ITEM, "RETAIL")]
    assert retail["ReorderPoint"]["value"] == 25.0
    assert retail["MaxQty"]["value"] == 45.0
    assert retail["OverrideReorderPoint"]["value"] is True
    assert retail["OverrideMaxQty"]["value"] is True
    # The warehouses whose CODES happen to be the numbers 154 and 170
    # keep their settings: a number was never taken for a code.
    for code in ("154", "170"):
        assert server["rows"][(ITEM, code)] == erp_snapshot[(ITEM, code)], code
    # The written item-sites hold the after values; 170's is untouched.
    assert _item_site("154") == (40.0, 70.0, 30.0)
    assert _item_site("159") == (25.0, 45.0, 20.0)
    assert _item_site("170") == (3.0, 13.0, 10.0)
    for site, (after_reorder, after_max) in {
        "154": (40.0, 70.0),
        "159": (25.0, 45.0),
    }.items():
        (audit_row,) = [row for row in _audit_rows(site) if row["outcome"] == "written"]
        assert audit_row["after_reorder_point"] == after_reorder
        assert audit_row["after_max_qty"] == after_max

    # -- 3. the preview lists only the site the ERP no longer knows -----
    response = client.get("/api/parameter-writeback/preview")
    assert response.status_code == 200, response.text
    rows = response.json()["rows"]
    assert [(row["item_code"], row["site_code"]) for row in rows] == [(ITEM, "170")]

    # -- 4. the write switch off: failed, and the server gets nothing ---
    monkeypatch.delenv("ACUMATICA_ALLOW_WRITES")
    server["requests"].clear()
    confirm = _push(client, "170")
    assert confirm["results"][0]["outcome"] == "failed"
    assert confirm["failed"] == 1
    assert server["requests"] == []
    assert _item_site("170") == (3.0, 13.0, 10.0)

    # -- 5. a site given by its code is written without INSite -----------
    monkeypatch.setenv("ACUMATICA_ALLOW_WRITES", "true")
    server["requests"].clear()
    result = AcumaticaClient().write_item_warehouse_parameters(
        item_code=ITEM,
        site_code="RETAIL",
        reorder_point=30.0,
        max_qty=60.0,
    )
    assert result["outcome"] == "written"
    assert result["after"] == {"reorder_point": 30.0, "max_qty": 60.0}
    # No read of INSite — and nothing but the ItemWarehouse round trip
    # inside the login/logout pair.
    assert not any(r.url.path == INSITE_PATH for r in server["requests"])
    assert not any("/odatav4/" in r.url.path for r in server["requests"])
    assert [r.url.path for r in server["requests"]] == [
        LOGIN_PATH,
        ITEM_WAREHOUSE_PATH,
        ITEM_WAREHOUSE_PATH,
        ITEM_WAREHOUSE_PATH,
        ITEM_WAREHOUSE_PATH,
        LOGOUT_PATH,
    ]
    retail = server["rows"][(ITEM, "RETAIL")]
    assert retail["ReorderPoint"]["value"] == 30.0
    assert retail["MaxQty"]["value"] == 60.0

    # -- 6. a rejected write: no part of a long secret in the error -----
    monkeypatch.setenv("ACUMATICA_PASSWORD", LONG_PASSWORD)
    server["put_fail"] = True
    server["requests"].clear()
    with pytest.raises(acumatica_client.AcumaticaError) as excinfo:
        AcumaticaClient().write_item_warehouse_parameters(
            item_code=ITEM,
            site_code="RETAIL",
            reorder_point=31.0,
            max_qty=61.0,
        )
    message = str(excinfo.value)
    # The 500 body carries the whole long password and the snippet
    # takes the first 300 characters of the body, so an unredacted
    # snippet would hold a long prefix of the password. The error
    # names the status and the redaction, and no prefix of the
    # password — long or short — reaches it.
    assert "HTTP 500" in message
    assert "the write exploded: [redacted]" in message
    assert USERNAME not in message
    assert LONG_PASSWORD not in message
    assert LONG_PASSWORD[:200] not in message
    assert LONG_PASSWORD[:50] not in message
    # The first PUT never took: the row is as the code write left it.
    assert server["rows"][(ITEM, "RETAIL")] == {
        "ReorderPoint": {"value": 30.0},
        "MaxQty": {"value": 60.0},
        "OverrideReplenishmentSettings": {"value": True},
        "OverrideReorderPoint": {"value": True},
        "OverrideMaxQty": {"value": True},
    }
