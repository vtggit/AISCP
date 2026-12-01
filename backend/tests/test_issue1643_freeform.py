"""Issue #1643 proof: the four best-effort reads log their failure.

Everything runs against the test database.  One failed parameter
writeback is seeded so the list answers a row — that is what makes
the stockout decisions read run, under ``include_proposal``.  The
three reads ``GET /api/exceptions`` makes best effort are failed in
turn by the repository methods they call being replaced with a
raiser, and the fourth is failed by the rule it runs,
``_row_proposal``, being replaced.  Proved, from the logs at
WARNING from the module's own logger, that each failed read still
answers exactly what it answers today — ``{}`` for the
acknowledgements and first-seen dates, None for the stockout
decisions and the proposal — and logs exactly one warning naming
the read and the exception's class, never its message: the record
carries no exc_info, and no log record carries the raised "secret
detail".  With no fault, none of the four warnings is logged.
"""

import logging
from datetime import date

import app.api.exceptions as exceptions_api
from app.repositories.parameter_writebacks_postgres_repository import (
    ParameterWritebacksPostgresRepository,
)

# The one warning each failed read logs, in the words the proof
# expects.
EXPECTED_WARNINGS = {
    "acks": "exceptions: best-effort read acks failed: RuntimeError",
    "first_seen": "exceptions: best-effort read first_seen failed: RuntimeError",
    "stockout_decisions": (
        "exceptions: best-effort read stockout_decisions failed: RuntimeError"
    ),
    "proposal": "exceptions: best-effort read proposal failed: RuntimeError",
}


def _raise(*args, **kwargs) -> None:
    raise RuntimeError("secret detail")


def _module_warnings(caplog) -> list[logging.LogRecord]:
    """The WARNING records the module's own logger logged: the
    level and the logger the proof pins the warning to, and the
    record itself for its exc_info."""
    return [
        record
        for record in caplog.records
        if record.levelno == logging.WARNING and record.name == exceptions_api.__name__
    ]


def test_issue1643_freeform(client, monkeypatch, caplog) -> None:
    caplog.set_level(logging.WARNING)
    # The session's Alembic upgrade runs fileConfig(alembic.ini),
    # whose disable_existing_loggers default disables every logger
    # that existed when it ran — the module's among them — and a
    # disabled logger emits no record at all, so caplog would see
    # nothing the reads log.  The flag is lifted for the test and
    # restored with the monkeypatch.
    monkeypatch.setattr(logging.getLogger(exceptions_api.__name__), "disabled", False)

    # The row the list answers while the stockout decisions read is
    # made to run: a failed writeback within the window.
    writebacks = ParameterWritebacksPostgresRepository()
    writebacks.insert(
        item_code="ITEM-1643",
        site_code="154",
        source_system="acumatica",
        requested_reorder_point=1.0,
        requested_max_qty=2.0,
        outcome="failed",
        error="the writeback was refused",
        written_by="test",
    )

    # The three reads the route makes, failed in turn: the list
    # still answers 200 and logs exactly the one warning naming the
    # read, never the raised message.
    scenarios = (
        ("acks", "_exception_acks_repo", "list", "/api/exceptions"),
        ("first_seen", "_exception_first_seen_repo", "list", "/api/exceptions"),
        (
            "stockout_decisions",
            "_stockout_decisions_repo",
            "current_all",
            "/api/exceptions?include_proposal=true",
        ),
    )
    for name, repo_attr, method, url in scenarios:
        with monkeypatch.context() as patch:
            patch.setattr(getattr(exceptions_api, repo_attr), method, _raise)
            response = client.get(url)
            assert response.status_code == 200, response.text
            if name == "stockout_decisions":
                # The read answered None: the row's proposal is null.
                rows = response.json()["rows"]
                assert len(rows) == 1 and rows[0]["proposal"] is None, rows
            records = _module_warnings(caplog)
            assert [record.getMessage() for record in records] == [
                EXPECTED_WARNINGS[name]
            ], records
            assert all(record.exc_info is None for record in records), records
            assert not any(
                "secret detail" in record.getMessage() for record in caplog.records
            ), caplog.records
            caplog.clear()

    # The fourth read, called directly with its rule made to raise:
    # it answers None and logs the same one warning.
    with monkeypatch.context() as patch:
        patch.setattr(exceptions_api, "_row_proposal", _raise)
        row = exceptions_api.ExceptionRow(
            kind="erp_push_failed",
            severity="high",
            key="erp_push_failed:1643",
            title="Failed ERP push",
            detail="push to acumatica failed",
            view="#/writeback",
            detected_on=date(2026, 11, 30),
        )
        assert exceptions_api._ack_proposal(row) is None
        records = _module_warnings(caplog)
        assert [record.getMessage() for record in records] == [
            EXPECTED_WARNINGS["proposal"]
        ], records
        assert all(record.exc_info is None for record in records), records
        assert not any(
            "secret detail" in record.getMessage() for record in caplog.records
        ), caplog.records
        caplog.clear()

    # No fault: none of the four warnings is logged.
    response = client.get("/api/exceptions", params={"include_proposal": "true"})
    assert response.status_code == 200, response.text
    assert not any(
        record.getMessage().startswith("exceptions: best-effort read")
        for record in caplog.records
    ), caplog.records
