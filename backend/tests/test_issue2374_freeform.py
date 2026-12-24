"""Issue #2374 proof: plan_releases knows which ERP holds its order.

``plan_releases`` gains ``source_system`` — ``'acumatica'`` or
``'odoo'``, defaulting to ``'acumatica'`` — and every Acumatica
readback and reconciliation query scopes to Acumatica's rows in SQL,
before any order number is resolved, so an order number held by both
ERPs is never asked about or stored on the other ERP's row.  Proved
through the repository, ``refresh_plan_release_readbacks``,
``find_unanswered_orders``, ``release_tracking`` and the audit
route, with Acumatica's client methods replaced on the class:

  * the column is TEXT, not null, defaulting to ``'acumatica'``;
    a row stored without naming a source is Acumatica's, and
    ``'Acumatica'``, other values and null are refused;
  * ``insert_pending`` defaults to ``'acumatica'``, stores an
    explicit ``'odoo'``, and refuses anything else;
  * the readback asks Acumatica only for Acumatica numbers — an
    Odoo-only number is never asked for and a shared number's
    Acumatica answer lands only on the Acumatica row;
  * ``mark_erp_readbacks`` likewise leaves an Odoo row of the same
    number untouched, for found answers and for ``Missing``;
  * unanswered Acumatica attempts are looked up by tag and an
    Odoo-named number does not mask an Acumatica order, while an
    Odoo attempt is never looked up;
  * tracking asks Acumatica only for Acumatica orders and shows
    the Acumatica row for a shared number;
  * downgrading refuses while any row is Odoo's, and once only
    Acumatica rows remain it drops the column and upgrading
    restores it, with the old rows Acumatica's again.
"""

import contextlib
import json
import os
from datetime import date
from decimal import Decimal

import psycopg2
import psycopg2.errors
import pytest
from alembic import command as alembic_command
from alembic.config import Config as AlembicConfig
from fastapi.testclient import TestClient

from app.aggregate.tracking import release_tracking
from app.db.connection import get_connection, get_cursor
from app.feed.acumatica_client import AcumaticaClient
from app.main import app
from app.repositories.plan_releases_postgres_repository import (
    PlanReleasePostgresRepository,
)
from app.supply.release_readback import (
    find_unanswered_orders,
    refresh_plan_release_readbacks,
)
from tests.factories import delete_release_rows, insert_plan_release

_BACKEND_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PREVIOUS_REVISION = "0060_open_purchase_order_nbr"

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

SHARED_NBR = "PO2374-SHARED"
ACU_ONLY_NBR = "PO2374-ACU-ONLY"
ODOO_ONLY_NBR = "PO2374-ODOO-ONLY"


def _alembic_config() -> AlembicConfig:
    cfg = AlembicConfig(os.path.join(_BACKEND_ROOT, "alembic.ini"))
    cfg.set_main_option("script_location", os.path.join(_BACKEND_ROOT, "migrations"))
    return cfg


def _released_line(item_code: str, quantity: int) -> dict:
    return {
        "item_code": item_code,
        "quantity": quantity,
        "unit_cost": "10.00",
        "value": float(quantity * 10),
    }


def _erp_line(item_code: str, quantity: int) -> dict:
    return {
        "item_code": item_code,
        "warehouse_code": "154",
        "order_qty": float(quantity),
        "received_qty": 0.0,
        "completed": False,
        "cancelled": False,
        "promised": "2026-12-01",
    }


def _record(status: str, lines: list[dict]) -> dict:
    return {
        "status": status,
        "hold": False,
        "date": "2026-11-20",
        "promised_on": "2026-12-01",
        "total": 100.0,
        "lines": lines,
    }


def _found_order(order_nbr: str, status: str, lines: list[dict]) -> dict:
    order = _record(status, lines)
    order["order_nbr"] = order_nbr
    order["vendor_code"] = "CONPERIPH"
    return order


def _column_info() -> dict | None:
    with get_cursor() as cur:
        cur.execute(
            "SELECT data_type, is_nullable, column_default "
            "FROM information_schema.columns "
            "WHERE table_schema = 'public' AND table_name = 'plan_releases' "
            "AND column_name = 'source_system'"
        )
        row = cur.fetchone()
        return dict(row) if row else None


