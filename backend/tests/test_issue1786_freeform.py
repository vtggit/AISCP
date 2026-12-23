"""Issue #1786 proof: the execution rows and the S&OP row moved out
of the router, and the supply-plan summary counts its
awaiting-release transfers through the inbox.

``app.inbox.execution`` holds the release, transfer and push
execution rows — the three failure kinds within the
``FAILURE_WINDOW_DAYS`` window (``failure_rows``), the in-flight
releases awaiting the ERP's approval (``release_awaiting_rows``)
and the in-flight transfer releases awaiting the ERP's release
(``transfer_awaiting_rows``) — with the
``RELEASE_APPROVAL_DAYS_KEY`` and
``TRANSFER_RELEASED_ERP_STATUSES`` settings those windows read.
``app.inbox.sop`` holds the one S&OP sign-off-due row
(``sop_signoff_due_rows``) with its ``SOP_SIGNOFF_DAY_KEY``
setting.  The row builders take the current time as a keyword-only
argument (``now`` the current UTC time, ``today`` the current
server date) and read no clock themselves; the router passes the
time, read at the call, and keeps ``_utcnow`` and the module's
``date`` as its own.  ``app.api.supply_plan``'s summary counts
``transfers_awaiting_release`` with the inbox'
``transfer_awaiting_rows``.  No database.
"""

import inspect
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from app.api import exceptions as api_exceptions
from app.api import supply_plan as supply_plan_module
from app.ddmrp.zones import setting_value
from app.inbox import execution, sop
from app.supply import plan_lines

# Far from the real clock, so the windows never depend on the day
# the test runs.
NOW = datetime(2001, 3, 20, 12, 0, tzinfo=UTC)


