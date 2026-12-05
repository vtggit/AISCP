"""The execution rows of the exceptions triage list.

The rows the release, transfer and push execution sources build:
the failures whose row timestamp is within the
``FAILURE_WINDOW_DAYS`` window (``failure_rows``, the public detail
each kind reads through ``release_detail``, ``transfer_detail`` and
``push_detail``), the in-flight releases still awaiting the ERP's
approval (``release_awaiting_rows``) and the in-flight transfer
releases still awaiting the ERP's release (``transfer_awaiting_rows``,
the ``erp_status`` that stops one counting in
``TRANSFER_RELEASED_ERP_STATUSES``) — plus the
``RELEASE_APPROVAL_DAYS_KEY`` setting the awaiting windows read.
The row builders take the current UTC time as the keyword-only
``now`` argument and read no clock themselves.
``app.api.exceptions`` gathers the rows and answers them.
"""

from datetime import datetime, timedelta

from app.aggregate import projection
from app.inbox.rows import TITLES, ExceptionRow, aware_utc

# The three failure kinds (release, transfer and push failures) are
# listed only
# while their row timestamp is within this many days of now.
FAILURE_WINDOW_DAYS = 14

# The exceptions.release_approval_days system setting: how many
# days a released order or an in-flight transfer may wait for
# approval in the ERP before it appears in the exceptions inbox
# (a missing or out-of-range stored value falls back to the
# registry default).
RELEASE_APPROVAL_DAYS_KEY = "exceptions.release_approval_days"


def failure_rows(
    kind: str,
    source_rows: list[dict],
    timestamp_field: str,
    outcomes: tuple[str, ...],
    detail_for,
    *,
    now: datetime,
) -> list[ExceptionRow]:
    """The exception rows of one failure kind (release, transfer or
    push).

    The rows whose outcome is in ``outcomes`` and whose
    ``timestamp_field`` is within the 14-day UTC window (inclusive of
    the exact cutoff) ending at ``now``; ``detail_for`` builds the
    public detail — never the stored error text.  ``detected_on`` is
    the row's date.
    """
    cutoff = now - timedelta(days=FAILURE_WINDOW_DAYS)
    rows: list[ExceptionRow] = []
    for row in source_rows:
        if row.get("outcome") not in outcomes:
            continue
        timestamp = aware_utc(row.get(timestamp_field))
        if timestamp is None or timestamp < cutoff:
            continue
        row_id = row.get("id")
        if kind == "release_failed":
            view = "#/releases"
        elif kind == "transfer_failed":
            view = "#/orders"
        else:
            view = "#/writeback"
        rows.append(
            ExceptionRow(
                kind=kind,
                severity="high",
                key=f"{kind}:{row_id}",
                item_code=None,
                site_code=None,
                title=TITLES[kind],
                detail=detail_for(row),
                view=view,
                detected_on=timestamp.date(),
            )
        )
    return rows


def release_detail(row: dict) -> str:
    """The failed release's public detail: the vendor code when
    Acumatica resolved one, else the supplier code — never the
    stored error text."""
    target = row.get("vendor_code") or row.get("supplier_code")
    return f"release to {target} failed"


