"""The released orders that still wait for approval in the ERP.

``waiting_orders`` answers, per ``(item_code, site_code)``, the
released orders that hold the item for that site and still wait for
approval in the ERP — the oldest release first (``created_at``, then
``id``) — and writes nothing.

A ``plan_releases`` row waits while both hold: it is in flight by the
rule of ``app.aggregate.projection`` — one of the rows of
``_in_flight_release_lines``, with a ``(source_system, order_nbr)``
tuple that is not among the ``_feed_order_numbers`` of the newest
open-purchase snapshot, a null ``source_system`` reading as
``'acumatica'`` — and its ``erp_status`` is ``On Hold`` or
``Pending Approval``, or null: the ERP has not been read since the
release, which creates the order on hold.  A tuple counts once,
with its oldest row, so the same number in both ERPs waits twice.

Each order is ``{order_nbr, released_on, units, supplier_code,
supplier_name}``: ``released_on`` the date of ``created_at``,
``supplier_name`` the name the suppliers read model gives the
``supplier_code`` (null for a supplier that is not in it or has no
name) and ``units`` the order's units of the item — once the ERP has
been read (a non-null ``erp_lines``) ``order_qty`` less
``received_qty`` over the lines that are neither cancelled nor
completed, and before that the ``quantity`` of the release's own
lines: a null ``erp_lines`` is no lines, whatever the ``erp_status``.
An item without a positive quantity is left out, a malformed line
contributes nothing, and a hostile row can never raise (never a 500).
"""

from datetime import datetime

from app.numeric import parsed_finite_number
from app.repositories.open_purchase_lines_postgres_repository import (
    OpenPurchaseLinePostgresRepository,
)
from app.repositories.suppliers_postgres_repository import (
    SupplierPostgresRepository,
)

# The erp_status values under which a released order still waits for
# approval: the ERP has not read it back (null), or it read it back
# in one of the two pre-approval states.
_WAITING_ERP_STATUSES = (None, "On Hold", "Pending Approval")

_open_po_repo = OpenPurchaseLinePostgresRepository()
_suppliers_repo = SupplierPostgresRepository()


def _quantity(value) -> float:
    """One line's quantity as a float: 0.0 for an absent value, a
    bool, a non-numeric text or a non-finite number — a malformed
    line contributes nothing and never raises."""
    number = parsed_finite_number(value)
    return 0.0 if number is None else number


def _order_units(lines, erp_lines) -> dict[str, float]:
    """The units of each item of one released order.

    A null ``erp_lines`` is no readback: the units are the
    ``quantity`` of the release's own lines, whatever the row's
    ``erp_status``.  A non-null ``erp_lines`` is the ERP's read of
    the order: the units of an item are ``order_qty`` less
    ``received_qty`` over that item's lines that are neither
    cancelled nor completed, and a readback that is not a list holds
    no lines at all.  A line that is not a dict with a non-empty
    string ``item_code`` contributes nothing.
    """
    units: dict[str, float] = {}
    if erp_lines is None:
        rows = lines if isinstance(lines, list) else []
        for row in rows:
            if not isinstance(row, dict):
                continue
            item_code = row.get("item_code")
            if not isinstance(item_code, str) or not item_code:
                continue
            units[item_code] = units.get(item_code, 0.0) + _quantity(
                row.get("quantity")
            )
    elif isinstance(erp_lines, list):
        for row in erp_lines:
            if not isinstance(row, dict):
                continue
            if row.get("cancelled") is True or row.get("completed") is True:
                continue
            item_code = row.get("item_code")
            if not isinstance(item_code, str) or not item_code:
                continue
            units[item_code] = (
                units.get(item_code, 0.0)
                + _quantity(row.get("order_qty"))
                - _quantity(row.get("received_qty"))
            )
    return units


def waiting_orders() -> dict:
    """The released orders that hold each ``(item_code, site_code)``
    and still wait for approval in the ERP, oldest release first.

    One ``plan_releases`` read (the in-flight rows of
    ``app.aggregate.projection``, the module's import home for the
    rule — it is taken inside this function because it imports
    ``app.recommend.reorder`` itself), one read of the newest
    open-purchase snapshot (a released order the feed still carries
    is not waiting) and one read of the suppliers read model (the
    orders' display names).  Nothing is written.
    """
    from app.aggregate import projection

    rows = projection._in_flight_release_lines(None)
    feed_order_numbers = projection._normalize_feed_order_numbers(
        projection._feed_order_numbers(_open_po_repo.list_latest())
    )
    supplier_names = {
        row["supplier_code"]: row.get("name")
        for row in _suppliers_repo.list_all()
        if isinstance(row, dict) and isinstance(row.get("supplier_code"), str)
    }
    # The read comes back newest first (created_at DESC, id DESC), so
    # the last row seen for a tuple is its oldest: the tuple counts
    # once, with that row.
    waiting: dict[tuple[str, str], dict] = {}
    for row in rows:
        if not isinstance(row, dict):
            continue
        if row.get("erp_status") not in _WAITING_ERP_STATUSES:
            continue
        order_nbr = row.get("order_nbr")
        if not isinstance(order_nbr, str):
            continue
        if (
            projection._hand_over_source(row.get("source_system")),
            order_nbr,
        ) in feed_order_numbers:
            continue
        site_code = row.get("site_code")
        created_at = row.get("created_at")
        if not isinstance(site_code, str) or not isinstance(created_at, datetime):
            continue
        waiting[(projection._hand_over_source(row.get("source_system")), order_nbr)] = (
            row
        )
    answer: dict[tuple[str, str], list[dict]] = {}
    for row in sorted(waiting.values(), key=lambda row: (row["created_at"], row["id"])):
        units_by_item = _order_units(row.get("lines"), row.get("erp_lines"))
        supplier_code = row.get("supplier_code")
        if not supplier_code:
            continue
        site_code = row["site_code"]
        released_on = row["created_at"].date()
        supplier_name = supplier_names.get(supplier_code)
        for item_code, units in units_by_item.items():
            if units <= 0:
                continue
            answer.setdefault((item_code, site_code), []).append(
                {
                    "order_nbr": row["order_nbr"],
                    "released_on": released_on,
                    "units": units,
                    "supplier_code": supplier_code,
                    "supplier_name": supplier_name,
                }
            )
    return answer
