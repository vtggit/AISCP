"""Fail-closed client for an Odoo database's JSON-RPC endpoint.

``OdooClient`` talks to one Odoo database over its ``/jsonrpc`` endpoint.
``authenticate()`` posts ``common.authenticate`` once and caches the uid
for the client's lifetime; ``search_read()`` posts ``object.execute_kw``
against one model, carrying only the given fields, limit, offset and,
when given, order. ``read_products()`` maps ``product.product`` records
onto the ``InventoryItemCreate`` shape, ``read_on_hand()`` sums internal
``stock.quant`` quantities per item and site onto the ``OnHandUpsert``
shape, ``read_item_sites()`` maps the distinct item/site pairs holding
internal stock onto the ``ItemSiteUpsert`` shape,
``read_sold_out_item_sites()`` maps the named item/site pairs Odoo
still has onto the same shape, ``read_demand_events()``
maps completed customer shipments and production issues
(``stock.move``) onto the
``DemandEventUpsert`` shape, ``read_lead_time_observations()`` maps
completed supplier receipts (``stock.move``) onto the
``LeadTimeObservationUpsert`` shape, ``read_open_purchase_lines()``
maps ``purchase.order.line`` rows with an open move onto the
``OpenPurchaseLineUpsert`` shape, ``read_open_sales_lines()`` maps
``sale.order.line`` rows with an open move onto the
``open_sales_lines`` upsert shape,
``read_supplier_terms()`` maps ``product.supplierinfo`` rows onto the
``supplier_terms`` upsert shape, ``read_company_currencies()``
answers the sorted distinct uppercase currency codes of
``res.company``, and ``read_released_orders()`` reads the released
orders named by ``{origin, order_nbr}`` entries, one answer per entry
in input order (``None`` when no such order stands) in the
``AcumaticaClient.read_purchase_orders`` shape without the total.
An entry may also carry ``lines`` — the lines the release sent —
in which case a merged order is followed hop by hop, confirmed by
those lines, instead of by the lowest id alone; without ``lines``
the answer takes at most seven ``search_read`` calls on
``purchase.order``, ``purchase.order.line``, ``product.product``,
``stock.picking.type`` and ``stock.warehouse`` (``authenticate``
and ``fields_get`` are not counted), and
``create_draft_purchase_order()`` creates one DRAFT ``purchase.order``
for an item/site/supplier
triple, idempotent on an origin tag — an order already carrying the
tag in ``draft``, ``sent`` or ``to approve`` state, alone or merged
with other tags, is reused only when it has exactly one line of the
item whose vendor and quantity match the confirm (within 0.005),
otherwise an ``OdooDraftConflictError`` names the order and its
state and nothing is created — and gated by the
``ODOO_ALLOW_WRITES`` write switch, and
``preview_draft_purchase_order()`` read-only previews that same
resolution and existing-order lookup: only ``search_read`` reads,
never a create, and it does not consult the write switch.
``create_draft_purchase_orders()`` and
``preview_draft_purchase_orders()`` take a whole batch of
``{site_code, supplier_code, origin, lines}`` entries, each line
``{item_code, quantity, unit_cost}`` with the quantity in the
item's own unit and the cost in the API user's company's currency,
and answer one ``{origin, outcome, order_nbr, status,
warehouse_code, vendor_code, line_count, error}`` result per entry
in input order, with ``created`` (or ``would_create`` in a preview),
``exists`` or ``error`` as the outcome and the order's ``name`` and
``state`` as ``order_nbr`` and ``status``. They read the records
for all entries at once — one ``search_read`` per model for
``stock.warehouse``, ``res.partner``, ``product.product``,
``res.company`` and ``res.currency``, plus one unbounded
``purchase.order`` existence read on ``state != 'cancel'`` with
exact post-filtering on the origin — and convert each cost by the
target currency's ``rate`` against the ``res.currency`` record
with rate 1.0.
``write_reorder_rule()`` writes the ``product_min_qty`` and
``product_max_qty`` of the one active ``stock.warehouse.orderpoint``
for an item/site, gated by the same write switch, and verifies the
change by reading the same rule id back.

The sync reads Odoo 18, 19 and 20. Field names that differ between
those versions are resolved from the server itself with
``fields_get``, asked once per model for the client's lifetime;
a product's unit is ``uom_id`` in every version.
A draft purchase order line carries its unit under the name
``purchase.order.line`` has for it, asked with ``fields_get``
just before the create.

Configuration is read from the environment at call time:

- ``ODOO_BASE_URL``: http(s) origin, no path, query, or fragment; must be
  ``https://`` unless ``ODOO_ALLOW_INSECURE`` is set to one of ``1``,
  ``true``, ``yes``, or ``on``.
- ``ODOO_DB``: the Odoo database name.
- ``ODOO_LOGIN``: the login sent to ``common.authenticate``.
- ``ODOO_API_KEY``: the API key sent to ``common.authenticate``.
- ``ODOO_TIMEOUT_SECONDS``: optional per-request timeout in seconds, read
  at call time; a positive number (an integer or a decimal such as ``90``
  or ``12.5``) replaces the 30-second default, while unset, blank, zero,
  negative, or non-numeric values keep it.
- ``ODOO_CA_BUNDLE``: optional CA bundle path for TLS verification; blank
  after trimming whitespace is treated as unset.
- ``ODOO_ALLOW_INSECURE``: optional; only ``1``, ``true``, ``yes``, or
  ``on`` (case-insensitive, whitespace-trimmed) accepts an ``http://``
  base URL.
- ``ODOO_ALLOW_WRITES``: optional; only ``1``, ``true``, ``yes``, or
  ``on`` (case-insensitive, whitespace-trimmed) enables the write
  paths; anything else makes the write paths raise
  ``OdooWritesDisabledError`` before any request.

The client fails closed: configuration and argument problems raise before
any request, every request goes only to the configured origin (scheme,
host and port) so the API key never reaches another host, and no error
message contains the API key, the login, or a response body.
Authenticate-phase failures (transport, JSON-RPC error, ``false``, or
non-integer result) raise ``OdooAuthError``; ``search_read``-phase
failures raise ``OdooError`` naming the model. The write paths fail
closed on a switch: unless ``ODOO_ALLOW_WRITES`` is enabled,
``create_draft_purchase_order`` and ``write_reorder_rule`` raise
``OdooWritesDisabledError`` before authentication, configuration
validation, or any request. The client performs no automatic retries.
"""

import json
import logging
import math
import re
import ssl
from datetime import UTC, date, datetime
from decimal import Decimal, InvalidOperation
from typing import Any
from urllib.parse import quote

import httpx

from app.feed import erp_env
from app.feed.switches import env_switch
from app.numeric import finite_number as _finite_float

logger = logging.getLogger(__name__)

_MAX_ITEM_CODE_LENGTH = 64

__all__ = [
    "OdooAuthError",
    "OdooClient",
    "OdooConfigError",
    "OdooDraftConflictError",
    "OdooError",
    "OdooWriteVerificationError",
    "OdooWritesDisabledError",
]

BASE_URL_VAR = "ODOO_BASE_URL"
DB_VAR = "ODOO_DB"
LOGIN_VAR = "ODOO_LOGIN"
API_KEY_VAR = "ODOO_API_KEY"
CA_BUNDLE_VAR = "ODOO_CA_BUNDLE"
TIMEOUT_VAR = "ODOO_TIMEOUT_SECONDS"
ALLOW_INSECURE_VAR = "ODOO_ALLOW_INSECURE"
ALLOW_WRITES_VAR = "ODOO_ALLOW_WRITES"

_JSONRPC_PATH = "/jsonrpc"
_REQUEST_TIMEOUT = 30.0
_REORDER_TOLERANCE = 1e-6
_DRAFT_LINE_QTY_TOLERANCE = 0.005
_UNIT_FIELD_CANDIDATES = ("uom_id", "product_uom_id", "product_uom")
_MODEL_RE = re.compile(r"[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*")
_BASE_URL_ERROR = (
    f"{BASE_URL_VAR} must be an http(s) origin with no path, query, or fragment"
)
_INSECURE_URL_ERROR = (
    f"{BASE_URL_VAR} must use https unless {ALLOW_INSECURE_VAR} is set to 1 or true"
)


class OdooError(Exception):
    """An Odoo request failed.

    The message names the model (for ``search_read``-phase failures) or
    the failure class; it never contains the API key, the login, or a
    response body.

    ``answered`` is True when the server answered with a JSON-RPC
    envelope, and False when no JSON-RPC answer arrived — a
    transport failure, an HTTP error status, or a body that is not a
    JSON-RPC envelope. It is True by default.
    """

    answered = True


class OdooConfigError(OdooError):
    """Odoo configuration is missing or invalid.

    The message names the offending environment variable and never its value.
    """


class OdooAuthError(OdooError):
    """The ``common.authenticate`` phase failed.

    Raised for every authenticate-phase failure (transport, JSON-RPC
    error, ``false``, or non-integer result); the message names the
    failure class but never the API key, the login, or a response body.
    """


class OdooWritesDisabledError(OdooError):
    """The explicit write switch is off.

    Raised by the write paths (``create_draft_purchase_order`` and
    ``write_reorder_rule``) when ``ODOO_ALLOW_WRITES`` is not set to
    an enabling value; the message is fixed and never contains
    environment values, credentials, or request payloads. It is not an
    authentication failure.
    """


class OdooDraftConflictError(OdooError):
    """An existing purchase order does not match the confirm.

    Raised by ``create_draft_purchase_order`` when exactly one
    ``purchase.order`` in ``draft``, ``sent`` or ``to approve`` state
    carries the origin tag but its lines do not match the confirm —
    it must have exactly one line of the resolved product, whose
    ``partner_id`` is the resolved vendor, and whose ``product_qty``
    equals the confirm's quantity within 0.005 — and nothing is
    created, written, or cancelled. The message names the order's
    ``name`` and state and tells the operator to change or cancel it
    in Odoo, then confirm again. Raised by both the create and the
    preview when several such orders carry the tag, naming their
    names sorted.
    """


class OdooWriteVerificationError(OdooError):
    """The read-back after a write did not match the intended values.

    Raised by ``write_reorder_rule`` when the
    ``stock.warehouse.orderpoint`` read back after a ``write`` does not
    carry the intended ``product_min_qty`` and ``product_max_qty``; the
    message names the item, the site, and the field that did not match,
    and never contains the API key, the login, or a response body. A
    read-back transport or JSON-RPC failure raises the plain
    ``OdooError`` instead and is never reported as a successful
    verification.
    """


def _require_env(name: str) -> str:
    return erp_env.require_env(name, OdooConfigError)


def _allow_insecure() -> bool:
    """Return True only when ``ODOO_ALLOW_INSECURE`` is set to a
    truthy value.

    Enabled only for ``1``, ``true``, ``yes``, or ``on``
    (case-insensitive, whitespace-trimmed); unset, blank, or any other
    value keeps ``http://`` base URLs rejected.
    """
    return env_switch(ALLOW_INSECURE_VAR)


def _writes_enabled() -> bool:
    """Return True only when ``ODOO_ALLOW_WRITES`` enables writes.

    Enabled only for ``1``, ``true``, ``yes``, or ``on``
    (case-insensitive, whitespace-trimmed); unset, blank, or any other
    value keeps the write path disabled.
    """
    return env_switch(ALLOW_WRITES_VAR)


def _validate_base_url(base_url: str, allow_insecure: bool) -> str:
    """Return the origin with any trailing slash dropped, or raise."""
    return erp_env.validate_base_url(
        base_url,
        OdooConfigError,
        _BASE_URL_ERROR,
        insecure_message=_INSECURE_URL_ERROR,
        allow_insecure=allow_insecure,
    )


def _ca_bundle_path() -> str | None:
    return erp_env.ca_bundle_path(CA_BUNDLE_VAR)


def _request_timeout() -> float:
    """Return the per-request timeout in seconds, read at call time.

    A positive finite number (an integer or a decimal such as ``90``
    or ``12.5``) wins; unset, blank, zero, negative, non-numeric, or
    non-finite values fall back to the 30-second default.
    """
    return erp_env.request_timeout(TIMEOUT_VAR, _REQUEST_TIMEOUT)


def _ensure_ca_bundle_readable(ca_bundle: str | None) -> None:
    return erp_env.ensure_ca_bundle_readable(ca_bundle, CA_BUNDLE_VAR, OdooConfigError)


def _build_client(ca_bundle: str | None, timeout: float) -> httpx.Client:
    return erp_env.build_client(
        ca_bundle, timeout, OdooConfigError, CA_BUNDLE_VAR, "the Odoo client"
    )


def _validate_model(model: object) -> None:
    if not isinstance(model, str) or _MODEL_RE.fullmatch(model) is None:
        raise ValueError(
            "model must be a dotted lowercase identifier such as 'product.product'"
        )


def _validate_fields(fields: object) -> list[str]:
    if not isinstance(fields, (list, tuple)):
        raise ValueError("fields must be a list of non-empty strings")
    for field in fields:
        if not isinstance(field, str) or not field:
            raise ValueError("fields must be a list of non-empty strings")
    return list(fields)


def _validate_limit_offset(limit: object, offset: object) -> None:
    if limit is not None and (
        isinstance(limit, bool) or not isinstance(limit, int) or limit < 0
    ):
        raise ValueError("limit must be a non-negative int (not a bool) or None")
    if isinstance(offset, bool) or not isinstance(offset, int) or offset < 0:
        raise ValueError("offset must be a non-negative int (not a bool)")


_ORDER_ITEM_RE = re.compile(r"^[a-z_][a-z0-9_.]*( asc| desc)?$", re.IGNORECASE)
_DATE_RE = re.compile(r"\d{4}-\d{2}-\d{2}")
_DATE_BOUND_RE = re.compile(
    r"(\d{4})-(\d{2})-(\d{2})"
    r"(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?"
    r"(?:Z|([+-])(\d{2})(?::?(\d{2}))?)?)?"
)


def _validate_order(order: object) -> None:
    if order is None:
        return
    if not isinstance(order, str) or not order.strip():
        raise ValueError("order must be a non-empty string or None")
    for item in order.split(","):
        if _ORDER_ITEM_RE.fullmatch(item.strip()) is None:
            raise ValueError(
                "order must name columns with an optional asc or desc "
                "direction, e.g. 'id asc' or 'date desc, id asc'"
            )


def _date_part(value: object) -> str | None:
    """Return the ``YYYY-MM-DD`` date part of an Odoo date or datetime.

    Accepts a bare date (``2026-10-15``) or a datetime (``2026-10-15
    14:30:00`` or ``2026-10-15T14:30:00``, with or without a timezone
    suffix); missing values, non-strings, and dates that do not parse
    (such as ``2026-02-30``) yield None.
    """
    if not isinstance(value, str):
        return None
    match = _DATE_RE.match(value.strip())
    if match is None:
        return None
    try:
        date.fromisoformat(match.group(0))
    except ValueError:
        return None
    return match.group(0)


def _date_bound(value: object) -> tuple[bool, date | None]:
    """Return ``(True, bound)`` for a usable date bound, ``(False, None)``
    for a present but unparseable one.

    A missing or ``False`` (or null) bound is unbounded, yielding
    ``(True, None)``; a value that is wholly a parseable date or
    datetime yields the date part, and any other present value —
    including one with trailing garbage or an invalid time — is
    unparseable.
    """
    if value is None or value is False:
        return True, None
    if not isinstance(value, str):
        return False, None
    match = _DATE_BOUND_RE.fullmatch(value.strip())
    if match is None:
        return False, None
    year, month, day, hour, minute, second, _sign, offset_hour, offset_minute = (
        match.groups()
    )
    try:
        bound = date(int(year), int(month), int(day))
    except ValueError:
        return False, None
    if hour is not None and not (
        0 <= int(hour) <= 23
        and 0 <= int(minute) <= 59
        and (second is None or 0 <= int(second) <= 59)
    ):
        return False, None
    if offset_hour is not None and not (
        0 <= int(offset_hour) <= 23
        and (offset_minute is None or 0 <= int(offset_minute) <= 59)
    ):
        return False, None
    return True, bound


def _uom_display_name(uom_id: object) -> str | None:
    """Return the display name of an Odoo ``[id, name]`` ref, or None."""
    if isinstance(uom_id, (list, tuple)) and len(uom_id) >= 2:
        name = uom_id[1]
        if isinstance(name, str):
            return name
    return None


def _supplier_code(partner: object) -> str | None:
    """Return a vendor's supplier code, or None.

    The vendor's ``ref`` when it is a non-empty string, else the
    vendor's ``name``; a partner with neither yields None.
    """
    if not isinstance(partner, dict):
        return None
    for field in ("ref", "name"):
        value = partner.get(field)
        if isinstance(value, str) and value.strip():
            return value
    return None


def _usable_item_code(value: object) -> str | None:
    """Return a usable ``default_code``, or None.

    A non-empty string of at most 64 characters: the item code
    columns hold 64 characters, so a longer code counts as no code.
    """
    if isinstance(value, str) and 0 < len(value) <= _MAX_ITEM_CODE_LENGTH:
        return value
    return None


def _non_negative_float(value: object) -> float | None:
    """Return a finite, non-negative number as a float, else None.

    A negative cost or lead time is an unknown value, not a usable
    one, so it reads as null just like a missing or non-finite one.
    """
    number = _finite_float(value)
    if number is None or number < 0:
        return None
    return number


def _ref_id(value: object) -> int | None:
    """Return the id of an Odoo m2o ref, or None when unresolvable.

    Accepts a bare id or the ``[id, name]`` pair; ``False``, ``None``,
    and other shapes yield None.
    """
    if isinstance(value, (list, tuple)) and value:
        value = value[0]
    if isinstance(value, bool):
        return None
    if isinstance(value, int) and value > 0:
        return value
    return None


def _draft_po_line_matches(
    line: dict, product_id: int, partner_id: int, quantity: float
) -> bool:
    """Whether one draft-PO line matches the confirm's triple.

    The line's ``product_id`` and ``partner_id`` must resolve to the
    given ids, and its ``product_qty`` must be a finite number within
    0.005 of the confirm's quantity; a missing or non-numeric
    quantity, and any non-matching or unresolvable ref, do not match,
    so the caller fails closed on a conflict instead.
    """
    line_product = _ref_id(line.get("product_id"))
    line_partner = _ref_id(line.get("partner_id"))
    line_quantity = _finite_float(line.get("product_qty"))
    return (
        line_product == product_id
        and line_partner == partner_id
        and line_quantity is not None
        and abs(line_quantity - quantity) <= _DRAFT_LINE_QTY_TOLERANCE
    )


_DRAFT_PO_OPEN_STATES = ("draft", "sent", "to approve")


def _draft_po_record_matches_tag(record: dict, tag: str) -> bool:
    """Whether a search result counts as carrying the origin tag.

    The ``ilike`` search is case-insensitive and treats ``%`` and
    ``_`` in the tag as wildcards, so it can also return orders for
    other items or sites. A record counts only in an open state and
    when its ``origin`` is the tag or has the tag as one of the parts
    it separates on ``", "`` (a merged order).
    """
    state = record.get("state")
    origin = record.get("origin")
    return (
        isinstance(state, str)
        and state in _DRAFT_PO_OPEN_STATES
        and isinstance(origin, str)
        and (origin == tag or tag in origin.split(", "))
    )


def _draft_po_conflict_message(name: str, state: str) -> str:
    """Return the conflict message naming one existing order and state."""
    if state == "draft":
        prefix = f"Draft purchase order {name}"
    elif state == "sent":
        prefix = f"Purchase order {name} (sent to the supplier)"
    elif state == "to approve":
        prefix = f"Purchase order {name} (waiting for approval)"
    else:
        prefix = f"Purchase order {name} ({state})"
    return (
        f"{prefix} already exists for this item-site with a different "
        "supplier, item or quantity. Change or cancel it in Odoo, "
        "then confirm again."
    )


def _draft_po_several_message(names: list[str]) -> str:
    """Return the conflict message naming several existing orders."""
    return (
        "Several purchase orders already exist for this item-site: "
        f"{', '.join(sorted(names))}. Cancel all but one in Odoo, "
        "then try again."
    )


