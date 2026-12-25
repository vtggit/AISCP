"""The plan release PO readback: the stored orders' answers from Acumatica.

``refresh_plan_release_readbacks()`` answers what the released
purchase orders carry in Acumatica now: it is not a route, a
maintenance entry point.  It reads every Acumatica ``plan_releases``
row (``source_system`` ``'acumatica'``) whose
outcome is ``created`` or ``exists``, whose ``order_nbr`` is
non-null, and whose ``erp_status`` is null or neither ``Completed``,
``Closed`` nor ``Canceled``, and calls
``AcumaticaClient.read_purchase_orders`` once per chunk of at most
``_MAX_READBACK_PER_CALL`` of their distinct order numbers, in
ascending order, merging the answers.  For every number the ERP
returns, each row with that number gets the answer's ``status`` in
``erp_status``, the answer's ``lines`` — exactly as returned — in
``erp_lines``, and now in ``erp_checked_at``; a number the ERP does
not return gets ``MISSING_ERP_STATUS`` in ``erp_status`` and now
in ``erp_checked_at``, keeping its last-read ``erp_lines``; the
rows of a ``Completed``, ``Closed`` or ``Canceled`` order stay as
they are.  A row stored ``Missing`` is read again, so an order
that is back in the ERP gets its status again.

Returns ``{"checked", "updated"}`` — the order numbers sent to the
ERP and the rows whose readback was stored, missing ones included.
With no row to read it
returns ``{"checked": 0, "updated": 0}`` and makes no call.  When
Acumatica is not configured it returns ``{"checked": 0, "updated": 0,
"skipped": "not configured"}`` without raising and without touching a
row, as ``refresh_transfer_release_statuses`` does.

``release_unchanged(lines, erp_status, erp_lines)`` reads and writes
nothing: it compares one released purchase order with the readback of
it and answers whether the ERP shows it unchanged, so the scorecard
knows which of its read rows came back the way they went out.

``find_unanswered_orders()`` recovers orders whose release answer
was lost: it asks ``AcumaticaClient.find_purchase_orders`` for the
tags of every unanswered Acumatica attempt — no ``order_nbr``, outcome
``pending``, ``error`` or ``aborted``, and not yet looked up — and
stores each order it finds on an attempt, answering how many orders
it found.  An order a stored row already names is left aside; any
other order goes to the attempt under its tag that sent its very
lines, else to the oldest such attempt without an order yet.  The
attempts without an order are marked as looked up, and a failed
read raises and stores nothing.

``line_unchanged(item_code, quantity, erp_status, erp_lines)`` reads
and writes nothing: it sums the ``order_qty`` of the ``erp_lines``
whose ``item_code`` is the released line's and whose ``cancelled`` is
not true, and answers whether that sum is within the module's
tolerance of the line's ``quantity`` while ``erp_status`` is not
``Canceled`` or ``Missing`` — the one-line judgement of
``release_unchanged``, which
compares the whole order.  A null ``erp_lines`` is no lines, an item
with no such ERP line answers False, and unusable data — an
``erp_lines`` that is not a list, a ``quantity`` that is not a
number — answers False, never an error.

``refresh_odoo_plan_release_readbacks()`` is the Odoo counterpart:
it reads every Odoo ``plan_releases`` row (``source_system``
``'odoo'``) whose outcome is ``created`` or ``exists`` and whose
``order_nbr`` is non-null, one release at a time through
``OdooClient.read_released_orders``, and stores the state Odoo
holds now in ``erp_status``, the lines in ``erp_lines``, now in
``erp_checked_at`` and the number of the order carrying them in
``erp_order_nbr``, leaving ``order_nbr`` as the number the release
was created with.  An order Odoo no longer has — an empty search
for it — gets ``MISSING_ERP_STATUS``, keeping its last-read
``erp_lines``; a cancelled order present in Odoo is followed for
a merge instead and is never marked missing on that alone.  A
release whose lines now sit in a merged order stores only the
lines originating from that release, so its units are not counted
twice.  A failed read changes nothing for that release and is
reported for it alone, while the other releases update.
"""

from decimal import Decimal, InvalidOperation

from app.repositories.plan_releases_postgres_repository import MISSING_ERP_STATUS

# The order numbers one readback call may send to Acumatica: the
# client's per-call limit for a PO read.
_MAX_READBACK_PER_CALL = 100