def release_awaiting_rows(
    release_rows: list[dict],
    feed_order_numbers: set,
    days: float,
    *,
    now: datetime,
) -> list[ExceptionRow]:
    """The exception rows of the in-flight release rows still
    awaiting the ERP's approval.

    A row is flagged when it is in flight — the very rule
    ``app.aggregate.projection._in_flight_supply_lines`` applies:
    outcome "created" or "exists" (``projection._IN_FLIGHT_OUTCOMES``),
    a non-null ``order_nbr`` and that order number not among the
    newest open-purchase snapshot's feed order numbers — and its
    ``updated_at`` is at least ``days`` days before ``now``
    (inclusive of the exact cutoff, as the failure window is); the
    window ends at ``now``.  The ref is the row id, the detail reads
    "<order_nbr> to <vendor_code, else supplier_code, else "an unknown
    supplier"> awaiting approval in the ERP for <n> days" ("1 day" at
    exactly one whole day; n the whole days since ``updated_at``) and
    ``detected_on`` is the row's date.  Nothing here can raise on a
    hostile row (never a 500).
    """
    cutoff = now - timedelta(days=days)
    rows: list[ExceptionRow] = []
    for row in release_rows:
        if not isinstance(row, dict):
            continue
        if row.get("outcome") not in projection._IN_FLIGHT_OUTCOMES:
            continue
        order_nbr = row.get("order_nbr")
        if order_nbr is None:
            continue
        if isinstance(order_nbr, str) and order_nbr in feed_order_numbers:
            continue
        updated_at = aware_utc(row.get("updated_at"))
        if updated_at is None or updated_at > cutoff:
            continue
        days_waited = (now - updated_at).days
        target = row.get("vendor_code") or row.get("supplier_code")
        if not target:
            target = "an unknown supplier"
        wait = "1 day" if days_waited == 1 else f"{days_waited} days"
        rows.append(
            ExceptionRow(
                kind="release_awaiting_approval",
                severity="medium",
                key=f"release_awaiting_approval:{row.get('id')}",
                item_code=None,
                site_code=None,
                title=TITLES["release_awaiting_approval"],
                detail=(
                    f"{order_nbr} to {target} awaiting approval "
                    f"in the ERP for {wait}"
                ),
                view="#/releases",
                detected_on=updated_at.date(),
            )
        )
    return rows


# The ERP statuses that stop an in-flight transfer release row
# counting: once the ERP reads the order in one of these the
# on-hand sync shows the moved stock, so the row stops awaiting.
TRANSFER_RELEASED_ERP_STATUSES = ("Released", "Completed", "Canceled")


def transfer_awaiting_rows(
    in_flight_rows: list[dict],
    days: float,
    *,
    now: datetime,
) -> list[ExceptionRow]:
    """The exception rows of the in-flight transfer releases still
    awaiting the ERP's release.

    ``in_flight_rows`` is the one ``list_in_flight`` read of the
    call (every ``transfer_releases`` row whose outcome is
    "created" or "exists" and whose ``reference_nbr`` is non-null).
    A row is flagged when its ``erp_status`` is null or none of
    "Released", "Completed" and "Canceled" (the very rule
    ``app.recommend.reorder`` applies to the same read) and its
    ``updated_at`` is at least ``days`` days before ``now``
    (inclusive of the exact cutoff, as the failure window and the
    release-approval window are); the window ends at ``now``.  The
    ref is the row id, the detail reads "transfer <reference_nbr>
    <from_site_code> → <to_site_code> awaiting release in the ERP
    for <n> days" ("1 day" at exactly one whole day; n the whole days
    since ``updated_at``), the view is "#/orders" and
    ``detected_on`` is the row's date.  Nothing here can raise on a
    hostile row (never a 500).
    """
    cutoff = now - timedelta(days=days)
    rows: list[ExceptionRow] = []
    for row in in_flight_rows:
        if not isinstance(row, dict):
            continue
        if row.get("erp_status") in TRANSFER_RELEASED_ERP_STATUSES:
            continue
        updated_at = aware_utc(row.get("updated_at"))
        if updated_at is None or updated_at > cutoff:
            continue
        days_waited = (now - updated_at).days
        wait = "1 day" if days_waited == 1 else f"{days_waited} days"
        rows.append(
            ExceptionRow(
                kind="transfer_awaiting_release",
                severity="medium",
                key=f"transfer_awaiting_release:{row.get('id')}",
                item_code=None,
                site_code=None,
                title=TITLES["transfer_awaiting_release"],
                detail=(
                    f"transfer {row.get('reference_nbr')} "
                    f"{row.get('from_site_code')} → "
                    f"{row.get('to_site_code')} awaiting release "
                    f"in the ERP for {wait}"
                ),
                view="#/orders",
                detected_on=updated_at.date(),
            )
        )
    return rows


def transfer_detail(row: dict) -> str:
    """The failed transfer's public detail: the two site codes —
    never the stored error text."""
    return f"transfer {row.get('from_site_code')} → {row.get('to_site_code')} " "failed"


def push_detail(row: dict) -> str:
    """The failed push's public detail: the source system — never
    the stored error."""
    return f"push to {row.get('source_system')} failed"
