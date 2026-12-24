"""Issue #2205 proof: one origin key stands for one order.

Three items of one Acumatica supplier, with demand, one short of
stock, and a stand-in for Acumatica that keeps its orders by their
origin tag — never creating a tag it already has, whatever the
lines, and answering reads of the orders.  Proved through the
release routes and the public release functions:

  * the first need goes out under the tag without a count, and the
    plan is empty after it; a further need on the same day previews
    ``would_create`` under ``(2)`` and confirms into an order;
  * the first order canceled and read back needs its tag again
    under ``(3)``; the second order deleted and read back needs its
    need under ``(2)`` again, and the next need takes ``(4)``;
  * a confirm whose answer is lost leaves an ``aborted`` row with no
    order number, and the next confirm finds the order under the
    same tag and records its number;
  * a release that lands between the plan and the confirm refuses
    the confirm 409 naming that order, with no further row and no
    further order — for the order plan and for the month release,
    whose second plan takes ``(2)``;
  * an order that only a chosen top-up opens takes the next tag the
    second time.
"""

import os
from datetime import date
from decimal import Decimal

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

import app.aggregate.release as aggregate_release
import app.aggregate.release_groups as release_groups_module
import app.api.supply_plan as supply_plan_module
import app.supply.release as supply_release_module
from app.db.connection import get_cursor
from app.feed.acumatica_client import (
    AcumaticaClient,
    AcumaticaError,
    AcumaticaWritesDisabledError,
)
from app.main import app
from app.repositories.open_purchase_lines_postgres_repository import (
    OpenPurchaseLinePostgresRepository,
)
from app.repositories.plan_releases_postgres_repository import (
    PlanReleasePostgresRepository,
)
from app.repositories.supplier_order_minimums_postgres_repository import (
    SupplierOrderMinimumPostgresRepository,
)
from app.repositories.supplier_terms_postgres_repository import (
    SupplierTermsPostgresRepository,
)
from app.repositories.suppliers_postgres_repository import (
    SupplierPostgresRepository,
)
from tests.factories import insert_demand_events, insert_item_site

URL = "/api/supply-plan/release"
MONTH_URL = "/api/aggregate/release"

ACUMATICA_VARS = (
    "ACUMATICA_BASE_URL",
    "ACUMATICA_TENANT",
    "ACUMATICA_USERNAME",
    "ACUMATICA_PASSWORD",
    "ACUMATICA_ENDPOINT_VERSION",
    "ACUMATICA_CA_BUNDLE",
    "ACUMATICA_TIMEOUT_SECONDS",
    "ACUMATICA_ALLOW_INSECURE",
    "ACUMATICA_ALLOW_WRITES",
)

AS_OF = date(2026, 11, 2)
AS_OF_MONTH = "2026-11"
SUPPLIER = "SUP-2205"
ITEM_A = "I-2205-A"
ITEM_B = "I-2205-B"
ITEM_C = "I-2205-C"
SITE_A = "154"
SITE_B = "159"
TAG = "2205"


def _shift_month(delta: int) -> str:
    today = date.today()
    index = today.year * 12 + (today.month - 1) + delta
    year, month = divmod(index, 12)
    return f"{year:04d}-{month + 1:02d}"


def _counted(head: str, tail: str, count: int) -> str:
    return f"{head} {tail}" if count == 1 else f"{head} ({count}) {tail}"


HEAD = f"AIERP order plan {AS_OF.isoformat()}"
TAIL_A = f"site {SITE_A} vendor {SUPPLIER}"
TAIL_B = f"site {SITE_B} vendor {SUPPLIER}"


