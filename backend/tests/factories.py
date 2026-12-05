"""Seeders for the rows the freeform proofs write and delete.

The module holds one seeder per planning table a proof seeds —
``item_sites``, ``demand_events``, ``lead_time_observations`` and
``on_hand`` — and ``delete_seeded``, which removes a proof's rows
again.  Each seeder writes through the caller's open cursor, its first
argument, and does not commit: the caller owns the transaction and
commits when its seeding is done.

Every seeder takes the proof's ``tag`` keyword-only, with no default,
and stamps it into each row's id — and into the row's ``business_key``
where the table has one.  The tag is how a proof keeps its rows apart
from every other test's: it locates them, and ``delete_seeded`` deletes
exactly the rows carrying it, from all four tables.

The item, site and supplier codes are the caller's: an item-site, like
an on-hand row, is unique by its item and site, so a proof seeds codes
no other proof uses.
"""

from collections.abc import Iterable, Mapping
from datetime import date, datetime

# The tables the seeders write, and the id prefix each seeder stamps
# into its rows, in the order ``delete_seeded`` works through them.
_SEEDER_TABLES = (
    ("item_sites", "id-is-"),
    ("demand_events", "id-de-"),
    ("lead_time_observations", "id-lt-"),
    ("on_hand", "id-oh-"),
)


def insert_item_site(
    cur,
    item_code: str,
    site_code: str,
    *,
    tag: str,
    unit_cost: float | None = None,
    reorder_point: float | None = None,
    safety_stock: float | None = None,
    max_qty: float | None = None,
    order_qty: float | None = None,
    master_lead_time_days: float | None = None,
    source_system: str = "test",
) -> str:
    """Store one item_sites row stamped with the tag and return its id."""
    row_id = f"id-is-{tag}-{item_code}-{site_code}"
    cur.execute(
        "INSERT INTO item_sites "
        "(id, item_code, site_code, unit_cost, reorder_point, safety_stock, "
        "max_qty, order_qty, master_lead_time_days, source_system) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
        (
            row_id,
            item_code,
            site_code,
            unit_cost,
            reorder_point,
            safety_stock,
            max_qty,
            order_qty,
            master_lead_time_days,
            source_system,
        ),
    )
    return row_id


def insert_demand_events(
    cur,
    item_code: str,
    site_code: str,
    daily: Mapping[date, float],
    *,
    tag: str,
    event_type: str = "shipment",
    source_system: str = "test",
) -> int:
    """Store one demand_events row per day of ``daily`` — a mapping from a
    date to that day's quantity — in date order, and return the number of
    rows stored."""
    stored = 0
    for day in sorted(daily):
        day_iso = day.isoformat()
        cur.execute(
            "INSERT INTO demand_events "
            "(id, business_key, item_code, site_code, quantity, occurred_on, "
            "event_type, source_system) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
            (
                f"id-de-{tag}-{item_code}-{site_code}-{day_iso}",
                f"de-{tag}-{item_code}-{site_code}-{day_iso}",
                item_code,
                site_code,
                daily[day],
                day,
                event_type,
                source_system,
            ),
        )
        stored += 1
    return stored


def insert_lead_times(
    cur,
    item_code: str,
    spans: Iterable[tuple[date, date]],
    *,
    tag: str,
    supplier_code: str,
    site_code: str | None = None,
    source_system: str = "test",
) -> int:
    """Store one lead_time_observations row per ``(ordered_on, received_on)``
    span of ``spans``, numbered from 0 in the order given, and return the
    number of rows stored.

    ``lead_time_days`` is never written: the database computes it from
    the two dates.
    """
    stored = 0
    for n, (ordered_on, received_on) in enumerate(spans):
        cur.execute(
            "INSERT INTO lead_time_observations "
            "(id, business_key, supplier_code, item_code, site_code, "
            "ordered_on, received_on, source_system) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
            (
                f"id-lt-{tag}-{item_code}-{supplier_code}-{n}",
                f"lt-{tag}-{item_code}-{supplier_code}-{n}",
                supplier_code,
                item_code,
                site_code,
                ordered_on,
                received_on,
                source_system,
            ),
        )
        stored += 1
    return stored


def insert_on_hand(
    cur,
    item_code: str,
    site_code: str,
    quantity: float,
    as_of: datetime,
    *,
    tag: str,
    source_system: str = "test",
) -> str:
    """Store one on_hand row stamped with the tag and return its id."""
    row_id = f"id-oh-{tag}-{item_code}-{site_code}"
    cur.execute(
        "INSERT INTO on_hand "
        "(id, item_code, site_code, quantity_on_hand, as_of, source_system) "
        "VALUES (%s, %s, %s, %s, %s, %s)",
        (row_id, item_code, site_code, quantity, as_of, source_system),
    )
    return row_id


def delete_seeded(cur, *, tag: str) -> int:
    """Delete the rows the seeders stamped with ``tag`` — from all four
    tables — and return the number of rows deleted."""
    escaped = tag.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    deleted = 0
    for table, prefix in _SEEDER_TABLES:
        cur.execute(
            "DELETE FROM " + table + " WHERE id LIKE %s ESCAPE '\\'",
            (f"{prefix}{escaped}-%",),
        )
        deleted += cur.rowcount
    return deleted
