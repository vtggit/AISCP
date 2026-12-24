"""Issue #2206 proof: one origin key stands for one transfer.

Three items with stock at one site and a need at the other, with a
stand-in for Acumatica that keeps its transfers by their origin tag
— never creating a tag it already has, whatever the lines, and
answering reads of their statuses.  Proved through the release
routes and the public release functions:

  * the first suggestion goes out under the tag without a count,
    and is then no longer suggested; the next one between the same
    two sites previews ``would_create`` under ``(2)`` and confirms;
  * the first transfer canceled and read back moves out again under
    ``(3)``; the second one deleted and read back moves out under
    ``(2)`` again, and the next one takes ``(4)``;
  * a confirm whose answer is lost leaves an ``aborted`` row with
    no reference number, and the next confirm finds the transfer
    under the same tag and records its number;
  * a release that lands while ``read_transfer_suggestions`` runs,
    after the suggestions are built and before they are answered,
    refuses the confirm with 409 naming that transfer, with no
    further row and no further transfer;
  * a read without its taken tags gets them read afresh, so the plan
    takes the next free tag;
  * a standing grant's run that meets that refusal records its run
    as ``skipped``, naming the transfer that came first, and sends
    nothing.
"""

import os
from datetime import UTC, date, datetime

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

import app.api.supply_plan as supply_plan
from app.db.connection import get_cursor
from app.feed.acumatica_client import (
    AcumaticaClient,
    AcumaticaError,
    AcumaticaWritesDisabledError,
)
from app.main import app
from app.repositories.item_sites_postgres_repository import (
    ItemSitePostgresRepository,
)
from app.repositories.transfer_releases_postgres_repository import (
    TransferReleasePostgresRepository,
)
from app.supply import standing_release
from app.supply.transfer_release import (
    read_transfer_suggestions,
    refresh_transfer_release_statuses,
    transfer_release_plan,
)
from tests.factories import (
    insert_demand_events,
    insert_item_site,
    insert_lead_times,
    insert_on_hand,
    insert_open_purchase_line,
)

URL = "/api/supply-plan/transfers/release"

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

AS_OF = date(2026, 12, 18)
ITEM_A = "I-2206-A"
ITEM_B = "I-2206-B"
ITEM_C = "I-2206-C"
ITEM_FRESH = "I-2206-F"
SITE_FROM = "154"
SITE_TO = "159"
TAG = "2206"
HEAD = f"AIERP transfer {AS_OF.isoformat()}"
TAIL = f"site {SITE_FROM} to {SITE_TO}"


def _counted(count: int) -> str:
    return f"{HEAD} {TAIL}" if count == 1 else f"{HEAD} ({count}) {TAIL}"


def _entry(item_code: str) -> dict:
    return {"item_code": item_code, "from_site": SITE_FROM, "to_site": SITE_TO}


def _rec(item_code, site_code, *, rop, on_hand, unit_cost):
    return {
        "item_code": item_code,
        "site_code": site_code,
        "as_of": AS_OF,
        "status": "ok",
        "reorder_point": float(rop),
        "reorder_point_units": rop,
        "safety_stock_units": 50,
        "inputs": {
            "d": 10.0,
            "sd_d": 1.0,
            "lt": 7.0,
            "sd_lt": 1.0,
            "z": 1.6449,
            "service_level": 0.95,
        },
        "on_hand_units": on_hand,
        "on_order_units": 0,
        "unit_cost": unit_cost,
        "suggested_order_quantity": 0,
        "order_quantity": {
            "basis": "eoq",
            "clamped": None,
            "order_quantity": 100.0,
            "order_quantity_units": 100,
            "cover_days": 7.0,
            "annual_demand": 3650.0,
            "order_cost": 50.0,
            "holding_rate": 0.25,
            "unit_cost": unit_cost,
            "arithmetic": "EOQ 100",
            "recommended_max_units": None,
            "current_order_qty": None,
            "current_max_qty": None,
        },
    }


