"""Issue #2401 proof: a release stored twice counts once, as the
oldest of its duplicates.

Against the test database, through ``tests.factories``, a release
found again under one origin, ERP and order number counts only
its oldest row, and a transfer found again under one origin and
reference number counts only its oldest row; a not-yet-in-flight
duplicate never stands for an in-flight one, different tags and
different ERPs count separately, and non-string origins and
numbers count on their own.
"""

from datetime import UTC, date, datetime

from app.aggregate import projection
from app.db.connection import get_connection
from app.recommend import reorder
from tests.factories import (
    delete_release_rows,
    insert_plan_release,
    insert_transfer_release,
)

SITE = "S-DUP"
TO_SITE = "S-DUP2"
SUPPLIER = "SUP-DUP"
RELEASE_ORIGIN = "DUP-T1"
RELEASE_ORIGIN_2 = "DUP-T2"
TRANSFER_ORIGIN = "DUP-TR1"
TRANSFER_ORIGIN_2 = "DUP-TR2"
ALL_ORIGINS = (
    RELEASE_ORIGIN,
    RELEASE_ORIGIN_2,
    TRANSFER_ORIGIN,
    TRANSFER_ORIGIN_2,
)
ORDER_NBR = "PO-DUP1"
TRANSFER_NBR = "TR-DUP1"


def _commit_seeding(seeding) -> None:
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            seeding(cur)
        conn.commit()
    finally:
        conn.close()


def _delete_all_release_rows() -> None:
    def seeding(cur) -> None:
        for origin in ALL_ORIGINS:
            delete_release_rows(cur, origin=origin)

    _commit_seeding(seeding)


def _insert_plan(
    cur,
    *,
    month: str,
    origin: str,
    order_nbr: str,
    item_code: str,
    quantity: int,
    outcome: str = "created",
    erp_status: str | None = None,
    source_system: str = "acumatica",
    created_at: datetime | None = None,
) -> None:
    insert_plan_release(
        cur,
        month,
        SITE,
        SUPPLIER,
        [{"item_code": item_code, "quantity": quantity, "unit_cost": 1.0}],
        origin=origin,
        order_nbr=order_nbr,
        outcome=outcome,
        erp_status=erp_status,
        source_system=source_system,
        created_at=created_at,
    )


def _insert_transfer(
    cur,
    *,
    origin: str,
    reference_nbr: str,
    item_code: str,
    quantity: int,
    outcome: str = "created",
    erp_status: str | None = None,
) -> None:
    insert_transfer_release(
        cur,
        SITE,
        TO_SITE,
        [{"item_code": item_code, "quantity": quantity}],
        origin=origin,
        reference_nbr=reference_nbr,
        outcome=outcome,
        erp_status=erp_status,
    )


class _TransferReleaseRepoStandIn:
    def __init__(self, rows: list[dict]) -> None:
        self._rows = rows

    def list_in_flight(self) -> list[dict]:
        return list(self._rows)


