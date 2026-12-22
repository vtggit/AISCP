"""The query layer of the OData feed: option parsing and row shaping.

The pieces the /odata collection endpoints share: the key properties
and the supported query options, the EDM type mapping for one
row-model field, the ``$top`` / ``$skip`` / ``$orderby`` /
``$filter`` parsers, the row projection, ordering and filter
matching, the OData v4 error response and the ``@odata.nextLink``
construction.  The router (``app.api.odata``) imports back the names
it serves with.
"""

import re
import types
from datetime import UTC, date, datetime, timedelta, timezone
from typing import Any, Literal, Union, get_args, get_origin
from urllib.parse import quote

from fastapi import Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

KEY_PROPERTIES = ("item_code", "site_code")


def edm_type_of(annotation: Any) -> tuple[str, bool]:
    """The ``(EDM type name, nullable)`` pair for one row-model field.

    Scalar fields map to their EDM type; a list field such as
    ``notes`` is joined into a single ``Edm.String``; ``Literal``
    categories are strings.
    """
    nullable = False
    origin = get_origin(annotation)
    if origin is Union or origin is types.UnionType:
        members = [
            member for member in get_args(annotation) if member is not type(None)
        ]
        nullable = len(members) != len(get_args(annotation))
        annotation = members[0] if members else str
        origin = get_origin(annotation)
    if origin is Literal:
        return "Edm.String", nullable
    if origin in (list, tuple, set, frozenset):
        return "Edm.String", nullable
    if annotation is str:
        return "Edm.String", nullable
    if annotation is bool:
        return "Edm.Boolean", nullable
    if annotation is int:
        return "Edm.Int32", nullable
    if annotation is float:
        return "Edm.Double", nullable
    if annotation is date:
        return "Edm.Date", nullable
    if annotation is datetime:
        return "Edm.DateTimeOffset", nullable
    if annotation is bytes:
        return "Edm.Binary", nullable
    raise TypeError(f"no EDM mapping for field annotation {annotation!r}")


#: The query options the collection endpoints understand.  Every other
#: option (notably ``$select`` and ``$expand``) is unsupported and
#: answers 400 "unsupported query option".
SUPPORTED_OPTIONS = frozenset({"$top", "$skip", "$format", "$orderby", "$filter"})


_NONNEGATIVE_DECIMAL = re.compile(r"[0-9]+")

#: The longest digit string we convert with ``int``; Python refuses
#: longer ones (``sys.set_int_max_str_digits``), and a longer value is
#: far beyond any page this feed serves.
_INT_DIGIT_LIMIT = 9


def odata_error(message: str, target: str | None = None) -> JSONResponse:
    """A 400 in the OData v4 error format for a bad query option."""
    error: dict[str, str] = {"code": "BadRequest", "message": message}
    if target is not None:
        error["target"] = target
    return JSONResponse(status_code=400, content={"error": error})


def parse_page_value(raw: str, minimum: int, maximum: int | None) -> int | None:
    """A plain decimal integer within bounds, or ``None``.

    Only an unsigned base-10 digit string counts: signed, fractional,
    blank, underscore, unicode-digit or control-character input is
    rejected so no hostile value can reach the slicing.  A digit
    string beyond ``_INT_DIGIT_LIMIT`` is never converted (Python's
    ``int`` refuses very long strings): with a maximum it is out of
    range, without one it skips past every row.  Leading zeros carry
    no weight (``007`` parses as ``7``), so the length guard applies
    to the value, never to its spelling.
    """
    if _NONNEGATIVE_DECIMAL.fullmatch(raw) is None:
        return None
    digits = raw.lstrip("0") or "0"
    if len(digits) > _INT_DIGIT_LIMIT:
        if maximum is None:
            return 10**_INT_DIGIT_LIMIT
        return None
    value = int(digits)
    if value < minimum or (maximum is not None and value > maximum):
        return None
    return value


def parse_orderby(raw: str, declared: set[str]) -> list[str] | None:
    """The ``$orderby`` property list, or ``None`` when the option is
    not the supported shape: a comma-separated list of declared
    property names, each with an optional ``asc`` (``desc`` and
    anything else fail)."""
    parts = [part.strip() for part in raw.split(",")]
    if not parts or "" in parts:
        return None
    properties: list[str] = []
    for part in parts:
        tokens = part.split()
        if len(tokens) > 2 or tokens[0] not in declared:
            return None
        if len(tokens) == 2 and tokens[1] != "asc":
            return None
        properties.append(tokens[0])
    return properties