def _validate_batch_draft_po_orders(orders: object) -> list[dict[str, Any]]:
    """Validate a batch of draft-PO entries with no network; return them.

    ``orders`` must be a list of ``{site_code, supplier_code, origin,
    lines}`` dicts, each line a ``{item_code, quantity, unit_cost}``
    dict. A code or origin that is not a non-empty string, an origin
    containing a comma or repeated by an earlier entry, no lines, a
    line that is not a dict or has no non-empty item code, a quantity
    that is not a finite number above 0, and a unit cost that is not a
    finite number of at least 0 (bools are not numbers) all raise
    ``ValueError`` naming ``orders[<index>]``.
    """
    if not isinstance(orders, list):
        raise ValueError(
            "orders must be a list of {site_code, supplier_code, origin, lines} dicts"
        )
    validated: list[dict[str, Any]] = []
    seen_origins: dict[str, int] = {}
    for index, entry in enumerate(orders):
        if not isinstance(entry, dict):
            raise ValueError(
                f"orders[{index}] must be a dict with site_code, "
                "supplier_code, origin and lines"
            )
        for field in ("site_code", "supplier_code", "origin"):
            if not isinstance(entry.get(field), str) or not entry.get(field):
                raise ValueError(f"orders[{index}].{field} must be a non-empty string")
        origin = entry["origin"]
        if "," in origin:
            raise ValueError(f"orders[{index}].origin must not contain a comma")
        if origin in seen_origins:
            raise ValueError(
                f"orders[{index}].origin is a duplicate of "
                f"orders[{seen_origins[origin]}].origin"
            )
        seen_origins[origin] = index
        lines = entry.get("lines")
        if not isinstance(lines, list) or not lines:
            raise ValueError(
                f"orders[{index}].lines must be a non-empty list of "
                "{item_code, quantity, unit_cost} dicts"
            )
        validated_lines: list[dict[str, Any]] = []
        for line_index, line in enumerate(lines):
            if not isinstance(line, dict):
                raise ValueError(
                    f"orders[{index}].lines[{line_index}] must be a dict "
                    "with item_code, quantity and unit_cost"
                )
            item_code = line.get("item_code")
            if not isinstance(item_code, str) or not item_code:
                raise ValueError(
                    f"orders[{index}].lines[{line_index}].item_code "
                    "must be a non-empty string"
                )
            quantity_value = _finite_float(line.get("quantity"))
            if quantity_value is None or quantity_value <= 0:
                raise ValueError(
                    f"orders[{index}].lines[{line_index}].quantity "
                    "must be a positive finite number"
                )
            unit_cost_value = _finite_float(line.get("unit_cost"))
            if unit_cost_value is None or unit_cost_value < 0:
                raise ValueError(
                    f"orders[{index}].lines[{line_index}].unit_cost "
                    "must be a finite number of at least 0"
                )
            quantity = line.get("quantity")
            validated_lines.append(
                {
                    "item_code": item_code,
                    "quantity": (
                        quantity
                        if isinstance(quantity, (int, float))
                        else quantity_value
                    ),
                    "quantity_value": quantity_value,
                    "unit_cost_value": unit_cost_value,
                }
            )
        validated.append(
            {
                "site_code": entry["site_code"],
                "supplier_code": entry["supplier_code"],
                "origin": origin,
                "lines": validated_lines,
            }
        )
    return validated


def _validate_released_orders(released: object) -> list[dict[str, Any]]:
    """Validate a batch of released-order entries with no network.

    ``released`` must be a list of ``{origin, order_nbr}`` dicts, each
    origin and order number a non-empty string, and no origin may be
    repeated by an earlier entry.  An entry may also carry ``lines``,
    a list of ``{item_code, quantity}`` dicts with a non-empty string
    item code and a finite numeric quantity, used to confirm a merged
    order; ``lines`` of None counts as absent.  Every fault raises
    ``ValueError`` naming ``released[<index>]``.
    """
    if not isinstance(released, list):
        raise ValueError("released must be a list of {origin, order_nbr} dicts")
    validated: list[dict[str, Any]] = []
    seen_origins: dict[str, int] = {}
    for index, entry in enumerate(released):
        if not isinstance(entry, dict):
            raise ValueError(
                f"released[{index}] must be a dict with origin and order_nbr"
            )
        origin = entry.get("origin")
        if not isinstance(origin, str) or not origin:
            raise ValueError(f"released[{index}].origin must be a non-empty string")
        order_nbr = entry.get("order_nbr")
        if not isinstance(order_nbr, str) or not order_nbr:
            raise ValueError(f"released[{index}].order_nbr must be a non-empty string")
        if origin in seen_origins:
            raise ValueError(
                f"released[{index}].origin is a duplicate of "
                f"released[{seen_origins[origin]}].origin"
            )
        seen_origins[origin] = index
        lines = entry.get("lines")
        if lines is None:
            validated.append({"origin": origin, "order_nbr": order_nbr, "lines": None})
            continue
        if not isinstance(lines, list):
            raise ValueError(f"released[{index}].lines must be a list")
        validated_lines: list[dict[str, Any]] = []
        for line_index, line in enumerate(lines):
            if not isinstance(line, dict):
                raise ValueError(
                    f"released[{index}].lines[{line_index}] must be a dict"
                )
            item_code = line.get("item_code")
            if not isinstance(item_code, str) or not item_code:
                raise ValueError(
                    f"released[{index}].lines[{line_index}].item_code "
                    "must be a non-empty string"
                )
            quantity = line.get("quantity")
            if isinstance(quantity, bool) or _finite_float(quantity) is None:
                raise ValueError(
                    f"released[{index}].lines[{line_index}].quantity "
                    "must be a finite number"
                )
            validated_lines.append({"item_code": item_code, "quantity": quantity})
        validated.append(
            {"origin": origin, "order_nbr": order_nbr, "lines": validated_lines}
        )
    return validated


def _released_origin_carries(record_origin: object, tag: str) -> bool:
    """Whether an order's ``origin`` carries the tag exactly.

    The tag is the whole ``origin`` or one of the parts it separates
    on ``", "``. The comparison is case-sensitive and treats ``%``
    and ``_`` in the tag as ordinary characters.
    """
    return isinstance(record_origin, str) and (
        record_origin == tag or tag in record_origin.split(", ")
    )


def _released_decimal(value: object) -> Decimal | None:
    """One quantity as an exact decimal, or None when it is unusable."""
    if isinstance(value, bool):
        return None
    if isinstance(value, Decimal):
        return value if value.is_finite() else None
    if not isinstance(value, (int, float)) or not math.isfinite(value):
        return None
    try:
        return Decimal(str(value))
    except (InvalidOperation, ValueError):
        return None


def _released_line_match_score(
    release_lines: list[dict[str, Any]] | None,
    candidate_lines: list[dict[str, Any]],
) -> int:
    """How well a candidate order's lines carry a release's lines.

    Answers 2 when the candidate's lines for the release's items
    are exactly the release's lines, item and quantity for item,
    1 when every release item's summed ``order_qty`` in the
    candidate matches the release's summed quantity within the
    draft-line tolerance, and 0 otherwise.  Lines of other items
    in the candidate do not count against it: a merged order also
    carries other releases' lines.  A release without lines
    scores 0, so it confirms nothing.
    """
    if not release_lines:
        return 0
    wanted: dict[str, Decimal] = {}
    wanted_lines: list[tuple[str, Decimal]] = []
    for line in release_lines:
        quantity = _released_decimal(line.get("quantity"))
        if quantity is None:
            return 0
        item_code = line.get("item_code")
        if not isinstance(item_code, str) or not item_code:
            return 0
        wanted_lines.append((item_code, quantity))
        wanted[item_code] = wanted.get(item_code, Decimal(0)) + quantity
    candidate: dict[str, Decimal] = {}
    filtered: list[tuple[str, Decimal]] = []
    for line in candidate_lines:
        if not isinstance(line, dict):
            continue
        item_code = line.get("item_code")
        if item_code not in wanted:
            continue
        quantity = _released_decimal(line.get("order_qty"))
        if quantity is None:
            return 0
        filtered.append((item_code, quantity))
        candidate[item_code] = candidate.get(item_code, Decimal(0)) + quantity
    if sorted(filtered) == sorted(wanted_lines):
        return 2
    tolerance = Decimal(str(_DRAFT_LINE_QTY_TOLERANCE))
    if set(candidate) == set(wanted) and all(
        abs(candidate[item_code] - wanted[item_code]) <= tolerance
        for item_code in wanted
    ):
        return 1
    return 0


def _lowest_id_record(records: list[dict]) -> dict:
    """The record with the lowest usable id; a missing id sorts last."""
    return min(
        records,
        key=lambda record: (
            _ref_id(record.get("id"))
            if _ref_id(record.get("id")) is not None
            else 1 << 62
        ),
    )


def _usable_unit_factor(factors: dict, unit_id: int | None) -> float | None:
    """Return the unit's factor when it is a usable base-unit factor.

    A usable factor is a finite number greater than zero; a missing
    unit, and a missing, zero, negative, or non-finite factor, yield
    None.
    """
    if unit_id is None:
        return None
    factor = _finite_float(factors.get(unit_id))
    if factor is None or factor <= 0:
        return None
    return factor


def _to_base_unit(
    quantity: float,
    line_unit: int | None,
    product_unit: int | None,
    factors: dict,
) -> float | None:
    """Convert a line quantity to the product's base unit.

    A line with no unit, or whose unit is the product's own unit, is
    taken as is. A line whose unit differs from the product's unit
    yields ``quantity * factor(line unit) / factor(product unit)``, or
    None when the conversion is unusable: the product has no unit,
    either factor is missing, zero, negative, or non-finite, or the
    converted quantity is not finite.
    """
    if line_unit is None or line_unit == product_unit:
        return quantity
    line_factor = _usable_unit_factor(factors, line_unit)
    if line_factor is None:
        return None
    product_factor = _usable_unit_factor(factors, product_unit)
    if product_factor is None:
        return None
    converted = quantity * line_factor / product_factor
    if not math.isfinite(converted):
        return None
    return converted


