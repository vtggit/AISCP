"""Issue #1745 proof: the five stored-system-settings readers share one read.

The shared name — ``_stored_system_settings`` of
``app.api.ddmrp``, ``app.recommend.reorder``,
``app.recommend.supplier_risk``, ``app.sop.review`` and
``app.supply.standing_release`` is
``app.repositories.settings_postgres_repository.stored_system_settings``
itself.

The read — with the settings table empty it answers ``{}``; after two
system settings are stored through
``SettingsPostgresRepository.store`` — ``ddmrp.adu_window_days`` 30
and ``erp.reporting_currency`` "EUR" — plus a user setting under the
first key, it answers exactly the two system values, the user value
never.

One query — with the repository module's ``get_cursor`` wrapped to
count, one call opens one cursor.

The proof empties the settings table at its start and again at its
end.
"""

from app.api import ddmrp
from app.db.connection import get_connection
from app.recommend import reorder, supplier_risk
from app.repositories import settings_postgres_repository
from app.repositories.settings_postgres_repository import (
    SettingsPostgresRepository,
    stored_system_settings,
)
from app.sop import review
from app.supply import standing_release

ADU_WINDOW_KEY = "ddmrp.adu_window_days"
CURRENCY_KEY = "erp.reporting_currency"


def _empty_settings_tables() -> None:
    """The proof's slate: no stored setting and no audit row."""
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM settings_changes")
            cur.execute("DELETE FROM settings")
        conn.commit()
    finally:
        conn.close()


def test_issue1745_freeform(monkeypatch) -> None:
    # --- The shared name: every module's reader is the shared one.
    for module in (ddmrp, reorder, supplier_risk, review, standing_release):
        assert (
            module._stored_system_settings
            is settings_postgres_repository.stored_system_settings
        )

    # --- The read: an empty table answers {}, then the two stored
    #     system values past the user value under the first key.
    _empty_settings_tables()
    assert stored_system_settings() == {}

    repo = SettingsPostgresRepository()
    repo.store(
        scope="system",
        owner="",
        key=ADU_WINDOW_KEY,
        value=30,
        updated_by="dev-admin-1",
        updated_by_name="Admin",
        old_value=None,
    )
    repo.store(
        scope="system",
        owner="",
        key=CURRENCY_KEY,
        value="EUR",
        updated_by="dev-admin-1",
        updated_by_name="Admin",
        old_value=None,
    )
    repo.store(
        scope="user",
        owner="dev-user-1",
        key=ADU_WINDOW_KEY,
        value=14,
        updated_by="dev-user-1",
        updated_by_name="User",
        old_value=None,
    )
    assert stored_system_settings() == {
        ADU_WINDOW_KEY: 30,
        CURRENCY_KEY: "EUR",
    }

    # --- One query: one call opens one cursor.
    opened = []
    real_get_cursor = settings_postgres_repository.get_cursor

    def counting_get_cursor():
        opened.append(None)
        return real_get_cursor()

    monkeypatch.setattr(settings_postgres_repository, "get_cursor", counting_get_cursor)
    assert stored_system_settings() == {
        ADU_WINDOW_KEY: 30,
        CURRENCY_KEY: "EUR",
    }
    assert len(opened) == 1

    # --- The proof leaves the settings table as it found it: empty.
    _empty_settings_tables()