def ordered_rows(
    rows: list[dict],
    model: type[BaseModel],
    properties: list[str] | None,
    key_properties: tuple[str, ...] = KEY_PROPERTIES,
) -> list[dict]:
    """The projected rows in a total, stable order.

    The rows are first projected to the properties the set's
    EntityType in $metadata declares — list fields joined into their
    single ``Edm.String`` — so ``$orderby`` sorts by exactly the value
    the response exposes, never by a raw list.  Without
    ``properties`` (no ``$orderby``) the rows sort by the set's full
    key tuple (item_code, site_code — plus period for the Forecast
    set); with it, by the listed fields ascending with nulls first.
    The key tuple is always the final tie-breaker, so ``$top``/
    ``$skip`` pages never overlap or skip a row.
    """
    projected = [_project_row(row, model) for row in rows]

    def sort_key(row: dict) -> tuple:
        head = tuple(
            (0, "") if row.get(name) is None else (1, row.get(name))
            for name in properties or ()
        )
        return head + tuple(row.get(name) for name in key_properties)

    return sorted(projected, key=sort_key)


def _project_row(row: dict, model: type[BaseModel]) -> dict:
    """One ranked row restricted to the properties $metadata declares.

    List fields (such as ``notes``) are joined into the single string
    $metadata declares for them, with items separated by ``"; "``;
    dates and datetimes are written as their ISO 8601 strings.
    """
    data: dict[str, Any] = {}
    for name in model.model_fields:
        value = row.get(name)
        if isinstance(value, (list, tuple, set, frozenset)):
            value = "; ".join(str(item) for item in value)
        elif isinstance(value, (datetime, date)):
            value = value.isoformat()
        data[name] = value
    return data


# --- The $filter option: the supported shapes ------------------------------

#: ISO date literal: ``YYYY-MM-DD``.
_DATE_LITERAL_RE = re.compile(r"([0-9]{4})-([0-9]{2})-([0-9]{2})")
#: ISO timestamp literal: ``YYYY-MM-DDTHH:MM:SS`` with an optional
#: fractional part and an optional ``Z`` or ``±HH:MM`` offset.
_TIMESTAMP_LITERAL_RE = re.compile(
    r"([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})"
    r"(\.[0-9]+)?"
    r"(Z|[+-][0-9]{2}:[0-9]{2})?"
)

_FILTER_OPERATORS = ("gt", "ge", "eq")


def _parse_literal(raw: str) -> tuple[date, datetime | None] | None:
    """A valid ISO date or timestamp literal, or ``None`` when malformed.

    Returns ``(the literal's date part, the moment)``: for a plain
    date the moment is ``None``, for a timestamp both are given (the
    moment naive when the literal carries no offset).  Only the exact
    spellings the grammar allows count: a calendar-invalid date (such
    as ``2026-02-30``), an out-of-range time, an offset of 24 hours or
    more, an offset with minutes of 60 or more (such as ``+00:75``),
    quotes or any other spelling is malformed.
    """
    match = _DATE_LITERAL_RE.fullmatch(raw)
    if match is not None:
        try:
            day = date(int(match.group(1)), int(match.group(2)), int(match.group(3)))
        except ValueError:
            return None
        return day, None
    match = _TIMESTAMP_LITERAL_RE.fullmatch(raw)
    if match is None:
        return None
    microsecond = 0
    if match.group(7) is not None:
        microsecond = int(match.group(7)[1:7].ljust(6, "0"))
    zone = match.group(8)
    if zone is None:
        tzinfo: timezone | None = None
    elif zone == "Z":
        tzinfo = UTC
    else:
        offset_minutes = int(zone[4:6])
        if offset_minutes >= 60:
            return None
        offset = timedelta(hours=int(zone[1:3]), minutes=offset_minutes)
        if zone[0] == "-":
            offset = -offset
        if abs(offset) >= timedelta(hours=24):
            return None
        tzinfo = timezone(offset)
    try:
        moment = datetime(
            int(match.group(1)),
            int(match.group(2)),
            int(match.group(3)),
            int(match.group(4)),
            int(match.group(5)),
            int(match.group(6)),
            microsecond,
            tzinfo,
        )
    except ValueError:
        return None
    return moment.date(), moment