def test_issue2401_freeform(client, monkeypatch) -> None:
    today = date.today()
    month = f"{today:%Y-%m}"
    older = datetime(today.year, today.month, today.day, 9, tzinfo=UTC)
    newer = datetime(today.year, today.month, today.day, 10, tzinfo=UTC)

    def _replace_plan(rows: list[dict]) -> None:
        def seeding(cur) -> None:
            for origin in (RELEASE_ORIGIN, RELEASE_ORIGIN_2):
                delete_release_rows(cur, origin=origin)
            for row in rows:
                _insert_plan(cur, month=month, **row)

        _commit_seeding(seeding)

    def _add_plan(row: dict) -> None:
        _commit_seeding(lambda cur: _insert_plan(cur, month=month, **row))

    def _replace_transfer(rows: list[dict]) -> None:
        def seeding(cur) -> None:
            for origin in (TRANSFER_ORIGIN, TRANSFER_ORIGIN_2):
                delete_release_rows(cur, origin=origin)
            for row in rows:
                _insert_transfer(cur, **row)

        _commit_seeding(seeding)

    def _add_transfer(row: dict) -> None:
        _commit_seeding(lambda cur: _insert_transfer(cur, **row))

    def _release_total() -> float:
        return reorder._in_flight_units_by_key([], today).get(("I-DUP1", SITE), 0.0)

    def _direct_release(
        *,
        origin,
        order_nbr,
        item_code: str,
        quantity: int,
        outcome: str = "created",
        erp_status: str | None = "On Hold",
        source_system="acumatica",
    ) -> dict:
        return {
            "outcome": outcome,
            "erp_status": erp_status,
            "order_nbr": order_nbr,
            "origin": origin,
            "source_system": source_system,
            "site_code": SITE,
            "month": month,
            "lines": [{"item_code": item_code, "quantity": quantity, "unit_cost": 1.0}],
        }

    _delete_all_release_rows()
    try:
        # --- a release found again -----------------------------------
        _replace_plan(
            [
                {
                    "origin": RELEASE_ORIGIN,
                    "order_nbr": ORDER_NBR,
                    "item_code": "I-DUP1",
                    "quantity": 2,
                    "erp_status": "On Hold",
                }
            ]
        )
        assert _release_total() == 2

        _replace_plan(
            [
                {
                    "origin": RELEASE_ORIGIN,
                    "order_nbr": ORDER_NBR,
                    "item_code": "I-DUP1",
                    "quantity": 2,
                    "erp_status": "Missing",
                }
            ]
        )
        assert _release_total() == 0

        _replace_plan(
            [
                {
                    "origin": RELEASE_ORIGIN,
                    "order_nbr": ORDER_NBR,
                    "item_code": "I-DUP1",
                    "quantity": 2,
                    "erp_status": "Missing",
                    "created_at": older,
                },
                {
                    "origin": RELEASE_ORIGIN,
                    "order_nbr": ORDER_NBR,
                    "item_code": "I-DUP1",
                    "quantity": 2,
                    "outcome": "exists",
                    "erp_status": None,
                    "created_at": newer,
                },
            ]
        )
        assert _release_total() == 2

        _replace_plan(
            [
                {
                    "origin": RELEASE_ORIGIN,
                    "order_nbr": ORDER_NBR,
                    "item_code": "I-DUP1",
                    "quantity": 2,
                    "erp_status": "On Hold",
                    "created_at": older,
                },
                {
                    "origin": RELEASE_ORIGIN,
                    "order_nbr": ORDER_NBR,
                    "item_code": "I-DUP1",
                    "quantity": 2,
                    "outcome": "exists",
                    "erp_status": "On Hold",
                    "created_at": newer,
                },
            ]
        )
        # Only the oldest counts; counting both would give 4.
        assert _release_total() == 2

        _add_plan(
            {
                "origin": RELEASE_ORIGIN,
                "order_nbr": ORDER_NBR,
                "item_code": "I-DUP1",
                "quantity": 2,
                "erp_status": "On Hold",
                "source_system": "odoo",
            }
        )
        assert _release_total() == 4

        _add_plan(
            {
                "origin": RELEASE_ORIGIN_2,
                "order_nbr": ORDER_NBR,
                "item_code": "I-DUP1",
                "quantity": 3,
                "erp_status": "On Hold",
                "source_system": "odoo",
            }
        )
        assert _release_total() == 7

        # --- release rows given directly ------------------------------
        lines = projection._in_flight_supply_lines(
            [
                _direct_release(
                    origin=RELEASE_ORIGIN,
                    order_nbr="PO-DUP2",
                    item_code="I-DUP2",
                    quantity=7,
                    source_system=None,
                ),
                _direct_release(
                    origin=RELEASE_ORIGIN,
                    order_nbr="PO-DUP2",
                    item_code="I-DUP2",
                    quantity=2,
                    source_system="acumatica",
                ),
            ],
            today,
            set(),
        )
        assert len(lines) == 1, lines
        assert lines[0]["item_code"] == "I-DUP2", lines
        assert lines[0]["open_units"] == 2, lines

        lines = projection._in_flight_supply_lines(
            [
                _direct_release(
                    origin=RELEASE_ORIGIN,
                    order_nbr="PO-DUP7",
                    item_code="I-DUP7",
                    quantity=2,
                    outcome="exists",
                    erp_status=None,
                ),
                _direct_release(
                    origin=RELEASE_ORIGIN,
                    order_nbr="PO-DUP7",
                    item_code="I-DUP7",
                    quantity=2,
                    erp_status="Missing",
                ),
            ],
            today,
            set(),
        )
        assert len(lines) == 1, lines
        assert lines[0]["item_code"] == "I-DUP7", lines
        assert lines[0]["open_units"] == 2, lines

        list_rows = []
        for _ in range(2):
            row = _direct_release(
                origin=RELEASE_ORIGIN,
                order_nbr="PO-DUP3",
                item_code="I-DUP3",
                quantity=1,
            )
            row["origin"] = ["DUP-T1"]
            row["order_nbr"] = ["PO-DUP3"]
            list_rows.append(row)
        lines = projection._in_flight_supply_lines(list_rows, today, set())
        assert len(lines) == 2, lines
        assert [line["open_units"] for line in lines] == [1.0, 1.0], lines
        assert [line["item_code"] for line in lines] == ["I-DUP3", "I-DUP3"], lines

        # --- a transfer found again ----------------------------------
        _replace_transfer(
            [
                {
                    "origin": TRANSFER_ORIGIN,
                    "reference_nbr": TRANSFER_NBR,
                    "item_code": "I-DUP4",
                    "quantity": 2,
                    "erp_status": "On Hold",
                }
            ]
        )
        totals = reorder._in_flight_transfer_units_by_key()
        assert totals.get(("I-DUP4", TO_SITE), 0.0) == 2, totals
        assert totals.get(("I-DUP4", SITE), 0.0) == -2, totals

        _replace_transfer(
            [
                {
                    "origin": TRANSFER_ORIGIN,
                    "reference_nbr": TRANSFER_NBR,
                    "item_code": "I-DUP4",
                    "quantity": 2,
                    "erp_status": "Missing",
                }
            ]
        )
        totals = reorder._in_flight_transfer_units_by_key()
        assert totals.get(("I-DUP4", TO_SITE), 0.0) == 0, totals
        assert totals.get(("I-DUP4", SITE), 0.0) == 0, totals

        _replace_transfer(
            [
                {
                    "origin": TRANSFER_ORIGIN,
                    "reference_nbr": TRANSFER_NBR,
                    "item_code": "I-DUP4",
                    "quantity": 2,
                    "erp_status": "Missing",
                },
                {
                    "origin": TRANSFER_ORIGIN,
                    "reference_nbr": TRANSFER_NBR,
                    "item_code": "I-DUP4",
                    "quantity": 2,
                    "outcome": "exists",
                    "erp_status": None,
                },
            ]
        )
        totals = reorder._in_flight_transfer_units_by_key()
        assert totals.get(("I-DUP4", TO_SITE), 0.0) == 2, totals
        assert totals.get(("I-DUP4", SITE), 0.0) == -2, totals

        _replace_transfer(
            [
                {
                    "origin": TRANSFER_ORIGIN,
                    "reference_nbr": TRANSFER_NBR,
                    "item_code": "I-DUP4",
                    "quantity": 2,
                    "erp_status": "On Hold",
                },
                {
                    "origin": TRANSFER_ORIGIN,
                    "reference_nbr": TRANSFER_NBR,
                    "item_code": "I-DUP4",
                    "quantity": 2,
                    "outcome": "exists",
                    "erp_status": "On Hold",
                },
            ]
        )
        # Only the oldest counts; counting both would give 4 and -4.
        totals = reorder._in_flight_transfer_units_by_key()
        assert totals.get(("I-DUP4", TO_SITE), 0.0) == 2, totals
        assert totals.get(("I-DUP4", SITE), 0.0) == -2, totals

        _add_transfer(
            {
                "origin": TRANSFER_ORIGIN_2,
                "reference_nbr": TRANSFER_NBR,
                "item_code": "I-DUP4",
                "quantity": 5,
                "erp_status": "On Hold",
            }
        )
        totals = reorder._in_flight_transfer_units_by_key()
        assert totals.get(("I-DUP4", TO_SITE), 0.0) == 7, totals
        assert totals.get(("I-DUP4", SITE), 0.0) == -7, totals

        # --- transfer rows given directly -----------------------------
        def _direct_transfer(
            *,
            origin,
            reference_nbr,
            item_code,
            quantity,
            outcome="created",
            erp_status="On Hold",
        ):
            return {
                "outcome": outcome,
                "erp_status": erp_status,
                "origin": origin,
                "reference_nbr": reference_nbr,
                "from_site_code": SITE,
                "to_site_code": TO_SITE,
                "lines": [{"item_code": item_code, "quantity": quantity}],
            }

        direct_rows = [
            _direct_transfer(
                origin=TRANSFER_ORIGIN,
                reference_nbr=TRANSFER_NBR,
                item_code="I-DUP5",
                quantity=2,
            ),
            _direct_transfer(
                origin=TRANSFER_ORIGIN,
                reference_nbr=TRANSFER_NBR,
                item_code="I-DUP5",
                quantity=7,
                outcome="exists",
                erp_status=None,
            ),
        ]
        for _ in range(2):
            row = _direct_transfer(
                origin=TRANSFER_ORIGIN,
                reference_nbr="TR-DUP6",
                item_code="I-DUP6",
                quantity=1,
            )
            row["origin"] = ["DUP-TR1"]
            row["reference_nbr"] = ["TR-DUP6"]
            direct_rows.append(row)
        monkeypatch.setattr(
            reorder,
            "_transfer_release_repo",
            _TransferReleaseRepoStandIn(direct_rows),
        )
        totals = reorder._in_flight_transfer_units_by_key()
        assert totals.get(("I-DUP5", TO_SITE), 0.0) == 2, totals
        assert totals.get(("I-DUP5", SITE), 0.0) == -2, totals
        assert totals.get(("I-DUP6", TO_SITE), 0.0) == 2, totals
        assert totals.get(("I-DUP6", SITE), 0.0) == -2, totals
    finally:
        _delete_all_release_rows()
