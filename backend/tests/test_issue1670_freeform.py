"""Issue #1670 proof: the migration leaves the host process's loggers on.

The session fixture runs Alembic in this very process, and
``migrations/env.py`` configures its logging from ``alembic.ini`` along
the way.  That setup must leave the loggers the process already carries
working: ``app.auth.security`` among them, so the empty-token warning
still reaches a handler after the migration has run — with nothing
re-enabled by hand in the proof.
"""

import logging

from app.auth.security import validate_token

SECURITY_LOGGER = "app.auth.security"


def test_issue1670_freeform(client, caplog):
    # The client fixture pulled in the session's migration, so the app
    # is up behind it.
    assert client.get("/api/health").status_code == 200

    # The migration's logging setup left the process's loggers working:
    # the security logger among them, and no app logger disabled at all.
    assert logging.getLogger(SECURITY_LOGGER).disabled is False
    disabled_app_loggers = sorted(
        name
        for name, log in logging.Logger.manager.loggerDict.items()
        if isinstance(log, logging.Logger)
        and log.disabled
        and name.split(".", 1)[0] == "app"
    )
    assert disabled_app_loggers == []

    # The empty token is still rejected, and its warning survives the
    # migration's logging setup.
    caplog.set_level(logging.WARNING)
    before = len(caplog.records)
    assert validate_token("") is None
    logged = [
        record.getMessage()
        for record in caplog.records[before:]
        if record.name == SECURITY_LOGGER
    ]
    assert logged == ["auth: missing or empty token"]
