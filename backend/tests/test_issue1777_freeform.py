"""Issue #1777 proof: the supplier and standing-grant rows moved out
of the router.

``app.inbox.supplier`` holds the supplier rows: the high-risk
suppliers of the rating, the sole-source items short of stock and
the order-plan groups below their supplier's minimum, with the
``ORDER_MINIMUM_DUE_DAYS_KEY`` setting key the threshold reads;
``app.inbox.grants`` holds the standing-grant rows: the latest
run's row and the idle row, with the
``STANDING_GRANT_IDLE_HOURS`` window.  ``app.api.exceptions``
gathers the rows and answers them, binding every moved builder
under the name it used to have, so the router and its consumers see
the same objects.  No database.
"""

from datetime import UTC, date, datetime
from decimal import Decimal

import app.api.exceptions as exceptions
import app.recommend.second_source as second_sources_recommend
import app.recommend.supplier_risk as supplier_risk_recommend
from app.api import supply_plan as supply_plan_module
from app.inbox import grants, supplier
from app.repositories.erp_standing_grants_postgres_repository import (
    ErpStandingGrantPostgresRepository,
)
from app.repositories.standing_grant_runs_postgres_repository import (
    StandingGrantRunPostgresRepository,
)
from app.repositories.supplier_order_minimums_postgres_repository import (
    SupplierOrderMinimumPostgresRepository,
)


