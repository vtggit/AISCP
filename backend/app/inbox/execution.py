"""The execution rows of the exceptions triage list.

The rows the release, transfer and push execution sources build:
the failures whose row timestamp is within the
``FAILURE_WINDOW_DAYS`` window (``failure_rows``, the public detail
each kind reads through ``release_detail``, ``transfer_detail`` and
``push_detail``, each failure row's ``proposal`` the first later row
of the same audit that reached the ERP and answers it), the
in-flight releases still awaiting the ERP's approval
(``release_awaiting_rows``, only for the ``erp_status`` values in
``app.recommend.waiting_orders``'s ``_WAITING_ERP_STATUSES``, one
row per (ERP, ``origin``, ``order_nbr``) — the last flagged row of
the newest-first read) and
the in-flight transfer releases still
awaiting the ERP's release (``transfer_awaiting_rows``, the
``erp_status`` that stops one counting in
``TRANSFER_RELEASED_ERP_STATUSES``, one row per (``origin``,
``reference_nbr``) — the first flagged row of the id-ordered
read).  An awaiting row whose order
holds an item of the stockout list given as ``at_risk`` names the
earliest-running-out such item at its site (the release's
``site_code``, a transfer's ``to_site_code``) — plus the
``RELEASE_APPROVAL_DAYS_KEY`` setting the awaiting windows read.
The row builders take the current UTC time as the keyword-only
``now`` argument and read no clock themselves.
``app.api.exceptions`` gathers the rows and answers them.
"""

import math
from datetime import date, datetime, timedelta
from decimal import Decimal

import app.feed.acumatica_client as _acumatica_client_module
import app.feed.odoo_client as _odoo_client_module
from app.aggregate import projection
from app.feed.acumatica_client import AcumaticaError
from app.feed.odoo_client import OdooError
from app.inbox.rows import TITLES, ExceptionProposal, ExceptionRow, as_date, aware_utc
from app.recommend.waiting_orders import _WAITING_ERP_STATUSES, _order_units
from app.repositories.transfer_releases_postgres_repository import (
    TRANSFER_RELEASED_ERP_STATUSES,
)
from app.writeback.reasons import failure_reason

_MIN_DATE = date.min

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


def _writer_error_names() -> frozenset:
    """The exception class names the writers record in the audit
    ``error`` column: every class defined in the two ERP client
    modules that derives from ``AcumaticaError`` or ``OdooError``."""
    names = set()
    for module in (_acumatica_client_module, _odoo_client_module):
        for value in vars(module).values():
            if (
                isinstance(value, type)
                and issubclass(value, (AcumaticaError, OdooError))
                and value.__module__ == module.__name__
            ):
                names.add(value.__name__)
    return frozenset(names)


_WRITER_ERROR_NAMES = _writer_error_names()


# The later rows of the same audit that answer each failure kind:
# the outcomes that count as a success that reached the ERP, the
# fields a later row must match the failed row on, and the record
# kind the answer carries.
_ANSWERING = {
    "release_failed": {
        "outcomes": ("created", "exists"),
        "fields": ("site_code", "supplier_code"),
        "record_kind": "plan_release",
    },
    "transfer_failed": {
        "outcomes": ("created", "exists"),
        "fields": ("from_site_code", "to_site_code"),
        "record_kind": "transfer_release",
    },
    "erp_push_failed": {
        "outcomes": ("written", "unchanged"),
        "fields": ("item_code", "site_code", "source_system"),
        "record_kind": "parameter_writeback",
    },
}


def _stored_items(row: dict) -> frozenset | None:
    """The item codes the row's stored ``lines`` hold — each line's
    ``item_code`` — or None when the row holds no lines to hold."""
    lines = row.get("lines")
    if not isinstance(lines, list):
        return None
    items = set()
    for line in lines:
        if isinstance(line, dict) and line.get("item_code") is not None:
            items.add(line.get("item_code"))
    return frozenset(items) or None


def _row_id_key(row_id: object) -> tuple:
    """The row's id as a sort key that stays comparable across kinds
    of ids: integer ids, then text ids, then none."""
    if isinstance(row_id, int) and not isinstance(row_id, bool):
        return (0, row_id, "")
    if isinstance(row_id, str):
        return (1, 0, row_id)
    return (2, 0, "")