# How far the released side's and the ERP side's sum of one item's
# quantities may differ and still count as unchanged.
_UNCHANGED_TOLERANCE = Decimal("0.0001")


def find_unanswered_orders() -> int:
    """Recover orders whose release answer was lost; orders found.

    Reads the unanswered attempts — no ``order_nbr``, outcome
    ``pending``, ``error`` or ``aborted``, and no ``erp_checked_at``,
    oldest first — and, when there is one, asks
    ``AcumaticaClient.find_purchase_orders`` for their tags, each
    tag once.  With no unanswered attempt it makes no call and
    answers 0.  A failed read raises and stores nothing.

    Orders a stored row already names are left aside.  Every other
    order is stored on the attempt under its tag that sent its very
    lines — ``release_unchanged`` against the order's status and
    lines — and only then is each order left stored on the oldest
    attempt under its tag without an order yet, because the lines
    may have changed in the ERP; each order goes to exactly one
    attempt and each attempt takes at most one order.  The attempts
    without an order are marked as looked up.  The answer is how
    many orders were stored.
    """
    from app.feed.acumatica_client import AcumaticaClient
    from app.repositories.plan_releases_postgres_repository import (
        PlanReleasePostgresRepository,
    )

    repo = PlanReleasePostgresRepository()
    attempts = repo.list_unanswered()
    if not attempts:
        return 0
    origins = list(dict.fromkeys(attempt["origin"] for attempt in attempts))
    found_by_origin = AcumaticaClient().find_purchase_orders(origins)
    all_orders = [
        order for origin in origins for order in found_by_origin.get(origin, [])
    ]
    stored = repo.stored_order_nbrs([order.get("order_nbr") for order in all_orders])
    assignments: list[tuple[int, dict]] = []
    assigned_ids: set[int] = set()
    used_nbrs: set[str] = set()
    for origin in origins:
        orders = [
            order
            for order in found_by_origin.get(origin, [])
            if order.get("order_nbr") and order.get("order_nbr") not in stored
        ]
        # First every order whose very lines an attempt sent takes that
        # attempt; only then does each order left take the oldest one left.
        for very_lines in (True, False):
            for order in orders:
                order_nbr = order["order_nbr"]
                if order_nbr in used_nbrs:
                    continue
                chosen = next(
                    (
                        attempt
                        for attempt in attempts
                        if attempt.get("origin") == origin
                        and attempt["id"] not in assigned_ids
                        and (
                            not very_lines
                            or release_unchanged(
                                attempt.get("lines"),
                                order.get("status"),
                                order.get("lines"),
                            )
                        )
                    ),
                    None,
                )
                if chosen is None:
                    continue
                assignments.append((chosen["id"], order))
                assigned_ids.add(chosen["id"])
                used_nbrs.add(order_nbr)
    looked_up_ids = [
        attempt["id"] for attempt in attempts if attempt["id"] not in assigned_ids
    ]
    if assignments or looked_up_ids:
        repo.store_found_orders(assignments, looked_up_ids)
    return len(assignments)


def refresh_plan_release_readbacks() -> dict:
    """Read the stored release orders back from Acumatica.

    Not a route: a maintenance entry point.  Reads every
    ``plan_releases`` row whose outcome is ``created`` or ``exists``,
    whose ``order_nbr`` is non-null, and whose ``erp_status`` is null
    or neither ``Completed``, ``Closed`` nor ``Canceled``, and calls
    ``AcumaticaClient.read_purchase_orders`` once per chunk of at most
    ``_MAX_READBACK_PER_CALL`` of their distinct order numbers, in
    ascending order, merging the answers.  For every number the ERP
    returns, each row with that number gets the answer's ``status`` in
    ``erp_status``, the answer's ``lines`` — exactly as returned — in
    ``erp_lines``, and now in ``erp_checked_at``; a number the ERP
    does not return gets ``MISSING_ERP_STATUS`` and now, keeping
    its last-read ``erp_lines``; a ``Completed``, ``Closed`` or
    ``Canceled`` row stays as it is.

    First, after the configuration check, it looks up unanswered
    attempts by tag through ``find_unanswered_orders``; a failed
    lookup raises and no readback is performed.

    Returns ``{"checked", "updated"}`` — the order numbers sent to the
    ERP and the rows whose readback was stored, missing ones
    included.  With no row to read
    it returns ``{"checked": 0, "updated": 0}`` and makes no call.
    When Acumatica is not configured it returns ``{"checked": 0,
    "updated": 0, "skipped": "not configured"}`` without raising and
    without touching a row, as ``refresh_transfer_release_statuses``
    does.
    """
    from app.feed.acumatica_client import AcumaticaClient, AcumaticaConfigError
    from app.repositories.plan_releases_postgres_repository import (
        PlanReleasePostgresRepository,
    )

    try:
        AcumaticaClient()._load_config()
    except AcumaticaConfigError:
        return {"checked": 0, "updated": 0, "skipped": "not configured"}

    find_unanswered_orders()

    repo = PlanReleasePostgresRepository()
    order_nbrs = repo.list_readback_order_nbrs()
    if not order_nbrs:
        return {"checked": 0, "updated": 0}

    found: dict[str, dict] = {}
    client = AcumaticaClient()
    for start in range(0, len(order_nbrs), _MAX_READBACK_PER_CALL):
        chunk = order_nbrs[start : start + _MAX_READBACK_PER_CALL]
        found.update(client.read_purchase_orders(chunk))
    updated = repo.mark_erp_readbacks(found, requested=order_nbrs)
    return {"checked": len(order_nbrs), "updated": updated}


