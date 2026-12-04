"""Row helpers shared by the excess, drift and stockout list routes:
whether a row's current decision leaves the row out of the default
list, and the item descriptions read once per request.
"""

from datetime import UTC, datetime

from app.repositories.inventory_items_postgres_repository import (
    InventoryItemPostgresRepository,
)


def decision_hides_row(decision: dict | None, lapsed: bool) -> bool:
    """Whether the default list (``include_decided`` false) leaves the
    row out.  Only a not-yet-lapsed dismissal and a snooze whose
    ``snooze_until`` is after today (the server's UTC date) hide their
    row; accepted, lapsed, undecided, and snoozed-until-today-or-earlier
    rows stay listed."""
    if decision is None:
        return False
    kind = decision["decision"]
    if kind == "dismissed":
        return not lapsed
    if kind == "snoozed":
        snooze_until = decision["snooze_until"]
        return snooze_until is not None and snooze_until > datetime.now(UTC).date()
    return False


def item_descriptions() -> dict[str, str | None]:
    """One inventory_items read per request, keyed by item_code.

    The value is the item's stored description (null when it is
    null), so a row's item missing from the read model looks up to
    null rather than failing the request.
    """
    return {
        item["item_code"]: item.get("description")
        for item in InventoryItemPostgresRepository().list_all()
    }