def test_issue1777_freeform() -> None:
    # Where the code lives.
    for name in (
        "supplier_risk_high_rows",
        "sole_source_short_rows",
        "order_below_minimum_rows",
    ):
        assert getattr(supplier, name).__module__ == "app.inbox.supplier", name
    assert grants.standing_grant_rows_for.__module__ == "app.inbox.grants"
    assert supplier.ORDER_MINIMUM_DUE_DAYS_KEY == "exceptions.order_minimum_due_days"
    assert grants.STANDING_GRANT_IDLE_HOURS == 26

    # The router uses it.
    assert exceptions._supplier_risk_high_rows is supplier.supplier_risk_high_rows
    assert exceptions._sole_source_short_rows is supplier.sole_source_short_rows
    assert exceptions._order_below_minimum_rows is supplier.order_below_minimum_rows
    assert exceptions._standing_grant_rows_for is grants.standing_grant_rows_for
    assert exceptions.supplier_risk is supplier_risk_recommend.supplier_risk
    assert exceptions.second_sources is second_sources_recommend.second_sources
    assert exceptions.build_supply_plan is supply_plan_module.build_supply_plan
    assert exceptions._utcnow.__module__ == "app.api.exceptions"
    assert isinstance(
        exceptions._supplier_order_minimum_repo,
        SupplierOrderMinimumPostgresRepository,
    )
    assert isinstance(
        exceptions._standing_grants_repo, ErpStandingGrantPostgresRepository
    )
    assert isinstance(
        exceptions._standing_grant_runs_repo, StandingGrantRunPostgresRepository
    )

    # High-risk suppliers.
    as_of = date(2026, 11, 30)
    rating = {
        "as_of": as_of,
        "suppliers": [
            {
                "risk": "high",
                "supplier_code": "S-1",
                "supplier_name": "Acme Fasteners",
                "sole_source_items": 1,
                "late": True,
                "variable": True,
            },
            {
                "risk": "high",
                "supplier_code": "S-2",
                "sole_source_items": 3,
            },
        ],
    }
    rows = supplier.supplier_risk_high_rows(rating)
    assert len(rows) == 2
    first = rows[0]
    assert first.kind == "supplier_risk_high"
    assert first.severity == "medium"
    assert first.key == "supplier_risk_high:S-1"
    assert first.item_code is None
    assert first.site_code is None
    assert first.detail == (
        "Acme Fasteners is the only supplier of 1 item and delivers "
        "late and has variable lead times."
    )
    assert first.view == "#/suppliers"
    assert first.detected_on == as_of
    second = rows[1]
    assert second.key == "supplier_risk_high:S-2"
    assert second.detail == "S-2 is the only supplier of 3 items."

    low_risk = {
        "risk": "low",
        "supplier_code": "S-3",
        "supplier_name": "Calm Co",
        "sole_source_items": 2,
    }
    bool_count = {"risk": "high", "supplier_code": "S-4", "sole_source_items": True}
    assert (
        supplier.supplier_risk_high_rows({"as_of": as_of, "suppliers": [low_risk]})
        == []
    )
    assert (
        supplier.supplier_risk_high_rows({"as_of": as_of, "suppliers": [bool_count]})
        == []
    )
    assert (
        supplier.supplier_risk_high_rows({"as_of": as_of, "suppliers": ["not a row"]})
        == []
    )
    assert supplier.supplier_risk_high_rows({"suppliers": rating["suppliers"]}) == []
    assert (
        supplier.supplier_risk_high_rows(
            {"as_of": "not a date", "suppliers": rating["suppliers"]}
        )
        == []
    )
    assert supplier.supplier_risk_high_rows("not an answer") == []

    # Sole-source items short of stock.
    items = {
        "as_of": as_of,
        "items": [
            {
                "supplier_risk": "high",
                "item_code": "I-1",
                "supplier_code": "S-1",
                "supplier_name": "Acme Fasteners",
                "bridge_units": 240,
                "bridge_days": 12,
                "bridge_short_units": 90.5,
                "candidates": [],
            },
            {
                "supplier_risk": "high",
                "item_code": "I-2",
                "supplier_code": "S-7",
                "bridge_units": 100,
                "bridge_days": 5,
                "bridge_short_units": 40,
                "candidates": [{"basis": "similar"}, {"basis": "similar"}],
            },
        ],
    }
    rows = supplier.sole_source_short_rows(items)
    assert len(rows) == 2
    first = rows[0]
    assert first.kind == "sole_source_short"
    assert first.severity == "high"
    assert first.key == "sole_source_short:I-1"
    assert first.item_code == "I-1"
    assert first.site_code is None
    assert first.detail == (
        "I-1 comes only from Acme Fasteners, rated high risk, and no "
        "other supplier has terms for it. Holding 240 units would "
        "cover 12 days; on hand is short by 90.5. No supplier of "
        "similar items found."
    )
    assert first.view == "#/suppliers"
    assert first.detected_on == as_of
    second = rows[1]
    assert second.severity == "medium"
    assert second.key == "sole_source_short:I-2"
    assert second.detail == (
        "I-2 comes only from S-7, rated high risk, and no other "
        "supplier has terms for it. Holding 100 units would cover 5 "
        "days; on hand is short by 40. Suppliers of similar items to "
        "approach: 2."
    )
    base_item = items["items"][0]
    for bad in (
        dict(base_item, candidates=[{"basis": "terms"}]),
        dict(base_item, bridge_short_units=0),
        dict(base_item, supplier_risk="low"),
        dict(base_item, bridge_units=float("inf")),
    ):
        assert supplier.sole_source_short_rows({"as_of": as_of, "items": [bad]}) == []
    assert (
        supplier.sole_source_short_rows(
            {"as_of": "not a date", "items": items["items"]}
        )
        == []
    )

    # Orders below a supplier's minimum.
    d = Decimal
    plan = {
        "as_of": date(2026, 12, 1),
        "suppliers": [
            {
                "supplier_code": "ACME",
                "source_system": "acumatica",
                "name": "Acme Parts",
                "total_value": d("1200.50"),
                "minimum": d("3000.00"),
                "shortfall": d("1799.50"),
                "lines": [
                    {
                        "item_code": "ACME-ITEM",
                        "site_code": "MAIN",
                        "order_by": "2026-12-05",
                        "due_in_days": 2,
                    },
                ],
            },
            {
                "supplier_code": "BOLT",
                "source_system": "odoo",
                "total_value": 500.25,
                "minimum": 2000.0,
                "shortfall": 1499.75,
                "lines": [
                    {
                        "item_code": "BOLT-1",
                        "site_code": "W-1",
                        "order_by": "2026-12-01",
                        "due_in_days": 0,
                    },
                ],
            },
            {
                "supplier_code": "COPPER",
                "source_system": "acumatica",
                "name": "Copper & Sons",
                "total_value": d("800.00"),
                "minimum": d("2500.00"),
                "shortfall": d("1700.00"),
                "lines": [
                    {
                        "item_code": "COP-1",
                        "site_code": "W-2",
                        "order_by": "2026-12-06",
                        "due_in_days": 5,
                    },
                ],
            },
        ],
    }
    key = supplier.ORDER_MINIMUM_DUE_DAYS_KEY
    default_rows = supplier.order_below_minimum_rows(None, plan)
    assert [row.key for row in default_rows] == [
        "order_below_minimum:acumatica:ACME",
        "order_below_minimum:odoo:BOLT",
    ]
    acme = default_rows[0]
    assert acme.kind == "order_below_minimum"
    assert acme.severity == "medium"
    assert acme.item_code is None
    assert acme.site_code is None
    assert acme.detail == (
        "The order to Acme Parts comes to $1,200.50, $1,799.50 below "
        "its minimum of $3,000.00; ACME-ITEM at MAIN must be ordered "
        "by 2026-12-05."
    )
    assert acme.view == "#/orders"
    assert acme.detected_on == date(2026, 12, 1)
    bolt = default_rows[1]
    assert bolt.severity == "high"
    assert bolt.detail == (
        "The order to BOLT comes to $500.25, $1,499.75 below its "
        "minimum of $2,000.00; BOLT-1 at W-1 must be ordered by "
        "2026-12-01."
    )
    assert supplier.order_below_minimum_rows({key: 99}, plan) == default_rows
    assert supplier.order_below_minimum_rows({key: "two"}, plan) == default_rows

    stored_5 = supplier.order_below_minimum_rows({key: 5}, plan)
    assert [row.key for row in stored_5] == [
        "order_below_minimum:acumatica:ACME",
        "order_below_minimum:odoo:BOLT",
        "order_below_minimum:acumatica:COPPER",
    ]
    stored_0 = supplier.order_below_minimum_rows({key: 0}, plan)
    assert [row.key for row in stored_0] == ["order_below_minimum:odoo:BOLT"]

    no_shortfall = dict(plan["suppliers"][0], shortfall=d("0.00"))
    no_source = dict(plan["suppliers"][0], source_system=None)
    assert (
        supplier.order_below_minimum_rows(
            None, {"as_of": date(2026, 12, 1), "suppliers": [no_shortfall]}
        )
        == []
    )
    assert (
        supplier.order_below_minimum_rows(
            None, {"as_of": date(2026, 12, 1), "suppliers": [no_source]}
        )
        == []
    )
    assert (
        supplier.order_below_minimum_rows(
            None, {"as_of": date(2026, 12, 1), "suppliers": ["not a group"]}
        )
        == []
    )
    assert (
        supplier.order_below_minimum_rows(None, {"suppliers": plan["suppliers"]}) == []
    )
    assert supplier.order_below_minimum_rows(None, "not a plan") == []

    # The standing-grant rows, at a fixed time.
    now = datetime(2026, 12, 5, 8, 0, tzinfo=UTC)
    grant = {"id": 1, "created_at": "2026-12-01T00:00:00+00:00"}

    failed_run = {
        "id": 7,
        "grant_id": 1,
        "started_at": "2026-12-05T06:00:00+00:00",
        "outcome": "failed",
        "reason": "the ERP writes are off",
    }
    rows = grants.standing_grant_rows_for("order_plan_release", grant, failed_run, now)
    assert len(rows) == 1
    row = rows[0]
    assert row.kind == "standing_grant_run"
    assert row.severity == "high"
    assert row.key == "standing_grant_run:7"
    assert row.item_code is None
    assert row.site_code is None
    assert row.title == "Standing grant run needs attention"
    assert row.detail == (
        "The standing grant for the order plan failed at 2026-12-05 "
        "06:00 UTC: the ERP writes are off."
    )
    assert row.view == "#/releases"
    assert row.detected_on == date(2026, 12, 5)

    skipped_run = {
        "id": 8,
        "grant_id": 1,
        "started_at": "2026-12-05T05:30:00+00:00",
        "outcome": "skipped",
        "reason": "nothing to send",
    }
    rows = grants.standing_grant_rows_for("transfer_release", grant, skipped_run, now)
    assert len(rows) == 1
    assert rows[0].severity == "medium"
    assert rows[0].key == "standing_grant_run:8"
    assert rows[0].detail == (
        "The standing grant for transfers sent nothing at 2026-12-05 "
        "05:30 UTC: nothing to send."
    )

    held_run = {
        "id": 9,
        "grant_id": 1,
        "started_at": "2026-12-05T04:00:00+00:00",
        "outcome": "released",
        "documents": 3,
        "left_out": [
            {"line": 1, "reason": "release_error"},
            {"line": 2, "reason": "above_max_units"},
            {"line": 3, "reason": "above_max_value"},
        ],
    }
    rows = grants.standing_grant_rows_for("order_plan_release", grant, held_run, now)
    assert len(rows) == 1
    assert rows[0].severity == "high"
    assert rows[0].detail == (
        "The standing grant for the order plan sent 3 document(s) at "
        "2026-12-05 04:00 UTC and held 2 back over its limits; "
        "1 failed to release."
    )

    clean_run = {
        "id": 10,
        "grant_id": 1,
        "started_at": "2026-12-05T07:00:00+00:00",
        "outcome": "released",
        "documents": 2,
        "left_out": [],
    }
    assert (
        grants.standing_grant_rows_for("order_plan_release", grant, clean_run, now)
        == []
    )

    recent_grant = {"id": 2, "created_at": "2026-12-05T00:00:00+00:00"}
    foreign_run = {
        "id": 11,
        "grant_id": 99,
        "started_at": "2026-12-05T07:00:00+00:00",
        "outcome": "failed",
        "reason": "the ERP writes are off",
    }
    assert (
        grants.standing_grant_rows_for(
            "order_plan_release", recent_grant, foreign_run, now
        )
        == []
    )
    assert grants.standing_grant_rows_for("not_a_process", grant, failed_run, now) == []
    assert (
        grants.standing_grant_rows_for(
            "order_plan_release", "not a grant", failed_run, now
        )
        == []
    )

    idle_grant = {"id": 4, "created_at": "2026-12-04T04:00:00+00:00"}
    rows = grants.standing_grant_rows_for("order_plan_release", idle_grant, None, now)
    assert len(rows) == 1
    idle = rows[0]
    assert idle.severity == "high"
    assert idle.key == "standing_grant_run:idle:4:0"
    assert idle.detail == (
        "The standing grant for the order plan has not run since "
        "2026-12-04 04:00 UTC."
    )
    assert idle.detected_on == date(2026, 12, 5)

    stale_grant = {"id": 5, "created_at": "2026-12-02T00:00:00+00:00"}
    stale_run = {
        "id": 12,
        "grant_id": 5,
        "started_at": "2026-12-03T02:00:00+00:00",
        "outcome": "released",
        "documents": 1,
        "left_out": [],
    }
    rows = grants.standing_grant_rows_for(
        "order_plan_release", stale_grant, stale_run, now
    )
    assert len(rows) == 1
    assert rows[0].key == "standing_grant_run:idle:5:12"
    assert rows[0].detail == (
        "The standing grant for the order plan has not run since "
        "2026-12-03 02:00 UTC."
    )
