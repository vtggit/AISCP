"""Issue #1680 proof: one DDMRP plan build per date in one exceptions call.

Before the fix, one ``GET /api/exceptions`` built the DDMRP plan
twice, for the same date: the DDMRP source built it through the
shared zone-rows and plan pair, and the order-minimums source's
7-day supply plan re-read the buffer through the very same pair, so
``plan_ddmrp`` ran once per source.

This test proves the acceptance criteria against the served app
(``app.main.app``) over real requests:

* AC-1 / AC-2 — the DDMRP source and the supply plan's buffer read
  both plan through
  ``app.ddmrp.zone_rows.ddmrp_plan_as_of``: the source with the
  demand statistics' default as-of date, the buffer read with the
  plan's as-of.  Inside the exceptions call's ``read_once()`` block
  the first call for a date builds the plan and the other source's
  read of the same date gets the cached copy, so ``plan_ddmrp`` runs
  once per call.
* AC-3 — the stored supplier order minimum ("acumatica", "V-P3",
  amount 100) makes the exceptions call build the order plan, and
  ``plan_ddmrp`` wrapped with one counting function in
  ``app.api.ddmrp``, ``app.api.exceptions``,
  ``app.api.supply_plan`` and ``app.ddmrp.zone_rows`` — through
  ``monkeypatch.setattr(..., raising=False)``, so a module that no
  longer imports the name gets the wrapper without failing — runs
  exactly once for one ``GET /api/exceptions``: the call answers 200
  and its ``sources_failed`` does not name "order_minimums".  A
  second call runs it once more: the cache lasts one call.  With
  ``read_once`` replaced by ``contextlib.nullcontext`` in
  ``app.api.exceptions`` and ``app.api.supply_plan``, a third call
  answers exactly the first call's body.
"""

import contextlib

import app.api.ddmrp as ddmrp_module
import app.api.exceptions as exceptions_module
import app.api.supply_plan as supply_plan_module
import app.ddmrp.zone_rows as zone_rows_module
from app.repositories.supplier_order_minimums_postgres_repository import (
    SupplierOrderMinimumPostgresRepository,
)


def test_issue1680_freeform(client, monkeypatch):
    SupplierOrderMinimumPostgresRepository().upsert("acumatica", "V-P3", 100, "proof")

    calls = []
    real_plan_ddmrp = ddmrp_module.plan_ddmrp

    def counting_plan_ddmrp(as_of, zone_rows):
        calls.append(as_of)
        return real_plan_ddmrp(as_of, zone_rows)

    for module in (
        ddmrp_module,
        exceptions_module,
        supply_plan_module,
        zone_rows_module,
    ):
        monkeypatch.setattr(module, "plan_ddmrp", counting_plan_ddmrp, raising=False)

    first = client.get("/api/exceptions")
    assert first.status_code == 200
    first_body = first.json()
    assert "order_minimums" not in first_body["sources_failed"]
    assert len(calls) == 1

    second = client.get("/api/exceptions")
    assert second.status_code == 200
    assert len(calls) == 2

    monkeypatch.setattr(exceptions_module, "read_once", contextlib.nullcontext)
    monkeypatch.setattr(supply_plan_module, "read_once", contextlib.nullcontext)
    third = client.get("/api/exceptions")
    assert third.status_code == 200
    assert third.json() == first_body