def _odoo_release_lines(row: dict) -> list[dict] | None:
    """The release's stored lines for a confirmed Odoo read, or None.

    Only a non-empty list of dicts with a non-empty string
    ``item_code`` and a finite numeric ``quantity`` qualifies;
    anything else confirms nothing, so the read falls back to
    the unconfirmed read and never raises on stored data.
    """
    lines = row.get("lines")
    if not isinstance(lines, list) or not lines:
        return None
    validated: list[dict] = []
    for line in lines:
        if not isinstance(line, dict):
            return None
        item_code = line.get("item_code")
        quantity = line.get("quantity")
        if not isinstance(item_code, str) or not item_code:
            return None
        if isinstance(quantity, bool) or not isinstance(
            quantity, (int, float, Decimal)
        ):
            return None
        try:
            if not Decimal(str(quantity)).is_finite():
                return None
        except (InvalidOperation, ValueError):
            return None
        validated.append({"item_code": item_code, "quantity": quantity})
    return validated


def _odoo_lines_for_release(
    release_lines: list[dict] | None, answer_lines: list
) -> list:
    """The answer's lines that originate from one release.

    Quantities are summed per item, so a release split over
    several lines of one item and an answer split differently
    still match by their totals.  Each answer line is taken
    only while the release still holds quantity for its item
    that the line's ``order_qty`` fits into, or into plus the
    client's match tolerance in total for that item, so a line
    the client confirmed within its tolerance is not dropped
    here; quantity already taken is never taken again, so a
    line of another release merged into the same order is left
    out, however many lines the answer holds.  An answer line
    without a usable item code or quantity is left out.
    """
    if not release_lines:
        return list(answer_lines)
    from app.feed.odoo_client import _DRAFT_LINE_QTY_TOLERANCE

    tolerance = Decimal(str(_DRAFT_LINE_QTY_TOLERANCE))
    remaining: dict[str, Decimal] = {}
    tolerance_left: dict[str, Decimal] = {}
    for line in release_lines:
        if not isinstance(line, dict):
            continue
        item_code = line.get("item_code")
        if not isinstance(item_code, str) or not item_code:
            continue
        try:
            quantity = Decimal(str(line["quantity"]))
        except (InvalidOperation, ValueError, KeyError, TypeError):
            continue
        if not quantity.is_finite():
            continue
        remaining[item_code] = remaining.get(item_code, Decimal(0)) + quantity
        tolerance_left.setdefault(item_code, tolerance)
    kept: list = []
    for answer_line in answer_lines:
        if not isinstance(answer_line, dict):
            continue
        item_code = answer_line.get("item_code")
        if not isinstance(item_code, str) or not item_code:
            continue
        try:
            quantity = Decimal(str(answer_line.get("order_qty")))
        except (InvalidOperation, ValueError, TypeError):
            continue
        if not quantity.is_finite():
            continue
        if item_code not in remaining:
            continue
        if quantity <= remaining[item_code]:
            remaining[item_code] -= quantity
            kept.append(answer_line)
        elif quantity <= remaining[item_code] + tolerance_left[item_code]:
            tolerance_left[item_code] -= quantity - remaining[item_code]
            remaining[item_code] = Decimal(0)
            kept.append(answer_line)
    return kept


