"""Seeders for the rows the freeform proofs write and delete.

The module holds one seeder per table a proof seeds —
``item_sites``, ``planner_decisions``, ``demand_events``,
``ddmrp_buffers``, ``lead_time_observations``, ``on_hand``,
``open_purchase_lines``, ``suppliers``, ``plan_releases``,
``transfer_releases`` and ``parameter_writebacks`` — and
``delete_seeded`` / ``delete_release_rows``, which remove a proof's
rows again.  Each seeder writes through the caller's open cursor, its
first argument, and does not commit: the caller owns the transaction
and commits when its seeding is done.

Every seeder takes the proof's ``tag`` keyword-only, with no default,
and stamps it into each row's id — and into the row's ``business_key``
where the table has one — and, for the one table that has neither
(``ddmrp_buffers``), into the row's ``designated_by``.  The tag is how
a proof keeps its rows apart from every other test's: it locates them,
and ``delete_seeded`` deletes exactly the rows carrying it, from all
eight tables.
The release seeders take the proof's ``origin`` keyword-only the same
way and stamp it into the row's origin column — the release tables'
ids are identity columns a seeder cannot stamp — and
``delete_release_rows`` deletes exactly the rows carrying it, from
both release tables.

The item, site and supplier codes are the caller's: an item-site, like
an on-hand row, is unique by its item and site, so a proof seeds codes
no other proof uses.
"""

import json
import uuid
from collections.abc import Iterable, Mapping
from datetime import date, datetime

