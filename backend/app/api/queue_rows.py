"""Row helpers shared by the excess, drift and stockout list routes:
the rows enriched with their current decisions, whether a row's
current decision leaves the row out of the default list, and the item
descriptions read once per request.
"""

from collections.abc import Callable
from datetime import UTC, datetime

from pydantic import BaseModel

from app.repositories.inventory_items_postgres_repository import (
    InventoryItemPostgresRepository,
)


def enriched_rows(
    rows: list[dict],
    current_decisions: list[dict],
    decision_model: type[BaseModel],
    decision_lapsed: Callable[[dict, dict], bool],
) -> list[tuple[dict, bool]]:
    """Attach each row's current decision to the row.

    Returns ``(row, hidden)`` pairs in the rows' order: the row dict
    gains ``decision`` (the row's current decision from
    ``current_decisions``, matched to the row by ``item_code`` and
    ``site_code``, validated by ``decision_model`` — or null when the
    item-site has none) and ``decision_lapsed``, and ``hidden`` says
    whether the default list leaves the row out.  A row with a
    decision gets ``decision_lapsed`` from
    ``decision_lapsed(row, decision)``; a row without one is false and
    never asks.
    """
    current = {
        (decision["item_code"], decision["site_code"]): decision
        for decision in current_decisions
    }
    pairs: list[tuple[dict, bool]] = []
    for row in rows:
        decision = current.get((row["item_code"], row["site_code"]))
        lapsed = decision_lapsed(row, decision) if decision is not None else False
        pairs.append(
            (
                {
                    **row,
                    "decision": (
                        decision_model.model_validate(decision)
                        if decision is not None
                        else None
                    ),
                    "decision_lapsed": lapsed,
                },
                decision_hides_row(decision, lapsed),
            )
        )
    return pairs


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