def parse_filter(
    raw: str, filterable: dict[str, str]
) -> tuple[tuple[str, str, tuple[date, datetime | None], str], ...] | None:
    """The supported ``$filter`` shapes, or ``None`` when unsupported.

    Exactly one of: a single ``<P> gt <L>`` / ``<P> ge <L>`` /
    ``<P> eq <L>`` comparison, or ``<P> gt <L> or <P> eq <L>`` with
    the same property both times, where ``<P>`` is a property the set
    declares as ``Edm.Date`` or ``Edm.DateTimeOffset`` (``filterable``
    maps it to that type) and ``<L>`` a valid ISO date or timestamp
    literal.  Anything else — another operator, another property,
    ``and``, a function, a quoted or malformed literal, stray tokens —
    is unsupported.  Each clause is ``(property, operator, (the
    literal's date part, the literal's moment), the EDM type)``.
    """
    tokens = raw.split()

    def _comparison(
        start: int, allowed: tuple[str, ...]
    ) -> tuple[str, str, tuple[date, datetime | None], str] | None:
        property_name, operator, literal = tokens[start : start + 3]
        edm_type = filterable.get(property_name)
        if edm_type is None or operator not in allowed:
            return None
        parsed = _parse_literal(literal)
        if parsed is None:
            return None
        return (property_name, operator, parsed, edm_type)

    if len(tokens) == 3:
        clause = _comparison(0, _FILTER_OPERATORS)
        return (clause,) if clause is not None else None
    if len(tokens) == 7 and tokens[3] == "or":
        first = _comparison(0, ("gt",))
        second = _comparison(4, ("eq",))
        if first is None or second is None or first[0] != second[0]:
            return None
        return (first, second)
    return None


def _as_utc(moment: datetime) -> datetime:
    """The instant in UTC, reading a naive moment as already UTC."""
    if moment.tzinfo is None:
        return moment.replace(tzinfo=UTC)
    return moment.astimezone(UTC)


def _clause_matches(
    row: dict, clause: tuple[str, str, tuple[date, datetime | None], str]
) -> bool:
    """Whether one raw row satisfies one (property, operator, literal)
    clause.

    Rows whose property is null — or missing — never match.  For an
    ``Edm.Date`` property the comparison uses the literal's date part;
    for an ``Edm.DateTimeOffset`` property both sides are compared as
    UTC instants (a naive value or literal is read as UTC, and a plain
    date literal as midnight).  A value of a type the property does
    not declare compares as a non-match, never as an error.
    """
    property_name, operator, (literal_date, literal_moment), edm_type = clause
    value = row.get(property_name)
    if value is None:
        return False
    if edm_type == "Edm.Date":
        if isinstance(value, datetime):
            value = value.date()
        if not isinstance(value, date):
            return False
        left, right = value, literal_date
    else:
        if isinstance(value, datetime):
            left = value
        elif isinstance(value, date):
            left = datetime(value.year, value.month, value.day)
        else:
            return False
        if literal_moment is None:
            literal_moment = datetime(
                literal_date.year, literal_date.month, literal_date.day
            )
        right = literal_moment
        left, right = _as_utc(left), _as_utc(right)
    if operator == "gt":
        return left > right
    if operator == "ge":
        return left >= right
    return left == right


def apply_filter(
    rows: list[dict],
    clauses: tuple[tuple[str, str, tuple[date, datetime | None], str], ...],
) -> list[dict]:
    """The rows matching at least one clause (the clauses are ORed)."""
    return [
        row for row in rows if any(_clause_matches(row, clause) for clause in clauses)
    ]


def filterable_properties(model: type[BaseModel]) -> dict[str, str]:
    """The properties a ``$filter`` may name for one set, by EDM type.

    The properties the set's EntityType declares as ``Edm.Date`` or
    ``Edm.DateTimeOffset`` — the only properties a supported filter
    may compare — mapped to that type.
    """
    properties: dict[str, str] = {}
    for name, field in model.model_fields.items():
        try:
            edm_type, _ = edm_type_of(field.annotation)
        except TypeError:
            continue
        if edm_type in ("Edm.Date", "Edm.DateTimeOffset"):
            properties[name] = edm_type
    return properties


def origin(request: Request) -> str:
    """The scheme, host and port the client used for this request.

    ``https`` when the first value of ``X-Forwarded-Proto`` is
    ``https`` (in any case), the request's own scheme otherwise.
    """
    forwarded = request.headers.get("x-forwarded-proto")
    scheme = request.url.scheme
    if forwarded is not None and forwarded.split(",", 1)[0].strip().lower() == "https":
        scheme = "https"
    return f"{scheme}://{request.url.netloc}"


def next_link(request: Request, next_skip: int) -> str:
    """The same URL on the same origin with ``$skip`` advanced.

    Carries the other options of the request forward (percent-encoded)
    except the ignored ``$format`` hint.
    """
    items = [
        (name, quote(value, safe=""))
        for name, value in request.query_params.multi_items()
        if name in SUPPORTED_OPTIONS and name not in ("$skip", "$format")
    ]
    items.append(("$skip", str(next_skip)))
    query = "&".join(f"{name}={value}" for name, value in items)
    return f"{origin(request)}{request.url.path}?{query}"