class OdooClient:
    """Fail-closed client for one Odoo database's JSON-RPC endpoint.

    ``client`` may inject an ``httpx.Client`` (used by tests to stub the
    transport with ``httpx.MockTransport``); when omitted the client builds
    its own from the call-time configuration (verified TLS, optional CA
    bundle, per-request timeout) and closes it in :meth:`close`. Every
    request goes only to the configured origin's ``/jsonrpc`` path. The uid
    obtained from ``common.authenticate`` is cached for the client's
    lifetime; the client performs no automatic retries.
    """

    def __init__(self, client: httpx.Client | None = None) -> None:
        self._client = client
        self._owns_client = client is None
        self._uid: int | None = None
        self._request_id = 0
        self._field_names: dict[str, dict[str, Any]] = {}

    def close(self) -> None:
        """Close the owned HTTP client, if one was built. Idempotent."""
        if self._owns_client and self._client is not None:
            self._client.close()
            self._client = None

    def __enter__(self) -> "OdooClient":
        return self

    def __exit__(self, *exc_info: object) -> None:
        self.close()

    # -- configuration -----------------------------------------------------

    def _load_config(self) -> tuple[str, str, str, str, str | None, float]:
        """Read and validate the environment at call time.

        Returns ``(origin, db, login, api_key, ca_bundle, timeout)``; raises
        ``OdooConfigError`` before any request when a value is missing or
        malformed.
        """
        base_url = _require_env(BASE_URL_VAR)
        origin = _validate_base_url(base_url, _allow_insecure())
        db = _require_env(DB_VAR)
        login = _require_env(LOGIN_VAR)
        api_key = _require_env(API_KEY_VAR)
        ca_bundle = _ca_bundle_path()
        _ensure_ca_bundle_readable(ca_bundle)
        timeout = _request_timeout()
        return origin, db, login, api_key, ca_bundle, timeout

    def _active_client(self, ca_bundle: str | None, timeout: float) -> httpx.Client:
        if self._client is None:
            self._client = _build_client(ca_bundle, timeout)
        return self._client

    # -- JSON-RPC core -----------------------------------------------------

    @staticmethod
    def _failure(error_cls: type[OdooError], subject: str, detail: str) -> OdooError:
        return error_cls(f"{subject} {detail}")

    @staticmethod
    def _unanswered(error_cls: type[OdooError], subject: str, detail: str) -> OdooError:
        error = error_cls(f"{subject} {detail}")
        error.answered = False
        return error

    def _rpc(
        self,
        origin: str,
        ca_bundle: str | None,
        timeout: float,
        service: str,
        method: str,
        args: list[Any],
        error_cls: type[OdooError],
        subject: str,
    ) -> Any:
        """POST one JSON-RPC call to ``{origin}/jsonrpc``; return ``result``.

        ``subject`` names the caller in error messages (the model for
        ``search_read``-phase calls); no message ever contains the API key,
        the login, or a response body.
        """
        body = {
            "jsonrpc": "2.0",
            "method": "call",
            "params": {"service": service, "method": method, "args": args},
            "id": self._next_request_id(),
        }
        try:
            payload = json.dumps(body)
        except (TypeError, ValueError, RecursionError):
            raise ValueError(
                "Odoo request arguments must be JSON-serializable"
            ) from None
        try:
            response = self._active_client(ca_bundle, timeout).post(
                f"{origin}{_JSONRPC_PATH}",
                content=payload,
                headers={"Content-Type": "application/json"},
                timeout=timeout,
            )
        except httpx.HTTPError as exc:
            raise self._unanswered(
                error_cls, subject, f"failed with {type(exc).__name__}"
            ) from None
        except (ssl.SSLError, OSError) as exc:
            raise self._unanswered(
                error_cls, subject, f"failed with {type(exc).__name__}"
            ) from None
        if not 200 <= response.status_code < 300:
            raise self._unanswered(
                error_cls, subject, f"returned HTTP {response.status_code}"
            )
        try:
            envelope = response.json()
        except (ValueError, httpx.HTTPError) as exc:
            raise self._unanswered(
                error_cls,
                subject,
                f"response is not valid JSON ({type(exc).__name__})",
            ) from None
        if not isinstance(envelope, dict):
            raise self._unanswered(
                error_cls, subject, "returned a malformed JSON-RPC envelope"
            )
        if "error" in envelope:
            raise self._failure(error_cls, subject, "returned a JSON-RPC error")
        if "result" not in envelope:
            raise self._unanswered(
                error_cls, subject, "returned a malformed JSON-RPC envelope"
            )
        return envelope["result"]

    def _next_request_id(self) -> int:
        self._request_id += 1
        return self._request_id

    def _ensure_uid(self) -> int:
        if self._uid is None:
            self._uid = self.authenticate()
        return self._uid

    # -- public API ---------------------------------------------------------

    def authenticate(self) -> int:
        """Post ``common.authenticate`` with ``[db, login, api_key, {}]``.

        Returns the uid. A transport failure, a JSON-RPC error body, a
        ``false`` result, or a non-integer result raises ``OdooAuthError``;
        the message names the failure class but never the API key, the
        login, or a response body.
        """
        origin, db, login, api_key, ca_bundle, timeout = self._load_config()
        subject = "Odoo authenticate"
        result = self._rpc(
            origin,
            ca_bundle,
            timeout,
            "common",
            "authenticate",
            [db, login, api_key, {}],
            OdooAuthError,
            subject,
        )
        if result is False:
            raise OdooAuthError("Odoo authenticate was refused by the server")
        if isinstance(result, bool) or not isinstance(result, int):
            raise OdooAuthError("Odoo authenticate returned a non-integer uid")
        return result

    def search_read(
        self,
        model: str,
        domain: Any,
        fields: list[str],
        limit: int | None = None,
        offset: int = 0,
        order: str | None = None,
    ) -> list[dict]:
        """Authenticate (caching the uid), then post ``object.execute_kw``.

        Posts ``[db, uid, api_key, model, "search_read", [domain], {...}]``
        carrying only the given ``fields``, ``limit`` and ``offset`` and,
        when given, ``order`` (forwarded verbatim, e.g. ``"id asc"``, so
        callers can guarantee deterministic, stable pagination), and
        returns the list of record dicts. A transport failure or a
        ``{"error": ...}`` body raises ``OdooError`` naming the model.
        """
        _validate_model(model)
        fields_list = _validate_fields(fields)
        _validate_limit_offset(limit, offset)
        _validate_order(order)
        uid = self._ensure_uid()
        origin, db, _login, api_key, ca_bundle, timeout = self._load_config()
        kwargs: dict[str, Any] = {"fields": fields_list, "offset": offset}
        if limit is not None:
            kwargs["limit"] = limit
        if order is not None:
            kwargs["order"] = order
        subject = f"Odoo request for model '{model}'"
        result = self._rpc(
            origin,
            ca_bundle,
            timeout,
            "object",
            "execute_kw",
            [db, uid, api_key, model, "search_read", [domain], kwargs],
            OdooError,
            subject,
        )
        if not isinstance(result, list) or not all(
            isinstance(row, dict) for row in result
        ):
            raise OdooError(f"{subject} returned a malformed result")
        return result

    def _fields_get(self, model: str) -> dict[str, Any]:
        """Ask the server which fields ``model`` has, once per model.

        Posts ``object.execute_kw`` with ``fields_get``, ``[]`` and
        ``{"attributes": ["type"]}``, the way :meth:`search_read`
        sends its reads, and returns the answer — a mapping of field
        name to its description. The answer is cached for the
        client's lifetime, so a model is asked once. A refused
        question raises ``OdooError`` naming the model, as a refused
        read does, and a non-object answer raises ``OdooError`` with
        the malformed-result message naming the model.
        """
        _validate_model(model)
        if model in self._field_names:
            return self._field_names[model]
        uid = self._ensure_uid()
        origin, db, _login, api_key, ca_bundle, timeout = self._load_config()
        subject = f"Odoo request for model '{model}'"
        result = self._rpc(
            origin,
            ca_bundle,
            timeout,
            "object",
            "execute_kw",
            [db, uid, api_key, model, "fields_get", [], {"attributes": ["type"]}],
            OdooError,
            subject,
        )
        if not isinstance(result, dict):
            raise OdooError(f"{subject} returned a malformed result")
        self._field_names[model] = result
        return result

    def _unit_field_for(self, model: str) -> str:
        """Return the unit field ``model`` has, from :meth:`_fields_get`.

        The first of ``uom_id``, ``product_uom_id`` and ``product_uom``
        the model has — the names Odoo 18, 19 and 20 use for a line's
        or move's unit. A model with none of the three raises
        ``OdooError`` naming the model.
        """
        field_names = self._fields_get(model)
        for candidate in _UNIT_FIELD_CANDIDATES:
            if candidate in field_names:
                return candidate
        raise OdooError(f"Odoo model '{model}' has no unit of measure field")

    def _factor_field_for_uom(self) -> str:
        """Return the ``uom.uom`` factor field, from :meth:`_fields_get`.

        ``factor_inv`` when ``uom.uom`` has that field, and ``factor``
        otherwise.
        """
        if "factor_inv" in self._fields_get("uom.uom"):
            return "factor_inv"
        return "factor"

    def _read_product_code_and_unit(
        self, product_ids: set[int], order: str | None = None
    ) -> tuple[dict[int, str], dict[int, int | None]]:
        """One ``product.product`` read for ``default_code`` and ``uom_id``.

        Over the given product ids (an ``id in [...]`` domain), omitted
        entirely when no id is seen. Returns ``(product_code,
        product_unit)``; ``product_code`` holds only ids with a usable
        code (a string of 1 to 64 characters), and ``product_unit``
        maps every resolved product id to its unit id or None (the
        product has no unit).
        Shared by the readers that convert line quantities to the
        product's base unit: :meth:`read_demand_events`,
        :meth:`read_open_purchase_lines` and
        :meth:`read_open_sales_lines`.
        A product's unit is ``uom_id`` in Odoo 18, 19 and 20.
        """
        product_code: dict[int, str] = {}
        product_unit: dict[int, int | None] = {}
        if product_ids:
            for record in self.search_read(
                "product.product",
                [["id", "in", sorted(product_ids)]],
                ["default_code", "uom_id"],
                order=order,
            ):
                record_id = _ref_id(record.get("id"))
                if record_id is None:
                    continue
                code = _usable_item_code(record.get("default_code"))
                if code is not None:
                    product_code[record_id] = code
                product_unit[record_id] = _ref_id(record.get("uom_id"))
        return product_code, product_unit

    def _read_line_unit_factors(
        self,
        lines: list[dict],
        unit_field: str,
        product_unit: dict[int, int | None],
    ) -> dict[int, object]:
        """One ``uom.uom`` read of the factors the lines' units need.

        Issued only when at least one line's unit differs from its
        product's unit, after the method's other reads: the sorted ids
        of those lines' units and their products' units, with the
        active clause, so a deactivated unit still answers its factor.
        The factor field is ``factor_inv`` when ``uom.uom`` has it,
        and ``factor`` otherwise, resolved with :meth:`_fields_get`
        for Odoo 18, 19 and 20. Both give how many reference units
        one unit is: Odoo 18's ``factor_inv`` ("Bigger Ratio") and
        Odoo 19 and 20's ``factor`` answer 12 for a dozen whose
        reference is the unit and 0.001 for a gram whose reference
        is the kilogram, so the value is kept as read. Returns the
        unit id to raw factor map (empty when no read was issued).
        """
        unit_ids: set[int] = set()
        for line in lines:
            line_unit = _ref_id(line.get(unit_field))
            if line_unit is None:
                continue
            product_unit_id = product_unit.get(_ref_id(line.get("product_id")))
            if line_unit == product_unit_id:
                continue
            unit_ids.add(line_unit)
            if product_unit_id is not None:
                unit_ids.add(product_unit_id)
        if not unit_ids:
            return {}
        factor_field = self._factor_field_for_uom()
        factors: dict[int, object] = {}
        for record in self.search_read(
            "uom.uom",
            [
                ["id", "in", sorted(unit_ids)],
                ["active", "in", [True, False]],
            ],
            [factor_field],
        ):
            record_id = _ref_id(record.get("id"))
            if record_id is not None:
                factors[record_id] = record.get(factor_field)
        return factors

    def read_products(self) -> list[dict]:
        """Read ``product.product`` records shaped for ``InventoryItemCreate``.

        One dict per product with a usable ``default_code`` (a string
        of 1 to 64 characters):
        ``item_code`` the ``default_code``, ``description`` the ``name``,
        ``uom`` the ``uom_id`` display name (the second element of Odoo's
        ``[id, name]`` pair, or null when absent), and ``source_system``
        ``"odoo"``. Products with no ``default_code``, and products
        whose ``default_code`` is longer than 64 characters, are
        skipped (they have no usable key); leaving overlong codes out
        logs one warning naming how many were left out and one of
        their codes, and products without a code are not counted.
        """
        records = self.search_read(
            "product.product", [], ["default_code", "name", "uom_id"]
        )
        items: list[dict] = []
        left_out: list[str] = []
        for record in records:
            code = record.get("default_code")
            if _usable_item_code(code) is None:
                if isinstance(code, str) and len(code) > _MAX_ITEM_CODE_LENGTH:
                    left_out.append(code)
                continue
            name = record.get("name")
            items.append(
                {
                    "item_code": code,
                    "description": name if isinstance(name, str) else None,
                    "uom": _uom_display_name(record.get("uom_id")),
                    "source_system": "odoo",
                }
            )
        if left_out:
            logger.warning(
                "%d product(s) with a default_code longer than 64 "
                "characters left out of the sync, e.g. %r",
                len(left_out),
                left_out[0],
            )
        return items

    def _resolve_product_location_warehouse(
        self,
        product_ids: set[int],
        location_ids: set[int],
        order: str | None = None,
    ) -> tuple[dict[int, str], dict[int, int | None], dict[int, str]]:
        """Resolve product and location ids to item and site codes.

        One ``search_read`` over the given product ids (for
        ``default_code``) plus the location and warehouse resolution
        shared with :meth:`read_item_sites` (see
        :meth:`_resolve_location_warehouse`), each over an ``id in
        [...]`` domain and each omitted entirely when no id is seen.
        Returns ``(product_code, location_warehouse, warehouse_code)``;
        ``product_code`` holds only ids with a usable code (a string
        of 1 to 64 characters) and ``warehouse_code`` only ids with a
        non-empty code, and ``location_warehouse`` maps every resolved
        location id to its warehouse id or None.
        """
        product_code: dict[int, str] = {}
        if product_ids:
            for record in self.search_read(
                "product.product",
                [["id", "in", sorted(product_ids)]],
                ["default_code"],
                order=order,
            ):
                record_id = _ref_id(record.get("id"))
                code = _usable_item_code(record.get("default_code"))
                if record_id is not None and code is not None:
                    product_code[record_id] = code

        location_warehouse, warehouse_code = self._resolve_location_warehouse(
            location_ids, order=order
        )
        return product_code, location_warehouse, warehouse_code

    def _resolve_location_warehouse(
        self,
        location_ids: set[int],
        order: str | None = None,
    ) -> tuple[dict[int, int | None], dict[int, str]]:
        """Resolve location ids to warehouse ids and warehouse codes.

        One ``search_read`` each over the given location ids (for
        ``warehouse_id``) and the warehouses those locations resolve to
        (for ``code``), each over an ``id in [...]`` domain and each
        omitted entirely when no id is seen. Returns
        ``(location_warehouse, warehouse_code)``; ``warehouse_code``
        holds only ids with a non-empty code, and
        ``location_warehouse`` maps every resolved location id to its
        warehouse id or None. Shared by every reader that resolves a
        location to a site: :meth:`read_on_hand`,
        :meth:`read_item_sites`, :meth:`read_demand_events` and
        :meth:`read_lead_time_observations`.
        """
        location_warehouse: dict[int, int | None] = {}
        if location_ids:
            for record in self.search_read(
                "stock.location",
                [["id", "in", sorted(location_ids)]],
                ["warehouse_id"],
                order=order,
            ):
                record_id = _ref_id(record.get("id"))
                if record_id is not None:
                    location_warehouse[record_id] = _ref_id(record.get("warehouse_id"))

        warehouse_ids = {
            warehouse_id
            for warehouse_id in location_warehouse.values()
            if warehouse_id is not None
        }
        warehouse_code: dict[int, str] = {}
        if warehouse_ids:
            for record in self.search_read(
                "stock.warehouse",
                [["id", "in", sorted(warehouse_ids)]],
                ["code"],
                order=order,
            ):
                record_id = _ref_id(record.get("id"))
                code = record.get("code")
                if record_id is not None and isinstance(code, str) and code:
                    warehouse_code[record_id] = code

        return location_warehouse, warehouse_code

    def read_on_hand(self, as_of: str | None = None) -> list[dict]:
        """Read on-hand stock shaped for ``OnHandUpsert``.

        Reads the ``stock.quant`` rows whose location usage is
        ``internal`` (customer, supplier and transit stock excluded),
        resolves each quant's product to its ``default_code`` (the
        ``item_code``) and its location to a warehouse ``code`` (the
        ``site_code``), and sums the ``quantity`` of every quant into
        one row per ``(item_code, site_code)``. A negative sum is kept
        (ERPs report negative stock) and a sum of exactly zero is still
        emitted. A quant whose product has no usable ``default_code``, or whose
        location resolves to no warehouse or to a warehouse with no
        ``code``, is skipped, as is a quant whose quantity is missing,
        non-numeric, non-finite, or too large to represent as a finite
        float (including integers too large to convert to one); and a
        ``(item_code, site_code)`` pair whose summed quantity overflows
        the float range (a non-finite total) is dropped rather than
        emitted, so no row ever carries a non-finite
        ``quantity_on_hand``. Nothing here raises for such rows and no
        quant is folded into another key. The product, location and
        warehouse lookups are one ``search_read`` each, over the ids
        actually seen (an ``id in [...]`` domain), and are omitted
        entirely when no id is seen. Each row carries the given
        ``as_of`` string, or the current UTC time as
        ``YYYY-MM-DDTHH:MM:SSZ`` when ``as_of`` is None or not a
        non-blank string, and ``source_system`` ``"odoo"``. The method
        only reads through :meth:`search_read`; it writes nothing.
        """
        if not isinstance(as_of, str) or not as_of:
            as_of = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")

        quants = self.search_read(
            "stock.quant",
            [["location_id.usage", "=", "internal"]],
            ["product_id", "location_id", "quantity"],
        )

        product_ids: set[int] = set()
        location_ids: set[int] = set()
        for quant in quants:
            product_id = _ref_id(quant.get("product_id"))
            if product_id is not None:
                product_ids.add(product_id)
            location_id = _ref_id(quant.get("location_id"))
            if location_id is not None:
                location_ids.add(location_id)

        product_code, location_warehouse, warehouse_code = (
            self._resolve_product_location_warehouse(product_ids, location_ids)
        )

        totals: dict[tuple[str, str], float] = {}
        overflowed: set[tuple[str, str]] = set()
        for quant in quants:
            item_code = product_code.get(_ref_id(quant.get("product_id")))
            if item_code is None:
                continue
            warehouse_id = location_warehouse.get(_ref_id(quant.get("location_id")))
            if warehouse_id is None:
                continue
            site_code = warehouse_code.get(warehouse_id)
            if site_code is None:
                continue
            quantity = _finite_float(quant.get("quantity"))
            if quantity is None:
                continue
            key = (item_code, site_code)
            if key in overflowed:
                continue
            total = totals.get(key, 0.0) + quantity
            if not math.isfinite(total):
                overflowed.add(key)
                totals.pop(key, None)
                continue
            totals[key] = total

        return [
            {
                "item_code": item_code,
                "site_code": site_code,
                "quantity_on_hand": total,
                "as_of": as_of,
                "source_system": "odoo",
            }
            for (item_code, site_code), total in totals.items()
        ]

    def _read_orderpoint_rules(
        self, product_ids: set[int]
    ) -> dict[tuple[int, int], list[dict]]:
        """The active reorder rules for the given product ids, by pair.

        One ``search_read`` on ``stock.warehouse.orderpoint`` with the
        domain ``[["active", "=", True], ["product_id", "in", ...]]``
        over the product ids in ascending order, requesting
        ``product_id``, ``warehouse_id``, ``product_min_qty`` and
        ``product_max_qty``; omitted entirely when no product id is
        given. Returns the rules grouped by the
        ``(product_id, warehouse_id)`` pair they belong to, keeping
        every rule of a pair so a pair with more than one is visible
        as ambiguous. Shared by :meth:`read_item_sites` and
        :meth:`read_sold_out_item_sites`.
        """
        orderpoint_rules: dict[tuple[int, int], list[dict]] = {}
        if not product_ids:
            return orderpoint_rules
        for record in self.search_read(
            "stock.warehouse.orderpoint",
            [
                ["active", "=", True],
                ["product_id", "in", sorted(product_ids)],
            ],
            [
                "product_id",
                "warehouse_id",
                "product_min_qty",
                "product_max_qty",
            ],
        ):
            rule_product_id = _ref_id(record.get("product_id"))
            rule_warehouse_id = _ref_id(record.get("warehouse_id"))
            if rule_product_id is None or rule_warehouse_id is None:
                continue
            orderpoint_rules.setdefault(
                (rule_product_id, rule_warehouse_id), []
            ).append(record)
        return orderpoint_rules

    def _read_master_lead_times(
        self, products: dict[int, dict]
    ) -> dict[int, float | None]:
        """Each product's master lead time, from its primary vendor.

        The primary vendor is the ``product.supplierinfo`` named by
        the first id in the product's ``seller_ids``; one
        ``search_read`` on ``product.supplierinfo`` over those ids in
        ascending order, requesting ``delay``, omitted entirely when
        no product names a first vendor. Returns the ``delay`` (as a
        float) for every product id, null when the product has no
        ``seller_ids``, that supplierinfo has no numeric ``delay``,
        or its ``delay`` is negative. Shared by
        :meth:`read_item_sites` and
        :meth:`read_sold_out_item_sites`.
        """
        primary_seller: dict[int, int | None] = {}
        seller_ids_seen: set[int] = set()
        for product_id, record in products.items():
            seller_ids = record.get("seller_ids")
            seller_id: int | None = None
            if isinstance(seller_ids, (list, tuple)) and seller_ids:
                seller_id = _ref_id(seller_ids[0])
            primary_seller[product_id] = seller_id
            if seller_id is not None:
                seller_ids_seen.add(seller_id)
        supplier_delay: dict[int, float | None] = {}
        if seller_ids_seen:
            for record in self.search_read(
                "product.supplierinfo",
                [["id", "in", sorted(seller_ids_seen)]],
                ["delay"],
            ):
                record_id = _ref_id(record.get("id"))
                if record_id is not None:
                    supplier_delay[record_id] = _non_negative_float(record.get("delay"))
        return {
            product_id: (
                supplier_delay.get(seller_id) if seller_id is not None else None
            )
            for product_id, seller_id in primary_seller.items()
        }

    @staticmethod
    def _item_site_row(
        item_code: str,
        site_code: str,
        record: dict,
        product_id: int,
        warehouse_id: int,
        rules: list[dict],
        lead_time: float | None,
    ) -> dict:
        """Shape one item/site pair onto the ``ItemSiteUpsert`` shape.

        ``unit_cost`` is the product's ``standard_price`` as a float
        (or null when it is not a finite, non-negative number),
        ``safety_stock`` stays null, and ``master_lead_time_days``
        is the lead time
        read by :meth:`_read_master_lead_times`. When exactly one
        rule matches the pair and both its ``product_min_qty`` and
        ``product_max_qty`` are finite numbers, ``reorder_point``
        and ``max_qty`` carry them as floats and ``order_qty`` their
        difference when it is greater than 0 and finite (a
        difference that overflows the float range leaves
        ``order_qty`` null); a pair with no rule, more than one
        rule, or a rule whose min or max is not a finite number
        leaves all three null. Shared by :meth:`read_item_sites`
        and :meth:`read_sold_out_item_sites`, so both answer the
        same values for a pair.
        """
        reorder_point: float | None = None
        max_qty: float | None = None
        order_qty: float | None = None
        if len(rules) == 1:
            min_qty = _finite_float(rules[0].get("product_min_qty"))
            max_rule_qty = _finite_float(rules[0].get("product_max_qty"))
            if min_qty is not None and max_rule_qty is not None:
                reorder_point = min_qty
                max_qty = max_rule_qty
                order_qty_value = max_rule_qty - min_qty
                if order_qty_value > 0 and math.isfinite(order_qty_value):
                    order_qty = order_qty_value
        return {
            "item_code": item_code,
            "site_code": site_code,
            "unit_cost": _non_negative_float(record.get("standard_price")),
            "reorder_point": reorder_point,
            "safety_stock": None,
            "max_qty": max_qty,
            "order_qty": order_qty,
            "master_lead_time_days": lead_time,
            "source_system": "odoo",
        }

    def read_item_sites(self) -> list[dict]:
        """Read internal-stock item/site pairs shaped for ``ItemSiteUpsert``.

        Reads the ``stock.quant`` rows whose location usage is
        ``internal`` (customer, supplier and transit stock excluded),
        and emits one row per distinct ``(item_code, site_code)`` pair
        where a product holds internal stock: ``item_code`` the
        product's ``default_code`` and ``site_code`` the location's
        warehouse ``code``. A quant whose product has no
        usable ``default_code`` (a string of 1 to 64 characters), or
        whose location resolves to no warehouse or
        to a warehouse with no ``code``, contributes no pair, and the
        same pair reached from several internal locations of one
        warehouse is emitted exactly once. Each row carries
        ``source_system`` ``"odoo"``, ``unit_cost`` the product's
        ``standard_price`` as a float (or null when it is not a
        finite, non-negative number), and ``master_lead_time_days``
        the ``delay`` (as a
        float) of the product's primary vendor — the
        ``product.supplierinfo`` named by the first id in the product's
        ``seller_ids``, or null when the product has no ``seller_ids``
        or that supplierinfo has no numeric, non-negative ``delay``.
        A product's cost
        and lead time are the same across its sites, so the per-pair
        rows of one product repeat them; ``safety_stock`` stays null on
        every row. ``reorder_point``, ``max_qty`` and ``order_qty``
        come from the pair's reorder rules, read in one ``search_read``
        on ``stock.warehouse.orderpoint`` with the domain
        ``[["active", "=", True], ["product_id", "in", ...]]`` over the
        product ids actually seen (ascending) and the fields
        ``product_id``, ``warehouse_id``, ``product_min_qty`` and
        ``product_max_qty``, omitted entirely when no product id is
        seen: a rule belongs to the (product, warehouse) pair whose
        product id is the rule's ``product_id`` id and whose warehouse
        id is the rule's ``warehouse_id`` id; when exactly one rule
        matches the pair and both its ``product_min_qty`` and
        ``product_max_qty`` are finite numbers, the row carries
        ``reorder_point`` the ``product_min_qty`` and ``max_qty`` the
        ``product_max_qty``, both as floats, and ``order_qty`` the
        difference ``max_qty - reorder_point`` when that is greater
        than 0 and finite (a difference that overflows the float
        range leaves ``order_qty`` null, so no row ever carries a
        non-finite value), and null otherwise, while a pair with no
        rule, a pair with more than one rule (ambiguous), and a rule
        whose min or max is not a finite number all leave
        ``reorder_point``, ``max_qty`` and ``order_qty`` null. The
        product, location,
        warehouse, supplierinfo and orderpoint lookups are one
        ``search_read`` each over the ids actually seen (an ``id in
        [...]`` domain), the location and warehouse
        resolution is shared with :meth:`read_on_hand`,
        :meth:`read_demand_events` and
        :meth:`read_lead_time_observations`, and each lookup is omitted
        entirely when no id is seen. The method only reads through
        :meth:`search_read`; it writes nothing.
        """
        quants = self.search_read(
            "stock.quant",
            [["location_id.usage", "=", "internal"]],
            ["product_id", "location_id"],
        )

        product_ids: set[int] = set()
        location_ids: set[int] = set()
        for quant in quants:
            product_id = _ref_id(quant.get("product_id"))
            if product_id is not None:
                product_ids.add(product_id)
            location_id = _ref_id(quant.get("location_id"))
            if location_id is not None:
                location_ids.add(location_id)

        products: dict[int, dict] = {}
        if product_ids:
            for record in self.search_read(
                "product.product",
                [["id", "in", sorted(product_ids)]],
                ["default_code", "standard_price", "seller_ids"],
            ):
                record_id = _ref_id(record.get("id"))
                if record_id is not None:
                    products[record_id] = record

        location_warehouse, warehouse_code = self._resolve_location_warehouse(
            location_ids
        )

        orderpoint_rules = self._read_orderpoint_rules(product_ids)
        lead_times = self._read_master_lead_times(products)

        rows: list[dict] = []
        seen: set[tuple[str, str]] = set()
        for quant in quants:
            product_id = _ref_id(quant.get("product_id"))
            record = products.get(product_id)
            if record is None:
                continue
            item_code = _usable_item_code(record.get("default_code"))
            if item_code is None:
                continue
            warehouse_id = location_warehouse.get(_ref_id(quant.get("location_id")))
            if warehouse_id is None:
                continue
            site_code = warehouse_code.get(warehouse_id)
            if site_code is None:
                continue
            key = (item_code, site_code)
            if key in seen:
                continue
            seen.add(key)
            rows.append(
                self._item_site_row(
                    item_code,
                    site_code,
                    record,
                    product_id,
                    warehouse_id,
                    orderpoint_rules.get((product_id, warehouse_id), []),
                    lead_times.get(product_id),
                )
            )
        return rows

    def read_sold_out_item_sites(self, pairs) -> list[dict]:
        """Read named item/site pairs that still hold, as item sites.

        Answers, in ascending ``(item_code, site_code)`` order, one
        row per pair in ``pairs`` that Odoo still has, shaped exactly
        as :meth:`read_item_sites` shapes a pair — the same cost,
        lead time and reorder rule, read through the shared helpers
        :meth:`_read_orderpoint_rules`,
        :meth:`_read_master_lead_times` and :meth:`_item_site_row`.
        An item code counts when an active ``product.product`` with
        that ``default_code`` has ``is_storable`` set, and a site
        code counts when an active ``stock.warehouse`` has that
        ``code``. Each is resolved by one ``search_read`` by the
        codes named — ``default_code`` in the item codes and ``code``
        in the site codes — and neither read names ``active``, so
        Odoo leaves archived records out of its answers by itself.
        A code longer than 64 characters counts as no code, like a
        missing one.
        A pair whose product has no ``is_storable`` gives no row:
        Odoo keeps no stock record for such a product, so a missing
        stock record says nothing about it. When no pair is named,
        no request is made and the answer is ``[]``. If a code read
        returns more than one active record — more than one storable
        product with the same ``default_code``, or more than one
        warehouse with the same ``code`` — the answer is ambiguous
        and the method raises ``OdooError`` naming the code, rather
        than choosing one record. The method only reads through
        :meth:`search_read`; it writes nothing.
        """
        if not pairs:
            return []
        named: set[tuple[str, str]] = set()
        for pair in pairs:
            if (
                isinstance(pair, (tuple, list))
                and len(pair) == 2
                and isinstance(pair[0], str)
                and pair[0]
                and isinstance(pair[1], str)
                and pair[1]
            ):
                named.add((pair[0], pair[1]))
        if not named:
            return []
        item_codes = sorted({item_code for item_code, _site_code in named})
        site_codes = sorted({site_code for _item_code, site_code in named})

        product_by_code: dict[str, tuple[int, dict]] = {}
        for record in self.search_read(
            "product.product",
            [["default_code", "in", item_codes]],
            ["default_code", "standard_price", "seller_ids", "is_storable"],
        ):
            code = _usable_item_code(record.get("default_code"))
            if code is None or code not in item_codes:
                continue
            if not record.get("is_storable"):
                continue
            record_id = _ref_id(record.get("id"))
            if record_id is None:
                continue
            if code in product_by_code:
                raise OdooError(f"multiple storable products match item code '{code}'")
            product_by_code[code] = (record_id, record)

        warehouse_id_by_code: dict[str, int] = {}
        for record in self.search_read(
            "stock.warehouse",
            [["code", "in", site_codes]],
            ["code"],
        ):
            code = record.get("code")
            if not isinstance(code, str) or not code or code not in site_codes:
                continue
            record_id = _ref_id(record.get("id"))
            if record_id is None:
                continue
            if code in warehouse_id_by_code:
                raise OdooError(f"multiple warehouses match site code '{code}'")
            warehouse_id_by_code[code] = record_id

        qualifying: list[tuple[str, str, int, dict, int]] = []
        for item_code, site_code in sorted(named):
            resolved = product_by_code.get(item_code)
            warehouse_id = warehouse_id_by_code.get(site_code)
            if resolved is None or warehouse_id is None:
                continue
            product_id, record = resolved
            qualifying.append((item_code, site_code, product_id, record, warehouse_id))
        if not qualifying:
            return []

        products = {
            product_id: record for _code, _site, product_id, record, _wid in qualifying
        }
        orderpoint_rules = self._read_orderpoint_rules(set(products))
        lead_times = self._read_master_lead_times(products)
        return [
            self._item_site_row(
                item_code,
                site_code,
                record,
                product_id,
                warehouse_id,
                orderpoint_rules.get((product_id, warehouse_id), []),
                lead_times.get(product_id),
            )
            for item_code, site_code, product_id, record, warehouse_id in qualifying
        ]

    def read_demand_events(self) -> list[dict]:
        """Read completed customer shipments and production issues
        shaped for ``DemandEventUpsert``.

        Reads the ``stock.move`` rows that are ``state = done`` and whose
        destination location usage is ``customer`` or ``production``
        (completed shipments to a customer and components issued to
        production), ordered ``id asc`` for stable offset paging, and
        maps each kept move onto one row:

        - ``business_key``: ``odoo:{db}:stock.move:{move_id}``, where
          ``{db}`` is the configured Odoo database identifier and
          ``{move_id}`` the move's id — namespaced by source system and
          entity type so it cannot collide with a key from another
          system, database, or entity;
        - ``item_code``: the move's product ``default_code``;
        - ``site_code``: the move's source location's warehouse ``code``;
        - ``quantity``: the move's ``quantity``, converted to the
          product's base unit (quantity × factor of the move's unit ÷
          factor of the product's unit; a move with no unit, or whose
          unit is the product's unit, is taken as is), as a positive
          float (its absolute value);
        - ``occurred_on``: the date part of the move's ``date`` as
          ``YYYY-MM-DD``;
        - ``event_type``: ``"production_issue"`` when the move's
          destination location's usage is ``production``, and
          ``"shipment"`` otherwise;
        - ``source_system``: ``"odoo"``.

        A move is skipped, never an error, when it has no id, its
        product has no usable ``default_code``, its source location resolves to
        no warehouse or to a warehouse with no ``code``, it names a
        destination location whose usage the destination lookup does
        not resolve, its ``quantity`` is missing, zero, non-numeric,
        non-finite, or too large to represent as a finite float, it
        is unusable — its unit differs from the product's unit while
        the product has no unit, or either unit's factor is missing,
        zero, negative, or non-finite — or its ``date`` is missing or
        not a parseable date. Each kept move is one row; moves are
        never summed. The product, location and warehouse lookups
        are one ``search_read`` each over the ids actually seen (an
        ``id in [...]`` domain), each omitted entirely when no id is
        seen, and the product lookup asks ``default_code`` and
        ``uom_id``. The destination locations' usages come from one
        ``stock.location`` read over the destination ids actually
        seen, asking ``usage``, omitted entirely when no move names
        a destination id. Before the move read,
        :meth:`_fields_get` asks ``stock.move`` for its field names
        (once per model, for Odoo 18, 19 and 20) and the move read
        asks for the unit field the answer names, with each move's
        unit taken from it; the field names it answers also gate
        the ``["unbuild_id", "=", False]`` domain term, which is
        added only when the answer names ``unbuild_id``. When at
        least one move's unit differs from its product's unit, one
        more ``uom.uom`` lookup of the factor field
        :meth:`_fields_get` names for ``uom.uom`` (with the active
        clause) is made after the other ones, over the sorted ids
        of those moves' units and their products' units. The
        method only reads through :meth:`search_read`; it writes
        nothing.
        """
        _origin, db, _login, _api_key, _ca_bundle, _timeout = self._load_config()

        unit_field = self._unit_field_for("stock.move")
        domain: list[list] = [
            ["state", "=", "done"],
            ["location_dest_id.usage", "in", ["customer", "production"]],
        ]
        if "unbuild_id" in self._field_names.get("stock.move", {}):
            domain.append(["unbuild_id", "=", False])
        moves = self.search_read(
            "stock.move",
            domain,
            [
                "product_id",
                "location_id",
                "location_dest_id",
                "quantity",
                "date",
                unit_field,
            ],
            order="id asc",
        )

        product_ids: set[int] = set()
        location_ids: set[int] = set()
        destination_ids: set[int] = set()
        for move in moves:
            product_id = _ref_id(move.get("product_id"))
            if product_id is not None:
                product_ids.add(product_id)
            location_id = _ref_id(move.get("location_id"))
            if location_id is not None:
                location_ids.add(location_id)
            destination_id = _ref_id(move.get("location_dest_id"))
            if destination_id is not None:
                destination_ids.add(destination_id)

        product_code, product_unit = self._read_product_code_and_unit(
            product_ids, order="id asc"
        )
        location_warehouse, warehouse_code = self._resolve_location_warehouse(
            location_ids, order="id asc"
        )
        destination_usage: dict[int, str] = {}
        if destination_ids:
            for record in self.search_read(
                "stock.location",
                [["id", "in", sorted(destination_ids)]],
                ["usage"],
                order="id asc",
            ):
                record_id = _ref_id(record.get("id"))
                usage = record.get("usage")
                if record_id is not None and isinstance(usage, str) and usage:
                    destination_usage[record_id] = usage
        factors = self._read_line_unit_factors(moves, unit_field, product_unit)

        rows: list[dict] = []
        for move in moves:
            move_id = _ref_id(move.get("id"))
            if move_id is None:
                continue
            product_id = _ref_id(move.get("product_id"))
            item_code = product_code.get(product_id)
            if item_code is None:
                continue
            warehouse_id = location_warehouse.get(_ref_id(move.get("location_id")))
            if warehouse_id is None:
                continue
            site_code = warehouse_code.get(warehouse_id)
            if site_code is None:
                continue
            destination_id = _ref_id(move.get("location_dest_id"))
            if destination_id is not None and destination_id not in destination_usage:
                continue
            quantity = _finite_float(move.get("quantity"))
            if quantity is None or quantity == 0:
                continue
            quantity = _to_base_unit(
                quantity,
                _ref_id(move.get(unit_field)),
                product_unit.get(product_id),
                factors,
            )
            if quantity is None:
                continue
            occurred_on = _date_part(move.get("date"))
            if occurred_on is None:
                continue
            event_type = (
                "production_issue"
                if destination_usage.get(destination_id) == "production"
                else "shipment"
            )
            rows.append(
                {
                    "business_key": f"odoo:{db}:stock.move:{move_id}",
                    "item_code": item_code,
                    "site_code": site_code,
                    "quantity": abs(quantity),
                    "occurred_on": occurred_on,
                    "event_type": event_type,
                    "source_system": "odoo",
                }
            )
        return rows

    def read_lead_time_observations(self) -> list[dict]:
        """Read completed supplier receipts shaped for ``LeadTimeObservationUpsert``.

        Reads the ``stock.move`` rows that are ``state = done`` and whose
        source location usage is ``supplier`` (completed receipts
        from a supplier), ordered ``id asc`` for stable offset paging,
        and maps each kept move onto one row:

        - ``business_key``: ``odoo:{db}:stock.move:{move_id}``, where
          ``{db}`` is the configured Odoo database identifier and
          ``{move_id}`` the move's id — namespaced by source system and
          entity type so it cannot collide with a key from another
          system, database, or entity;
        - ``item_code``: the move's product ``default_code``;
        - ``supplier_code``: the PO vendor's ``ref`` when it is a
          non-empty string, else the vendor's ``name``;
        - ``site_code``: the move's destination location's warehouse
          ``code``, or null when the location does not resolve to a
          coded warehouse;
        - ``ordered_on``: the date part of the PO's ``date_approve``,
          or of its ``date_order`` when it has no ``date_approve``,
          as ``YYYY-MM-DD``;
        - ``received_on``: the date part of the move's ``date`` as
          ``YYYY-MM-DD``;
        - ``promised_on``: the date part of the order line's
          ``date_promised`` when the server has that field and it
          parses, else the date part of its ``date_planned``, and
          null when that is empty or unparseable too;
        - ``source_system``: ``"odoo"``.

        ``lead_time_days`` is never emitted: it is a generated column
        the database computes as ``received_on - ordered_on``.

        A move is skipped, never an error, when it has no id, no
        ``purchase_line_id`` (or its chain does not resolve to a
        ``purchase.order``), the PO has neither ``date_approve`` nor
        ``date_order``, the PO vendor
        has no usable ``supplier_code`` (no non-empty ``ref`` and no
        non-empty ``name``), its product has no usable ``default_code``, its
        ``date`` is missing or not a parseable date, or its
        ``received_on`` precedes its ``ordered_on`` (a
        ``receipt_before_order`` skip, matching the Acumatica sync).
        Each kept move is one row, so several receipts of the same
        purchase line keep their own keys and are never folded
        together. The purchase line, order, partner, product, location
        and warehouse lookups are one ``search_read`` each over the ids
        actually seen (an ``id in [...]`` domain), each omitted entirely
        when no id is seen; when there are lines to read, before the
        purchase-line read :meth:`_fields_get` asks
        ``purchase.order.line`` for its field names and the line read
        asks for ``["order_id", "date_planned"]``, with
        ``"date_promised"`` after them when the answer names it; the
        product, location and warehouse resolution is shared with
        :meth:`read_on_hand` and :meth:`read_demand_events`. The method
        only reads through :meth:`search_read`; it writes nothing, and
        it reads no unit field, so it sends no unit field name that
        differs between Odoo 18, 19 and 20.
        """
        _origin, db, _login, _api_key, _ca_bundle, _timeout = self._load_config()

        moves = self.search_read(
            "stock.move",
            [["state", "=", "done"], ["location_id.usage", "=", "supplier"]],
            ["product_id", "location_dest_id", "date", "purchase_line_id"],
            order="id asc",
        )

        product_ids: set[int] = set()
        location_ids: set[int] = set()
        line_ids: set[int] = set()
        for move in moves:
            product_id = _ref_id(move.get("product_id"))
            if product_id is not None:
                product_ids.add(product_id)
            location_id = _ref_id(move.get("location_dest_id"))
            if location_id is not None:
                location_ids.add(location_id)
            line_id = _ref_id(move.get("purchase_line_id"))
            if line_id is not None:
                line_ids.add(line_id)

        line_order: dict[int, int | None] = {}
        line_promised: dict[int, str | None] = {}
        if line_ids:
            line_fields = ["order_id", "date_planned"]
            if "date_promised" in self._fields_get("purchase.order.line"):
                line_fields.append("date_promised")
            for record in self.search_read(
                "purchase.order.line",
                [["id", "in", sorted(line_ids)]],
                line_fields,
                order="id asc",
            ):
                record_id = _ref_id(record.get("id"))
                if record_id is not None:
                    line_order[record_id] = _ref_id(record.get("order_id"))
                    line_promised[record_id] = _date_part(
                        record.get("date_promised")
                    ) or _date_part(record.get("date_planned"))

        order_ids = {
            order_id for order_id in line_order.values() if order_id is not None
        }
        order_date: dict[int, str | None] = {}
        order_partner: dict[int, int | None] = {}
        if order_ids:
            for record in self.search_read(
                "purchase.order",
                [["id", "in", sorted(order_ids)]],
                ["date_approve", "date_order", "partner_id"],
                order="id asc",
            ):
                record_id = _ref_id(record.get("id"))
                if record_id is not None:
                    order_date[record_id] = _date_part(
                        record.get("date_approve")
                    ) or _date_part(record.get("date_order"))
                    order_partner[record_id] = _ref_id(record.get("partner_id"))

        partner_ids = {
            partner_id
            for partner_id in order_partner.values()
            if partner_id is not None
        }
        partner_code: dict[int, str] = {}
        if partner_ids:
            for record in self.search_read(
                "res.partner",
                [["id", "in", sorted(partner_ids)]],
                ["ref", "name"],
                order="id asc",
            ):
                record_id = _ref_id(record.get("id"))
                code = _supplier_code(record)
                if record_id is not None and code is not None:
                    partner_code[record_id] = code

        product_code, location_warehouse, warehouse_code = (
            self._resolve_product_location_warehouse(
                product_ids, location_ids, order="id asc"
            )
        )

        rows: list[dict] = []
        for move in moves:
            move_id = _ref_id(move.get("id"))
            if move_id is None:
                continue
            line_id = _ref_id(move.get("purchase_line_id"))
            if line_id is None:
                continue
            order_id = line_order.get(line_id)
            if order_id is None:
                continue
            ordered_on = order_date.get(order_id)
            if ordered_on is None:
                continue
            supplier_code = partner_code.get(order_partner.get(order_id))
            if supplier_code is None:
                continue
            item_code = product_code.get(_ref_id(move.get("product_id")))
            if item_code is None:
                continue
            received_on = _date_part(move.get("date"))
            if received_on is None:
                continue
            if received_on < ordered_on:
                continue
            warehouse_id = location_warehouse.get(_ref_id(move.get("location_dest_id")))
            site_code = (
                warehouse_code.get(warehouse_id) if warehouse_id is not None else None
            )
            rows.append(
                {
                    "business_key": f"odoo:{db}:stock.move:{move_id}",
                    "supplier_code": supplier_code,
                    "item_code": item_code,
                    "site_code": site_code,
                    "ordered_on": ordered_on,
                    "received_on": received_on,
                    "promised_on": line_promised.get(line_id),
                    "source_system": "odoo",
                }
            )
        return rows

    def read_open_purchase_lines(self, as_of: str | None = None) -> list[dict]:
        """Read open confirmed purchase lines shaped for ``OpenPurchaseLineUpsert``.

        Reads the ``purchase.order.line`` rows whose order state is
        ``purchase`` or ``done`` (confirmed orders) and which have at
        least one move still to be done — a ``stock.move`` in
        ``move_ids`` whose state is not ``done`` or ``cancel`` and
        whose destination location is not a supplier location, so a
        return to the supplier does not keep a line open; the move's
        source location is not asked, so a receipt from a transit
        location counts — and maps each line still open —
        ``product_qty`` greater than ``qty_received``, decided in
        Python when computing ``open_units`` because an Odoo domain
        cannot compare two fields — onto one row:

        - ``business_key``: ``odoo:{db}:purchase.order.line:{line_id}``,
          where ``{db}`` is the configured Odoo database identifier and
          ``{line_id}`` the line's id — namespaced by source system,
          database, and entity type so it cannot collide with a key
          from another system, database, or entity;
        - ``item_code``: the line's product ``default_code``;
        - ``site_code``: the receiving warehouse ``code`` — the
          warehouse the PO's picking type belongs to;
        - ``supplier_code``: the PO vendor's ``ref`` when it is a
          non-empty string, else the vendor's ``name``, or null when
          the vendor has neither;
        - ``order_type``: ``"purchase"``;
        - ``order_nbr``: the PO's ``name`` when it is a non-empty
          string, or null when the order has no name;
        - ``open_units``: ``product_qty`` minus ``qty_received`` as a
          float, both quantities first converted to the product's base
          unit (quantity × factor of the line's unit ÷ factor of the
          product's unit; a line with no unit, or whose unit is the
          product's unit, is taken as is);
        - ``promised_on``: the date part of the line's ``date_planned``
          as ``YYYY-MM-DD``, or null;
        - ``ordered_on``: the date part of the PO's ``date_approve``,
          or of its ``date_order`` when it has no ``date_approve``,
          as ``YYYY-MM-DD``, or null;
        - ``as_of``: the given ``as_of`` string, or the current UTC
          time as ``YYYY-MM-DDTHH:MM:SSZ`` when ``as_of`` is None or
          not a non-blank string;
        - ``source_system``: ``"odoo"``.

        A line is skipped, never an error, when it has no id, its
        product has no usable ``default_code``, its order does not resolve to
        a warehouse with a ``code`` (no picking type, no warehouse, or
        the warehouse has no code), it is unusable — its unit differs
        from the product's unit while the product has no unit, or
        either unit's factor is missing, zero, negative, or non-
        finite — or its ``open_units`` is not a positive finite
        number. A null or missing ``qty_received`` is treated as
        ``0.0``, so ``open_units`` equals ``product_qty`` and the line
        is kept, not skipped. Each kept line is one row; lines are
        never folded together. The purchase order, picking type,
        warehouse, vendor and product lookups are one ``search_read``
        each over the ids actually seen (an ``id in [...]`` domain),
        each omitted entirely when no id is seen, and the product
        lookup asks ``default_code`` and ``uom_id``, and the purchase
        order lookup asks ``name``, ``date_approve``, ``date_order``,
        ``partner_id`` and ``picking_type_id``. Before the line
        read, :meth:`_fields_get` asks ``purchase.order.line`` for its
        field names (once per model, for Odoo 18, 19 and 20) and the
        line read asks for the unit field the answer names, with each
        line's unit taken from it; when at least one line's unit
        differs from its product's unit, one more ``uom.uom`` lookup
        of the factor field :meth:`_fields_get` names for ``uom.uom``
        (with the active clause) is made after the other ones, over
        the sorted ids of those lines' units and their products'
        units; the warehouse and vendor resolution follows the other
        readers (a warehouse ``code`` lookup, and the vendor's
        ``ref``-else-``name``). The method only reads through
        :meth:`search_read`; it writes nothing.
        """
        if not isinstance(as_of, str) or not as_of:
            as_of = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")

        _origin, db, _login, _api_key, _ca_bundle, _timeout = self._load_config()

        unit_field = self._unit_field_for("purchase.order.line")
        lines = self.search_read(
            "purchase.order.line",
            [
                ["order_id.state", "in", ["purchase", "done"]],
                [
                    "move_ids",
                    "any",
                    [
                        ["state", "not in", ["done", "cancel"]],
                        ["location_dest_id.usage", "!=", "supplier"],
                    ],
                ],
            ],
            [
                "product_id",
                "product_qty",
                "qty_received",
                "date_planned",
                "order_id",
                unit_field,
            ],
        )

        product_ids: set[int] = set()
        order_ids: set[int] = set()
        for line in lines:
            product_id = _ref_id(line.get("product_id"))
            if product_id is not None:
                product_ids.add(product_id)
            order_id = _ref_id(line.get("order_id"))
            if order_id is not None:
                order_ids.add(order_id)

        order_date: dict[int, str | None] = {}
        order_name: dict[int, str | None] = {}
        order_partner: dict[int, int | None] = {}
        order_picking_type: dict[int, int | None] = {}
        if order_ids:
            for record in self.search_read(
                "purchase.order",
                [["id", "in", sorted(order_ids)]],
                [
                    "name",
                    "date_approve",
                    "date_order",
                    "partner_id",
                    "picking_type_id",
                ],
            ):
                record_id = _ref_id(record.get("id"))
                if record_id is not None:
                    name = record.get("name")
                    order_name[record_id] = (
                        name if isinstance(name, str) and name else None
                    )
                    order_date[record_id] = _date_part(
                        record.get("date_approve")
                    ) or _date_part(record.get("date_order"))
                    order_partner[record_id] = _ref_id(record.get("partner_id"))
                    order_picking_type[record_id] = _ref_id(
                        record.get("picking_type_id")
                    )

        picking_type_ids = {
            picking_type_id
            for picking_type_id in order_picking_type.values()
            if picking_type_id is not None
        }
        picking_type_warehouse: dict[int, int | None] = {}
        if picking_type_ids:
            for record in self.search_read(
                "stock.picking.type",
                [["id", "in", sorted(picking_type_ids)]],
                ["warehouse_id"],
            ):
                record_id = _ref_id(record.get("id"))
                if record_id is not None:
                    picking_type_warehouse[record_id] = _ref_id(
                        record.get("warehouse_id")
                    )

        warehouse_ids = {
            warehouse_id
            for warehouse_id in picking_type_warehouse.values()
            if warehouse_id is not None
        }
        warehouse_code: dict[int, str] = {}
        if warehouse_ids:
            for record in self.search_read(
                "stock.warehouse",
                [["id", "in", sorted(warehouse_ids)]],
                ["code"],
            ):
                record_id = _ref_id(record.get("id"))
                code = record.get("code")
                if record_id is not None and isinstance(code, str) and code:
                    warehouse_code[record_id] = code

        partner_ids = {
            partner_id
            for partner_id in order_partner.values()
            if partner_id is not None
        }
        partner_code: dict[int, str] = {}
        if partner_ids:
            for record in self.search_read(
                "res.partner",
                [["id", "in", sorted(partner_ids)]],
                ["ref", "name"],
            ):
                record_id = _ref_id(record.get("id"))
                code = _supplier_code(record)
                if record_id is not None and code is not None:
                    partner_code[record_id] = code

        product_code, product_unit = self._read_product_code_and_unit(product_ids)
        factors = self._read_line_unit_factors(lines, unit_field, product_unit)

        rows: list[dict] = []
        for line in lines:
            line_id = _ref_id(line.get("id"))
            if line_id is None:
                continue
            product_id = _ref_id(line.get("product_id"))
            item_code = product_code.get(product_id)
            if item_code is None:
                continue
            order_id = _ref_id(line.get("order_id"))
            if order_id is None:
                continue
            site_code = None
            picking_type_id = order_picking_type.get(order_id)
            if picking_type_id is not None:
                warehouse_id = picking_type_warehouse.get(picking_type_id)
                if warehouse_id is not None:
                    site_code = warehouse_code.get(warehouse_id)
            if site_code is None:
                continue
            product_qty = _finite_float(line.get("product_qty"))
            if product_qty is None:
                continue
            qty_received = _finite_float(line.get("qty_received"))
            if qty_received is None:
                qty_received = 0.0
            line_unit = _ref_id(line.get(unit_field))
            product_qty = _to_base_unit(
                product_qty, line_unit, product_unit.get(product_id), factors
            )
            if product_qty is None:
                continue
            qty_received = _to_base_unit(
                qty_received, line_unit, product_unit.get(product_id), factors
            )
            if qty_received is None:
                continue
            open_units = product_qty - qty_received
            if not math.isfinite(open_units) or open_units <= 0:
                continue
            rows.append(
                {
                    "business_key": f"odoo:{db}:purchase.order.line:{line_id}",
                    "item_code": item_code,
                    "site_code": site_code,
                    "supplier_code": partner_code.get(order_partner.get(order_id)),
                    "order_type": "purchase",
                    "order_nbr": order_name.get(order_id),
                    "open_units": open_units,
                    "promised_on": _date_part(line.get("date_planned")),
                    "ordered_on": order_date.get(order_id),
                    "as_of": as_of,
                    "source_system": "odoo",
                }
            )
        return rows

    def read_open_sales_lines(self, as_of: str | None = None) -> list[dict]:
        """Read sale-order lines shaped for the ``open_sales_lines`` upsert.

        Reads the ``sale.order.line`` rows whose parent order state is
        ``sale``, ``done`` or ``cancel`` and which have at least one
        move still to be done — a ``stock.move`` in ``move_ids``
        whose state is not ``done`` or ``cancel``, whose source
        location is not a customer location, and where the source is
        not a supplier location or the destination is not a customer
        location, so a return from the customer and a delivery
        straight from the supplier do not keep a line open; the
        destination is not required to be a customer location, so
        the first step of a delivery in two steps, which ends inside
        the warehouse, and goods that only pass through the
        warehouse count — and maps each line onto one row:

        - ``business_key``: ``odoo:{db}:sale.order.line:{line_id}``,
          where ``{db}`` is the configured Odoo database identifier
          and ``{line_id}`` the line's id — namespaced by source
          system, database, and entity type so it cannot collide with
          a key from another system, database, or entity;
        - ``item_code``: the line's product ``default_code``;
        - ``site_code``: the line's warehouse ``code``;
        - ``order_type``: ``"SO"``;
        - ``open_units``: ``product_uom_qty`` minus ``qty_delivered``
          as a float, floored at 0, when the parent order's state is
          ``sale`` — decided in Python when computing ``open_units``
          because an Odoo domain cannot compare two fields, both
          quantities first converted to the product's base unit
          (quantity × factor of the line's unit ÷ factor of the
          product's unit; a line with no unit, or whose unit is the
          product's unit, is taken as is) — and 0 when the state is
          not ``sale``;
        - ``ship_on``: the date part of the order's
          ``commitment_date`` as ``YYYY-MM-DD``, else of its
          ``expected_date``, else null;
        - ``as_of``: the given ``as_of`` string, or the current UTC
          time as ``YYYY-MM-DDTHH:MM:SSZ`` when ``as_of`` is None or
          not a non-blank string;
        - ``source_system``: ``"odoo"``.

        A line is skipped, never an error, when it has no id, its
        order does not resolve to an id, its product has no
        usable ``default_code``, or its warehouse has no ``code``; a line
        that is unusable — its unit differs from the product's unit
        while the product has no unit, or either unit's factor is
        missing, zero, negative, or non-finite — is skipped only when
        its order's state is ``sale``. A fully delivered line is
        kept with ``open_units`` 0. A null or
        missing ``product_uom_qty`` or ``qty_delivered`` is treated as
        ``0.0``. The product, warehouse and order lookups are one
        ``search_read`` each over the ids actually seen (an ``id in
        [...]`` domain), each omitted entirely when no id is seen, and
        the product lookup asks ``default_code`` and ``uom_id``; when
        at least one line's unit differs from its product's unit, one
        more ``uom.uom`` lookup of the factor field :meth:`_fields_get`
        names for ``uom.uom`` (with the active clause) is made after
        the other ones, over the sorted ids of those lines' units and
        their products' units. Before the line read, :meth:`_fields_get`
        asks ``sale.order.line`` for its field names (once per model,
        for Odoo 18, 19 and 20) and the line read asks for the unit
        field the answer names, with each line's unit taken from it;
        the read leaves service lines out with
        ``["product_id.type", "!=", "service"]``, computed from the
        product's type the same way in every version. The method only
        reads through :meth:`search_read`; it writes nothing.
        """
        if not isinstance(as_of, str) or not as_of:
            as_of = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")

        _origin, db, _login, _api_key, _ca_bundle, _timeout = self._load_config()

        unit_field = self._unit_field_for("sale.order.line")
        lines = self.search_read(
            "sale.order.line",
            [
                ["order_id.state", "in", ["sale", "done", "cancel"]],
                ["display_type", "=", False],
                ["product_id.type", "!=", "service"],
                [
                    "move_ids",
                    "any",
                    [
                        ["state", "not in", ["done", "cancel"]],
                        ["location_id.usage", "!=", "customer"],
                        "|",
                        ["location_id.usage", "!=", "supplier"],
                        ["location_dest_id.usage", "!=", "customer"],
                    ],
                ],
            ],
            [
                "order_id",
                "product_id",
                "product_uom_qty",
                "qty_delivered",
                "warehouse_id",
                unit_field,
            ],
        )

        product_ids: set[int] = set()
        warehouse_ids: set[int] = set()
        order_ids: set[int] = set()
        for line in lines:
            product_id = _ref_id(line.get("product_id"))
            if product_id is not None:
                product_ids.add(product_id)
            warehouse_id = _ref_id(line.get("warehouse_id"))
            if warehouse_id is not None:
                warehouse_ids.add(warehouse_id)
            order_id = _ref_id(line.get("order_id"))
            if order_id is not None:
                order_ids.add(order_id)

        product_code, product_unit = self._read_product_code_and_unit(product_ids)

        warehouse_code: dict[int, str] = {}
        if warehouse_ids:
            for record in self.search_read(
                "stock.warehouse",
                [["id", "in", sorted(warehouse_ids)]],
                ["code"],
            ):
                record_id = _ref_id(record.get("id"))
                code = record.get("code")
                if record_id is not None and isinstance(code, str) and code:
                    warehouse_code[record_id] = code

        order_state: dict[int, str | None] = {}
        order_commitment: dict[int, str | None] = {}
        order_expected: dict[int, str | None] = {}
        if order_ids:
            for record in self.search_read(
                "sale.order",
                [["id", "in", sorted(order_ids)]],
                ["state", "commitment_date", "expected_date"],
            ):
                record_id = _ref_id(record.get("id"))
                if record_id is None:
                    continue
                state = record.get("state")
                order_state[record_id] = state if isinstance(state, str) else None
                order_commitment[record_id] = _date_part(record.get("commitment_date"))
                order_expected[record_id] = _date_part(record.get("expected_date"))

        factors = self._read_line_unit_factors(lines, unit_field, product_unit)

        rows: list[dict] = []
        for line in lines:
            line_id = _ref_id(line.get("id"))
            if line_id is None:
                continue
            product_id = _ref_id(line.get("product_id"))
            item_code = product_code.get(product_id)
            if item_code is None:
                continue
            site_code = warehouse_code.get(_ref_id(line.get("warehouse_id")))
            if site_code is None:
                continue
            order_id = _ref_id(line.get("order_id"))
            if order_id is None:
                continue
            if order_state.get(order_id) == "sale":
                product_uom_qty = _finite_float(line.get("product_uom_qty"))
                if product_uom_qty is None:
                    product_uom_qty = 0.0
                qty_delivered = _finite_float(line.get("qty_delivered"))
                if qty_delivered is None:
                    qty_delivered = 0.0
                line_unit = _ref_id(line.get(unit_field))
                product_uom_qty = _to_base_unit(
                    product_uom_qty,
                    line_unit,
                    product_unit.get(product_id),
                    factors,
                )
                if product_uom_qty is None:
                    continue
                qty_delivered = _to_base_unit(
                    qty_delivered, line_unit, product_unit.get(product_id), factors
                )
                if qty_delivered is None:
                    continue
                open_units = max(0.0, product_uom_qty - qty_delivered)
            else:
                # Any state other than "sale": no open units.
                open_units = 0.0
            ship_on = order_commitment.get(order_id)
            if ship_on is None:
                ship_on = order_expected.get(order_id)
            rows.append(
                {
                    "business_key": f"odoo:{db}:sale.order.line:{line_id}",
                    "item_code": item_code,
                    "site_code": site_code,
                    "order_type": "SO",
                    "open_units": open_units,
                    "ship_on": ship_on,
                    "as_of": as_of,
                    "source_system": "odoo",
                }
            )
        return rows

    def read_supplier_terms(self) -> list[dict]:
        """Read ``product.supplierinfo`` rows shaped for the ``supplier_terms`` upsert.

        Reads every supplierinfo line in one ``search_read`` and maps
        each resolvable line onto one row per product it is for:

        - ``business_key``:
          ``odoo:{db}:product.supplierinfo:{id}:{product id}``, where
          ``{db}`` is the configured Odoo database identifier, ``{id}``
          the line's id and ``{product id}`` the specific product the
          row is for, so rows expanded from one line to several
          variants do not collide;
        - ``source_system``: ``"odoo"``;
        - ``item_code``: the ``default_code`` of the line's
          ``product_id`` when it is set, otherwise of each variant of
          the line's ``product_tmpl_id`` with a usable
          ``default_code`` (a string of 1 to 64 characters), one row
          per such variant;
        - ``supplier_code``: the line's partner's ``ref`` when it is a
          non-empty string, else the partner's ``name`` — the same
          code :meth:`read_open_purchase_lines` emits for a vendor;
        - ``min_order_qty``: the smallest ``min_qty`` among the
          supplier's prices for the item, converted from the price's
          unit to the item's own unit, with ``0`` read as null;
        - ``max_order_qty``: null — Odoo's supplierinfo carries no
          maximum order quantity;
        - ``lot_size``: null — Odoo's supplierinfo carries no lot
          size;
        - ``lead_time_days``: ``delay`` as a float, or null when it
          is missing or negative;
        - ``is_default``: true only for the first of the item's
          prices in the order the server answers them.

        A line gives no row, never an error, when today (UTC) lies
        before its ``date_start`` or after its ``date_end`` — both
        days themselves count — when either bound is present but
        unparseable, when its vendor is archived or has neither a
        reference nor a name, when it has no id, or when its item
        cannot be resolved (a ``product_id`` whose product has no
        usable ``default_code``, or a ``product_tmpl_id`` with no
        usable variant); a missing or null bound is unbounded. The unit of a
        price is the unit field :meth:`_unit_field_for` names for
        ``product.supplierinfo``, asked from the server before the
        price read, and a quantity whose unit cannot be converted to
        the item's unit is left out of the minimum. The product,
        template-variant and partner lookups are one ``search_read``
        each over the ids actually seen (an ``id in [...]`` or
        ``product_tmpl_id in [...]`` domain), each omitted entirely
        when no id is seen, and the price read asks for no order.
        The method only reads through :meth:`search_read`; it writes
        nothing.
        """
        _origin, db, _login, _api_key, _ca_bundle, _timeout = self._load_config()

        unit_field = self._unit_field_for("product.supplierinfo")
        lines = self.search_read(
            "product.supplierinfo",
            [],
            [
                "id",
                "product_id",
                "product_tmpl_id",
                "partner_id",
                "min_qty",
                "delay",
                unit_field,
                "date_start",
                "date_end",
            ],
        )

        today = datetime.now(UTC).date()
        dated_lines: list[dict] = []
        for line in lines:
            start_ok, start = _date_bound(line.get("date_start"))
            if not start_ok:
                continue
            end_ok, end = _date_bound(line.get("date_end"))
            if not end_ok:
                continue
            if start is not None and today < start:
                continue
            if end is not None and today > end:
                continue
            dated_lines.append(line)

        product_ids: set[int] = set()
        tmpl_ids: set[int] = set()
        partner_ids: set[int] = set()
        for line in dated_lines:
            product_id = _ref_id(line.get("product_id"))
            if product_id is not None:
                product_ids.add(product_id)
            else:
                tmpl_id = _ref_id(line.get("product_tmpl_id"))
                if tmpl_id is not None:
                    tmpl_ids.add(tmpl_id)
            partner_id = _ref_id(line.get("partner_id"))
            if partner_id is not None:
                partner_ids.add(partner_id)

        product_code: dict[int, str] = {}
        product_unit: dict[int, int | None] = {}
        if product_ids:
            for record in self.search_read(
                "product.product",
                [["id", "in", sorted(product_ids)]],
                ["default_code", "uom_id"],
            ):
                record_id = _ref_id(record.get("id"))
                if record_id is None:
                    continue
                code = _usable_item_code(record.get("default_code"))
                if code is not None:
                    product_code[record_id] = code
                product_unit[record_id] = _ref_id(record.get("uom_id"))

        if tmpl_ids:
            tmpl_variants: dict[int, dict[int, tuple[str, int | None]]] = {}
            for record in self.search_read(
                "product.product",
                [["product_tmpl_id", "in", sorted(tmpl_ids)]],
                ["product_tmpl_id", "default_code", "uom_id"],
            ):
                tmpl_id = _ref_id(record.get("product_tmpl_id"))
                variant_id = _ref_id(record.get("id"))
                code = _usable_item_code(record.get("default_code"))
                if tmpl_id is None or variant_id is None:
                    continue
                if code is not None:
                    tmpl_variants.setdefault(tmpl_id, {})[variant_id] = (
                        code,
                        _ref_id(record.get("uom_id")),
                    )
                    product_unit[variant_id] = _ref_id(record.get("uom_id"))

        partner_code: dict[int, str] = {}
        if partner_ids:
            for record in self.search_read(
                "res.partner",
                [["id", "in", sorted(partner_ids)]],
                ["ref", "name"],
            ):
                record_id = _ref_id(record.get("id"))
                code = _supplier_code(record)
                if record_id is not None and code is not None:
                    partner_code[record_id] = code

        candidates: list[dict] = []
        for line in dated_lines:
            line_id = _ref_id(line.get("id"))
            if line_id is None:
                continue
            supplier_code = partner_code.get(_ref_id(line.get("partner_id")))
            if supplier_code is None:
                continue
            product_id = _ref_id(line.get("product_id"))
            if product_id is not None:
                item_code = product_code.get(product_id)
                if item_code is None:
                    continue
                candidates.append(
                    {
                        "line": line,
                        "line_id": line_id,
                        "product_id": product_id,
                        "item_code": item_code,
                        "supplier_code": supplier_code,
                        "unit": _ref_id(line.get(unit_field)),
                    }
                )
                continue
            tmpl_id = _ref_id(line.get("product_tmpl_id"))
            if tmpl_id is None:
                continue
            for variant_id, (item_code, _variant_unit) in tmpl_variants.get(
                tmpl_id, {}
            ).items():
                candidates.append(
                    {
                        "line": line,
                        "line_id": line_id,
                        "product_id": variant_id,
                        "item_code": item_code,
                        "supplier_code": supplier_code,
                        "unit": _ref_id(line.get(unit_field)),
                    }
                )

        pseudo_lines = [
            {"product_id": candidate["product_id"], unit_field: candidate["unit"]}
            for candidate in candidates
        ]
        factors = self._read_line_unit_factors(pseudo_lines, unit_field, product_unit)
        for candidate in candidates:
            raw_qty = _finite_float(candidate["line"].get("min_qty"))
            candidate["converted_qty"] = (
                _to_base_unit(
                    raw_qty,
                    candidate["unit"],
                    product_unit.get(candidate["product_id"]),
                    factors,
                )
                if raw_qty is not None
                else None
            )

        group_min: dict[tuple[str, str], float] = {}
        for candidate in candidates:
            converted = candidate["converted_qty"]
            if converted is None:
                continue
            key = (candidate["item_code"], candidate["supplier_code"])
            if key not in group_min or converted < group_min[key]:
                group_min[key] = converted

        rows: list[dict] = []
        seen_items: set[str] = set()
        for candidate in candidates:
            line = candidate["line"]
            line_id = candidate["line_id"]
            item_code = candidate["item_code"]
            min_qty = group_min.get((item_code, candidate["supplier_code"]))
            if min_qty == 0:
                min_qty = None
            is_default = item_code not in seen_items
            seen_items.add(item_code)
            rows.append(
                {
                    "business_key": (
                        f"odoo:{db}:product.supplierinfo:{line_id}:"
                        f"{candidate['product_id']}"
                    ),
                    "source_system": "odoo",
                    "item_code": item_code,
                    "supplier_code": candidate["supplier_code"],
                    "min_order_qty": min_qty,
                    "max_order_qty": None,
                    "lot_size": None,
                    "lead_time_days": _non_negative_float(line.get("delay")),
                    "is_default": is_default,
                }
            )
        return rows

    def read_company_currencies(self) -> list[str]:
        """Answer the currency codes the companies report in.

        Reads every ``res.company`` row in one ``search_read`` with the
        ``currency_id`` field and returns the distinct currency codes
        of the companies, normalized to uppercase ISO-4217 (so
        ``"usd"`` and ``"USD"`` answer as one code) and sorted: the
        code is the company currency's display name, the second
        element of Odoo's ``[id, name]`` pair. A company with no
        currency (a falsy ``currency_id``) or with a non-string code
        contributes nothing — it is ignored, never an error. The
        method only reads through :meth:`search_read`; it writes
        nothing.
        """
        records = self.search_read("res.company", [], ["currency_id"])
        codes: set[str] = set()
        for record in records:
            value = record.get("currency_id")
            if isinstance(value, (list, tuple)):
                value = value[1] if len(value) == 2 else None
            if isinstance(value, str):
                code = value.strip().upper()
                if code:
                    codes.add(code)
        return sorted(codes)

    def _answer_for_order_record(
        self, entry: dict[str, Any], record: dict
    ) -> dict[str, Any] | None:
        """The built answer for one ``purchase.order`` record.

        Reads the record back by its number without the entry's
        ``lines``, so the batch read below answers it on its own
        and no confirmation runs again.
        """
        name = record.get("name")
        if not isinstance(name, str) or not name:
            name = entry["order_nbr"]
        return self.read_released_orders(
            [{"origin": entry["origin"], "order_nbr": name}]
        )[0]

    def _pick_confirmed_candidate(
        self,
        entry: dict[str, Any],
        records: list[dict],
    ) -> tuple[dict[str, Any] | None, int]:
        """The best confirmed candidate among non-cancelled records.

        Builds each candidate's answer and scores its lines against
        the entry's.  Answers ``(answer, score)`` for the highest
        score, the lowest id among candidates scoring that score;
        when no candidate carries the entry's lines the score is 0
        and the answer is the lowest-id candidate's.
        """
        built: list[tuple[dict, dict[str, Any], int]] = []
        for record in records:
            answer = self._answer_for_order_record(entry, record)
            if answer is None:
                continue
            score = _released_line_match_score(entry.get("lines"), answer["lines"])
            built.append((record, answer, score))
        if not built:
            return None, 0
        best = max(score for _, _, score in built)
        winners = [item for item in built if item[2] == best]
        lowest = _lowest_id_record([item[0] for item in winners])
        answer = next(item[1] for item in winners if item[0] is lowest)
        return answer, best

    def _read_released_order_confirmed(
        self, entry: dict[str, Any]
    ) -> dict[str, Any] | None:
        """One entry carrying ``lines``, followed hop by hop.

        The order by number answers when it stands.  Otherwise
        orders are searched by origin tag, including cancelled
        ones: a cancelled order's other origin parts name the
        tags of the next hop, so a merge of a merge is followed
        through the intermediate order even when the terminal
        order carries only the intermediate's tag.  A
        non-cancelled candidate answers only when its lines
        carry the entry's lines, confirmed through
        :meth:`_pick_confirmed_candidate`; with no confirming
        candidate the cancelled order by number, else the
        lowest-id non-cancelled candidate seen, answers, and
        with neither the answer is ``None``.
        """
        order_fields = [
            "id",
            "name",
            "state",
            "origin",
            "date_order",
            "date_approve",
            "create_date",
            "picking_type_id",
        ]
        by_name = self.search_read(
            "purchase.order",
            [["name", "=", entry["order_nbr"]]],
            order_fields,
        )
        standing = [record for record in by_name if record.get("state") != "cancel"]
        cancelled = [record for record in by_name if record.get("state") == "cancel"]
        if len(standing) == 1:
            return self._answer_for_order_record(entry, standing[0])
        if len(standing) > 1:
            matches = [
                record
                for record in standing
                if _released_origin_carries(record.get("origin"), entry["origin"])
            ]
            if matches:
                answer, _score = self._pick_confirmed_candidate(entry, matches)
                if answer is not None:
                    return answer

        visited_tags = {entry["origin"]}
        expanded_ids: set[int] = set()
        current_tags = [entry["origin"]]
        fallback: dict[str, Any] | None = None
        while current_tags:
            domain: list[Any] = []
            if len(current_tags) > 1:
                domain.extend(["|"] * (len(current_tags) - 1))
            domain.extend(["origin", "ilike", tag] for tag in current_tags)
            records = self.search_read("purchase.order", domain, order_fields)
            candidates = [
                record
                for record in records
                if any(
                    _released_origin_carries(record.get("origin"), tag)
                    for tag in current_tags
                )
            ]
            non_cancelled = [
                record for record in candidates if record.get("state") != "cancel"
            ]
            if non_cancelled:
                answer, score = self._pick_confirmed_candidate(entry, non_cancelled)
                if score > 0 and answer is not None:
                    return answer
                if answer is not None and fallback is None:
                    fallback = answer
            next_tags: list[str] = []
            for record in candidates:
                if record.get("state") != "cancel":
                    continue
                record_id = _ref_id(record.get("id"))
                if record_id is not None:
                    if record_id in expanded_ids:
                        continue
                    expanded_ids.add(record_id)
                origin = record.get("origin")
                if not isinstance(origin, str):
                    continue
                for part in origin.split(", "):
                    if part and part not in visited_tags and part not in next_tags:
                        next_tags.append(part)
            visited_tags.update(next_tags)
            current_tags = next_tags
        if cancelled:
            return self._answer_for_order_record(entry, _lowest_id_record(cancelled))
        return fallback

    def read_released_orders(self, released) -> list[dict[str, Any] | None]:
        """Read the released orders named by ``{origin, order_nbr}`` entries.

        ``released`` is a list of dicts, each with a non-empty string
        ``origin`` (the tag the order was created with) and a non-empty
        string ``order_nbr`` (the number it was created with), with no
        origin repeated.  An entry may also carry ``lines`` — the
        lines the release sent, each ``{item_code, quantity}`` — used
        to confirm a merged order. Every entry is validated before
        the first request: a ``released`` that is not a list, an
        entry that is not a dict, an origin or number that is not a
        non-empty string, an origin an earlier entry has already
        used, or a ``lines`` entry without a non-empty string
        ``item_code`` and a finite numeric ``quantity`` raises
        ``ValueError`` naming ``released[<index>]``. An empty list
        returns ``[]`` with no request.

        The answer has one item per entry, in input order: ``None``
        when Odoo has no such order, else ``{order_nbr, status, hold,
        date, promised_on, lines}``, with each line ``{item_code,
        warehouse_code, order_qty, received_qty, completed,
        cancelled, promised}`` — the shape ``AcumaticaClient``
        returns for purchase orders, without the total. The method
        only reads through :meth:`search_read`, never writes, and
        never consults the ``ODOO_ALLOW_WRITES`` write switch; a read
        that fails raises for the whole call.

        Which order answers an entry is decided by number first: the
        non-cancelled order with the entry's number, whatever its
        ``origin`` says by now. When several non-cancelled orders
        have that number, the one whose ``origin`` carries the tag
        exactly — the whole origin, or one of the parts it separates
        on ``", "``, case-sensitively, with ``%`` and ``_`` ordinary
        characters — answers, and when none carries it none counts.
        When the order by number is cancelled or gone, the lowest-id
        non-cancelled order whose ``origin`` carries the tag answers,
        alone or merged with other tags, and the answer's
        ``order_nbr`` is that order's number; else the cancelled
        order with the entry's number answers, and without one the
        answer is ``None``.

        An entry carrying ``lines`` follows a merge hop by hop
        instead of stopping at the first tag carrier: the order by
        number is read first, then orders are searched by origin
        tag, and a cancelled order found by a tag search reveals
        the other tags in its ``origin`` for the next hop, so a
        second merge is followed through a tag the first order
        never carried.  A non-cancelled candidate answers only
        when its lines carry the entry's lines — exactly, or in
        summed quantity per item — and when several candidates
        carry them the lowest id is used only among candidates
        whose matching line sets are identical.  A cancelled
        order alone never determines its successor: the successor
        is found by the tag search and confirmed by the lines.
        When no candidate's lines carry the entry's, the
        cancelled order by number, else the lowest-id
        non-cancelled candidate, answers as without ``lines``;
        with neither, the answer is ``None``.

        Without ``lines``, at most seven reads are made, however
        many entries there are:
        one ``purchase.order`` read by number, once more by origin
        (the non-cancelled orders whose ``origin`` matches a needed tag
        with ``ilike``, kept only when they carry it exactly) only when
        an entry needs the origin fallback, one ``purchase.order.line``
        read for the selected orders, one more ``purchase.order.line``
        read for lines with a receipt to come — a confirmed order's
        line with a ``move_ids`` move whose state is not ``done`` or
        ``cancel`` and whose destination usage is not ``supplier``,
        and whose ``product_qty`` exceeds its ``qty_received`` — and
        one read each for the ``product.product``,
        ``stock.picking.type`` and ``stock.warehouse`` records behind
        those lines, each omitted entirely when no id is seen. The
        seven-read bound counts only ``search_read`` calls on
        ``purchase.order``, ``purchase.order.line``, ``product.product``,
        ``stock.picking.type`` and ``stock.warehouse``;
        ``authenticate`` and ``fields_get`` are not counted.
        Entries carrying ``lines`` are read one by one, so the
        seven-read bound does not apply to them.

        ``status`` is ``On Hold`` for ``draft`` and ``sent``,
        ``Pending Approval`` for ``to approve``, ``Canceled`` for
        ``cancel``, and for a confirmed order (``purchase``, and
        ``done``) ``Open`` while one of its lines has a receipt to
        come and ``Completed`` after that; any other state is given
        as it is. ``hold`` is true with ``On Hold`` only. ``date``
        is the day a confirmed order counts from — its
        ``date_approve``, or its ``date_order`` when it has no
        ``date_approve`` — and for any other order the day it was
        created (``create_date``), as its ``date_order`` is a deadline
        that may lie anywhere.
        ``lines`` are the selected order's lines that have a product,
        by ``sequence`` and ``id``; ``item_code`` is the product's
        usable ``default_code``, or its name when it has none, and
        ``warehouse_code`` is the code of the warehouse behind the
        order's picking type. Archived products, operation types and
        warehouses keep their codes, read with an ``active`` clause
        admitting both values. ``order_qty`` is the line's
        ``product_uom_qty`` and ``received_qty`` is its
        ``qty_received`` times ``product_uom_qty`` over
        ``product_qty``, both in the item's own unit; ``promised``
        is the date part of the line's ``date_planned`` and
        ``promised_on`` the earliest promised day of the lines that
        are not cancelled. In a confirmed order, a line without a
        receipt to come is ``completed`` when something came and
        ``cancelled`` when nothing did, a service line is
        ``completed``, and a line with nothing ordered is
        ``cancelled`` in any order; when ``product_qty`` is 0 or
        missing the line is kept with ``received_qty`` 0.0 and is
        ``cancelled`` and not ``completed``. A confirmed order with
        no product lines is ``Completed`` with an empty ``lines``
        list and ``promised_on`` null.
        """
        entries = _validate_released_orders(released)
        if not entries:
            return []

        if any(entry.get("lines") for entry in entries):
            # Entries carrying the release's lines are confirmed one
            # by one; an entry without lines keeps the batch read
            # below, made for that entry alone.
            results: list[dict[str, Any] | None] = []
            for entry in entries:
                if entry.get("lines"):
                    results.append(self._read_released_order_confirmed(entry))
                else:
                    results.append(
                        self.read_released_orders(
                            [
                                {
                                    "origin": entry["origin"],
                                    "order_nbr": entry["order_nbr"],
                                }
                            ]
                        )[0]
                    )
            return results

        def lowest_id(records: list[dict]) -> dict:
            return min(
                records,
                key=lambda record: (
                    _ref_id(record.get("id"))
                    if _ref_id(record.get("id")) is not None
                    else 1 << 62
                ),
            )

        order_fields = [
            "id",
            "name",
            "state",
            "origin",
            "date_order",
            "date_approve",
            "create_date",
            "picking_type_id",
        ]
        distinct_nbrs = list(dict.fromkeys(entry["order_nbr"] for entry in entries))
        first_orders = self.search_read(
            "purchase.order",
            [["name", "in", distinct_nbrs]],
            order_fields,
        )
        by_name: dict[str, list[dict]] = {}
        for record in first_orders:
            name = record.get("name")
            if isinstance(name, str):
                by_name.setdefault(name, []).append(record)

        selected: list[dict | None] = [None] * len(entries)
        needs_fallback: list[bool] = [False] * len(entries)
        for index, entry in enumerate(entries):
            candidates = [
                record
                for record in by_name.get(entry["order_nbr"], [])
                if record.get("state") != "cancel"
            ]
            if len(candidates) == 1:
                selected[index] = candidates[0]
            elif len(candidates) > 1:
                matches = [
                    record
                    for record in candidates
                    if _released_origin_carries(record.get("origin"), entry["origin"])
                ]
                if matches:
                    selected[index] = lowest_id(matches)
                else:
                    needs_fallback[index] = True
            else:
                needs_fallback[index] = True

        if any(needs_fallback):
            # By origin: ``ilike`` finds each needed tag alone or among
            # others, and what it finds counts only when it carries the
            # tag exactly (below), as in the draft-order lookup.
            lost_origins = list(
                dict.fromkeys(
                    entry["origin"]
                    for index, entry in enumerate(entries)
                    if needs_fallback[index]
                )
            )
            fallback_orders = self.search_read(
                "purchase.order",
                [
                    ["state", "!=", "cancel"],
                    *(["|"] * (len(lost_origins) - 1)),
                    *(["origin", "ilike", origin] for origin in lost_origins),
                ],
                order_fields,
            )
            fallback_by_origin: dict[str, dict] = {}
            for index, entry in enumerate(entries):
                if not needs_fallback[index] or entry["origin"] in fallback_by_origin:
                    continue
                matches = [
                    record
                    for record in fallback_orders
                    if record.get("state") != "cancel"
                    and _released_origin_carries(record.get("origin"), entry["origin"])
                ]
                if matches:
                    fallback_by_origin[entry["origin"]] = lowest_id(matches)
            for index, entry in enumerate(entries):
                if needs_fallback[index] and entry["origin"] in fallback_by_origin:
                    selected[index] = fallback_by_origin[entry["origin"]]

        for index, entry in enumerate(entries):
            if selected[index] is not None:
                continue
            cancelled = [
                record
                for record in by_name.get(entry["order_nbr"], [])
                if record.get("state") == "cancel"
            ]
            if cancelled:
                selected[index] = lowest_id(cancelled)

        selected_records: list[dict] = []
        seen_order_ids: set[int] = set()
        for record in selected:
            if record is None:
                continue
            record_id = _ref_id(record.get("id"))
            if record_id is not None:
                if record_id in seen_order_ids:
                    continue
                seen_order_ids.add(record_id)
            selected_records.append(record)
        order_ids = sorted(seen_order_ids)

        lines_by_order: dict[int, list[dict]] = {}
        open_line_ids: set[int] = set()
        if order_ids:
            all_lines = self.search_read(
                "purchase.order.line",
                [["order_id", "in", order_ids]],
                [
                    "id",
                    "order_id",
                    "product_id",
                    "product_qty",
                    "product_uom_qty",
                    "qty_received",
                    "date_planned",
                    "sequence",
                ],
            )
            for line in all_lines:
                order_id = _ref_id(line.get("order_id"))
                if order_id is not None:
                    lines_by_order.setdefault(order_id, []).append(line)
            if all_lines:
                open_records = self.search_read(
                    "purchase.order.line",
                    [
                        ["order_id", "in", order_ids],
                        ["order_id.state", "in", ["purchase", "done"]],
                        [
                            "move_ids",
                            "any",
                            [
                                ["state", "not in", ["done", "cancel"]],
                                ["location_dest_id.usage", "!=", "supplier"],
                            ],
                        ],
                    ],
                    ["id"],
                )
                for record in open_records:
                    record_id = _ref_id(record.get("id"))
                    if record_id is not None:
                        open_line_ids.add(record_id)

        product_info: dict[int, tuple[str | None, bool]] = {}
        product_ids: set[int] = set()
        for raw_lines in lines_by_order.values():
            for line in raw_lines:
                product_id = _ref_id(line.get("product_id"))
                if product_id is not None:
                    product_ids.add(product_id)
        if product_ids:
            for record in self.search_read(
                "product.product",
                [["id", "in", sorted(product_ids)], ["active", "in", [True, False]]],
                ["default_code", "name", "type"],
            ):
                record_id = _ref_id(record.get("id"))
                if record_id is None:
                    continue
                code = _usable_item_code(record.get("default_code"))
                name = record.get("name")
                item_code = (
                    code
                    if code is not None
                    else (name if isinstance(name, str) and name else None)
                )
                product_info[record_id] = (
                    item_code,
                    record.get("type") == "service",
                )

        picking_type_warehouse: dict[int, int | None] = {}
        warehouse_code: dict[int, str] = {}
        has_product_line = any(
            _ref_id(line.get("product_id")) is not None
            for raw_lines in lines_by_order.values()
            for line in raw_lines
        )
        if has_product_line:
            picking_type_ids = {
                picking_type_id
                for picking_type_id in (
                    _ref_id(record.get("picking_type_id"))
                    for record in selected_records
                )
                if picking_type_id is not None
            }
            if picking_type_ids:
                for record in self.search_read(
                    "stock.picking.type",
                    [
                        ["id", "in", sorted(picking_type_ids)],
                        ["active", "in", [True, False]],
                    ],
                    ["warehouse_id"],
                ):
                    record_id = _ref_id(record.get("id"))
                    if record_id is not None:
                        picking_type_warehouse[record_id] = _ref_id(
                            record.get("warehouse_id")
                        )
            warehouse_ids = {
                warehouse_id
                for warehouse_id in picking_type_warehouse.values()
                if warehouse_id is not None
            }
            if warehouse_ids:
                for record in self.search_read(
                    "stock.warehouse",
                    [
                        ["id", "in", sorted(warehouse_ids)],
                        ["active", "in", [True, False]],
                    ],
                    ["code"],
                ):
                    record_id = _ref_id(record.get("id"))
                    code = record.get("code")
                    if record_id is not None and isinstance(code, str) and code:
                        warehouse_code[record_id] = code

        results: list[dict[str, Any] | None] = []
        for entry, record in zip(entries, selected):
            if record is None:
                results.append(None)
                continue
            state = record.get("state")
            confirmed = state in ("purchase", "done")
            order_id = _ref_id(record.get("id"))
            product_lines = [
                line
                for line in (
                    lines_by_order.get(order_id, []) if order_id is not None else []
                )
                if _ref_id(line.get("product_id")) is not None
            ]
            product_lines.sort(
                key=lambda line: (
                    (
                        _finite_float(line.get("sequence"))
                        if _finite_float(line.get("sequence")) is not None
                        else 0.0
                    ),
                    _ref_id(line.get("id")) or 0,
                )
            )
            picking_type_id = _ref_id(record.get("picking_type_id"))
            line_warehouse_code: str | None = None
            if picking_type_id is not None:
                warehouse_id = picking_type_warehouse.get(picking_type_id)
                if warehouse_id is not None:
                    line_warehouse_code = warehouse_code.get(warehouse_id)
            built_lines: list[dict[str, Any]] = []
            has_receipt_to_come = False
            for line in product_lines:
                product_id = _ref_id(line.get("product_id"))
                item_code, is_service = product_info.get(product_id, (None, False))
                product_qty = _finite_float(line.get("product_qty"))
                product_uom_qty = _finite_float(line.get("product_uom_qty"))
                order_qty = product_uom_qty if product_uom_qty is not None else 0.0
                qty_received_raw = _finite_float(line.get("qty_received"))
                if qty_received_raw is None:
                    qty_received_raw = 0.0
                if product_qty is None or product_qty == 0:
                    received_qty = 0.0
                    completed = False
                    cancelled = True
                    line_has_receipt = False
                else:
                    converted = qty_received_raw * order_qty / product_qty
                    received_qty = converted if math.isfinite(converted) else 0.0
                    line_has_receipt = (
                        _ref_id(line.get("id")) is not None
                        and _ref_id(line.get("id")) in open_line_ids
                        and product_qty > qty_received_raw
                    )
                    if order_qty == 0:
                        completed = False
                        cancelled = True
                    elif not confirmed or line_has_receipt:
                        completed = False
                        cancelled = False
                    elif is_service or received_qty > 0:
                        completed = True
                        cancelled = False
                    else:
                        completed = False
                        cancelled = True
                if confirmed and line_has_receipt:
                    has_receipt_to_come = True
                built_lines.append(
                    {
                        "item_code": item_code,
                        "warehouse_code": line_warehouse_code,
                        "order_qty": order_qty,
                        "received_qty": received_qty,
                        "completed": completed,
                        "cancelled": cancelled,
                        "promised": _date_part(line.get("date_planned")),
                    }
                )
            if confirmed:
                status = "Open" if has_receipt_to_come else "Completed"
            elif state in ("draft", "sent"):
                status = "On Hold"
            elif state == "to approve":
                status = "Pending Approval"
            elif state == "cancel":
                status = "Canceled"
            else:
                status = state if isinstance(state, str) else None
            promised_dates = [
                line["promised"]
                for line in built_lines
                if not line["cancelled"] and line["promised"] is not None
            ]
            name = record.get("name")
            results.append(
                {
                    "order_nbr": (
                        name if isinstance(name, str) and name else entry["order_nbr"]
                    ),
                    "status": status,
                    "hold": status == "On Hold",
                    "date": (
                        _date_part(record.get("date_approve"))
                        or _date_part(record.get("date_order"))
                        if confirmed
                        else _date_part(record.get("create_date"))
                    ),
                    "promised_on": min(promised_dates) if promised_dates else None,
                    "lines": built_lines,
                }
            )
        return results

    # -- write path ---------------------------------------------------------

    def create_draft_purchase_order(
        self,
        *,
        item_code: str,
        site_code: str,
        supplier_code: str,
        quantity: object,
        unit_price: object,
        origin: str | None = None,
    ) -> dict:
        """Create one DRAFT ``purchase.order`` in Odoo, idempotently.

        Fails closed on writes: the first action, before any network
        call, is the explicit write switch — writes are enabled only
        when ``ODOO_ALLOW_WRITES`` is ``1``, ``true``, ``yes``, or
        ``on`` (case-insensitive, whitespace-trimmed); anything else
        raises
        ``OdooWritesDisabledError`` (a fixed message with no
        environment values, credentials, or request payloads) and no
        request of any kind is made, before authentication or
        configuration validation. Inputs are then validated with no
        network: the three codes must be non-empty strings, ``origin``
        must be ``None`` or a non-empty string, and ``quantity`` and
        ``unit_price`` must be finite numbers (bools are not numbers)
        with ``quantity > 0`` and ``unit_price >= 0``, else
        ``ValueError`` before any request.

        Resolution goes through :meth:`search_read`, so the existing
        contract (authenticate once, one pinned origin, no secret in
        errors) holds:

        - the product is the one ``product.product`` whose
          ``default_code`` equals ``item_code``, read with the fields
          ``id`` and ``uom_id``;
        - the vendor is the one ``res.partner`` whose ``ref`` equals
          ``supplier_code`` when any vendor has that non-empty
          ``ref``, else the one whose ``name`` equals it;
        - the warehouse is the one ``stock.warehouse`` whose ``code``
          equals ``site_code``, and its receipt operation
          ``in_type_id`` is the order's ``picking_type_id``.

        Each must resolve to exactly one record with a usable id (a
        warehouse must also have an ``in_type_id``); zero or multiple
        matches raise ``OdooError`` naming which one failed, and
        nothing is created. A product whose ``uom_id`` is not usable
        raises ``OdooError`` "item '<item code>' has no unit of
        measure in Odoo" right after that one product read — before
        the idempotency search and before any create.

        The origin tag is the given ``origin``, or when none is given
        the namespaced default ``"AIERP:replenishment:" +
        quote(item_code, safe="") + ":" + quote(site_code, safe="")``
        (each code percent-encoded, so two different
        ``(item_code, site_code)`` pairs never share a tag even when a
        code contains a colon); the tag is never parsed back into
        fields. Before creating, one ``search_read`` looks for a
        ``purchase.order`` whose ``origin`` matches the tag with
        ``ilike`` and whose ``state`` is in ``["draft", "sent",
        "to approve"]`` (the fields ``id``, ``name``, ``state`` and
        ``origin``); results count only when the origin is the tag
        or has the tag as a ``", "``-separated part, so merged
        orders count and wildcard or case matches for other items
        or sites do not. Several such orders raise
        ``OdooDraftConflictError`` naming their names sorted and
        create nothing. When exactly one exists, its lines are read
        with one ``search_read`` of ``purchase.order.line`` (domain
        ``[["order_id", "=", <the order's id>]]``, the fields
        ``product_id``, ``product_qty`` and ``partner_id``) and the
        order is returned as-is with ``already_existed`` True and
        no create is issued only when it has exactly one line of
        the resolved product, whose ``partner_id`` is the resolved
        vendor, and whose ``product_qty`` equals the confirm's
        quantity within 0.005; lines of other items do not matter.
        Any other existing order raises ``OdooDraftConflictError``
        naming the order's ``name`` and state and creates nothing.
        Otherwise, just before the create, one ``fields_get`` asks
        ``purchase.order.line`` for its field names (kept for the
        client's lifetime, so the model is asked once) and the
        line's unit goes under the first of ``uom_id``,
        ``product_uom_id`` and ``product_uom`` the answer has — the
        names the sync's reads use for a purchase line's unit. A
        server with none of the three, or that refuses the question,
        raises ``OdooError`` naming ``purchase.order.line`` and
        creates nothing. An order that already exists, and a preview,
        ask no ``fields_get``. One ``purchase.order`` ``create``
        then posts ``{partner_id, picking_type_id, origin,
        order_line: [(0, 0, {product_id, product_qty, price_unit,
        <unit field>, discount})]}`` — the unit field carries the
        product's base unit id from the one product read, and
        ``discount`` is ``0`` so the confirmed price is the line's
        price with no discount applied — and the order is left in
        its default ``draft`` state — the method never calls
        ``button_confirm``, ``button_cancel``, ``write``, or
        ``unlink``. The result is read back via ``search_read`` of
        ``["id", "name", "state"]`` and returned as
        ``{"odoo_id": int, "name": str, "state": str,
        "already_existed": bool}``. The method performs only these
        reads and the single create; it schedules nothing.
        """
        if not _writes_enabled():
            raise OdooWritesDisabledError(
                "Odoo writes are disabled; set ODOO_ALLOW_WRITES to 1, "
                "true, or yes to enable purchase order creation"
            )
        for name, value in (
            ("item_code", item_code),
            ("site_code", site_code),
            ("supplier_code", supplier_code),
        ):
            if not isinstance(value, str) or not value:
                raise ValueError(f"{name} must be a non-empty string")
        if origin is not None and (not isinstance(origin, str) or not origin):
            raise ValueError("origin must be None or a non-empty string")
        quantity_value = _finite_float(quantity)
        unit_price_value = _finite_float(unit_price)
        if quantity_value is None or quantity_value <= 0:
            raise ValueError("quantity must be a positive finite number")
        if unit_price_value is None or unit_price_value < 0:
            raise ValueError("unit_price must be a non-negative finite number")

        if origin is None:
            origin = (
                "AIERP:replenishment:"
                + quote(item_code, safe="")
                + ":"
                + quote(site_code, safe="")
            )

        product_id, product = self._resolve_draft_po_product_record(
            item_code, ["id", "uom_id"]
        )
        uom_id = _ref_id(product.get("uom_id"))
        if uom_id is None:
            raise OdooError(f"item '{item_code}' has no unit of measure in Odoo")
        partner_id = self._resolve_draft_po_partner(supplier_code)
        picking_type_id = self._resolve_draft_po_picking_type(site_code)

        existing = self._find_existing_purchase_orders(origin)
        if existing:
            result = self._draft_po_result(existing[0], already_existed=True)
            lines = self.search_read(
                "purchase.order.line",
                [["order_id", "=", result["odoo_id"]]],
                ["product_id", "product_qty", "partner_id"],
            )
            item_lines = [
                line for line in lines if _ref_id(line.get("product_id")) == product_id
            ]
            if len(item_lines) != 1 or not _draft_po_line_matches(
                item_lines[0], product_id, partner_id, quantity_value
            ):
                raise OdooDraftConflictError(
                    _draft_po_conflict_message(result["name"], result["state"])
                )
            return result

        unit_field = self._unit_field_for("purchase.order.line")
        values = {
            "partner_id": partner_id,
            "picking_type_id": picking_type_id,
            "origin": origin,
            "order_line": [
                (
                    0,
                    0,
                    {
                        "product_id": product_id,
                        "product_qty": quantity,
                        "price_unit": unit_price,
                        unit_field: uom_id,
                        "discount": 0,
                    },
                )
            ],
        }
        origin_url, db, _login, api_key, ca_bundle, timeout = self._load_config()
        uid = self._ensure_uid()
        subject = "Odoo request for model 'purchase.order'"
        result = self._rpc(
            origin_url,
            ca_bundle,
            timeout,
            "object",
            "execute_kw",
            [db, uid, api_key, "purchase.order", "create", [values]],
            OdooError,
            subject,
        )
        if isinstance(result, bool) or not isinstance(result, int) or result <= 0:
            raise OdooError(f"{subject} create returned a malformed id")
        created = self.search_read(
            "purchase.order", [["id", "=", result]], ["id", "name", "state"]
        )
        if len(created) != 1:
            raise OdooError(f"{subject} create could not be read back")
        return self._draft_po_result(created[0], already_existed=False)

    def preview_draft_purchase_order(
        self,
        *,
        item_code: str,
        site_code: str,
        supplier_code: str,
        origin: str | None = None,
    ) -> dict:
        """Preview what :meth:`create_draft_purchase_order` would do.

        Read-only: the method performs ONLY ``search_read`` reads —
        never a create, no write of any kind — and it does NOT consult
        ``ODOO_ALLOW_WRITES``: a preview is read-only, so the write
        switch neither enables nor blocks it. Inputs are validated with
        no network: the three codes must be non-empty strings and
        ``origin`` must be ``None`` or a non-empty string, else
        ``ValueError`` before any request.

        Resolution goes through the same exactly-one-match helpers as
        :meth:`create_draft_purchase_order`:

        - the product is the one ``product.product`` whose
          ``default_code`` equals ``item_code``;
        - the vendor is the one ``res.partner`` whose ``ref`` equals
          ``supplier_code`` when any vendor has that non-empty
          ``ref``, else the one whose ``name`` equals it;
        - the warehouse is the one ``stock.warehouse`` whose ``code``
          equals ``site_code``, and its receipt operation
          ``in_type_id`` is the order's ``picking_type_id``.

        Each must resolve to exactly one record with a usable id (a
        warehouse must also have an ``in_type_id``); zero or multiple
        matches raise ``OdooError`` naming which one failed.

        The origin tag is the given ``origin``, or when none is given
        the same namespaced default the create path uses:
        ``"AIERP:replenishment:" + quote(item_code, safe="") + ":" +
        quote(site_code, safe="")`` (each code percent-encoded). One
        ``search_read`` then looks for a ``purchase.order`` whose
        ``origin`` matches the tag with ``ilike`` and whose ``state``
        is in ``["draft", "sent", "to approve"]`` (the fields ``id``,
        ``name``, ``state`` and ``origin``); results count only when
        the origin is the tag or has the tag as a ``", "``-separated
        part. Several such orders raise ``OdooDraftConflictError``
        naming their names sorted, and a single one is returned
        under ``existing`` without checking its lines. The result is
        ``{"resolved": {"product_id": int, "partner_id": int,
        "picking_type_id": int}, "origin": str, "existing":
        {"odoo_id": int, "name": str, "state": str} | None}``.
        """
        for name, value in (
            ("item_code", item_code),
            ("site_code", site_code),
            ("supplier_code", supplier_code),
        ):
            if not isinstance(value, str) or not value:
                raise ValueError(f"{name} must be a non-empty string")
        if origin is not None and (not isinstance(origin, str) or not origin):
            raise ValueError("origin must be None or a non-empty string")

        if origin is None:
            origin = (
                "AIERP:replenishment:"
                + quote(item_code, safe="")
                + ":"
                + quote(site_code, safe="")
            )

        product_id = self._resolve_draft_po_product(item_code)
        partner_id = self._resolve_draft_po_partner(supplier_code)
        picking_type_id = self._resolve_draft_po_picking_type(site_code)

        existing = self._find_existing_purchase_orders(origin)
        return {
            "resolved": {
                "product_id": product_id,
                "partner_id": partner_id,
                "picking_type_id": picking_type_id,
            },
            "origin": origin,
            "existing": self._draft_po_existing(existing[0]) if existing else None,
        }

    def create_draft_purchase_orders(self, orders: object) -> list[dict[str, Any]]:
        """Create a batch of DRAFT ``purchase.order``s in Odoo.

        Fails closed on writes: the first action, before any network
        call, is the explicit write switch — writes are enabled only
        when ``ODOO_ALLOW_WRITES`` is ``1``, ``true``, ``yes``, or
        ``on`` (case-insensitive, whitespace-trimmed); anything else
        raises ``OdooWritesDisabledError`` and no request of any kind
        is made, before authentication or configuration validation,
        even for an empty list. All entries are then checked before
        the first request: ``orders`` must be a list of
        ``{site_code, supplier_code, origin, lines}`` dicts, each
        line a ``{item_code, quantity, unit_cost}`` dict with the
        quantity in the item's own unit and the cost in the currency
        of the API user's company. A code or origin that is not a
        non-empty string, an origin containing a comma or repeated
        by an earlier entry, no lines, a line that is not a dict or
        has no non-empty item code, a quantity that is not a finite
        number above 0, and a unit cost that is not a finite number
        of at least 0 (bools are not numbers) raise ``ValueError``
        naming ``orders[<index>]``. An empty list returns ``[]``
        with no request.

        The records for all entries are read at once — one bulk
        ``purchase.order`` existence read, then one ``search_read``
        per model for ``stock.warehouse`` by ``code``, ``res.partner``
        by ``ref`` or ``name``, ``product.product`` by
        ``default_code``, ``res.company`` and ``res.currency`` — and
        a failure of any of those reads, or a refused sign-in,
        raises for the whole batch. Per entry, in input order, an
        order that is not cancelled already carrying the entry's
        origin (alone or among other ``", "``-separated origins)
        gives ``exists`` and nothing is created; otherwise the
        entry's codes are resolved to exactly one record each (a
        vendor by the code the sync gives it, its ``ref`` or its
        ``name`` when it has no ``ref``), and one ``purchase.order``
        is created with all its lines and read back for its name
        and state, or the entry is a per-entry ``error`` and the
        next entry follows. The answer is one result per entry, in
        the same order: ``{origin, outcome, order_nbr, status,
        warehouse_code, vendor_code, line_count, error}`` with
        ``outcome`` ``created``, ``exists`` or ``error``,
        ``order_nbr`` and ``status`` the order's ``name`` and
        ``state`` (None when there is no such order), the two codes
        the entry's own, ``line_count`` the entry's line count, and
        ``error`` the message for an ``error`` entry, else None. A
        create that Odoo answers with an error is a per-entry
        ``error``; a create that gets no JSON-RPC answer ends the
        batch, with that entry and all after it errors and nothing
        more sent. An unanswered read-back raises for the whole
        batch.
        """
        if not _writes_enabled():
            raise OdooWritesDisabledError(
                "Odoo writes are disabled; set ODOO_ALLOW_WRITES to 1, "
                "true, or yes to enable purchase order creation"
            )
        entries = _validate_batch_draft_po_orders(orders)
        if not entries:
            return []
        return self._run_draft_po_batch(entries, write=True)

    def preview_draft_purchase_orders(self, orders: object) -> list[dict[str, Any]]:
        """Preview a batch of draft ``purchase.order`` resolutions.

        Read-only: the method performs only reads, never a create,
        and it does NOT consult ``ODOO_ALLOW_WRITES``. All entries
        are checked before the first request, exactly as
        :meth:`create_draft_purchase_orders` checks them, and an
        empty list returns ``[]`` with no request.

        It performs the identical bulk-read set as the create —
        one bulk ``purchase.order`` existence read, then one
        ``search_read`` per model for ``stock.warehouse`` by
        ``code``, ``res.partner`` by ``ref`` or ``name``,
        ``product.product`` by ``default_code``, ``res.company``
        and ``res.currency`` — and answers one result per entry, in
        the same order, in the same shape as the create:
        ``{origin, outcome, order_nbr, status, warehouse_code,
        vendor_code, line_count, error}``, differing only in that a
        resolvable entry with no existing order reports
        ``would_create`` instead of ``created`` (with no order
        number or state) and nothing is created. An order that is
        not cancelled already carrying the entry's origin gives
        ``exists``; a resolution or currency fault is a per-entry
        ``error`` and the batch continues. A failure of a bulk
        read, or a refused sign-in, raises for the whole batch.
        """
        entries = _validate_batch_draft_po_orders(orders)
        if not entries:
            return []
        return self._run_draft_po_batch(entries, write=False)

    def _bulk_existing_purchase_orders(self) -> dict[str, list[dict]]:
        """Group non-cancelled ``purchase.order`` rows by origin part.

        One unbounded ``search_read`` with domain
        ``[["state", "!=", "cancel"]]`` and fields ``id``, ``name``,
        ``state`` and ``origin`` — no ``limit`` or ``offset``.
        Rows are kept only when their ``state`` is not ``cancel``
        and their ``origin`` is a string, and each ``", "``-separated
        part of that origin is matched exactly and case-sensitively,
        so ``%`` and ``_`` in an entry's origin are ordinary
        characters and a merged origin counts, once even when it
        lists a part twice. Any failure raises for the whole batch.
        """
        origin, db, _login, api_key, ca_bundle, timeout = self._load_config()
        uid = self._ensure_uid()
        subject = "Odoo request for model 'purchase.order'"
        result = self._rpc(
            origin,
            ca_bundle,
            timeout,
            "object",
            "execute_kw",
            [
                db,
                uid,
                api_key,
                "purchase.order",
                "search_read",
                [[["state", "!=", "cancel"]]],
                {"fields": ["id", "name", "state", "origin"]},
            ],
            OdooError,
            subject,
        )
        if not isinstance(result, list) or not all(
            isinstance(row, dict) for row in result
        ):
            raise OdooError(f"{subject} returned a malformed result")
        grouped: dict[str, list[dict]] = {}
        for record in result:
            state = record.get("state")
            record_origin = record.get("origin")
            if not isinstance(state, str) or state == "cancel":
                continue
            if not isinstance(record_origin, str):
                continue
            # A part listed twice (a merge of two orders that both
            # carried it) still names one order.
            for part in dict.fromkeys(record_origin.split(", ")):
                grouped.setdefault(part, []).append(record)
        return grouped

    def _run_draft_po_batch(
        self, entries: list[dict[str, Any]], *, write: bool
    ) -> list[dict[str, Any]]:
        """Run one validated batch; one result per entry, in order.

        The bulk existence read and the five code, company and
        currency reads happen once, before any per-entry work; a
        failure of any of them raises for the whole batch. Each
        entry then checks the existence map before its codes are
        used, resolves its lines, vendor, warehouse and currency
        from the bulk reads, and — on the write path only — creates
        and reads back its order. Answered failures of a create or
        a read-back are per-entry errors; an unanswered create ends
        the batch with error results for it and all after it, and
        an unanswered read-back raises for the whole batch.
        """

        def distinct(values: list[str]) -> list[str]:
            seen: set[str] = set()
            ordered: list[str] = []
            for value in values:
                if value not in seen:
                    seen.add(value)
                    ordered.append(value)
            return ordered

        def base_result(entry: dict[str, Any]) -> dict[str, Any]:
            return {
                "origin": entry["origin"],
                "outcome": "error",
                "order_nbr": None,
                "status": None,
                "warehouse_code": entry["site_code"],
                "vendor_code": entry["supplier_code"],
                "line_count": len(entry["lines"]),
                "error": None,
            }

        existing_by_origin = self._bulk_existing_purchase_orders()
        warehouses = self.search_read(
            "stock.warehouse",
            [["code", "in", distinct([e["site_code"] for e in entries])]],
            ["id", "code", "in_type_id", "company_id"],
        )
        suppliers = distinct([e["supplier_code"] for e in entries])
        partners = self.search_read(
            "res.partner",
            ["|", ["ref", "in", suppliers], ["name", "in", suppliers]],
            ["id", "ref", "name", "property_purchase_currency_id"],
        )
        products = self.search_read(
            "product.product",
            [
                [
                    "default_code",
                    "in",
                    distinct(
                        [line["item_code"] for e in entries for line in e["lines"]]
                    ),
                ]
            ],
            ["id", "default_code", "uom_id"],
        )
        companies = self.search_read("res.company", [], ["id", "currency_id"])
        currencies = self.search_read("res.currency", [], ["id", "name", "rate"])

        company_by_id: dict[int, dict] = {}
        for record in companies:
            company_id = _ref_id(record.get("id"))
            if company_id is not None:
                company_by_id[company_id] = record
        currency_by_id: dict[int, dict] = {}
        for record in currencies:
            currency_id = _ref_id(record.get("id"))
            if currency_id is not None:
                currency_by_id[currency_id] = record
        base_count = sum(
            1 for record in currencies if _finite_float(record.get("rate")) == 1.0
        )

        results: list[dict[str, Any]] = []
        for index, entry in enumerate(entries):
            result = base_result(entry)
            results.append(result)
            matches = existing_by_origin.get(entry["origin"], [])
            if len(matches) > 1:
                names: list[str] = []
                for record in matches:
                    if not isinstance(record.get("name"), str):
                        names = []
                        break
                    names.append(record["name"])
                result["error"] = (
                    _draft_po_several_message(names)
                    if names
                    else "the draft purchase order read back is malformed"
                )
                continue
            if len(matches) == 1:
                record = matches[0]
                if not isinstance(record.get("name"), str) or not isinstance(
                    record.get("state"), str
                ):
                    result["error"] = "the draft purchase order read back is malformed"
                    continue
                result["outcome"] = "exists"
                result["order_nbr"] = record["name"]
                result["status"] = record["state"]
                continue

            resolved_lines: list[tuple[dict, int, int]] = []
            entry_error: str | None = None
            for line in entry["lines"]:
                candidates = [
                    record
                    for record in products
                    if record.get("default_code") == line["item_code"]
                ]
                if not candidates:
                    entry_error = f"no product matches item code '{line['item_code']}'"
                    break
                if len(candidates) > 1:
                    entry_error = (
                        f"multiple products match item code '{line['item_code']}'"
                    )
                    break
                product_id = _ref_id(candidates[0].get("id"))
                if product_id is None:
                    entry_error = (
                        f"the product matching item code '{line['item_code']}' "
                        "has no id"
                    )
                    break
                uom_id = _ref_id(candidates[0].get("uom_id"))
                if uom_id is None:
                    entry_error = (
                        f"item '{line['item_code']}' has no unit of measure " "in Odoo"
                    )
                    break
                resolved_lines.append((line, product_id, uom_id))
            if entry_error is not None:
                result["error"] = entry_error
                continue

            vendor_candidates = [
                record
                for record in partners
                if _supplier_code(record) == entry["supplier_code"]
            ]
            if not vendor_candidates:
                result["error"] = (
                    f"no vendor matches supplier code '{entry['supplier_code']}'"
                )
                continue
            if len(vendor_candidates) > 1:
                result["error"] = (
                    f"multiple vendors match supplier code "
                    f"'{entry['supplier_code']}'"
                )
                continue
            partner_id = _ref_id(vendor_candidates[0].get("id"))
            if partner_id is None:
                result["error"] = (
                    f"the vendor matching supplier code "
                    f"'{entry['supplier_code']}' has no id"
                )
                continue

            warehouse_candidates = [
                record
                for record in warehouses
                if record.get("code") == entry["site_code"]
            ]
            if not warehouse_candidates:
                result["error"] = (
                    f"no warehouse matches site code '{entry['site_code']}'"
                )
                continue
            if len(warehouse_candidates) > 1:
                result["error"] = (
                    f"multiple warehouses match site code '{entry['site_code']}'"
                )
                continue
            picking_type_id = _ref_id(warehouse_candidates[0].get("in_type_id"))
            if picking_type_id is None:
                result["error"] = (
                    f"the warehouse matching site code '{entry['site_code']}' "
                    "has no receipt operation (in_type_id)"
                )
                continue
            warehouse_company_id = _ref_id(warehouse_candidates[0].get("company_id"))
            if warehouse_company_id is None:
                result["error"] = (
                    f"the warehouse matching site code '{entry['site_code']}' "
                    "has no company (company_id)"
                )
                continue

            if base_count != 1:
                result["error"] = "no base currency with rate 1.0 in Odoo"
                continue
            vendor_currency_id = _ref_id(
                vendor_candidates[0].get("property_purchase_currency_id")
            )
            if vendor_currency_id is not None:
                target_currency_id = vendor_currency_id
            else:
                company = company_by_id.get(warehouse_company_id)
                if company is None:
                    result["error"] = (
                        f"no company matches company id {warehouse_company_id}"
                    )
                    continue
                target_currency_id = _ref_id(company.get("currency_id"))
                if target_currency_id is None:
                    result["error"] = (
                        f"the company matching company id "
                        f"{warehouse_company_id} has no currency (currency_id)"
                    )
                    continue
            currency_record = currency_by_id.get(target_currency_id)
            if currency_record is None:
                result["error"] = (
                    f"no currency matches currency id {target_currency_id}"
                )
                continue
            rate = _finite_float(currency_record.get("rate"))
            if rate is None or rate <= 0:
                result["error"] = (
                    f"currency {target_currency_id} has no usable rate in Odoo"
                )
                continue

            if not write:
                result["outcome"] = "would_create"
                continue

            try:
                unit_field = self._unit_field_for("purchase.order.line")
            except OdooError as exc:
                if not getattr(exc, "answered", True):
                    result["error"] = str(exc)
                    for remaining in entries[index + 1 :]:
                        tail = base_result(remaining)
                        tail["error"] = (
                            f"batch aborted after an unanswered request "
                            f"for orders[{index}]: {exc}"
                        )
                        results.append(tail)
                    break
                result["error"] = str(exc)
                continue
            values = {
                "partner_id": partner_id,
                "picking_type_id": picking_type_id,
                "company_id": warehouse_company_id,
                "currency_id": target_currency_id,
                "origin": entry["origin"],
                "order_line": [
                    (
                        0,
                        0,
                        {
                            "product_id": product_id,
                            "product_qty": line["quantity"],
                            "price_unit": round(line["unit_cost_value"] * rate, 6),
                            unit_field: uom_id,
                            "discount": 0,
                        },
                    )
                    for line, product_id, uom_id in resolved_lines
                ],
            }
            origin_url, db, _login, api_key, ca_bundle, timeout = self._load_config()
            uid = self._ensure_uid()
            subject = "Odoo request for model 'purchase.order'"
            try:
                created_id = self._rpc(
                    origin_url,
                    ca_bundle,
                    timeout,
                    "object",
                    "execute_kw",
                    [
                        db,
                        uid,
                        api_key,
                        "purchase.order",
                        "create",
                        [values],
                    ],
                    OdooError,
                    subject,
                )
            except OdooError as exc:
                if not getattr(exc, "answered", True):
                    result["error"] = str(exc)
                    for remaining in entries[index + 1 :]:
                        tail = base_result(remaining)
                        tail["error"] = (
                            f"batch aborted after an unanswered request "
                            f"for orders[{index}]: {exc}"
                        )
                        results.append(tail)
                    break
                result["error"] = str(exc)
                continue
            if (
                isinstance(created_id, bool)
                or not isinstance(created_id, int)
                or created_id <= 0
            ):
                result["error"] = f"{subject} create returned a malformed id"
                continue
            try:
                created = self.search_read(
                    "purchase.order",
                    [["id", "=", created_id]],
                    ["id", "name", "state"],
                )
            except OdooError as exc:
                if not getattr(exc, "answered", True):
                    raise
                result["error"] = str(exc)
                continue
            if len(created) != 1:
                result["error"] = f"{subject} create could not be read back"
                continue
            if (
                _ref_id(created[0].get("id")) is None
                or not isinstance(created[0].get("name"), str)
                or not isinstance(created[0].get("state"), str)
            ):
                result["error"] = "the draft purchase order read back is malformed"
                continue
            result["outcome"] = "created"
            result["order_nbr"] = created[0]["name"]
            result["status"] = created[0]["state"]
        return results

    def write_reorder_rule(
        self,
        *,
        item_code: str,
        site_code: str,
        reorder_point: float,
        max_qty: float,
    ) -> dict:
        """Write the reorder point and max quantity of one reorder rule.

        Fails closed on writes: the first action, before any network
        call, is the explicit write switch — writes are enabled only
        when ``ODOO_ALLOW_WRITES`` is ``1``, ``true``, ``yes``, or
        ``on`` (case-insensitive, whitespace-trimmed); anything else
        raises
        ``OdooWritesDisabledError`` (a fixed message with no
        environment values, credentials, or request payloads) and no
        request of any kind is made, before authentication or
        configuration validation. Inputs are then validated with no
        network: ``item_code`` and ``site_code`` must be non-empty
        strings, and ``reorder_point`` and ``max_qty`` must be finite
        numbers (bools are not numbers) with
        ``0 <= reorder_point <= max_qty``, else ``ValueError`` before
        any request.

        The rule is located through :meth:`search_read`, so the
        existing contract (authenticate once, one pinned origin, no
        secret in errors) holds:

        - the product is the one ``product.product`` whose
          ``default_code`` equals ``item_code``;
        - the warehouse is the one ``stock.warehouse`` whose ``code``
          equals ``site_code``;
        - the rule is the one active ``stock.warehouse.orderpoint``
          for that product and warehouse, requested with the fields
          ``id``, ``product_min_qty`` and ``product_max_qty``.

        Each must resolve to exactly one record with a usable id;
        zero or multiple matches raise ``OdooError`` naming which one
        failed, and the method never creates a rule: no rule raises
        ``OdooError`` "no reorder rule for <item>/<site>" and more
        than one rule raises ``OdooError`` "more than one reorder
        rule for <item>/<site>", both before any write.

        The rule's current ``product_min_qty`` and ``product_max_qty``
        are the result's ``before``. When both already equal the
        request (absolute difference under 1e-6), the method returns
        ``{"outcome": "unchanged", "before": ..., "after": <same>}``
        with no ``write``. Otherwise exactly one ``execute_kw``
        ``write`` on the rule's id sets ``{"product_min_qty":
        reorder_point, "product_max_qty": max_qty}``, and the rule is
        then read back with ``read`` on that same id as ``after``.
        When the read-back matches the request (same tolerance), the
        method returns ``{"outcome": "written", "before": ...,
        "after": ...}``; when it does not, it raises
        ``OdooWriteVerificationError`` naming the item, the site and
        the field that did not match. A read-back transport or
        JSON-RPC failure raises the plain ``OdooError`` naming the
        model — never this verification error — and is not reported as
        a successful verification. No message contains the API key,
        the login, or a response body.
        """
        if not _writes_enabled():
            raise OdooWritesDisabledError(
                "Odoo writes are disabled; set ODOO_ALLOW_WRITES to 1, "
                "true, or yes to enable reorder rule writes"
            )
        for name, value in (("item_code", item_code), ("site_code", site_code)):
            if not isinstance(value, str) or not value:
                raise ValueError(f"{name} must be a non-empty string")
        reorder_point_value = _finite_float(reorder_point)
        max_qty_value = _finite_float(max_qty)
        if reorder_point_value is None or reorder_point_value < 0:
            raise ValueError("reorder_point must be a non-negative finite number")
        if max_qty_value is None or max_qty_value < reorder_point_value:
            raise ValueError("max_qty must be a finite number >= reorder_point")

        product_id = self._resolve_draft_po_product(item_code)
        warehouse_id = self._resolve_reorder_warehouse(site_code)

        rules = self.search_read(
            "stock.warehouse.orderpoint",
            [
                ["active", "=", True],
                ["product_id", "=", product_id],
                ["warehouse_id", "=", warehouse_id],
            ],
            ["id", "product_min_qty", "product_max_qty"],
        )
        if not rules:
            raise OdooError(f"no reorder rule for {item_code}/{site_code}")
        if len(rules) > 1:
            raise OdooError(f"more than one reorder rule for {item_code}/{site_code}")
        rule = rules[0]
        rule_id = _ref_id(rule.get("id"))
        if rule_id is None:
            raise OdooError(f"the reorder rule for {item_code}/{site_code} has no id")

        before = {
            "reorder_point": rule.get("product_min_qty"),
            "max_qty": rule.get("product_max_qty"),
        }
        before_reorder_point = _finite_float(before["reorder_point"])
        before_max_qty = _finite_float(before["max_qty"])
        if (
            before_reorder_point is not None
            and before_max_qty is not None
            and abs(before_reorder_point - reorder_point_value) < _REORDER_TOLERANCE
            and abs(before_max_qty - max_qty_value) < _REORDER_TOLERANCE
        ):
            return {
                "outcome": "unchanged",
                "before": before,
                "after": dict(before),
            }

        origin, db, _login, api_key, ca_bundle, timeout = self._load_config()
        uid = self._ensure_uid()
        subject = "Odoo request for model 'stock.warehouse.orderpoint'"
        values = {"product_min_qty": reorder_point, "product_max_qty": max_qty}
        write_result = self._rpc(
            origin,
            ca_bundle,
            timeout,
            "object",
            "execute_kw",
            [
                db,
                uid,
                api_key,
                "stock.warehouse.orderpoint",
                "write",
                [[rule_id], values],
            ],
            OdooError,
            subject,
        )
        if write_result is not True:
            raise OdooError(f"{subject} write returned a malformed result")

        after_result = self._rpc(
            origin,
            ca_bundle,
            timeout,
            "object",
            "execute_kw",
            [
                db,
                uid,
                api_key,
                "stock.warehouse.orderpoint",
                "read",
                [[rule_id], ["id", "product_min_qty", "product_max_qty"]],
            ],
            OdooError,
            subject,
        )
        if (
            not isinstance(after_result, list)
            or len(after_result) != 1
            or not isinstance(after_result[0], dict)
            or _ref_id(after_result[0].get("id")) != rule_id
        ):
            raise OdooError(f"{subject} read back is malformed")
        after = after_result[0]
        after_reorder_point = _finite_float(after.get("product_min_qty"))
        after_max_qty = _finite_float(after.get("product_max_qty"))
        if (
            after_reorder_point is None
            or abs(after_reorder_point - reorder_point_value) >= _REORDER_TOLERANCE
        ):
            raise OdooWriteVerificationError(
                f"write verification failed for {item_code}/{site_code}: "
                "product_min_qty does not match the requested value"
            )
        if (
            after_max_qty is None
            or abs(after_max_qty - max_qty_value) >= _REORDER_TOLERANCE
        ):
            raise OdooWriteVerificationError(
                f"write verification failed for {item_code}/{site_code}: "
                "product_max_qty does not match the requested value"
            )
        return {
            "outcome": "written",
            "before": before,
            "after": {
                "reorder_point": after.get("product_min_qty"),
                "max_qty": after.get("product_max_qty"),
            },
        }

    def _resolve_draft_po_product_record(
        self, item_code: str, fields: list[str]
    ) -> tuple[int, dict]:
        """Return the id and row of the one matching ``product.product``.

        The row is read with exactly ``fields``. Zero or multiple
        matches, or a match without a usable id, raise ``OdooError``
        naming the product; nothing has been written yet, so nothing
        is created either way.
        """
        records = self.search_read(
            "product.product", [["default_code", "=", item_code]], fields
        )
        if not records:
            raise OdooError(f"no product matches item code '{item_code}'")
        if len(records) > 1:
            raise OdooError(f"multiple products match item code '{item_code}'")
        product_id = _ref_id(records[0].get("id"))
        if product_id is None:
            raise OdooError(f"the product matching item code '{item_code}' has no id")
        return product_id, records[0]

    def _resolve_draft_po_product(self, item_code: str) -> int:
        """Return the id of the one product whose ``default_code`` matches.

        The row is read with the fields ``id`` only. Zero or multiple
        matches, or a match without a usable id, raise ``OdooError``
        naming the product; nothing has been written yet, so nothing
        is created either way.
        """
        product_id, _record = self._resolve_draft_po_product_record(item_code, ["id"])
        return product_id

    def _resolve_draft_po_partner(self, supplier_code: str) -> int:
        """Return the id of the one vendor matching the supplier code.

        A ``res.partner`` whose non-empty ``ref`` equals the code wins;
        with no such vendor, the one whose ``name`` equals it. Zero or
        multiple matches at either step raise ``OdooError`` naming the
        vendor; nothing has been written yet, so nothing is created
        either way.
        """
        for key in ("ref", "name"):
            records = self.search_read(
                "res.partner", [[key, "=", supplier_code]], ["id"]
            )
            if len(records) > 1:
                raise OdooError(
                    f"multiple vendors match supplier code '{supplier_code}'"
                )
            if not records:
                continue
            partner_id = _ref_id(records[0].get("id"))
            if partner_id is None:
                raise OdooError(
                    f"the vendor matching supplier code '{supplier_code}' " "has no id"
                )
            return partner_id
        raise OdooError(f"no vendor matches supplier code '{supplier_code}'")

    def _resolve_draft_po_picking_type(self, site_code: str) -> int:
        """Return the id of the site's warehouse receipt operation.

        The one ``stock.warehouse`` whose ``code`` equals the code, via
        its ``in_type_id`` (the PO's ``picking_type_id``). Zero or
        multiple warehouses, or a warehouse without an ``in_type_id``,
        raise ``OdooError`` naming the warehouse; nothing has been
        written yet, so nothing is created either way.
        """
        records = self.search_read(
            "stock.warehouse", [["code", "=", site_code]], ["id", "in_type_id"]
        )
        if not records:
            raise OdooError(f"no warehouse matches site code '{site_code}'")
        if len(records) > 1:
            raise OdooError(f"multiple warehouses match site code '{site_code}'")
        picking_type_id = _ref_id(records[0].get("in_type_id"))
        if picking_type_id is None:
            raise OdooError(
                f"the warehouse matching site code '{site_code}' has no "
                "receipt operation (in_type_id)"
            )
        return picking_type_id

    def _find_existing_purchase_orders(self, origin: str) -> list[dict]:
        """Return the open orders carrying the origin tag.

        One ``search_read`` of ``purchase.order`` with an ``ilike``
        origin match and ``state`` in ``draft``, ``sent`` or
        ``to approve``, requesting ``id``, ``name``, ``state`` and
        ``origin``. Results are kept only when
        :func:`_draft_po_record_matches_tag` accepts them, so
        wildcard, case and substring matches for other items or
        sites do not count. Several matches raise
        ``OdooDraftConflictError`` naming their names sorted.
        """
        records = self.search_read(
            "purchase.order",
            [
                ["origin", "ilike", origin],
                ["state", "in", list(_DRAFT_PO_OPEN_STATES)],
            ],
            ["id", "name", "state", "origin"],
        )
        matches = [
            record for record in records if _draft_po_record_matches_tag(record, origin)
        ]
        if len(matches) > 1:
            names = []
            for record in matches:
                name = record.get("name")
                if not isinstance(name, str):
                    raise OdooError("the draft purchase order read back is malformed")
                names.append(name)
            raise OdooDraftConflictError(_draft_po_several_message(names))
        return matches

    @staticmethod
    def _draft_po_result(record: dict, *, already_existed: bool) -> dict:
        """Shape a read-back ``purchase.order`` row into the result dict.

        The row must carry a usable id plus ``name`` and ``state``
        strings; anything else is a malformed read-back and raises
        ``OdooError``.
        """
        odoo_id = _ref_id(record.get("id"))
        name = record.get("name")
        state = record.get("state")
        if odoo_id is None or not isinstance(name, str) or not isinstance(state, str):
            raise OdooError("the draft purchase order read back is malformed")
        return {
            "odoo_id": odoo_id,
            "name": name,
            "state": state,
            "already_existed": already_existed,
        }

    @staticmethod
    def _draft_po_existing(record: dict) -> dict:
        """Shape a ``purchase.order`` row into the preview's
        ``existing`` dict.

        The row must carry a usable id plus ``name`` and ``state``
        strings; anything else is a malformed row and raises
        ``OdooError``.
        """
        odoo_id = _ref_id(record.get("id"))
        name = record.get("name")
        state = record.get("state")
        if odoo_id is None or not isinstance(name, str) or not isinstance(state, str):
            raise OdooError("the draft purchase order read back is malformed")
        return {
            "odoo_id": odoo_id,
            "name": name,
            "state": state,
        }

    def _resolve_reorder_warehouse(self, site_code: str) -> int:
        """Return the id of the one warehouse whose ``code`` matches.

        Zero or multiple matches, or a match without a usable id,
        raise ``OdooError`` naming the warehouse; nothing has been
        written yet, so nothing is created either way.
        """
        records = self.search_read(
            "stock.warehouse", [["code", "=", site_code]], ["id"]
        )
        if not records:
            raise OdooError(f"no warehouse matches site code '{site_code}'")
        if len(records) > 1:
            raise OdooError(f"multiple warehouses match site code '{site_code}'")
        warehouse_id = _ref_id(records[0].get("id"))
        if warehouse_id is None:
            raise OdooError(f"the warehouse matching site code '{site_code}' has no id")
        return warehouse_id