def refresh_odoo_plan_release_readbacks(client=None) -> dict:
    """Read the stored Odoo release orders back from Odoo.

    Not a route: a maintenance entry point.  Reads every
    ``plan_releases`` row whose ``source_system`` is ``'odoo'``,
    whose outcome is ``created`` or ``exists`` and whose
    ``order_nbr`` is non-null, one release at a time through
    ``OdooClient.read_released_orders`` with the release's
    stored lines, so a merged order is followed hop by hop and
    confirmed by those lines.  For every release Odoo answers,
    the row gets the answer's ``status`` in ``erp_status``, now
    in ``erp_checked_at`` and the answer's ``order_nbr`` in
    ``erp_order_nbr`` — ``order_nbr`` itself, the creation
    number, is not changed — and the answer's ``lines`` in
    ``erp_lines`` when the answer is the release's own order,
    else only the lines originating from that release.  A
    release Odoo answers with ``None`` — an empty search for
    its order — gets ``MISSING_ERP_STATUS``, now, and a null
    ``erp_order_nbr``, keeping its last-read ``erp_lines``.

    ``client`` is the ``OdooClient`` to read through, defaulting
    to a new one closed before returning.  Returns
    ``{"checked", "updated", "errors"}`` — the releases attempted,
    the rows whose readback was stored, missing ones included,
    and one ``{"id", "origin", "order_nbr", "error"}`` entry per
    failed read.  A failed read stores nothing for its release,
    which keeps its previously stored state and lines, and does
    not stop the other releases; the failure is reported for
    that release alone.  With no row to read it returns
    ``{"checked": 0, "updated": 0, "errors": []}`` and makes no
    call.  When Odoo is not configured it returns
    ``{"checked": 0, "updated": 0, "skipped": "not configured"}``
    without raising and without touching a row.
    """
    from app.feed.odoo_client import OdooClient, OdooConfigError
    from app.repositories.plan_releases_postgres_repository import (
        PlanReleasePostgresRepository,
    )

    try:
        OdooClient()._load_config()
    except OdooConfigError:
        return {"checked": 0, "updated": 0, "skipped": "not configured"}

    repo = PlanReleasePostgresRepository()
    rows = repo.list_odoo_readback_releases()
    if not rows:
        return {"checked": 0, "updated": 0, "errors": []}

    owns_client = client is None
    if owns_client:
        client = OdooClient()
    errors: list[dict] = []
    updated = 0
    try:
        for row in rows:
            entry: dict = {
                "origin": row.get("origin"),
                "order_nbr": row.get("order_nbr"),
            }
            release_lines = _odoo_release_lines(row)
            if release_lines:
                entry["lines"] = release_lines
            try:
                answers = client.read_released_orders([entry])
            except Exception as exc:
                errors.append(
                    {
                        "id": row.get("id"),
                        "origin": row.get("origin"),
                        "order_nbr": row.get("order_nbr"),
                        "error": str(exc),
                    }
                )
                continue
            try:
                answer = answers[0] if answers else None
                if answer is None:
                    stored = repo.mark_odoo_readback_missing(row["id"])
                else:
                    if answer.get("order_nbr") == row.get("order_nbr"):
                        stored_lines = answer.get("lines") or []
                    else:
                        stored_lines = _odoo_lines_for_release(
                            release_lines, answer.get("lines") or []
                        )
                    stored = repo.mark_odoo_readback(
                        row["id"],
                        status=answer.get("status"),
                        lines=stored_lines,
                        erp_order_nbr=answer.get("order_nbr"),
                    )
            except Exception as exc:
                errors.append(
                    {
                        "id": row.get("id"),
                        "origin": row.get("origin"),
                        "order_nbr": row.get("order_nbr"),
                        "error": str(exc),
                    }
                )
                continue
            if stored:
                updated += 1
    finally:
        if owns_client:
            client.close()
    return {"checked": len(rows), "updated": updated, "errors": errors}


def _quantity(value: object) -> Decimal | None:
    """One line's quantity as an exact decimal.

    Integers, floats and Decimals are quantities; a bool is not a
    number, and neither is a string, None or any other type — those
    answer None, and nothing here ever raises.
    """
    if isinstance(value, bool) or not isinstance(value, (int, float, Decimal)):
        return None
    if isinstance(value, Decimal):
        return value
    try:
        return Decimal(str(value))
    except (InvalidOperation, ValueError):
        return None