def _row_by_origin(origin: str) -> dict:
    with get_cursor() as cur:
        cur.execute("SELECT * FROM plan_releases WHERE origin = %s", (origin,))
        rows = cur.fetchall()
        assert len(rows) == 1, f"expected one row for {origin}, got {len(rows)}"
        return dict(rows[0])


def _raw_insert(origin: str, order_nbr: str, source_system: object) -> None:
    """One plan_releases row by direct SQL.

    ``source_system`` of None omits the column, so the column's
    default decides; any other value is stored as given.
    """
    columns = [
        "month",
        "site_code",
        "supplier_code",
        "origin",
        "order_nbr",
        "outcome",
        "line_count",
        "value",
        "lines",
        "actor",
    ]
    values = [
        "2026-11",
        "154",
        "SUP2374",
        origin,
        order_nbr,
        "created",
        1,
        Decimal("10.00"),
        json.dumps([_released_line("I-2374-RAW", 1)]),
        "test",
    ]
    if source_system is not _OMITTED:
        columns.append("source_system")
        values.append(source_system)
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute(
                "INSERT INTO plan_releases (" + ", ".join(columns) + ") "
                "VALUES (" + ", ".join(["%s"] * len(columns)) + ")",
                values,
            )
        conn.commit()
    finally:
        conn.close()


class _Omitted:
    pass


_OMITTED = _Omitted()