def test_issue2205_freeform(monkeypatch, client, admin_token) -> None:
    for var in ACUMATICA_VARS:
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setenv("ACUMATICA_BASE_URL", "https://acumatica.example.com/Instance")
    monkeypatch.setenv("ACUMATICA_TENANT", "AIERP")
    monkeypatch.setenv("ACUMATICA_USERNAME", "svc-aierp")
    monkeypatch.setenv("ACUMATICA_PASSWORD", "s3cret-password!")
    monkeypatch.setenv("ACUMATICA_ALLOW_WRITES", "1")

    admin = TestClient(app, headers={"Authorization": f"Bearer {admin_token}"})
    repo = PlanReleasePostgresRepository()

    # --- The Acumatica stand-in: orders kept by origin tag. ----------
    store: dict[str, dict] = {}
    counter = [0]
    lose_next = {"value": False}
    create_calls: list[list] = []

    def _writes_enabled() -> bool:
        return os.environ.get("ACUMATICA_ALLOW_WRITES", "").strip().lower() in (
            "1",
            "true",
            "yes",
            "on",
        )

    def _result(entry, outcome, order_nbr):
        return {
            "origin": entry["origin"],
            "outcome": outcome,
            "order_nbr": order_nbr,
            "status": "On Hold",
            "warehouse_code": "WHOLESALE",
            "vendor_code": "CONPERIPH",
            "line_count": len(entry["lines"]),
            "error": None,
        }

    def _store(entry):
        counter[0] += 1
        order_nbr = f"PO-2205-{counter[0]:03d}"
        store[entry["origin"]] = {
            "order_nbr": order_nbr,
            "lines": [dict(line) for line in entry["lines"]],
            "status": "On Hold",
        }
        return order_nbr

    def fake_preview(self, orders):
        if not orders:
            return []
        return [
            (
                _result(entry, "exists", store[entry["origin"]]["order_nbr"])
                if entry["origin"] in store
                else _result(entry, "would_create", None)
            )
            for entry in orders
        ]

    def fake_create(self, orders):
        if not _writes_enabled():
            raise AcumaticaWritesDisabledError(
                "Acumatica writes are disabled; set ACUMATICA_ALLOW_WRITES "
                "to a truthy value to enable purchase order creation"
            )
        if not orders:
            return []
        create_calls.append([dict(entry) for entry in orders])
        if lose_next["value"]:
            lose_next["value"] = False
            for entry in orders:
                if entry["origin"] not in store:
                    _store(entry)
            raise AcumaticaError("the connection to Acumatica was lost")
        return [
            (
                _result(entry, "exists", store[entry["origin"]]["order_nbr"])
                if entry["origin"] in store
                else _result(entry, "created", _store(entry))
            )
            for entry in orders
        ]

    monkeypatch.setattr(AcumaticaClient, "preview_draft_purchase_orders", fake_preview)
    monkeypatch.setattr(AcumaticaClient, "create_draft_purchase_orders", fake_create)
    monkeypatch.setattr(
        AcumaticaClient, "find_purchase_orders", lambda self, origins: {}
    )

    def read_orders(order_nbrs):
        return {
            record["order_nbr"]: {
                "status": record["status"],
                "lines": record["lines"],
            }
            for record in store.values()
            if record["order_nbr"] in order_nbrs
        }

    def readback(order_nbrs):
        return repo.mark_erp_readbacks(
            read_orders(order_nbrs), requested=list(order_nbrs)
        )

    # --- Seed demand, item-sites and supplier terms. ------------------
    with get_cursor() as cur:
        insert_demand_events(cur, ITEM_A, SITE_A, {AS_OF: 10.0}, tag=TAG)
        for item_code, site_code in (
            (ITEM_A, SITE_A),
            (ITEM_B, SITE_A),
            (ITEM_C, SITE_B),
        ):
            insert_item_site(
                cur,
                item_code,
                site_code,
                tag=TAG,
                unit_cost=10.0,
                source_system="acumatica",
            )
    SupplierTermsPostgresRepository().upsert_many(
        [
            {
                "business_key": f"acumatica:{item_code}:{SUPPLIER}",
                "source_system": "acumatica",
                "item_code": item_code,
                "site_code": site_code,
                "supplier_code": SUPPLIER,
                "min_order_qty": 0,
                "max_order_qty": None,
                "lot_size": 10,
                "lead_time_days": 10,
                "is_default": True,
            }
            for item_code, site_code in (
                (ITEM_A, SITE_A),
                (ITEM_B, SITE_A),
                (ITEM_C, SITE_B),
            )
        ]
    )
    SupplierPostgresRepository().upsert_many(
        [
            {
                "supplier_code": SUPPLIER,
                "vendor_code": "V-2205",
                "name": "Supplier 2205",
                "source_system": "acumatica",
            }
        ]
    )

    # --- The builder's source: three item-sites, positions mutable. --
    def _row(item_code, site_code):
        return {
            "item_code": item_code,
            "site_code": site_code,
            "as_of": AS_OF,
            "status": "ok",
            "reorder_point": 100.0,
            "reorder_point_units": 100,
            "safety_stock_units": 25,
            "inputs": {
                "d": 10.0,
                "sd_d": 1.0,
                "lt": 10.0,
                "sd_lt": 1.0,
                "z": 1.6449,
                "service_level": 0.95,
            },
            "on_hand_units": 1000,
            "on_order_units": 0,
            "unit_cost": 10.0,
            "suggested_order_quantity": 0,
            "order_quantity": {
                "basis": "eoq",
                "clamped": None,
                "order_quantity": 100.0,
                "order_quantity_units": 100,
                "cover_days": 10.0,
                "annual_demand": 3650.0,
                "order_cost": 50.0,
                "holding_rate": 0.25,
                "unit_cost": 10.0,
                "arithmetic": "EOQ",
                "recommended_max_units": 400,
                "current_order_qty": None,
                "current_max_qty": None,
            },
        }

    rows = [_row(ITEM_A, SITE_A), _row(ITEM_B, SITE_A), _row(ITEM_C, SITE_B)]

    def fake_recommendations(as_of=None):
        return rows

    monkeypatch.setattr(
        supply_plan_module, "recommendations_for_all", fake_recommendations
    )

    def set_position(item_code, site_code, position):
        for row in rows:
            if row["item_code"] == item_code and row["site_code"] == site_code:
                row["on_hand_units"] = position
                row["on_order_units"] = 0

    def preview_supply():
        response = client.post(URL, json={"supplier_codes": [SUPPLIER]})
        assert response.status_code == 200, response.text
        return response.json()

    def confirm_supply():
        return admin.post(URL, json={"supplier_codes": [SUPPLIER], "confirm": True})

    def supply_rows():
        return [row for row in repo.list_newest() if row["month"] == AS_OF_MONTH]

    # -- The first need: the tag without a count. ----------------------
    set_position(ITEM_A, SITE_A, 0)
    plan = preview_supply()
    assert plan["month"] == AS_OF_MONTH
    assert len(plan["groups"]) == 1
    assert plan["groups"][0]["origin"] == _counted(HEAD, TAIL_A, 1)
    assert plan["groups"][0]["outcome"] == "would_create"
    assert [line["item_code"] for line in plan["groups"][0]["lines"]] == [ITEM_A]
    response = confirm_supply()
    assert response.status_code == 200, response.text
    assert response.json()["groups"][0]["origin"] == _counted(HEAD, TAIL_A, 1)
    assert response.json()["groups"][0]["outcome"] == "created"
    first_nbr = response.json()["groups"][0]["order_nbr"]
    assert first_nbr
    # The plan is empty once that need is out.
    set_position(ITEM_A, SITE_A, 1000)
    assert preview_supply()["groups"] == []

    # -- A further need on the same day: (2). --------------------------
    set_position(ITEM_B, SITE_A, 0)
    plan = preview_supply()
    assert len(plan["groups"]) == 1
    assert plan["groups"][0]["origin"] == _counted(HEAD, TAIL_A, 2)
    assert plan["groups"][0]["outcome"] == "would_create"
    response = confirm_supply()
    assert response.status_code == 200, response.text
    assert response.json()["groups"][0]["origin"] == _counted(HEAD, TAIL_A, 2)
    assert response.json()["groups"][0]["outcome"] == "created"
    second_nbr = response.json()["groups"][0]["order_nbr"]
    assert second_nbr and second_nbr != first_nbr
    set_position(ITEM_B, SITE_A, 1000)

    # -- The first order canceled and read back: (3). ------------------
    store[_counted(HEAD, TAIL_A, 1)]["status"] = "Canceled"
    readback([first_nbr])
    stored = next(row for row in supply_rows() if row["order_nbr"] == first_nbr)
    assert stored["erp_status"] == "Canceled"
    set_position(ITEM_A, SITE_A, 0)
    plan = preview_supply()
    assert plan["groups"][0]["origin"] == _counted(HEAD, TAIL_A, 3)
    response = confirm_supply()
    assert response.status_code == 200, response.text
    assert response.json()["groups"][0]["origin"] == _counted(HEAD, TAIL_A, 3)
    assert response.json()["groups"][0]["outcome"] == "created"
    set_position(ITEM_A, SITE_A, 1000)

    # -- The second order deleted and read back: (2) again. ------------
    del store[_counted(HEAD, TAIL_A, 2)]
    readback([second_nbr])
    stored = next(row for row in supply_rows() if row["order_nbr"] == second_nbr)
    assert stored["erp_status"] == "Missing"
    set_position(ITEM_B, SITE_A, 0)
    plan = preview_supply()
    assert plan["groups"][0]["origin"] == _counted(HEAD, TAIL_A, 2)
    response = confirm_supply()
    assert response.status_code == 200, response.text
    assert response.json()["groups"][0]["origin"] == _counted(HEAD, TAIL_A, 2)
    assert response.json()["groups"][0]["outcome"] == "created"
    fourth_nbr = response.json()["groups"][0]["order_nbr"]
    assert fourth_nbr and fourth_nbr != second_nbr
    set_position(ITEM_B, SITE_A, 1000)
    # The next need takes (4): base, (2) and (3) are held.
    set_position(ITEM_A, SITE_A, 0)
    plan = preview_supply()
    assert plan["groups"][0]["origin"] == _counted(HEAD, TAIL_A, 4)
    assert plan["groups"][0]["outcome"] == "would_create"

    # -- The answer to a confirm is lost: aborted, then resolved. ------
    lose_next["value"] = True
    response = confirm_supply()
    assert response.status_code == 502, response.text
    lost_nbr = store[_counted(HEAD, TAIL_A, 4)]["order_nbr"]
    newest = supply_rows()[0]
    assert newest["origin"] == _counted(HEAD, TAIL_A, 4)
    assert newest["outcome"] == "aborted"
    assert newest["order_nbr"] is None
    response = confirm_supply()
    assert response.status_code == 200, response.text
    assert response.json()["groups"][0]["origin"] == _counted(HEAD, TAIL_A, 4)
    assert response.json()["groups"][0]["outcome"] == "exists"
    assert response.json()["groups"][0]["order_nbr"] == lost_nbr
    newest = supply_rows()[0]
    assert newest["outcome"] == "exists"
    assert newest["order_nbr"] == lost_nbr
    set_position(ITEM_A, SITE_A, 1000)

    # -- Another release lands between the plan and the confirm. -------
    set_position(ITEM_B, SITE_A, 0)
    plan = supply_release_module.order_plan_release(7, [SUPPLIER])
    assert len(plan["groups"]) == 1
    assert plan["groups"][0]["origin"] == _counted(HEAD, TAIL_A, 5)
    rows_before = len(repo.list_newest())
    store_before = len(store)
    group = plan["groups"][0]
    interloper_id = repo.insert_pending(
        month=plan["month"],
        site_code=group["site_code"],
        supplier_code=group["supplier_code"],
        origin=group["origin"],
        lines=group["lines"],
        value=group["value"],
        actor="another",
    )
    repo.update_outcome(interloper_id, outcome="created", order_nbr="003215")
    with pytest.raises(HTTPException) as refused:
        release_groups_module.confirm_release_groups(plan, "admin")
    assert refused.value.status_code == 409
    assert refused.value.detail == (
        "Nothing was released: another release came first and created "
        "003215. Preview the plan again."
    )
    assert len(repo.list_newest()) == rows_before + 1
    assert len(store) == store_before
    set_position(ITEM_B, SITE_A, 1000)

    # -- The month release: first, (2), then refused the same way. -----
    month = _shift_month(0)

    def fake_planned_orders(
        as_of=None,
        months=6,
        service_level=None,
        demand_multiplier=None,
        lead_time_multiplier=None,
    ):
        def planned(item, quantity, unit_cost):
            return {
                "item_code": item,
                "site_code": SITE_A,
                "placed_month": month,
                "arrival_month": month,
                "quantity": quantity,
                "unit_cost": Decimal(unit_cost),
                "value": quantity * Decimal(unit_cost),
                "d": 1.0,
                "month_end_on_hand": 0,
            }

        return [planned("M1", 10, "2.0"), planned("M2", 5, "10.0")]

    monkeypatch.setattr(aggregate_release, "planned_orders", fake_planned_orders)

    def fake_list_latest(self, pairs=None):
        rows = [
            {
                "item_code": "M1",
                "site_code": SITE_A,
                "supplier_code": "4851",
                "open_units": 0,
                "as_of": AS_OF,
                "source_system": "acumatica",
                "promised_on": None,
                "ordered_on": date(2026, 5, 1),
                "business_key": "M1-1",
                "synced_at": None,
            },
            {
                "item_code": "M2",
                "site_code": SITE_A,
                "supplier_code": "4870",
                "open_units": 0,
                "as_of": AS_OF,
                "source_system": "acumatica",
                "promised_on": None,
                "ordered_on": date(2026, 5, 1),
                "business_key": "M2-1",
                "synced_at": None,
            },
        ]
        if pairs is None:
            return rows
        wanted = set(pairs)
        return [row for row in rows if (row["item_code"], row["site_code"]) in wanted]

    monkeypatch.setattr(
        OpenPurchaseLinePostgresRepository, "list_latest", fake_list_latest
    )

    def month_origin(count, supplier):
        return _counted(
            f"AIERP plan {month}", f"site {SITE_A} vendor {supplier}", count
        )

    response = admin.post(MONTH_URL, json={"month": month})
    assert response.status_code == 200, response.text
    assert [g["origin"] for g in response.json()["groups"]] == [
        month_origin(1, "4851"),
        month_origin(1, "4870"),
    ]
    response = admin.post(MONTH_URL, json={"month": month, "confirm": True})
    assert response.status_code == 200, response.text
    assert [g["outcome"] for g in response.json()["groups"]] == [
        "created",
        "created",
    ]
    response = admin.post(MONTH_URL, json={"month": month})
    assert response.status_code == 200, response.text
    assert [g["origin"] for g in response.json()["groups"]] == [
        month_origin(2, "4851"),
        month_origin(2, "4870"),
    ]
    response = admin.post(MONTH_URL, json={"month": month, "confirm": True})
    assert response.status_code == 200, response.text
    assert [g["origin"] for g in response.json()["groups"]] == [
        month_origin(2, "4851"),
        month_origin(2, "4870"),
    ]
    plan = aggregate_release.plan_release(month)
    assert [g["origin"] for g in plan["groups"]] == [
        month_origin(3, "4851"),
        month_origin(3, "4870"),
    ]
    rows_before = len(repo.list_newest())
    store_before = len(store)
    first_group = plan["groups"][0]
    interloper_id = repo.insert_pending(
        month=plan["month"],
        site_code=first_group["site_code"],
        supplier_code=first_group["supplier_code"],
        origin=first_group["origin"],
        lines=first_group["lines"],
        value=first_group["value"],
        actor="another",
    )
    repo.update_outcome(interloper_id, outcome="created", order_nbr="003215")
    with pytest.raises(HTTPException) as refused:
        release_groups_module.confirm_release_groups(plan, "admin")
    assert refused.value.status_code == 409
    assert refused.value.detail == (
        "Nothing was released: another release came first and created "
        "003215. Preview the plan again."
    )
    assert len(repo.list_newest()) == rows_before + 1
    assert len(store) == store_before

    # -- An order only a chosen top-up opens: next tag second time. ----
    SupplierOrderMinimumPostgresRepository().upsert(
        "acumatica", SUPPLIER, 5000.0, "admin"
    )
    set_position(ITEM_A, SITE_A, 0)
    set_position(ITEM_C, SITE_B, 220)
    top_up_body = {
        "supplier_codes": [SUPPLIER],
        "top_ups": [
            {
                "supplier_code": SUPPLIER,
                "item_code": ITEM_C,
                "site_code": SITE_B,
            }
        ],
    }

    def top_up_group(body):
        return next(group for group in body["groups"] if group["site_code"] == SITE_B)

    response = client.post(URL, json=top_up_body)
    assert response.status_code == 200, response.text
    group = top_up_group(response.json())
    assert group["origin"] == _counted(HEAD, TAIL_B, 1)
    assert group["outcome"] == "would_create"
    assert [line["item_code"] for line in group["lines"]] == [ITEM_C]
    assert group["lines"][0]["source"] == "top_up"
    response = admin.post(URL, json={**top_up_body, "confirm": True})
    assert response.status_code == 200, response.text
    group = top_up_group(response.json())
    assert group["origin"] == _counted(HEAD, TAIL_B, 1)
    assert group["outcome"] == "created"
    response = client.post(URL, json=top_up_body)
    assert response.status_code == 200, response.text
    group = top_up_group(response.json())
    assert group["origin"] == _counted(HEAD, TAIL_B, 2)
    assert group["outcome"] == "would_create"
    response = admin.post(URL, json={**top_up_body, "confirm": True})
    assert response.status_code == 200, response.text
    group = top_up_group(response.json())
    assert group["origin"] == _counted(HEAD, TAIL_B, 2)
    assert group["outcome"] == "created"

    # -- Chosen top-ups keep the supplier_codes filter. --------------
    # A second supplier with its own due line and top-up candidate
    # is suggested too, but naming only SUPPLIER must not bring the
    # other supplier's top-up (or due line) into the plan.
    other_supplier = "SUP-2205-OTHER"
    item_d = "I-2205-D"
    item_e = "I-2205-E"
    rows.append(_row(item_d, SITE_A))
    rows.append(_row(item_e, SITE_B))
    with get_cursor() as cur:
        insert_item_site(
            cur,
            item_d,
            SITE_A,
            tag=TAG,
            unit_cost=10.0,
            source_system="acumatica",
        )
        insert_item_site(
            cur,
            item_e,
            SITE_B,
            tag=TAG,
            unit_cost=10.0,
            source_system="acumatica",
        )
    SupplierTermsPostgresRepository().upsert_many(
        [
            {
                "business_key": f"acumatica:{item_code}:{other_supplier}",
                "source_system": "acumatica",
                "item_code": item_code,
                "site_code": site_code,
                "supplier_code": other_supplier,
                "min_order_qty": 0,
                "max_order_qty": None,
                "lot_size": 10,
                "lead_time_days": 10,
                "is_default": True,
            }
            for item_code, site_code in ((item_d, SITE_A), (item_e, SITE_B))
        ]
    )
    SupplierPostgresRepository().upsert_many(
        [
            {
                "supplier_code": other_supplier,
                "vendor_code": "V-2205-OTHER",
                "name": "Supplier 2205 Other",
                "source_system": "acumatica",
            }
        ]
    )
    SupplierOrderMinimumPostgresRepository().upsert(
        "acumatica", other_supplier, 5000.0, "admin"
    )
    set_position(item_d, SITE_A, 0)
    set_position(item_e, SITE_B, 220)
    filtered = supply_release_module.order_plan_release(
        7,
        [SUPPLIER],
        [(SUPPLIER, ITEM_C, SITE_B), (other_supplier, item_e, SITE_B)],
    )
    assert [group["supplier_code"] for group in filtered["groups"]] == [
        SUPPLIER,
        SUPPLIER,
    ]
    assert [line["item_code"] for line in filtered["groups"][1]["lines"]] == [ITEM_C]
    assert filtered["unreleasable"] == []