# The tables the seeders write, and the id prefix each seeder stamps
# into its rows (the column it stamps, ``id`` except for
# ``ddmrp_buffers``, whose rows have no id), in the order
# ``delete_seeded`` works through them.
_SEEDER_TABLES = (
    ("item_sites", "id-is-", "id"),
    ("planner_decisions", "id-pd-", "id"),
    ("demand_events", "id-de-", "id"),
    ("ddmrp_buffers", "id-buf-", "designated_by"),
    ("lead_time_observations", "id-lt-", "id"),
    ("on_hand", "id-oh-", "id"),
    ("open_purchase_lines", "id-ol-", "id"),
    ("suppliers", "id-sup-", "id"),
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


def insert_planner_decision(
    cur,
    item_code: str,
    site_code: str,
    decision: str,
    *,
    tag: str,
    as_of: date,
    recommended_reorder_point_units: int,
    current_reorder_point: float | None = None,
    money_at_stake: float | None = None,
    reason: str | None = None,
    snooze_until: date | None = None,
    decided_by: str = "seeder",
    decided_by_name: str | None = None,
    decided_at: str | None = None,
) -> str:
    """Store one planner_decisions row stamped with the tag and return
    its id.

    ``decided_at`` is stored exactly as given — a timezone-aware
    timestamp string or datetime — and left to the column's server
    default (now()) when None.
    """
    row_id = f"id-pd-{tag}-{item_code}-{site_code}"
    columns = [
        "id",
        "item_code",
        "site_code",
        "decision",
        "reason",
        "snooze_until",
        "as_of",
        "recommended_reorder_point_units",
        "current_reorder_point",
        "money_at_stake",
        "decided_by",
        "decided_by_name",
    ]
    values = [
        row_id,
        item_code,
        site_code,
        decision,
        reason,
        snooze_until,
        as_of,
        recommended_reorder_point_units,
        current_reorder_point,
        money_at_stake,
        decided_by,
        decided_by_name,
    ]
    if decided_at is not None:
        columns.append("decided_at")
        values.append(decided_at)
    cur.execute(
        "INSERT INTO planner_decisions ("
        + ", ".join(columns)
        + ") VALUES ("
        + ", ".join(["%s"] * len(columns))
        + ")",
        values,
    )
    return row_id


def insert_ddmrp_buffer(
    cur,
    item_code: str,
    site_code: str,
    *,
    tag: str,
    designated_by: str | None = None,
    designated_by_name: str | None = None,
    note: str | None = None,
) -> tuple[str, str]:
    """Store one ddmrp_buffers designation stamped with the tag and
    return its (item_code, site_code) key.

    The table keys on the pair and has no id or business_key to
    stamp, so the tag goes into ``designated_by`` (a seeder subject,
    never a token) — ``delete_seeded`` removes the row by it.
    """
    cur.execute(
        "INSERT INTO ddmrp_buffers (item_code, site_code, designated_by, "
        "designated_by_name, note) VALUES (%s, %s, %s, %s, %s)",
        (
            item_code,
            site_code,
            designated_by or f"id-buf-{tag}",
            designated_by_name,
            note,
        ),
    )
    return item_code, site_code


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
    the two dates.  A row's id and business key carry the site when one
    is given, so one item and supplier can have spans at several sites
    under one tag.
    """
    site_part = f"-{site_code}" if site_code is not None else ""
    stored = 0
    for n, (ordered_on, received_on) in enumerate(spans):
        cur.execute(
            "INSERT INTO lead_time_observations "
            "(id, business_key, supplier_code, item_code, site_code, "
            "ordered_on, received_on, source_system) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
            (
                f"id-lt-{tag}-{item_code}-{supplier_code}{site_part}-{n}",
                f"lt-{tag}-{item_code}-{supplier_code}{site_part}-{n}",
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


def insert_open_purchase_line(
    cur,
    item_code: str,
    site_code: str,
    business_key: str,
    *,
    tag: str,
    supplier_code: str | None = None,
    order_type: str = "po",
    open_units: float,
    promised_on: date | None = None,
    ordered_on: date | None = None,
    as_of: datetime,
    source_system: str | None = "test",
    order_nbr: str | None = None,
) -> str:
    """Store one open_purchase_lines row stamped with the tag and
    return its id.

    The id is stamped from the row's ``business_key`` — the table's
    own unique column — so a proof's lines stay apart by the tag
    alone.  ``order_nbr`` is the stored order number, null when the
    row carries none; ``source_system`` is null for a legacy row
    with no stamp.
    """
    row_id = f"id-ol-{tag}-{business_key}"
    cur.execute(
        "INSERT INTO open_purchase_lines (id, business_key, item_code, "
        "site_code, supplier_code, order_type, order_nbr, open_units, "
        "promised_on, ordered_on, as_of, source_system) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
        (
            row_id,
            business_key,
            item_code,
            site_code,
            supplier_code,
            order_type,
            order_nbr,
            open_units,
            promised_on,
            ordered_on,
            as_of,
            source_system,
        ),
    )
    return row_id


def insert_supplier(
    cur,
    supplier_code: str,
    *,
    tag: str,
    vendor_code: str | None = None,
    name: str | None = None,
    status: str | None = None,
    source_system: str = "test",
) -> str:
    """Store one suppliers row stamped with the tag and return its
    id.  ``name`` is null for a supplier the read model holds
    without one."""
    row_id = f"id-sup-{tag}-{supplier_code}"
    cur.execute(
        "INSERT INTO suppliers (id, supplier_code, vendor_code, name, "
        "status, source_system) VALUES (%s, %s, %s, %s, %s, %s)",
        (row_id, supplier_code, vendor_code, name, status, source_system),
    )
    return row_id


def delete_seeded(cur, *, tag: str) -> int:
    """Delete the rows the seeders stamped with ``tag`` — from all
    eight tables — and return the number of rows deleted."""
    escaped = tag.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    deleted = 0
    for table, prefix, column in _SEEDER_TABLES:
        cur.execute(
            "DELETE FROM " + table + " WHERE " + column + " LIKE %s ESCAPE '\\'",
            (f"{prefix}{escaped}-%",),
        )
        deleted += cur.rowcount
    return deleted


def insert_plan_release(
    cur,
    month: str,
    site_code: str,
    supplier_code: str,
    lines: list[dict],
    *,
    origin: str,
    order_nbr: str | None = None,
    outcome: str = "created",
    erp_status: str | None = None,
    erp_lines: list[dict] | None = None,
    erp_checked_at: datetime | str | None = None,
    created_at: datetime | str | None = None,
    updated_at: datetime | str | None = None,
    value: float | None = None,
    actor: str = "test",
    error: str | None = None,
    warehouse_code: str | None = None,
    vendor_code: str | None = None,
    source_system: str = "acumatica",
    erp_order_nbr: str | None = None,
) -> None:
    """Store one plan_releases row under the proof's own origin.

    ``order_nbr`` is null without one and ``erp_status`` until the
    ERP reads the order back: the read the row answers to decides
    which rows it takes from the table.  ``erp_lines`` is the
    order's lines as the ERP last returned them — null until the
    readback stores them, whatever ``erp_status`` is — and
    ``erp_checked_at`` the instant that readback was stored, null
    until then; ``created_at`` the instant the release row was
    written, left to the column's now() default without one.
    ``updated_at`` the instant the row was last updated, likewise
    left to the default without one.
    ``value`` is the sum of the lines' stored values when None.
    ``error``, ``warehouse_code`` and ``vendor_code`` are null
    until the release settles one.
    ``source_system`` is the ERP holding the order: ``'acumatica'``
    or ``'odoo'``, ``'acumatica'`` by default.
    ``erp_order_nbr`` is the number of the order that currently
    carries the release's lines, null until a readback stores one;
    ``order_nbr`` stays the number the release was created with.
    """
    if value is None:
        value = 0.0
        for line in lines:
            line_value = line.get("value") if isinstance(line, dict) else None
            if not isinstance(line_value, bool) and isinstance(
                line_value, (int, float)
            ):
                value += float(line_value)
    columns = [
        "month",
        "site_code",
        "supplier_code",
        "origin",
        "order_nbr",
        "warehouse_code",
        "vendor_code",
        "outcome",
        "error",
        "line_count",
        "value",
        "lines",
        "actor",
        "erp_status",
        "erp_lines",
        "source_system",
        "erp_order_nbr",
    ]
    values = [
        month,
        site_code,
        supplier_code,
        origin,
        order_nbr,
        warehouse_code,
        vendor_code,
        outcome,
        error,
        len(lines),
        value,
        json.dumps(lines),
        actor,
        erp_status,
        json.dumps(erp_lines) if erp_lines is not None else None,
        source_system,
        erp_order_nbr,
    ]
    if erp_checked_at is not None:
        columns.append("erp_checked_at")
        values.append(erp_checked_at)
    if created_at is not None:
        columns.append("created_at")
        values.append(created_at)
    if updated_at is not None:
        columns.append("updated_at")
        values.append(updated_at)
    cur.execute(
        "INSERT INTO plan_releases (" + ", ".join(columns) + ") "
        "VALUES (" + ", ".join(["%s"] * len(columns)) + ")",
        values,
    )


def insert_transfer_release(
    cur,
    from_site_code: str,
    to_site_code: str,
    lines: list[dict],
    *,
    origin: str,
    reference_nbr: str | None = None,
    outcome: str = "created",
    erp_status: str | None = None,
    erp_status_checked_at: datetime | str | None = None,
    created_at: datetime | str | None = None,
    updated_at: datetime | str | None = None,
    actor: str = "test",
    actor_name: str | None = None,
) -> None:
    """Store one transfer_releases row under the proof's own origin.

    ``reference_nbr`` is null without one and ``erp_status`` until the
    ERP reads the order back: the read the row answers to decides
    which rows it takes from the table.  ``erp_status_checked_at``
    the instant that readback was stored, null until then;
    ``created_at`` and ``updated_at`` the instants the row was
    written and last updated, each left to the column's now()
    default without one.
    """
    columns = [
        "origin",
        "from_site_code",
        "to_site_code",
        "reference_nbr",
        "outcome",
        "line_count",
        "lines",
        "actor",
        "actor_name",
        "erp_status",
    ]
    values = [
        origin,
        from_site_code,
        to_site_code,
        reference_nbr,
        outcome,
        len(lines),
        json.dumps(lines),
        actor,
        actor_name,
        erp_status,
    ]
    if erp_status_checked_at is not None:
        columns.append("erp_status_checked_at")
        values.append(erp_status_checked_at)
    if created_at is not None:
        columns.append("created_at")
        values.append(created_at)
    if updated_at is not None:
        columns.append("updated_at")
        values.append(updated_at)
    cur.execute(
        "INSERT INTO transfer_releases (" + ", ".join(columns) + ") "
        "VALUES (" + ", ".join(["%s"] * len(columns)) + ")",
        values,
    )


def delete_release_rows(cur, *, origin: str) -> int:
    """Delete the plan_releases and transfer_releases rows under one
    origin — the proof's own — and return the number of rows deleted."""
    deleted = 0
    for table in ("plan_releases", "transfer_releases"):
        cur.execute("DELETE FROM " + table + " WHERE origin = %s", (origin,))
        deleted += cur.rowcount
    return deleted


def insert_parameter_writeback(
    cur,
    item_code: str,
    site_code: str,
    *,
    tag: str,
    source_system: str,
    requested_reorder_point: float,
    requested_max_qty: float,
    error: str | None = None,
    outcome: str = "failed",
    basis: str = "decision",
    written_by: str = "seeder",
) -> str:
    """Store one parameter_writebacks row and return its id.

    The id is a fresh uuid: the table's id column holds 36
    characters, so the tag cannot be stamped into it; the row is
    located by its item and site instead.  ``written_at`` is left
    to the column's now() default.
    """
    row_id = str(uuid.uuid4())
    cur.execute(
        "INSERT INTO parameter_writebacks "
        "(id, item_code, site_code, source_system, basis, "
        "requested_reorder_point, requested_max_qty, outcome, error, "
        "written_by) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
        (
            row_id,
            item_code,
            site_code,
            source_system,
            basis,
            requested_reorder_point,
            requested_max_qty,
            outcome,
            error,
            written_by,
        ),
    )
    return row_id