def test_issue2374_freeform(monkeypatch, client, admin_token) -> None:
    for var in ACUMATICA_VARS:
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setenv("ACUMATICA_BASE_URL", "https://acumatica.example.com/Instance")
    monkeypatch.setenv("ACUMATICA_TENANT", "AIERP")
    monkeypatch.setenv("ACUMATICA_USERNAME", "svc-aierp")
    monkeypatch.setenv("ACUMATICA_PASSWORD", "s3cret-password!")

    read_calls: list[list[str]] = []
    find_calls: list[list[str]] = []
    answers: dict[str, dict] = {}
    found_by_origin: dict[str, list[dict]] = {}

    def fake_read(self, order_nbrs):
        read_calls.append(list(order_nbrs))
        return {
            nbr: answers.get(nbr, _record("Open", [_erp_line("I-2374-T", 1)]))
            for nbr in order_nbrs
        }

    def fake_find(self, origins):
        find_calls.append(list(origins))
        return {
            origin: [dict(order) for order in found_by_origin.get(origin, [])]
            for origin in origins
        }

    monkeypatch.setattr(AcumaticaClient, "read_purchase_orders", fake_read)
    monkeypatch.setattr(AcumaticaClient, "find_purchase_orders", fake_find)

    repo = PlanReleasePostgresRepository()
    all_origins: list[str] = []
    odoo_origins: list[str] = []

    def seed(origin: str, **kwargs) -> None:
        conn = get_connection()
        try:
            with conn.cursor() as cur:
                insert_plan_release(
                    cur,
                    "2026-11",
                    kwargs.pop("site_code", "154"),
                    kwargs.pop("supplier_code", "SUP2374"),
                    kwargs.pop("lines", [_released_line("I-2374-A", 10)]),
                    origin=origin,
                    **kwargs,
                )
            conn.commit()
        finally:
            conn.close()
        all_origins.append(origin)

    try:
        # -- 1. The column: TEXT, not null, default 'acumatica'. ------
        info = _column_info()
        assert info is not None
        assert info["data_type"] == "text"
        assert info["is_nullable"] == "NO"
        assert info["column_default"] and "acumatica" in info["column_default"]

        _raw_insert("2374-raw-default", "PO2374-RAW", _OMITTED)
        all_origins.append("2374-raw-default")
        assert _row_by_origin("2374-raw-default")["source_system"] == "acumatica"

        for bad in ("Acumatica", "sap", "", None):
            with pytest.raises(psycopg2.errors.IntegrityError):
                conn = get_connection()
                try:
                    with conn.cursor() as cur:
                        cur.execute(
                            "INSERT INTO plan_releases "
                            "(month, site_code, supplier_code, origin, "
                            "order_nbr, outcome, line_count, value, lines, "
                            "actor, source_system) VALUES "
                            "('2026-11', '154', 'SUP2374', %s, 'PO2374-BAD', "
                            "'created', 1, 10.00, '[]'::jsonb, 'test', %s)",
                            (f"2374-raw-bad-{bad!r}", bad),
                        )
                    conn.commit()
                finally:
                    conn.rollback()
                    conn.close()
            assert not _exists(f"2374-raw-bad-{bad!r}")

        _raw_insert("2374-raw-odoo", "PO2374-RAW-ODOO", "odoo")
        all_origins.append("2374-raw-odoo")
        odoo_origins.append("2374-raw-odoo")
        assert _row_by_origin("2374-raw-odoo")["source_system"] == "odoo"

        # -- 2. insert_pending: Acumatica by default, Odoo explicit. --
        pending_default = repo.insert_pending(
            month="2026-11",
            site_code="154",
            supplier_code="SUP2374",
            origin="2374-pending-default",
            lines=[_released_line("I-2374-A", 4)],
            value=Decimal("40.00"),
            actor="test",
        )
        all_origins.append("2374-pending-default")
        row = repo.list_newest()
        assert _by_id(row, pending_default)["source_system"] == "acumatica"
        repo.update_outcome(
            pending_default, outcome="created", order_nbr="PO2374-PENDING-DEFAULT"
        )

        pending_odoo = repo.insert_pending(
            month="2026-11",
            site_code="159",
            supplier_code="SUP2374-ODOO",
            origin="2374-pending-odoo",
            lines=[_released_line("I-2374-A", 4)],
            value=Decimal("40.00"),
            actor="test",
            source_system="odoo",
        )
        all_origins.append("2374-pending-odoo")
        odoo_origins.append("2374-pending-odoo")
        assert _by_id(repo.list_newest(), pending_odoo)["source_system"] == "odoo"
        repo.update_outcome(
            pending_odoo, outcome="created", order_nbr="PO2374-PENDING-ODOO"
        )

        with pytest.raises(ValueError):
            repo.insert_pending(
                month="2026-11",
                site_code="154",
                supplier_code="SUP2374",
                origin="2374-pending-bad",
                lines=[_released_line("I-2374-A", 1)],
                value=Decimal("10.00"),
                actor="test",
                source_system="Acumatica",
            )

        # -- 3. The readback asks Acumatica only for its own numbers. --
        seed(
            "2374-acu-shared",
            order_nbr=SHARED_NBR,
            source_system="acumatica",
            site_code="154",
            supplier_code="SUP2374-ACU",
        )
        seed(
            "2374-odoo-shared",
            order_nbr=SHARED_NBR,
            source_system="odoo",
            site_code="159",
            supplier_code="SUP2374-ODOO",
        )
        odoo_origins.append("2374-odoo-shared")
        seed("2374-acu-only", order_nbr=ACU_ONLY_NBR, source_system="acumatica")
        seed("2374-odoo-only", order_nbr=ODOO_ONLY_NBR, source_system="odoo")
        odoo_origins.append("2374-odoo-only")
        seed(
            "2374-acu-closed",
            order_nbr="PO2374-ACU-CLOSED",
            source_system="acumatica",
            erp_status="Closed",
        )

        answers.clear()
        answers[SHARED_NBR] = _record("Open", [_erp_line("I-2374-A", 10)])
        answers[ACU_ONLY_NBR] = _record("Open", [_erp_line("I-2374-B", 5)])
        read_calls.clear()
        find_calls.clear()
        result = refresh_plan_release_readbacks()
        # Four Acumatica numbers are eligible: the two seeded above
        # and the raw and pending rows from the phases before.
        assert result == {"checked": 4, "updated": 4}
        assert find_calls == []
        assert read_calls == [
            [ACU_ONLY_NBR, "PO2374-PENDING-DEFAULT", "PO2374-RAW", SHARED_NBR]
        ]

        acu_shared = _row_by_origin("2374-acu-shared")
        assert acu_shared["erp_status"] == "Open"
        assert acu_shared["erp_lines"] == answers[SHARED_NBR]["lines"]
        assert acu_shared["erp_checked_at"] is not None
        odoo_shared = _row_by_origin("2374-odoo-shared")
        assert odoo_shared["erp_status"] is None
        assert odoo_shared["erp_lines"] is None
        assert odoo_shared["erp_checked_at"] is None
        assert _row_by_origin("2374-odoo-only")["erp_status"] is None
        closed = _row_by_origin("2374-acu-closed")
        assert closed["erp_status"] == "Closed"
        assert closed["erp_checked_at"] is None
        assert _row_by_origin("2374-acu-only")["erp_status"] == "Open"

        # -- 4. Storing Acumatica answers never touches Odoo rows. ----
        seed("2374-acu-miss", order_nbr="PO2374-MISS", source_system="acumatica")
        seed(
            "2374-odoo-miss",
            order_nbr="PO2374-MISS",
            source_system="odoo",
            erp_status="Open",
        )
        odoo_origins.append("2374-odoo-miss")
        assert repo.mark_erp_readbacks({}, requested=["PO2374-MISS"]) == 1
        assert _row_by_origin("2374-acu-miss")["erp_status"] == "Missing"
        odoo_miss = _row_by_origin("2374-odoo-miss")
        assert odoo_miss["erp_status"] == "Open"
        assert odoo_miss["erp_checked_at"] is None

        seed("2374-acu-found2", order_nbr="PO2374-FOUND2", source_system="acumatica")
        seed("2374-odoo-found2", order_nbr="PO2374-FOUND2", source_system="odoo")
        odoo_origins.append("2374-odoo-found2")
        found2_lines = [_erp_line("I-2374-F", 2)]
        assert (
            repo.mark_erp_readbacks(
                {"PO2374-FOUND2": _record("Completed", found2_lines)}
            )
            == 1
        )
        assert _row_by_origin("2374-acu-found2")["erp_status"] == "Completed"
        assert _row_by_origin("2374-odoo-found2")["erp_status"] is None

        # -- 5. Unanswered attempts: Acumatica tags only. -------------
        seed(
            "2374-acu-unanswered",
            outcome="pending",
            order_nbr=None,
            source_system="acumatica",
            lines=[_released_line("I-2374-U", 4)],
        )
        seed(
            "2374-odoo-unanswered",
            outcome="pending",
            order_nbr=None,
            source_system="odoo",
            lines=[_released_line("I-2374-U", 4)],
        )
        odoo_origins.append("2374-odoo-unanswered")
        seed("2374-acu-named", order_nbr="PO2374-ALREADY", source_system="acumatica")
        seed("2374-odoo-named", order_nbr="PO2374-FOUND", source_system="odoo")
        odoo_origins.append("2374-odoo-named")
        found_by_origin.clear()
        found_by_origin["2374-acu-unanswered"] = [
            _found_order("PO2374-ALREADY", "Open", [_erp_line("I-2374-U", 4)]),
            _found_order("PO2374-FOUND", "Open", [_erp_line("I-2374-U", 4)]),
        ]
        find_calls.clear()
        assert find_unanswered_orders() == 1
        assert find_calls == [["2374-acu-unanswered"]]
        attempt = _row_by_origin("2374-acu-unanswered")
        assert attempt["outcome"] == "created"
        assert attempt["order_nbr"] == "PO2374-FOUND"
        assert attempt["erp_status"] == "Open"
        odoo_attempt = _row_by_origin("2374-odoo-unanswered")
        assert odoo_attempt["outcome"] == "pending"
        assert odoo_attempt["order_nbr"] is None
        assert odoo_attempt["erp_checked_at"] is None
        assert _row_by_origin("2374-odoo-named")["erp_status"] is None

        # -- 6. Tracking: Acumatica orders only, one row per number. --
        # The origin-based reads likewise see Acumatica rows only:
        # an Odoo release under the same origin neither holds the
        # tag nor contributes its snapshot.
        seed(
            "2374-shared-origin",
            order_nbr="PO2374-ORIG-ACU",
            source_system="acumatica",
            lines=[_released_line("I-2374-O", 1)],
        )
        seed(
            "2374-shared-origin",
            order_nbr="PO2374-ORIG-ODOO",
            source_system="odoo",
            lines=[_released_line("I-2374-O", 9)],
        )
        odoo_origins.append("2374-shared-origin")
        assert repo.orders_by_origin("2026-11")["2374-shared-origin"] == (
            "PO2374-ORIG-ACU"
        )
        snapshots = repo.list_snapshots_for_origins(["2374-shared-origin"])
        assert snapshots["2374-shared-origin"] == [[_released_line("I-2374-O", 1)]]

        expected = {
            row["order_nbr"]
            for row in repo.list_newest(source_system="acumatica")
            if row["outcome"] in ("created", "exists") and row["order_nbr"]
        }
        read_calls.clear()
        find_calls.clear()
        tracking = release_tracking(today=date.today())
        assert "erp_error" not in tracking
        assert len(read_calls) == 1
        assert set(read_calls[0]) == expected
        assert ODOO_ONLY_NBR not in read_calls[0]
        assert {order["order_nbr"] for order in tracking["orders"]} == expected
        [shared_order] = [
            order for order in tracking["orders"] if order["order_nbr"] == SHARED_NBR
        ]
        assert shared_order["site_code"] == "154"
        assert shared_order["supplier_code"] == "SUP2374-ACU"
        assert _row_by_origin("2374-odoo-shared")["erp_status"] is None
        assert _row_by_origin("2374-odoo-only")["erp_status"] is None

        # The audit still lists every release, Odoo's included.
        admin = TestClient(app, headers={"Authorization": f"Bearer {admin_token}"})
        response = admin.get("/api/aggregate/release/audit")
        assert response.status_code == 200, response.text
        audit_nbrs = {row["order_nbr"] for row in response.json()}
        assert SHARED_NBR in audit_nbrs
        assert ODOO_ONLY_NBR in audit_nbrs

        # -- 7. Downgrade refuses while an Odoo row is stored. --------
        with pytest.raises(Exception):
            alembic_command.downgrade(_alembic_config(), PREVIOUS_REVISION)
        assert _column_info() is not None
        assert _row_by_origin("2374-odoo-shared")["source_system"] == "odoo"

        # With only Acumatica rows left, the downgrade drops the
        # column and the upgrade restores it on the old rows.
        conn = get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "DELETE FROM plan_releases WHERE origin = ANY(%s)",
                    (odoo_origins,),
                )
            conn.commit()
        finally:
            conn.close()
        alembic_command.downgrade(_alembic_config(), PREVIOUS_REVISION)
        assert _column_info() is None
        conn = get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT count(*) FROM plan_releases WHERE origin = %s",
                    ("2374-acu-shared",),
                )
                assert cur.fetchone()[0] == 1
            conn.commit()
        finally:
            conn.close()
        alembic_command.upgrade(_alembic_config(), "head")
        assert _column_info() is not None
        assert _row_by_origin("2374-acu-shared")["source_system"] == "acumatica"

        _raw_insert("2374-after-upgrade", "PO2374-AFTER", _OMITTED)
        all_origins.append("2374-after-upgrade")
        assert _row_by_origin("2374-after-upgrade")["source_system"] == "acumatica"
    finally:
        with contextlib.suppress(Exception):
            alembic_command.upgrade(_alembic_config(), "head")
        try:
            conn = get_connection()
            try:
                with conn.cursor() as cur:
                    for origin in all_origins:
                        delete_release_rows(cur, origin=origin)
                conn.commit()
            finally:
                conn.close()
        except Exception:
            pass


def _exists(origin: str) -> bool:
    with get_cursor() as cur:
        cur.execute("SELECT count(*) FROM plan_releases WHERE origin = %s", (origin,))
        return cur.fetchone()["count"] > 0


def _by_id(rows: list[dict], row_id: int) -> dict:
    for row in rows:
        if row["id"] == row_id:
            return row
    raise AssertionError(f"row {row_id} not in list_newest()")