def _at_risk_suffix(row: dict, site_code: object, at_risk: dict | None) -> str:
    """The at-risk ending of an awaiting row's detail, or "".

    The order's items, by the units ``_order_units`` gives its
    ``lines`` and ``erp_lines``, that the ``at_risk`` stockout rows
    carry for ``site_code``: the one with the earliest projected
    stockout date is named (a row without a date last, then by
    ``item_code``), followed by a count of the others.  A site that
    is no text, a malformed ``at_risk`` or a malformed row names
    nothing, and never raises."""
    if not isinstance(at_risk, dict) or not isinstance(site_code, str):
        return ""
    try:
        units = _order_units(row.get("lines"), row.get("erp_lines"))
    except Exception:
        return ""
    candidates: list[tuple[str, date | None]] = []
    for item_code, item_units in units.items():
        if not isinstance(item_code, str) or not item_code or item_units <= 0:
            continue
        risk_row = at_risk.get((item_code, site_code))
        if not isinstance(risk_row, dict):
            continue
        candidates.append((item_code, as_date(risk_row.get("projected_stockout_on"))))
    if not candidates:
        return ""
    candidates.sort(
        key=lambda candidate: (
            candidate[1] is None,
            candidate[1] if candidate[1] is not None else _MIN_DATE,
            candidate[0],
        )
    )
    item_code, projected = candidates[0]
    if projected is not None:
        suffix = (
            f"; holds {item_code} at {site_code} "
            f"(projected stockout {projected.isoformat()})"
        )
    else:
        suffix = f"; holds {item_code} at {site_code} (no projected stockout date)"
    if len(candidates) > 1:
        suffix += f" and {len(candidates) - 1} more at risk"
    return suffix


def _matches(failed_row: dict, row: dict, fields: tuple[str, ...]) -> bool:
    """Whether the later row matches the failed row on every field —
    a field the failed row has none for matches nothing."""
    for field in fields:
        expected = failed_row.get(field)
        if expected is None or row.get(field) != expected:
            return False
    return True