def test_issue2206_freeform(monkeypatch, client, admin_token) -> None:
    for var in ACUMATICA_VARS:
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setenv("ACUMATICA_BASE_URL", "https://acumatica.example.com/Instance")
    monkeypatch.setenv("ACUMATICA_TENANT", "AIERP")
    monkeypatch.setenv("ACUMATICA_USERNAME", "svc-aierp")
    monkeypatch.setenv("ACUMATICA_PASSWORD", "s3cret-password!")
    monkeypatch.setenv("ACUMATICA_ALLOW_WRITES", "1")

    admin = TestClient(app, headers={"Authorization": f"Bearer {admin_token}"})
    repo = TransferReleasePostgresRepository()

    # --- The Acumatica stand-in: transfers kept by origin tag. -------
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

    def _result(entry, outcome, reference_nbr):
        return {
            "origin": entry["origin"],
            "outcome": outcome,
            "reference_nbr": reference_nbr,
            "status": "On Hold",
            "from_warehouse_code": "WHOLESALE",
            "to_warehouse_code": "DISTRIBUTION",
            "line_count": len(entry["lines"]),
            "error": None,
        }

    def _store(entry):
        counter[0] += 1
        reference_nbr = f"0032{counter[0]:02d}"
        store[entry["origin"]] = {
            "reference_nbr": reference_nbr,
            "lines": [dict(line) for line in entry["lines"]],
            "status": "On Hold",
        }
        return reference_nbr

    def fake_preview(self, transfers):
        if not transfers:
            return []
        return [
            (
                _result(entry, "exists", store[entry["origin"]]["reference_nbr"])
                if entry["origin"] in store
                else _result(entry, "would_create", None)
            )
            for entry in transfers
        ]

    def fake_create(self, transfers):
        if not _writes_enabled():
            raise AcumaticaWritesDisabledError(
                "Acumatica writes are disabled; set ACUMATICA_ALLOW_WRITES "
                "to a truthy value to enable transfer order creation"
            )
        if not transfers:
            return []
        create_calls.append([dict(entry) for entry in transfers])
        if lose_next["value"]:
            lose_next["value"] = False
            for entry in transfers:
                if entry["origin"] not in store:
                    _store(entry)
            raise AcumaticaError("the connection to Acumatica was lost")
        return [
            (
                _result(entry, "exists", store[entry["origin"]]["reference_nbr"])
                if entry["origin"] in store
                else _result(entry, "created", _store(entry))
            )
            for entry in transfers
        ]

    def fake_read_statuses(self, reference_nbrs):
        return {
            record["reference_nbr"]: record["status"]
            for record in store.values()
            if record["reference_nbr"] in reference_nbrs
        }

    monkeypatch.setattr(AcumaticaClient, "preview_transfer_orders", fake_preview)
    monkeypatch.setattr(AcumaticaClient, "create_transfer_orders", fake_create)
    monkeypatch.setattr(
        AcumaticaClient, "read_transfer_order_statuses", fake_read_statuses
    )

    # --- Seed the item-sites the builder reads, and a demand date. ---
    with get_cursor() as cur:
        insert_demand_events(cur, ITEM_A, SITE_FROM, {AS_OF: 10.0}, tag=TAG)
        for item_code in (ITEM_A, ITEM_B, ITEM_C):
            for site_code in (SITE_FROM, SITE_TO):
                insert_item_site(
                    cur,
                    item_code,
                    site_code,
                    tag=TAG,
                    unit_cost=10.0,
                    source_system="acumatica",
                )
    ItemSitePostgresRepository().upsert_many(
        [
            {
                "item_code": item_code,
                "site_code": site_code,
                "source_system": "acumatica",
            }
            for item_code in (ITEM_A, ITEM_B, ITEM_C)
            for site_code in (SITE_FROM, SITE_TO)
        ]
    )

    # --- The builder's source: three needs at 159 against surpluses
    # at 154, each moving 120, at different unit costs. --------------
    costs = {ITEM_A: 10.0, ITEM_B: 6.0, ITEM_C: 3.0}
    rows = []
    for item_code in (ITEM_A, ITEM_B, ITEM_C):
        rows.append(
            _rec(item_code, SITE_TO, rop=400, on_hand=280, unit_cost=costs[item_code])
        )
        rows.append(
            _rec(item_code, SITE_FROM, rop=300, on_hand=700, unit_cost=costs[item_code])
        )

    def fake_recommendations(as_of=None):
        return rows

    monkeypatch.setattr(supply_plan, "recommendations_for_all", fake_recommendations)
    monkeypatch.setattr(supply_plan, "default_as_of", lambda cur: AS_OF)

    def set_need(item_code, needed):
        for row in rows:
            if row["item_code"] == item_code and row["site_code"] == SITE_TO:
                row["on_hand_units"] = 280 if needed else 1000

    def preview(item_code):
        response = client.post(URL, json={"transfers": [_entry(item_code)]})
        assert response.status_code == 200, response.text
        return response.json()

    def confirm(item_code):
        return admin.post(URL, json={"transfers": [_entry(item_code)], "confirm": True})

    def release_rows():
        return list(reversed(repo.list_newest(200)))

    # -- The first suggestion: the tag without a count. ---------------
    suggestions = read_transfer_suggestions(AS_OF)
    assert {s["item_code"] for s in suggestions["suggestions"]} == {
        ITEM_A,
        ITEM_B,
        ITEM_C,
    }
    assert suggestions["taken"] == {}
    assert repo.orders_by_origin(AS_OF) == {}
    response = confirm(ITEM_A)
    assert response.status_code == 200, response.text
    assert response.json()["groups"][0]["origin"] == _counted(1)
    assert response.json()["groups"][0]["outcome"] == "created"
    first_ref = response.json()["groups"][0]["reference_nbr"]
    assert first_ref
    assert repo.orders_by_origin(AS_OF) == {_counted(1): first_ref}
    # Its move is out: item A is no longer suggested.
    set_need(ITEM_A, False)
    suggestions = read_transfer_suggestions(AS_OF)
    assert ITEM_A not in {s["item_code"] for s in suggestions["suggestions"]}
    assert suggestions["taken"] == {_counted(1): first_ref}

    # -- The next one between the same two sites: (2). ----------------
    plan = preview(ITEM_B)
    assert plan["groups"][0]["origin"] == _counted(2)
    assert plan["groups"][0]["outcome"] == "would_create"
    response = confirm(ITEM_B)
    assert response.status_code == 200, response.text
    assert response.json()["groups"][0]["origin"] == _counted(2)
    assert response.json()["groups"][0]["outcome"] == "created"
    second_ref = response.json()["groups"][0]["reference_nbr"]
    set_need(ITEM_B, False)

    # -- The first transfer canceled and read back: (3). --------------
    store[_counted(1)]["status"] = "Canceled"
    refresh_transfer_release_statuses()
    assert (
        next(r for r in release_rows() if r["reference_nbr"] == first_ref)["erp_status"]
        == "Canceled"
    )
    assert repo.orders_by_origin(AS_OF) == {
        _counted(1): first_ref,
        _counted(2): second_ref,
    }
    set_need(ITEM_A, True)
    plan = preview(ITEM_A)
    assert plan["groups"][0]["origin"] == _counted(3)
    assert plan["groups"][0]["outcome"] == "would_create"
    response = confirm(ITEM_A)
    assert response.status_code == 200, response.text
    assert response.json()["groups"][0]["origin"] == _counted(3)
    assert response.json()["groups"][0]["outcome"] == "created"
    set_need(ITEM_A, False)

    # -- The second one deleted and read back: (2) again. -------------
    del store[_counted(2)]
    refresh_transfer_release_statuses()
    assert (
        next(r for r in release_rows() if r["reference_nbr"] == second_ref)[
            "erp_status"
        ]
        == "Missing"
    )
    assert _counted(2) not in repo.orders_by_origin(AS_OF)
    set_need(ITEM_B, True)
    plan = preview(ITEM_B)
    assert plan["groups"][0]["origin"] == _counted(2)
    assert plan["groups"][0]["outcome"] == "would_create"
    response = confirm(ITEM_B)
    assert response.status_code == 200, response.text
    assert response.json()["groups"][0]["origin"] == _counted(2)
    assert response.json()["groups"][0]["outcome"] == "created"
    fourth_ref = response.json()["groups"][0]["reference_nbr"]
    assert fourth_ref and fourth_ref != second_ref
    set_need(ITEM_B, False)
    # The next one takes (4): base, (2) and (3) are held.
    plan = preview(ITEM_C)
    assert plan["groups"][0]["origin"] == _counted(4)
    assert plan["groups"][0]["outcome"] == "would_create"

    # -- The answer to a confirm is lost: aborted, then resolved. -----
    lose_next["value"] = True
    response = confirm(ITEM_C)
    assert response.status_code == 502, response.text
    lost_ref = store[_counted(4)]["reference_nbr"]
    newest = release_rows()[-1]
    assert newest["origin"] == _counted(4)
    assert newest["outcome"] == "aborted"
    assert newest["reference_nbr"] is None
    response = confirm(ITEM_C)
    assert response.status_code == 200, response.text
    assert response.json()["groups"][0]["origin"] == _counted(4)
    assert response.json()["groups"][0]["outcome"] == "exists"
    assert response.json()["groups"][0]["reference_nbr"] == lost_ref
    newest = release_rows()[-1]
    assert newest["origin"] == _counted(4)
    assert newest["outcome"] == "exists"
    assert newest["reference_nbr"] == lost_ref
    set_need(ITEM_C, False)

    # -- Another release lands while the read runs: the confirm with
    # that read is refused, naming that transfer. --------------------
    set_need(ITEM_A, True)
    interloper_done = {"value": False}
    original_build = supply_plan.build_transfer_suggestions

    def build_with_interloper(as_of=None):
        result = original_build(as_of)
        if not interloper_done["value"]:
            interloper_done["value"] = True
            release_id = repo.insert_pending(
                origin=_counted(5),
                from_site_code=SITE_FROM,
                to_site_code=SITE_TO,
                lines=[{"item_code": ITEM_A, "quantity": 120}],
                actor="another",
            )
            repo.update_outcome(release_id, outcome="created", reference_nbr="003219")
        return result

    monkeypatch.setattr(
        supply_plan, "build_transfer_suggestions", build_with_interloper
    )
    suggestions = read_transfer_suggestions(AS_OF)
    # The taken tags were read before the suggestions, so the
    # interloper is not among them and the plan still takes (5).
    assert _counted(5) not in suggestions["taken"]
    plan = transfer_release_plan([_entry(ITEM_A)], suggestions=suggestions)
    assert plan["groups"][0]["origin"] == _counted(5)
    rows_before = len(release_rows())
    calls_before = len(create_calls)
    store_before = len(store)
    with pytest.raises(HTTPException) as refused:
        supply_plan.confirm_transfer_release(
            [_entry(ITEM_A)], "admin", suggestions=suggestions
        )
    assert refused.value.status_code == 409
    assert refused.value.detail == (
        "Nothing was released: another release came first and created "
        "003219. Preview the plan again."
    )
    assert len(release_rows()) == rows_before
    assert len(create_calls) == calls_before
    assert len(store) == store_before
    assert repo.orders_by_origin(AS_OF)[_counted(5)] == "003219"

    # -- A read without its taken tags: the plan reads them afresh, so
    # it takes the next free tag, (6). ----------------------------
    bare = {key: value for key, value in suggestions.items() if key != "taken"}
    plan = transfer_release_plan([_entry(ITEM_A)], suggestions=bare)
    assert plan["groups"][0]["origin"] == _counted(6)

    # -- A standing grant's run meets that refusal: nothing was sent,
    # so the run is skipped, naming the transfer that came first. ----
    # Every feed table holds fresh Acumatica data, so the run's data-age
    # check lets it through to its confirm.
    with get_cursor() as cur:
        insert_demand_events(
            cur,
            ITEM_FRESH,
            SITE_FROM,
            {AS_OF: 1.0},
            tag=TAG,
            source_system="acumatica",
        )
        insert_on_hand(
            cur,
            ITEM_FRESH,
            SITE_FROM,
            1.0,
            datetime(2026, 12, 18, tzinfo=UTC),
            tag=TAG,
            source_system="acumatica",
        )
        insert_open_purchase_line(
            cur,
            ITEM_FRESH,
            SITE_FROM,
            "2206-fresh",
            tag=TAG,
            open_units=0.0,
            as_of=datetime(2026, 12, 18, tzinfo=UTC),
            source_system="acumatica",
        )
        insert_lead_times(
            cur,
            ITEM_FRESH,
            [(date(2026, 11, 28), date(2026, 12, 8))],
            tag=TAG,
            supplier_code="S-2206",
            site_code=SITE_FROM,
            source_system="acumatica",
        )
    granted = admin.post(
        "/api/standing-grants",
        json={
            "process": "transfer_release",
            "max_document_value": 2000,
            "max_daily_value": 100000,
            "max_data_age_hours": 24,
        },
    )
    assert granted.status_code == 201, granted.text
    grant_interloper_done = {"value": False}

    def build_with_grant_interloper(as_of=None):
        result = original_build(as_of)
        if not grant_interloper_done["value"]:
            grant_interloper_done["value"] = True
            release_id = repo.insert_pending(
                origin=_counted(6),
                from_site_code=SITE_FROM,
                to_site_code=SITE_TO,
                lines=[{"item_code": ITEM_A, "quantity": 120}],
                actor="another",
            )
            repo.update_outcome(release_id, outcome="created", reference_nbr="003220")
        return result

    monkeypatch.setattr(
        supply_plan, "build_transfer_suggestions", build_with_grant_interloper
    )
    rows_before = len(release_rows())
    calls_before = len(create_calls)
    store_before = len(store)
    run = standing_release.run_transfer_grant()
    assert grant_interloper_done["value"] is True
    assert run["outcome"] == "skipped", run
    assert run["reason"] == (
        "Nothing was released: another release came first and created "
        "003220. Preview the plan again."
    )
    # Only the release that came first wrote a row; the run sent nothing.
    assert len(release_rows()) == rows_before + 1
    assert release_rows()[-1]["origin"] == _counted(6)
    assert release_rows()[-1]["actor"] == "another"
    assert len(create_calls) == calls_before
    assert len(store) == store_before