def test_issue1786_freeform(monkeypatch) -> None:
    # Where the code lives.
    for name in (
        "failure_rows",
        "release_detail",
        "transfer_detail",
        "push_detail",
        "release_awaiting_rows",
        "transfer_awaiting_rows",
    ):
        assert getattr(execution, name).__module__ == "app.inbox.execution", name
    assert sop.sop_signoff_due_rows.__module__ == "app.inbox.sop"
    assert execution.FAILURE_WINDOW_DAYS == 14
    assert execution.RELEASE_APPROVAL_DAYS_KEY == "exceptions.release_approval_days"
    assert execution.TRANSFER_RELEASED_ERP_STATUSES == (
        "Released",
        "Completed",
        "Canceled",
        "Missing",
    )
    assert sop.SOP_SIGNOFF_DAY_KEY == "exceptions.sop_signoff_day"

    # The router uses it.
    assert (
        api_exceptions.RELEASE_APPROVAL_DAYS_KEY is execution.RELEASE_APPROVAL_DAYS_KEY
    )
    assert api_exceptions._failure_rows is execution.failure_rows
    assert api_exceptions._release_detail is execution.release_detail
    assert api_exceptions._transfer_detail is execution.transfer_detail
    assert api_exceptions._push_detail is execution.push_detail
    assert api_exceptions._release_awaiting_rows is execution.release_awaiting_rows
    assert api_exceptions._transfer_awaiting_rows is execution.transfer_awaiting_rows
    assert api_exceptions._sop_signoff_due_rows is sop.sop_signoff_due_rows
    # The time the router passes stays the router's to set.
    assert api_exceptions._utcnow.__module__ == "app.api.exceptions"
    assert api_exceptions.date is date

    # The caller passes the time: keyword-only, no default.
    for name in ("failure_rows", "release_awaiting_rows", "transfer_awaiting_rows"):
        parameter = inspect.signature(getattr(execution, name)).parameters["now"]
        assert parameter.kind is inspect.Parameter.KEYWORD_ONLY, name
        assert parameter.default is inspect.Parameter.empty, name
    parameter = inspect.signature(sop.sop_signoff_due_rows).parameters["today"]
    assert parameter.kind is inspect.Parameter.KEYWORD_ONLY
    assert parameter.default is inspect.Parameter.empty

    # At a time far from the real clock (now 2001-03-20 12:00 UTC).

    # Failed releases: exactly 14 days and a day old give high rows
    # dated their day (the day-old one stored as text with no time
    # zone); a second older than 14 days, another outcome and no
    # time give nothing.
    release_rows = execution.failure_rows(
        "release_failed",
        [
            {
                "id": "R-1",
                "outcome": "error",
                "vendor_code": "V7",
                "updated_at": NOW - timedelta(days=14),
            },
            {
                "id": "R-2",
                "outcome": "aborted",
                "supplier_code": "V7",
                "updated_at": "2001-03-19T12:00:00",
            },
            {
                "id": "R-3",
                "outcome": "error",
                "vendor_code": "V7",
                "updated_at": NOW - timedelta(days=14, seconds=1),
            },
            {
                "id": "R-4",
                "outcome": "created",
                "vendor_code": "V7",
                "updated_at": NOW - timedelta(days=1),
            },
            {
                "id": "R-5",
                "outcome": "error",
                "vendor_code": "V7",
                "updated_at": None,
            },
        ],
        "updated_at",
        ("error", "aborted"),
        execution.release_detail,
        now=NOW,
    )
    assert [row.key for row in release_rows] == [
        "release_failed:R-1",
        "release_failed:R-2",
    ]
    for row in release_rows:
        assert row.kind == "release_failed"
        assert row.severity == "high"
        assert row.item_code is None
        assert row.site_code is None
        assert row.detail == "release to V7 failed"
        assert row.view == "#/releases"
    assert release_rows[0].detected_on == date(2001, 3, 6)
    assert release_rows[1].detected_on == date(2001, 3, 19)

    # A failed transfer and a failed push.
    transfer_rows = execution.failure_rows(
        "transfer_failed",
        [
            {
                "id": "T-1",
                "outcome": "error",
                "from_site_code": "A",
                "to_site_code": "B",
                "updated_at": NOW - timedelta(days=1),
            },
        ],
        "updated_at",
        ("error", "aborted"),
        execution.transfer_detail,
        now=NOW,
    )
    assert len(transfer_rows) == 1
    assert transfer_rows[0].detail == "transfer A → B failed"
    assert transfer_rows[0].view == "#/orders"

    push_rows = execution.failure_rows(
        "erp_push_failed",
        [
            {
                "id": "P-1",
                "outcome": "failed",
                "source_system": "odoo",
                "written_at": NOW - timedelta(days=2),
            },
        ],
        "written_at",
        ("failed",),
        execution.push_detail,
        now=NOW,
    )
    assert len(push_rows) == 1
    assert push_rows[0].detail == "push to odoo failed"
    assert push_rows[0].view == "#/writeback"

    # Releases awaiting approval, with a wait of 2 days.
    awaiting_rows = execution.release_awaiting_rows(
        [
            {
                "id": "R-10",
                "outcome": "created",
                "order_nbr": "PO7",
                "vendor_code": "V7",
                "updated_at": NOW - timedelta(days=3),
            },
            {
                "id": "R-11",
                "outcome": "exists",
                "order_nbr": "PO7",
                "supplier_code": "V7",
                "updated_at": NOW - timedelta(days=2),
            },
            {
                "id": "R-12",
                "outcome": "created",
                "order_nbr": "PO9",
                "vendor_code": None,
                "supplier_code": None,
                "updated_at": NOW - timedelta(days=3),
            },
        ],
        set(),
        2.0,
        now=NOW,
    )
    assert [row.key for row in awaiting_rows] == [
        "release_awaiting_approval:R-10",
        "release_awaiting_approval:R-11",
        "release_awaiting_approval:R-12",
    ]
    for row in awaiting_rows:
        assert row.kind == "release_awaiting_approval"
        assert row.severity == "medium"
        assert row.view == "#/releases"
    assert (
        awaiting_rows[0].detail == "PO7 to V7 awaiting approval in the ERP for 3 days"
    )
    assert awaiting_rows[0].detected_on == date(2001, 3, 17)
    assert (
        awaiting_rows[1].detail == "PO7 to V7 awaiting approval in the ERP for 2 days"
    )
    assert awaiting_rows[1].detected_on == date(2001, 3, 18)
    assert (
        awaiting_rows[2].detail
        == "PO9 to an unknown supplier awaiting approval in the ERP for 3 days"
    )

    # A shorter wait, an order the feed carries, an outcome that is
    # not in flight, no order number and a value that is not a row
    # give nothing.
    assert (
        execution.release_awaiting_rows(
            [
                {
                    "id": "R-20",
                    "outcome": "created",
                    "order_nbr": "PO7",
                    "vendor_code": "V7",
                    "updated_at": NOW - timedelta(days=1),
                },
                {
                    "id": "R-21",
                    "outcome": "created",
                    "order_nbr": "PO8",
                    "vendor_code": "V7",
                    "updated_at": NOW - timedelta(days=3),
                },
                {
                    "id": "R-22",
                    "outcome": "error",
                    "order_nbr": "PO7",
                    "vendor_code": "V7",
                    "updated_at": NOW - timedelta(days=3),
                },
                {
                    "id": "R-23",
                    "outcome": "created",
                    "order_nbr": None,
                    "vendor_code": "V7",
                    "updated_at": NOW - timedelta(days=3),
                },
                "not a row",
            ],
            {"PO8"},
            2.0,
            now=NOW,
        )
        == []
    )

    # With a wait of 1 day, a row a day old reads "for 1 day".
    one_day_rows = execution.release_awaiting_rows(
        [
            {
                "id": "R-30",
                "outcome": "created",
                "order_nbr": "PO7",
                "vendor_code": "V7",
                "updated_at": NOW - timedelta(days=1),
            },
        ],
        set(),
        1.0,
        now=NOW,
    )
    assert len(one_day_rows) == 1
    assert one_day_rows[0].detail == "PO7 to V7 awaiting approval in the ERP for 1 day"

    # Transfers awaiting release, with a wait of 3 days: no ERP
    # status and "Hold" give medium rows.
    transfer_awaiting = execution.transfer_awaiting_rows(
        [
            {
                "id": "T-10",
                "reference_nbr": "TR21",
                "from_site_code": "A",
                "to_site_code": "B",
                "erp_status": None,
                "updated_at": NOW - timedelta(days=4),
            },
            {
                "id": "T-11",
                "reference_nbr": "TR22",
                "from_site_code": "A",
                "to_site_code": "B",
                "erp_status": "Hold",
                "updated_at": NOW - timedelta(days=3),
            },
        ],
        3.0,
        now=NOW,
    )
    assert [row.key for row in transfer_awaiting] == [
        "transfer_awaiting_release:T-10",
        "transfer_awaiting_release:T-11",
    ]
    for row in transfer_awaiting:
        assert row.kind == "transfer_awaiting_release"
        assert row.severity == "medium"
        assert row.view == "#/orders"
    assert (
        transfer_awaiting[0].detail
        == "transfer TR21 A → B awaiting release in the ERP for 4 days"
    )
    assert transfer_awaiting[0].detected_on == date(2001, 3, 16)
    assert (
        transfer_awaiting[1].detail
        == "transfer TR22 A → B awaiting release in the ERP for 3 days"
    )

    # "Released", a shorter wait, a time that is not a time and a
    # value that is not a row give nothing.
    assert (
        execution.transfer_awaiting_rows(
            [
                {
                    "id": "T-20",
                    "reference_nbr": "TR23",
                    "from_site_code": "A",
                    "to_site_code": "B",
                    "erp_status": "Released",
                    "updated_at": NOW - timedelta(days=4),
                },
                {
                    "id": "T-21",
                    "reference_nbr": "TR24",
                    "from_site_code": "A",
                    "to_site_code": "B",
                    "erp_status": None,
                    "updated_at": NOW - timedelta(days=2),
                },
                {
                    "id": "T-22",
                    "reference_nbr": "TR25",
                    "from_site_code": "A",
                    "to_site_code": "B",
                    "erp_status": None,
                    "updated_at": "not a time",
                },
                "not a row",
            ],
            3.0,
            now=NOW,
        )
        == []
    )

    # The S&OP row: the newest sign-off is for 2001-01, and none is
    # stored for the current month.
    newest_signoff = [
        {
            "id": 1,
            "month": "2001-01",
            "created_at": "2001-01-20T09:00:00+00:00",
        },
    ]
    sop_rows = sop.sop_signoff_due_rows(
        newest_signoff, None, {}, today=date(2001, 2, 15)
    )
    assert len(sop_rows) == 1
    sop_row = sop_rows[0]
    assert sop_row.kind == "sop_signoff_due"
    assert sop_row.severity == "medium"
    assert sop_row.key == "sop_signoff_due:2001-02"
    assert sop_row.item_code is None
    assert sop_row.site_code is None
    assert (
        sop_row.detail == "2001-02 has not been signed off. "
        "The last sign-off was for 2001-01 on 2001-01-20."
    )
    assert sop_row.view == "#/sop"
    assert sop_row.detected_on == date(2001, 2, 10)

    # today 2001-02-09, a sign-off for the month, or no sign-off at
    # all, give nothing.
    assert (
        sop.sop_signoff_due_rows(newest_signoff, None, {}, today=date(2001, 2, 9)) == []
    )
    assert (
        sop.sop_signoff_due_rows(
            newest_signoff,
            {"id": 2, "month": "2001-02", "created_at": "2001-02-01T09:00:00+00:00"},
            {},
            today=date(2001, 2, 15),
        )
        == []
    )
    assert sop.sop_signoff_due_rows([], None, {}, today=date(2001, 2, 15)) == []

    # The summary agrees with the inbox: the summary's other reads
    # are replaced, and its in-flight transfers are two awaiting
    # release, one too recent, one with no time, one "Completed" and
    # a value that is not a row.
    in_flight_read = [
        {"id": 1, "erp_status": None, "updated_at": NOW - timedelta(days=5)},
        {"id": 2, "erp_status": "Hold", "updated_at": NOW - timedelta(days=4)},
        {"id": 3, "erp_status": None, "updated_at": NOW - timedelta(days=1)},
        {"id": 4, "erp_status": None, "updated_at": None},
        {"id": 5, "erp_status": "Completed", "updated_at": NOW - timedelta(days=5)},
        "not a row",
    ]

    class PinnedClock:
        """The fake for the supply-plan module's ``datetime``:
        ``now`` answers the fixed current time, the module's one
        clock read."""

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
    assert summary.transfers_in_flight == 4
    assert summary.transfers_awaiting_release == 2

    # The count is the number of rows transfer_awaiting_rows gives
    # for the summary's in-flight rows.
    in_flight = [
        row
        for row in in_flight_read
        if isinstance(row, dict)
        and row.get("erp_status") not in execution.TRANSFER_RELEASED_ERP_STATUSES
    ]
    assert summary.transfers_awaiting_release == len(
        execution.transfer_awaiting_rows(
            in_flight,
            setting_value({}, execution.RELEASE_APPROVAL_DAYS_KEY),
            now=NOW,
        )
    )

    # supply_plan keeps none of the definitions the inbox holds.
    for name in (
        "_aware_utc",
        "_TRANSFER_RELEASED_ERP_STATUSES",
        "_RELEASE_APPROVAL_DAYS_KEY",
    ):
        assert not hasattr(supply_plan_module, name), name

    # The plan's arithmetic line: a lot size that is not a finite
    # number reads as no lot (never a crash), and a finite lot still
    # reads its rounding step.
    for lot_size in (float("inf"), float("nan"), 10**400):
        assert (
            plan_lines.arithmetic(100, "EOQ", {"lot_size": lot_size}, [], 100)
            == "raw 100 (EOQ): 100"
        )
    assert (
        plan_lines.arithmetic(246, "EOQ", {"lot_size": 25.0}, ["rounded_to_lot"], 250)
        == "raw 246 (EOQ) → rounded to lot 25: 250"
    )