def _answer_proposal(
    kind: str,
    failed_row: dict,
    source_rows: list[dict],
    timestamp_field: str,
) -> ExceptionProposal | None:
    """The first later success that answers the failed row, as the
    row's ``proposal``.

    A row of the same audit answers the failure when its outcome is
    one of the kind's answering outcomes, its time — the kind's own
    timestamp field, read through ``aware_utc`` — is later than the
    failure's, and it matches the failed row on the kind's fields —
    the release's site and supplier, the transfer's two sites, the
    push's item, site and source system.  A release or a transfer
    must also hold every item of the failed order by the item_code of
    its stored lines: a failed order with no stored lines has no
    answer.  With several answers, the first one counts — the
    earliest, the row's id breaking a tie of time, so the answer
    never depends on the order the rows were read in.  The proposal
    has the later row's id as text in ``record_id``, its outcome in
    ``decision``, a null ``action``, its time in ``recorded_at``, and
    its ``written_by_name`` or ``actor_name`` in
    ``recorded_by_name`` — a release's record holds only an account,
    so its name is null.
    """
    answering = _ANSWERING.get(kind)
    if answering is None:
        return None
    failed_time = aware_utc(failed_row.get(timestamp_field))
    if failed_time is None:
        return None
    required = None
    if kind in ("release_failed", "transfer_failed"):
        required = _stored_items(failed_row)
        if required is None:
            return None
    best: dict | None = None
    best_key: tuple | None = None
    for row in source_rows:
        if not isinstance(row, dict) or row.get("id") is None:
            continue
        if row.get("outcome") not in answering["outcomes"]:
            continue
        if not _matches(failed_row, row, answering["fields"]):
            continue
        time = aware_utc(row.get(timestamp_field))
        if time is None or time <= failed_time:
            continue
        if required is not None:
            held = _stored_items(row)
            if held is None or not required <= held:
                continue
        key = (time, _row_id_key(row.get("id")))
        if best_key is None or key < best_key:
            best, best_key = row, key
    if best is None:
        return None
    when = best_key[0].date().isoformat()
    if kind == "release_failed":
        target = best.get("vendor_code") or best.get("supplier_code")
        order = f" as {best['order_nbr']}" if best.get("order_nbr") else ""
        reason = (
            f"A later release to {target} for site {best['site_code']}, "
            f"with every item of this one, reached the ERP{order} "
            f"on {when}."
        )
    elif kind == "transfer_failed":
        reference = f" as {best['reference_nbr']}" if best.get("reference_nbr") else ""
        reason = (
            f"A later transfer from {best['from_site_code']} to "
            f"{best['to_site_code']}, with every item of this one, "
            f"reached the ERP{reference} on {when}."
        )
    else:
        reason = (
            f"A later push of {best['item_code']} at {best['site_code']} "
            f"reached {best['source_system']} on {when}."
        )
    return ExceptionProposal(
        record_kind=answering["record_kind"],
        record_id=str(best.get("id")),
        decision=best.get("outcome"),
        action=None,
        recorded_at=best_key[0],
        recorded_by_name=best.get("written_by_name") or best.get("actor_name"),
        reason=reason,
    )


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
    the row's date, and ``proposal`` the first later row of the same
    audit that reached the ERP and answers the failure — a release or
    a transfer must also hold every item of the failed order — or
    None when nothing in the rows given answers it: the answer is
    looked for in those rows and never in a new read.
    """
    cutoff = now - timedelta(days=FAILURE_WINDOW_DAYS)
    rows: list[ExceptionRow] = []
    for row in source_rows:
        if not isinstance(row, dict):
            continue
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
        if kind == "erp_push_failed":
            item_code = row.get("item_code")
            site_code = row.get("site_code")
            item_code = item_code if isinstance(item_code, str) else None
            site_code = site_code if isinstance(site_code, str) else None
        else:
            item_code = None
            site_code = None
        rows.append(
            ExceptionRow(
                kind=kind,
                severity="high",
                key=f"{kind}:{row_id}",
                item_code=item_code,
                site_code=site_code,
                title=TITLES[kind],
                detail=detail_for(row),
                view=view,
                detected_on=timestamp.date(),
                proposal=_answer_proposal(kind, row, source_rows, timestamp_field),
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
    at_risk: dict | None = None,
) -> list[ExceptionRow]:
    """The exception rows of the in-flight release rows still
    awaiting the ERP's approval.

    A row is flagged when it is in flight — the very rule
    ``app.aggregate.projection._in_flight_supply_lines`` applies:
    outcome "created" or "exists" (``projection._IN_FLIGHT_OUTCOMES``),
    a non-null ``order_nbr`` and a ``(source_system, order_nbr)``
    tuple not among the newest open-purchase snapshot's feed order
    numbers (a null ``source_system`` reading as ``'acumatica'``) —
    and its
    ``erp_status`` is in ``_WAITING_ERP_STATUSES`` of
    ``app.recommend.waiting_orders`` (null, "On Hold" or
    "Pending Approval"), and its
    ``updated_at`` is at least ``days`` days before ``now``
    (inclusive of the exact cutoff, as the failure window is), the
    window ending at ``now``.  Flagged rows sharing one ERP, one
    ``origin`` and one ``order_nbr`` give one row, the last such
    flagged row in ``release_rows`` (the oldest in the newest-first
    read, the ERP being ``projection._hand_over_source`` of
    ``source_system``); a row whose ``origin`` or ``order_nbr`` is
    not a string gives its own row.  The ref is the row id, the
    detail reads
    "<order_nbr> to <vendor_code, else supplier_code, else "an unknown
    supplier"> awaiting approval in the ERP for <n> days" ("1 day" at
    exactly one whole day; n the whole days since ``updated_at``),
    followed when ``at_risk`` carries an item of the order at the
    row's ``site_code`` by "; holds <item_code> at <site_code>
    (projected stockout <date>)" — "(no projected stockout date)"
    when the stockout row carries no date, and " and <n> more at
    risk" when the order holds more such items, the earliest
    projected stockout date named first — and
    ``detected_on`` is the row's date.  Nothing here can raise on a
    hostile row (never a 500).
    """
    cutoff = now - timedelta(days=days)
    feed_keys = projection._normalize_feed_order_numbers(feed_order_numbers)
    rows: list[ExceptionRow] = []
    by_identity: dict[tuple[str, str, str], int] = {}
    for row in release_rows:
        if not isinstance(row, dict):
            continue
        if row.get("outcome") not in projection._IN_FLIGHT_OUTCOMES:
            continue
        if row.get("erp_status") not in _WAITING_ERP_STATUSES:
            continue
        order_nbr = row.get("order_nbr")
        if order_nbr is None:
            continue
        if (
            isinstance(order_nbr, str)
            and (projection._hand_over_source(row.get("source_system")), order_nbr)
            in feed_keys
        ):
            continue
        updated_at = aware_utc(row.get("updated_at"))
        if updated_at is None or updated_at > cutoff:
            continue
        days_waited = (now - updated_at).days
        target = row.get("vendor_code") or row.get("supplier_code")
        if not target:
            target = "an unknown supplier"
        wait = "1 day" if days_waited == 1 else f"{days_waited} days"
        exception_row = ExceptionRow(
            kind="release_awaiting_approval",
            severity="medium",
            key=f"release_awaiting_approval:{row.get('id')}",
            item_code=None,
            site_code=None,
            title=TITLES["release_awaiting_approval"],
            detail=(
                f"{order_nbr} to {target} awaiting approval "
                f"in the ERP for {wait}"
                f"{_at_risk_suffix(row, row.get('site_code'), at_risk)}"
            ),
            view="#/releases",
            detected_on=updated_at.date(),
        )
        origin = row.get("origin")
        if isinstance(origin, str) and isinstance(order_nbr, str):
            identity = (
                projection._hand_over_source(row.get("source_system")),
                origin,
                order_nbr,
            )
            if identity in by_identity:
                rows[by_identity[identity]] = exception_row
            else:
                by_identity[identity] = len(rows)
                rows.append(exception_row)
        else:
            rows.append(exception_row)
    return rows


def _transfer_identity(row: dict) -> tuple[str, str] | None:
    """The (``origin``, ``reference_nbr``) identity of a transfer
    row, or None when either is not a string, so such a row stands
    on its own."""
    origin = row.get("origin")
    reference_nbr = row.get("reference_nbr")
    if isinstance(origin, str) and isinstance(reference_nbr, str):
        return (origin, reference_nbr)
    return None


def _count_distinct_transfers(rows: list[dict]) -> int:
    """How many distinct transfers ``rows`` hold: rows sharing one
    ``(origin, reference_nbr)`` count once, and a row whose
    ``origin`` or ``reference_nbr`` is not a string counts on its
    own."""
    seen: set[tuple[str, str]] = set()
    count = 0
    for row in rows:
        identity = _transfer_identity(row)
        if identity is None or identity not in seen:
            if identity is not None:
                seen.add(identity)
            count += 1
    return count


def transfer_awaiting_rows(
    in_flight_rows: list[dict],
    days: float,
    *,
    now: datetime,
    at_risk: dict | None = None,
) -> list[ExceptionRow]:
    """The exception rows of the in-flight transfer releases still
    awaiting the ERP's release.

    ``in_flight_rows`` is the one ``list_in_flight`` read of the
    call (every ``transfer_releases`` row whose outcome is
    "created" or "exists" and whose ``reference_nbr`` is non-null).
    A row is flagged when its ``erp_status`` is null or none of
    "Released", "Completed", "Canceled" or "Missing" (the very rule
    ``app.recommend.reorder`` applies to the same read) and its
    ``updated_at`` is at least ``days`` days before ``now``
    (inclusive of the exact cutoff, as the failure window and the
    release-approval window are); the window ends at ``now``.
    Flagged rows sharing one ``origin`` and one ``reference_nbr``
    give one row, the first such flagged row in ``in_flight_rows``
    (the oldest in the id-ordered read); a row whose ``origin`` or
    ``reference_nbr`` is not a string gives its own row.  The
    ref is the row id, the detail reads "transfer <reference_nbr>
    <from_site_code> → <to_site_code> awaiting release in the ERP
    for <n> days" ("1 day" at exactly one whole day; n the whole days
    since ``updated_at``), followed when ``at_risk`` carries an item
    of the row at its ``to_site_code`` by "; holds <item_code> at
    <to_site_code> (projected stockout <date>)" — "(no projected
    stockout date)" when the stockout row carries no date, and
    " and <n> more at risk" when the row holds more such items, the
    earliest projected stockout date named first — the view is
    "#/orders" and
    ``detected_on`` is the row's date.  Nothing here can raise on a
    hostile row (never a 500).
    """
    cutoff = now - timedelta(days=days)
    rows: list[ExceptionRow] = []
    seen: set[tuple[str, str]] = set()
    for row in in_flight_rows:
        if not isinstance(row, dict):
            continue
        if row.get("erp_status") in TRANSFER_RELEASED_ERP_STATUSES:
            continue
        updated_at = aware_utc(row.get("updated_at"))
        if updated_at is None or updated_at > cutoff:
            continue
        identity = _transfer_identity(row)
        if identity is not None:
            if identity in seen:
                continue
            seen.add(identity)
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
                    f"{_at_risk_suffix(row, row.get('to_site_code'), at_risk)}"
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
    """The failed push's public detail: the source system, the
    requested values when stored, and the fixed phrase for the
    stored error when one fits — "writer_error" when a writer's
    error fits no phrase — never the stored error itself."""
    detail = f"push to {row.get('source_system')} failed"
    parts: list[str] = []
    for label, key in (
        ("reorder point", "requested_reorder_point"),
        ("max", "requested_max_qty"),
    ):
        value = row.get(key)
        if isinstance(value, bool) or not isinstance(value, (int, float, Decimal)):
            continue
        try:
            if not math.isfinite(float(value)):
                continue
        except (OverflowError, ValueError):
            continue
        parts.append(f"{label} {value:,.10g}")
    if parts:
        detail += f" ({', '.join(parts)})"
    error = row.get("error") if isinstance(row, dict) else None
    reason = failure_reason(error) if isinstance(error, str) else None
    if (
        reason is None
        and isinstance(error, str)
        and any(error.startswith(f"{name}: ") for name in _WRITER_ERROR_NAMES)
    ):
        reason = "writer_error"
    if reason is not None:
        detail += f": {reason}"
    return detail