def _sum_by_item(rows: object, quantity_key: str) -> dict[str, Decimal] | None:
    """One side's quantities summed per ``item_code``.

    ``rows`` of None is no lines.  A line that is not a dict, that
    has no non-empty string ``item_code``, or that has no numeric
    quantity makes the whole side unusable — the function answers
    None, so a hostile line can never become an error.
    """
    if rows is None:
        rows = []
    if not isinstance(rows, list):
        return None
    totals: dict[str, Decimal] = {}
    for row in rows:
        if not isinstance(row, dict):
            return None
        item_code = row.get("item_code")
        if not isinstance(item_code, str) or not item_code:
            return None
        quantity = _quantity(row.get(quantity_key))
        if quantity is None:
            return None
        totals[item_code] = totals.get(item_code, Decimal(0)) + quantity
    return totals


def release_unchanged(lines: object, erp_status: object, erp_lines: object) -> bool:
    """Whether the readback shows the released order unchanged.

    Reads and writes nothing.  The released side sums ``quantity`` per
    ``item_code`` over ``lines``; the ERP side sums ``order_qty`` per
    ``item_code`` over the ``erp_lines`` whose ``cancelled`` is not
    true, so an item whose every ERP line is cancelled is not on the
    ERP side, and a null ``erp_lines`` is no lines.  Answers True
    only when all three hold — ``erp_status`` is not ``Canceled``
    or ``Missing``,
    both sides hold the same item codes, and each item's two sums
    differ by no more than 0.0001 — and False otherwise.
    ``received_qty``, ``completed``, ``promised``, the warehouse, and
    every price or value are not compared.  A line on either side
    that is not a dict with a non-empty string ``item_code`` and a
    numeric quantity is unusable: the readback cannot be verified, so
    the answer is False, never an error.
    """
    if erp_status in ("Canceled", MISSING_ERP_STATUS):
        return False
    if erp_lines is not None and not isinstance(erp_lines, list):
        return False
    active_erp_lines = [
        row
        for row in (erp_lines or [])
        if not (isinstance(row, dict) and row.get("cancelled") is True)
    ]
    released = _sum_by_item(lines, "quantity")
    erp = _sum_by_item(active_erp_lines, "order_qty")
    if released is None or erp is None:
        return False
    if set(released) != set(erp):
        return False
    for item_code in released:
        try:
            difference = abs(released[item_code] - erp[item_code])
            within_tolerance = difference <= _UNCHANGED_TOLERANCE
        except InvalidOperation:
            # A NaN or an infinite difference (inf over inf) cannot be
            # within the tolerance.
            return False
        if not within_tolerance:
            return False
    return True


def line_unchanged(
    item_code: object, quantity: object, erp_status: object, erp_lines: object
) -> bool:
    """Whether the readback shows one released line unchanged.

    Reads and writes nothing.  The ERP side sums ``order_qty`` over
    the ``erp_lines`` whose ``item_code`` is ``item_code`` and whose
    ``cancelled`` is not true — a null ``erp_lines`` is no lines, and
    an item with no such ERP line answers False — and the answer is
    True only when ``erp_status`` is not ``Canceled`` or
    ``Missing`` and the sum
    differs from ``quantity`` by no more than the module's tolerance
    of 0.0001: the one-line judgement of ``release_unchanged``, which
    compares the whole order.  Unusable data answers False, never an
    error: an ``erp_lines`` that is not a list, a ``quantity`` that
    is not a number, and an ERP line of the item without a numeric
    ``order_qty`` all make the readback unverifiable.
    """
    if erp_status in ("Canceled", MISSING_ERP_STATUS):
        return False
    released = _quantity(quantity)
    if released is None:
        return False
    if erp_lines is not None and not isinstance(erp_lines, list):
        return False
    total: Decimal | None = None
    for row in erp_lines or []:
        if not isinstance(row, dict) or row.get("item_code") != item_code:
            continue
        if row.get("cancelled") is True:
            continue
        order_qty = _quantity(row.get("order_qty"))
        if order_qty is None:
            return False
        total = order_qty if total is None else total + order_qty
    if total is None:
        return False
    try:
        return abs(released - total) <= _UNCHANGED_TOLERANCE
    except InvalidOperation:
        # A NaN or an infinite difference (inf over inf) cannot be
        # within the tolerance.
        return False
