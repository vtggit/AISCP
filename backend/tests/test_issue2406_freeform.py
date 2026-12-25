"""Issue #2406 proof: one awaiting-ERP row per identity.

Flagged release rows sharing one ERP, one ``origin`` and one
``order_nbr`` give one row, the last of them in the newest-first
read; flagged transfer rows sharing one ``origin`` and one
``reference_nbr`` give one row, the first of them in the
id-ordered read.  The supply-plan summary counts distinct
transfers in flight.  No database.
"""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from app.api import supply_plan as supply_plan_module
from app.inbox import execution

NOW = datetime(2001, 3, 20, 12, 0, tzinfo=UTC)


def test_issue2406_freeform(monkeypatch) -> None:
    unset = object()

    def release_row(
        row_id,
        *,
        origin,
        order_nbr,
        outcome="created",
        source_system=unset,
        erp_status="On Hold",
        days=5,
    ):
        return {
            "id": row_id,
            "outcome": outcome,
            "origin": origin,
            "order_nbr": order_nbr,
            "source_system": "acumatica" if source_system is unset else source_system,
            "vendor_code": "V-DX",
            "erp_status": erp_status,
            "updated_at": NOW - timedelta(days=days),
        }

    def transfer_row(row_id, *, origin, reference_nbr, erp_status="Hold", days=5):
        return {
            "id": row_id,
            "origin": origin,
            "reference_nbr": reference_nbr,
            "from_site_code": "S-DX1",
            "to_site_code": "S-DX2",
            "erp_status": erp_status,
            "updated_at": NOW - timedelta(days=days),
        }

    def release_keys(rows):
        return [
            row.key
            for row in execution.release_awaiting_rows(rows, set(), 2.0, now=NOW)
        ]

    def transfer_keys(rows):
        return [row.key for row in execution.transfer_awaiting_rows(rows, 3.0, now=NOW)]

    # Releases, newest first.
    rows = execution.release_awaiting_rows(
        [
            release_row(
                "R-2", origin="DX-T1", order_nbr="PO-DX1", outcome="exists", days=3
            ),
            release_row("R-1", origin="DX-T1", order_nbr="PO-DX1", days=4),
        ],
        set(),
        2.0,
        now=NOW,
    )
    assert [row.key for row in rows] == ["release_awaiting_approval:R-1"]
    assert rows[0].detail == "PO-DX1 to V-DX awaiting approval in the ERP for 4 days"
    assert rows[0].detected_on == date(2001, 3, 16)

    assert release_keys(
        [
            release_row("R-4", origin="DX-T2", order_nbr="PO-DX2", source_system=None),
            release_row("R-3", origin="DX-T2", order_nbr="PO-DX2"),
        ]
    ) == ["release_awaiting_approval:R-3"]

    assert release_keys(
        [
            release_row(
                "R-6", origin="DX-T3", order_nbr="PO-DX3", source_system="odoo"
            ),
            release_row("R-5", origin="DX-T3", order_nbr="PO-DX3"),
        ]
    ) == [
        "release_awaiting_approval:R-6",
        "release_awaiting_approval:R-5",
    ]

    assert release_keys(
        [
            release_row("R-8", origin="DX-T4", order_nbr="PO-DX4"),
            release_row("R-7", origin="DX-T5", order_nbr="PO-DX4"),
        ]
    ) == [
        "release_awaiting_approval:R-8",
        "release_awaiting_approval:R-7",
    ]

    assert release_keys(
        [
            release_row(
                "R-10",
                origin="DX-T6",
                order_nbr="PO-DX6",
                outcome="exists",
                erp_status=None,
                days=3,
            ),
            release_row(
                "R-9",
                origin="DX-T6",
                order_nbr="PO-DX6",
                erp_status="Missing",
                days=6,
            ),
        ]
    ) == ["release_awaiting_approval:R-10"]

    assert release_keys(
        [
            release_row("R-12", origin="DX-T7", order_nbr="PO-DX7", days=5),
            release_row("R-11", origin="DX-T7", order_nbr="PO-DX7", days=1),
        ]
    ) == ["release_awaiting_approval:R-12"]

    assert release_keys(
        [
            release_row("R-14", origin=["DX-T8"], order_nbr="PO-DX8"),
            release_row("R-13", origin=["DX-T8"], order_nbr="PO-DX8"),
        ]
    ) == [
        "release_awaiting_approval:R-14",
        "release_awaiting_approval:R-13",
    ]

    assert release_keys(
        [
            release_row("R-16", origin="DX-T9", order_nbr=908),
            release_row("R-15", origin="DX-T9", order_nbr=908),
        ]
    ) == [
        "release_awaiting_approval:R-16",
        "release_awaiting_approval:R-15",
    ]

    assert release_keys(
        [
            release_row("R-18", origin=None, order_nbr="PO-DX10"),
            release_row("R-17", origin=None, order_nbr="PO-DX10"),
        ]
    ) == [
        "release_awaiting_approval:R-18",
        "release_awaiting_approval:R-17",
    ]

    # Transfers, in id order.
    rows = execution.transfer_awaiting_rows(
        [
            transfer_row("T-11", origin="DX-TR1", reference_nbr="TR-DX1", days=4),
            transfer_row(
                "T-12",
                origin="DX-TR1",
                reference_nbr="TR-DX1",
                erp_status=None,
                days=3,
            ),
        ],
        3.0,
        now=NOW,
    )
    assert [row.key for row in rows] == ["transfer_awaiting_release:T-11"]
    assert (
        rows[0].detail
        == "transfer TR-DX1 S-DX1 → S-DX2 awaiting release in the ERP for 4 days"
    )
    assert rows[0].detected_on == date(2001, 3, 16)

    assert transfer_keys(
        [
            transfer_row(
                "T-13", origin="DX-TR2", reference_nbr="TR-DX2", erp_status="Released"
            ),
            transfer_row(
                "T-14", origin="DX-TR2", reference_nbr="TR-DX2", erp_status=None
            ),
        ]
    ) == ["transfer_awaiting_release:T-14"]

    assert transfer_keys(
        [
            transfer_row("T-15", origin="DX-TR7", reference_nbr="TR-DX7", days=1),
            transfer_row("T-16", origin="DX-TR7", reference_nbr="TR-DX7", days=5),
        ]
    ) == ["transfer_awaiting_release:T-16"]

    assert transfer_keys(
        [
            transfer_row("T-17", origin="DX-TR3", reference_nbr="TR-DX3"),
            transfer_row("T-18", origin="DX-TR4", reference_nbr="TR-DX3"),
        ]
    ) == [
        "transfer_awaiting_release:T-17",
        "transfer_awaiting_release:T-18",
    ]

    assert transfer_keys(
        [
            transfer_row("T-19", origin=["DX-TR5"], reference_nbr="TR-DX5"),
            transfer_row("T-20", origin=["DX-TR5"], reference_nbr="TR-DX5"),
        ]
    ) == [
        "transfer_awaiting_release:T-19",
        "transfer_awaiting_release:T-20",
    ]

    assert transfer_keys(
        [
            transfer_row("T-21", origin="DX-TR6", reference_nbr=77),
            transfer_row("T-22", origin="DX-TR6", reference_nbr=77),
        ]
    ) == [
        "transfer_awaiting_release:T-21",
        "transfer_awaiting_release:T-22",
    ]

    # The summary, with its other reads replaced and the
    # in-flight read holding T-11, T-12, T-13, T-17, T-18, T-19
    # and T-20 as above.
    in_flight_read = [
        transfer_row("T-11", origin="DX-TR1", reference_nbr="TR-DX1", days=4),
        transfer_row(
            "T-12",
            origin="DX-TR1",
            reference_nbr="TR-DX1",
            erp_status=None,
            days=3,
        ),
        transfer_row(
            "T-13", origin="DX-TR2", reference_nbr="TR-DX2", erp_status="Released"
        ),
        transfer_row("T-17", origin="DX-TR3", reference_nbr="TR-DX3"),
        transfer_row("T-18", origin="DX-TR4", reference_nbr="TR-DX3"),
        transfer_row("T-19", origin=["DX-TR5"], reference_nbr="TR-DX5"),
        transfer_row("T-20", origin=["DX-TR5"], reference_nbr="TR-DX5"),
    ]

    class PinnedClock:
        @staticmethod
        def now(tz=None):
            return NOW if tz is None else NOW.astimezone(tz)

    monkeypatch.setattr(
        supply_plan_module,
        "build_supply_plan",
        lambda horizon_days: {
            "as_of": date(2001, 3, 20),
            "horizon_days": horizon_days,
            "line_count": 3,
            "total_value": Decimal("100.00"),
            "suppliers": [],
        },
    )
    monkeypatch.setattr(
        supply_plan_module,
        "build_transfer_suggestions",
        lambda as_of=None: {"suggestion_count": 0, "total_value": Decimal("0.00")},
    )

    class FakeTransferReleaseRepo:
        def list_in_flight(self):
            return in_flight_read

    monkeypatch.setattr(
        supply_plan_module, "_transfer_release_repo", FakeTransferReleaseRepo()
    )
    monkeypatch.setattr(supply_plan_module, "_stored_system_settings", lambda: {})
    monkeypatch.setattr(supply_plan_module, "datetime", PinnedClock)

    summary = supply_plan_module.supply_plan_summary()
    assert summary.transfers_in_flight == 5
    assert summary.transfers_awaiting_release == 5
