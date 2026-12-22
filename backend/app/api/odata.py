"""Machine-readable OData feed for the ranked recommendation sets.

Publishes the four ranked recommendation sets (drift, excess,
stockout, changes), the planner decisions set, the excess
decisions set, the stockout decisions set and the forecast set
under ``/odata`` for machine consumers:

* ``GET /odata/`` — the OData service document,
* ``GET /odata/$metadata`` — the OData v4 CSDL metadata document, one
  EntityType per set (the scalar fields of the matching ranked row;
  list fields such as ``notes`` are joined into one ``Edm.String``),
  each keyed by ``item_code`` and ``site_code`` — the Forecast set
  additionally by ``period``,
* ``GET /odata/Drift``, ``GET /odata/Excess``, ``GET /odata/Stockout``,
  ``GET /odata/Changes`` and ``GET /odata/Forecast`` — one OData v4
  collection per set: every ranked row restricted to the properties
  the set's EntityType declares (list fields joined with ``"; "``),
  optionally filtered by ``$filter`` before ordering and paging,
  paged by ``$top`` (1 to 1000, default 1000) and ``$skip`` (0 or
  more, default 0) with ``@odata.nextLink`` (which carries the
  ``$filter`` forward) while rows remain, ordered by the full key
  tuple (item_code, site_code — plus period for the Forecast set)
  unless ``$orderby`` lists declared properties with an optional
  ``asc``, and read-only.  The Changes rows are the
  ``app.recommend.changes.recommendation_changes`` rows — one per
  ``item_code``/``site_code``, without any dedup step — each carrying
  its 1-based ``rank`` in the order that function returns them (money
  at stake first) and flattened: the four ``contributions`` values as
  ``demand_level``, ``demand_variability``, ``lead_time`` and
  ``lead_time_variability`` (null without contributions), the
  ``inputs_then`` / ``inputs_now`` values as ``d_then``, ``d_now``,
  ``lt_then`` and ``lt_now`` (null without inputs), ``unit_cost`` and
  ``money`` as doubles (a Decimal source value is converted with
  ``float()``, null when absent), and ``notes`` joined with ``"; "``
  (an empty string, never null, when there are none).  The Decisions
  rows are the current planner decision of every item-site that has
  one — the latest ``planner_decisions`` row per item-site by
  ``decided_at``, ``id`` breaking ties, the same row
  ``GET /api/drift/decisions`` reports as current — one row per
  item-site, with ``status`` ``applied`` for an accepted decision
  whose item-site's current ``item_sites.reorder_point`` is not null
  and within 1 of ``recommended_reorder_point_units``,
  ``outstanding`` for every other accepted decision and the decision
  itself otherwise, ``reorder_point_at_decision`` the stored
  ``current_reorder_point``, ``erp_reorder_point`` the item-site's
  current ``item_sites.reorder_point`` (null when the item-site row
  is missing) and no ``decided_by``, read with a fixed number of
  queries, the buffer-managed pairs (``app.ddmrp.zone_rows.
  buffer_managed_pairs()`` — the designated item-sites whose zone
  row has the status "ok") being read once per request: the status
  of an accepted decision on such an item-site is ``buffered``.
  The ExcessDecisions rows are the current excess decision
  of every item-site that has one — the latest ``excess_decisions``
  row per item-site by ``decided_at``, ``id`` breaking ties, the same
  row ``GET /api/excess/decisions`` reports as current — one row per
  item-site, with ``status`` ``applied`` for an accepted decision
  whose item-site is no longer in the current dead-and-excess rows
  (``excess_ranked()``) or which ``stopped_in_erp`` names — an
  accepted ``stop_replenishing`` whose ERP levels are 0 or not set
  and with nothing on order — ``outstanding`` for every other
  accepted decision and the decision itself otherwise,
  ``excess_units_at_decision`` the stored ``excess_units``,
  ``excess_units_now`` the item-site's current ``excess_units`` (null
  when it is no longer listed), ``money_tied_up`` the stored value
  and no ``decided_by``, the dead-and-excess ranked rows being
  computed once per request.  The StockoutDecisions rows are the
  current stockout decision of every item-site that has one — the
  latest ``stockout_decisions`` row per item-site by ``decided_at``,
  ``id`` breaking ties, the same row
  ``GET /api/stockout/decisions`` reports as current — one row per
  item-site, with ``status`` ``applied`` for an accepted decision
  whose item-site is no longer in the current stockout rows
  (``stockout_ranked()``), ``outstanding`` for every other accepted
  decision and the decision itself otherwise,
  ``p_stockout_at_decision`` the stored ``p_stockout``,
  ``p_stockout_now`` the item-site's current ``p_stockout`` (null
  when it is no longer listed), ``money_at_risk`` the stored value
  and no ``decided_by``, the stockout ranked rows being computed
  once per request.  The Forecast rows are one row per item-site per
  forecast bucket, from ``app.forecast.listing.forecast_rows``
  (computed once per request): the item-site's ``as_of``,
  ``demand_class`` and the winning ``method``, the bucket's 1-based
  ``period`` (1 to 12), ``bucket_start`` and ``bucket_end``, the
  statistical ``quantity`` — never changed by an override [rule:
  OVR-4] — beside ``effective_quantity`` and ``override_days``, and
  ``backtest_mae`` the winning method's backtest MAE (null when no
  backtest ran), ordered by item code, site code and period.  A
  ``$filter``
  is one of ``<P> gt <L>``,
  ``<P> ge <L>``, ``<P> eq <L>`` or ``<P> gt <L> or <P> eq <L>`` with
  the same property both times, where ``<P>`` is a property the set's
  EntityType declares as ``Edm.Date`` or ``Edm.DateTimeOffset`` and
  ``<L>`` an ISO date (``YYYY-MM-DD``) or timestamp (``YYYY-
  MM-DDTHH:MM:SS`` with an optional fractional part and an optional
  ``Z`` or ``±HH:MM``); for an ``Edm.Date`` property the comparison
  uses the literal's date part, and rows whose property is null never
  match.  ``$format=json`` is accepted and ignored; any other option,
  and any ``$filter`` outside those shapes (notably ``$select`` and
  ``$expand``), answers 400, and an out-of-bounds ``$top``/``$skip``
  value answers 400 in the OData v4 error format.  A ``ValueError``
  from a ranked function answers 400 — in the OData v4 error format
  for the Changes set, as the ``{"detail": ...}`` body for the other
  sets.

Unlike the user-facing ``/api`` routers, this feed authenticates with
an HTTP Basic machine credential taken from the environment
(``AIERP_ODATA_USER`` / ``AIERP_ODATA_PASSWORD``), read at call time
and compared in constant time.  The feed fails closed: while either
variable is unset or empty every route answers 503, and the
credential is never logged.  The OpenAPI schema advertises the feed
under the ``basicAuth`` security scheme (``http``/``basic``) beside
``bearerAuth``: every ``/odata`` operation declares
``security: [{"basicAuth": []}]``.  That scheme documents the machine
credential only — the dependency behind it never raises and performs
no check of its own.
"""

# parity: backend-only the OData feed for BI tools and other machine consumers

import base64
import binascii
import collections.abc
import hmac
import logging
import os
import xml.etree.ElementTree as ElementTree
from typing import Any

from fastapi import (
    APIRouter,
    Depends,
    Header,
    HTTPException,
    Query,
    Request,
    Response,
    Security,
)
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute
from fastapi.security import HTTPBasic
from pydantic import BaseModel

from app.api.drift import DriftRow
from app.api.excess import ExcessRow
from app.api.stockout import StockoutRow
from app.ddmrp.zone_rows import buffer_managed_pairs
from app.forecast.listing import forecast_rows
from app.odata.query import KEY_PROPERTIES as _KEY_PROPERTIES
from app.odata.query import SUPPORTED_OPTIONS as _SUPPORTED_OPTIONS
from app.odata.query import apply_filter as _apply_filter
from app.odata.query import edm_type_of as _edm_type
from app.odata.query import filterable_properties as _filterable_properties
from app.odata.query import next_link as _next_link
from app.odata.query import odata_error as _odata_error
from app.odata.query import ordered_rows as _ordered_rows
from app.odata.query import origin as _origin
from app.odata.query import parse_filter as _parse_filter
from app.odata.query import parse_orderby as _parse_orderby
from app.odata.query import parse_page_value as _parse_page_value
from app.odata.rows import (
    ChangesRow,
    DecisionRow,
    ExcessDecisionRow,
    ForecastRow,
    StockoutDecisionRow,
)
from app.odata.rows import flatten_changes_row as _flatten_changes_row
from app.odata.rows import flatten_decision_row as _flatten_decision_row
from app.odata.rows import flatten_excess_decision_row as _flatten_excess_decision_row
from app.odata.rows import (
    flatten_stockout_decision_row as _flatten_stockout_decision_row,
)
from app.recommend.changes import recommendation_changes
from app.recommend.drift import drift_ranked
from app.recommend.excess import excess_ranked, stopped_in_erp
from app.recommend.stockout import stockout_ranked
from app.repositories.excess_decisions_postgres_repository import (
    ExcessDecisionPostgresRepository,
)
from app.repositories.planner_decisions_postgres_repository import (
    PlannerDecisionPostgresRepository,
)
from app.repositories.stockout_decisions_postgres_repository import (
    StockoutDecisionPostgresRepository,
)

logger = logging.getLogger(__name__)

_ODATA_USER_ENV = "AIERP_ODATA_USER"
_ODATA_PASSWORD_ENV = "AIERP_ODATA_PASSWORD"
_ODATA_REALM = 'Basic realm="AIERP OData"'
_NOT_CONFIGURED = "OData feed not configured"
_EDM_NAMESPACE = "http://docs.oasis-open.org/odata/ns/edm"
_EDMX_NAMESPACE = "http://docs.oasis-open.org/odata/ns/edmx"
_CSDL_NAMESPACE = "AIERP"
_CONTAINER_NAME = "AIERPService"


# One entry per ranked set, in the order the service document lists
# them.  The row model is the documented field shape of the matching
# ranked row (app.recommend.drift.drift_ranked,
# app.recommend.excess.excess_ranked,
# app.recommend.stockout.stockout_ranked, the flattened
# recommendation_changes row for Changes, and the flattened current
# planner decision row for Decisions, and the flattened current
# excess decision row for ExcessDecisions, and the flattened current
# stockout decision row for StockoutDecisions, and the flattened
# forecast bucket row for Forecast).
_SETS: list[tuple[str, type[BaseModel]]] = [
    ("Drift", DriftRow),
    ("Excess", ExcessRow),
    ("Stockout", StockoutRow),
    ("Changes", ChangesRow),
    ("Decisions", DecisionRow),
    ("ExcessDecisions", ExcessDecisionRow),
    ("StockoutDecisions", StockoutDecisionRow),
    ("Forecast", ForecastRow),
]


def _set_key_properties(set_name: str) -> tuple[str, ...]:
    """The key properties of one entity set, in document order.

    Every set is keyed by ``item_code`` and ``site_code``; the
    Forecast set — one row per item-site per forecast bucket — is
    keyed by those plus ``period``.
    """
    if set_name == "Forecast":
        return (*_KEY_PROPERTIES, "period")
    return _KEY_PROPERTIES


def _unauthorized() -> HTTPException:
    """The 401 for missing or wrong Basic credentials, with the realm."""
    return HTTPException(
        status_code=401,
        detail="Invalid OData machine credential.",
        headers={"WWW-Authenticate": _ODATA_REALM},
    )


def _not_configured() -> HTTPException:
    """The 503 served while the feed is not configured."""
    return HTTPException(status_code=503, detail=_NOT_CONFIGURED)


def _configured_credential() -> tuple[str, str] | None:
    """The machine credential from the environment, read at call time.

    Returns ``(user, password)`` or ``None`` while either variable is
    unset or empty (fail closed).
    """
    user = os.environ.get(_ODATA_USER_ENV)
    password = os.environ.get(_ODATA_PASSWORD_ENV)
    if not user or not password:
        return None
    return user, password


def require_odata_credential(
    authorization: str | None = Header(default=None),
) -> None:
    """HTTP Basic machine-credential gate for every ``/odata`` route.

    The credential is read from the environment at call time and
    compared in constant time.  A missing header, a non-Basic scheme
    (such as a user Bearer token), a malformed Base64 payload, or a
    wrong user or password all answer 401 with
    ``WWW-Authenticate: Basic realm="AIERP OData"``.  While either
    environment variable is unset or empty the gate answers 503
    "OData feed not configured" (fail closed).  The credential is
    never logged.
    """
    credential = _configured_credential()
    if credential is None:
        logger.warning(
            "odata: feed not configured — %s and %s must both be set",
            _ODATA_USER_ENV,
            _ODATA_PASSWORD_ENV,
        )
        raise _not_configured()

    if authorization is None:
        logger.warning("odata: rejected request without an Authorization header")
        raise _unauthorized()

    scheme, _, payload = authorization.partition(" ")
    if scheme.lower() != "basic" or not payload:
        logger.warning("odata: rejected non-Basic Authorization header")
        raise _unauthorized()

    try:
        decoded = base64.b64decode(payload.strip(), validate=True).decode("utf-8")
    except (binascii.Error, UnicodeDecodeError, ValueError):
        logger.warning("odata: rejected malformed Basic credential encoding")
        raise _unauthorized()

    presented_user, _, presented_password = decoded.partition(":")
    expected_user, expected_password = credential
    user_matches = hmac.compare_digest(
        presented_user.encode("utf-8"), expected_user.encode("utf-8")
    )
    password_matches = hmac.compare_digest(
        presented_password.encode("utf-8"), expected_password.encode("utf-8")
    )
    if not (user_matches and password_matches):
        logger.warning("odata: rejected wrong Basic credential")
        raise _unauthorized()


def _metadata_xml() -> str:
    """The CSDL document for the eight entity sets."""
    ElementTree.register_namespace("", _EDM_NAMESPACE)
    ElementTree.register_namespace("edmx", _EDMX_NAMESPACE)
    root = ElementTree.Element(f"{{{_EDMX_NAMESPACE}}}Edmx", {"Version": "4.0"})
    data_services = ElementTree.SubElement(root, f"{{{_EDMX_NAMESPACE}}}DataServices")
    schema = ElementTree.SubElement(
        data_services, f"{{{_EDM_NAMESPACE}}}Schema", {"Namespace": _CSDL_NAMESPACE}
    )
    for set_name, row_model in _SETS:
        key_properties = _set_key_properties(set_name)
        entity = ElementTree.SubElement(
            schema, f"{{{_EDM_NAMESPACE}}}EntityType", {"Name": set_name}
        )
        key = ElementTree.SubElement(entity, f"{{{_EDM_NAMESPACE}}}Key")
        for key_name in key_properties:
            ElementTree.SubElement(
                key, f"{{{_EDM_NAMESPACE}}}PropertyRef", {"Name": key_name}
            )
        field_names = [
            *key_properties,
            *(name for name in row_model.model_fields if name not in key_properties),
        ]
        for field_name in field_names:
            edm_type, nullable = _edm_type(
                row_model.model_fields[field_name].annotation
            )
            attributes = {"Name": field_name, "Type": edm_type}
            if field_name in key_properties:
                attributes["Nullable"] = "false"
            elif nullable:
                attributes["Nullable"] = "true"
            ElementTree.SubElement(entity, f"{{{_EDM_NAMESPACE}}}Property", attributes)
    container = ElementTree.SubElement(
        schema, f"{{{_EDM_NAMESPACE}}}EntityContainer", {"Name": _CONTAINER_NAME}
    )
    for set_name, _ in _SETS:
        ElementTree.SubElement(
            container,
            f"{{{_EDM_NAMESPACE}}}EntitySet",
            {"Name": set_name, "EntityType": f"{_CSDL_NAMESPACE}.{set_name}"},
        )
    ElementTree.indent(root)
    return (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        + ElementTree.tostring(root, encoding="unicode")
        + "\n"
    )


_METADATA_XML = _metadata_xml()


class _ODataRoute(APIRoute):
    """An OData route: every answer carries ``OData-Version: 4.0``.

    Normal answers get the header added to the response; an
    ``HTTPException`` raised by a dependency or the endpoint is
    rendered in the same shape the application handler would render
    it (its status, ``{"detail": ...}`` body and its own headers),
    with the version header added.
    """

    def get_route_handler(
        self,
    ) -> collections.abc.Callable[
        [Request], collections.abc.Coroutine[Any, Any, Response]
    ]:
        handler = super().get_route_handler()

        async def wrapped(request: Request) -> Response:
            try:
                response = await handler(request)
            except HTTPException as exc:
                headers = dict(exc.headers or {})
                headers["OData-Version"] = "4.0"
                if exc.status_code in (204, 304):
                    return Response(status_code=exc.status_code, headers=headers)
                return JSONResponse(
                    {"detail": exc.detail},
                    status_code=exc.status_code,
                    headers=headers,
                )
            response.headers["OData-Version"] = "4.0"
            return response

        return wrapped


router = APIRouter(
    prefix="/odata",
    tags=["odata"],
    route_class=_ODataRoute,
    dependencies=[
        Depends(require_odata_credential),
        # Documentation only: advertises the machine Basic credential
        # to OpenAPI consumers as the ``basicAuth`` scheme.  With
        # auto_error=False it never raises and never changes a
        # response — require_odata_credential is the only gate.
        Security(HTTPBasic(auto_error=False, scheme_name="basicAuth")),
    ],
)


@router.get("/")
def service_document(request: Request) -> dict:
    """The OData service document listing the eight entity sets."""
    return {
        "@odata.context": f"{_origin(request)}/odata/$metadata",
        "value": [
            {"name": set_name, "kind": "EntitySet", "url": set_name}
            for set_name, _ in _SETS
        ],
    }


@router.get("/$metadata")
def metadata() -> Response:
    """The OData v4 CSDL metadata document for the eight entity sets."""
    return Response(content=_METADATA_XML, media_type="application/xml")


# --- The ranked collection endpoints ----------------------------------------

_TOP_MIN = 1
_TOP_MAX = 1000
_TOP_DEFAULT = 1000
_SKIP_MIN = 0
_SKIP_DEFAULT = 0


def _changes_ranked() -> list[dict]:
    """The Changes rows: the raw change rows, flattened and ranked.

    One row per ``item_code``/``site_code`` exactly as
    ``recommendation_changes`` returns them (its pairing is the
    dedup guarantee; the feed applies no dedup step of its own), each
    with its 1-based ``rank`` in that order — money at stake first.
    """
    return [
        _flatten_changes_row(row, rank)
        for rank, row in enumerate(recommendation_changes(), start=1)
    ]


_repo = PlannerDecisionPostgresRepository()


def _decisions_ranked() -> list[dict]:
    """The Decisions rows: the current planner decision per item-site.

    One row per item-site that has a planner decision: the item-site's
    current decision (the latest by decided_at, id breaking ties —
    the same row ``GET /api/drift/decisions`` reports as current),
    flattened by ``_flatten_decision_row``, an accepted decision's
    ``buffered`` flag the presence of its item-site in the
    buffer-managed pairs — read once per request, whatever the
    number of item-sites.  The rows are read with a fixed number of
    queries whatever the number of item-sites.
    """
    managed = buffer_managed_pairs()
    return [
        _flatten_decision_row(
            row, buffered=(row["item_code"], row["site_code"]) in managed
        )
        for row in _repo.current_decisions()
    ]


_excess_repo = ExcessDecisionPostgresRepository()


def _excess_decisions_ranked() -> list[dict]:
    """The ExcessDecisions rows: the current excess decision per item-site.

    One row per item-site that has an excess decision: the item-site's
    current decision (the latest by decided_at, id breaking ties —
    the same row ``GET /api/excess/decisions`` reports as current),
    flattened by ``_flatten_excess_decision_row``.  The dead-and-excess
    ranked rows are computed once per request, whatever the number of
    item-sites, and ``stopped_in_erp`` is called once with the current
    decisions, so an accepted ``stop_replenishing`` the ERP already
    carries out reads ``applied`` even while the row is still listed.
    """
    ranked_by_key = {
        (row["item_code"], row["site_code"]): row for row in excess_ranked()
    }
    current = _excess_repo.current_all()
    try:
        stopped = stopped_in_erp(current)
    except ValueError as exc:
        # A failure of the ERP read, not a ranked-function validation:
        # it must surface as a 500, not the ranked read's 400.
        raise RuntimeError(str(exc)) from exc
    return [
        _flatten_excess_decision_row(
            row,
            ranked_by_key,
            (row["item_code"], row["site_code"]) in stopped,
        )
        for row in current
    ]


_stockout_repo = StockoutDecisionPostgresRepository()


def _stockout_decisions_ranked() -> list[dict]:
    """The StockoutDecisions rows: the current stockout decision per
    item-site.

    One row per item-site that has a stockout decision: the
    item-site's current decision (the latest by decided_at, id
    breaking ties — the same row ``GET /api/stockout/decisions``
    reports as current), flattened by
    ``_flatten_stockout_decision_row``.  The stockout ranked rows are
    computed once per request, whatever the number of item-sites.
    """
    ranked_by_key = {
        (row["item_code"], row["site_code"]): row for row in stockout_ranked()
    }
    return [
        _flatten_stockout_decision_row(row, ranked_by_key)
        for row in _stockout_repo.current_all()
    ]


def _forecast_ranked() -> list[dict]:
    """The Forecast rows: one row per item-site per forecast bucket.

    Every item-site's forecast from ``forecast_rows()`` — computed
    once per request, whatever the number of item-sites — flattened
    onto its 12 horizon buckets: the bucket's 1-based ``period`` (1
    to 12), its ``bucket_start`` / ``bucket_end``, the statistical
    ``quantity`` — never changed by an override [rule: OVR-4] —
    beside the effective forecast's ``effective_quantity`` and
    ``override_days``, the item-site's ``as_of``, ``demand_class``
    and the winning ``method``, and ``backtest_mae`` the winning
    method's backtest MAE (null when no backtest ran).
    """
    rows: list[dict] = []
    for row in forecast_rows():
        backtest = row["backtest"]
        backtest_mae = backtest["mae"] if backtest is not None else None
        for period, bucket in enumerate(row["forecast"], start=1):
            rows.append(
                {
                    "item_code": row["item_code"],
                    "site_code": row["site_code"],
                    "as_of": row["as_of"],
                    "demand_class": row["demand_class"],
                    "method": row["method"],
                    "period": period,
                    "bucket_start": bucket["bucket_start"],
                    "bucket_end": bucket["bucket_end"],
                    "quantity": bucket["quantity"],
                    "effective_quantity": bucket["effective_quantity"],
                    "override_days": bucket["override_days"],
                    "backtest_mae": backtest_mae,
                }
            )
    return rows


_RANKED_FUNCTIONS = {
    "Drift": drift_ranked,
    "Excess": excess_ranked,
    "Stockout": stockout_ranked,
    "Changes": _changes_ranked,
    "Decisions": _decisions_ranked,
    "ExcessDecisions": _excess_decisions_ranked,
    "StockoutDecisions": _stockout_decisions_ranked,
    "Forecast": _forecast_ranked,
}


def _make_collection_endpoint(set_name: str, model: type[BaseModel]):
    """Build the ``GET /odata/<Set>`` endpoint for one ranked set."""
    declared = set(model.model_fields)
    filterable = _filterable_properties(model)
    key_properties = _set_key_properties(set_name)

    def collection(
        request: Request,
        top: str | None = Query(default=None, alias="$top"),
        skip: str | None = Query(default=None, alias="$skip"),
        format_: str | None = Query(default=None, alias="$format"),
        orderby: str | None = Query(default=None, alias="$orderby"),
        filter_: str | None = Query(default=None, alias="$filter"),
    ) -> JSONResponse:
        """The set's ranked rows as an OData v4 collection.

        Every row carries exactly the properties the set's EntityType
        in $metadata declares (list fields joined with ``"; "``),
        including the rows' ``as_of``.  ``$filter`` — one of ``<P> gt
        <L>``, ``<P> ge <L>``, ``<P> eq <L>`` or ``<P> gt <L> or <P>
        eq <L>`` with the same property both times, where ``<P>`` is a
        property the EntityType declares as ``Edm.Date`` or
        ``Edm.DateTimeOffset`` and ``<L>`` an ISO date or timestamp —
        keeps the matching rows before ordering and paging (an
        ``Edm.Date`` comparison uses the literal's date part; rows
        whose property is null never match) and ``@odata.nextLink``
        carries it forward.  ``$top`` (1 to 1000, default 1000) and
        ``$skip`` (0 or more, default 0) page the rows, which are
        ordered by the set's full key tuple (item_code, site_code —
        plus period for the Forecast set) unless ``$orderby`` lists
        declared properties with an optional ``asc``; while a page is
        not the last one the answer adds
        ``@odata.nextLink`` on the same origin.  ``$format=json`` is
        accepted and ignored; any other option, and any ``$filter``
        outside those shapes (notably ``$select`` and ``$expand``),
        answers 400 "unsupported query option", as do out-of-bounds
        ``$top``/``$skip`` values in the OData v4 error format.  The
        endpoint only reads: a ValueError from the ranked function
        answers 400 — in the OData v4 error format for the Changes
        set, as the ``{"detail": ...}`` body for the other sets.
        """
        for name in request.query_params:
            if name not in _SUPPORTED_OPTIONS:
                return _odata_error("unsupported query option")
        if orderby is not None:
            properties = _parse_orderby(orderby, declared)
            if properties is None:
                return _odata_error("unsupported query option")
        else:
            properties = None
        if filter_ is not None:
            clauses = _parse_filter(filter_, filterable)
            if clauses is None:
                return _odata_error("unsupported query option")
        else:
            clauses = None
        if top is not None:
            page_size = _parse_page_value(top, _TOP_MIN, _TOP_MAX)
            if page_size is None:
                return _odata_error(
                    "the $top query option must be an integer "
                    f"between {_TOP_MIN} and {_TOP_MAX}",
                    "$top",
                )
        else:
            page_size = _TOP_DEFAULT
        if skip is not None:
            page_skip = _parse_page_value(skip, _SKIP_MIN, None)
            if page_skip is None:
                return _odata_error(
                    "the $skip query option must be an integer "
                    f"of at least {_SKIP_MIN}",
                    "$skip",
                )
        else:
            page_skip = _SKIP_DEFAULT
        try:
            rows = _RANKED_FUNCTIONS[set_name]()
        except ValueError as exc:
            if set_name == "Changes":
                return _odata_error(str(exc))
            raise HTTPException(status_code=400, detail=str(exc))
        if clauses is not None:
            rows = _apply_filter(rows, clauses)
        ordered = _ordered_rows(rows, model, properties, key_properties)
        page = ordered[page_skip : page_skip + page_size]
        body: dict[str, Any] = {
            "@odata.context": f"{_origin(request)}/odata/$metadata#{set_name}",
            "value": page,
        }
        if page_skip + page_size < len(ordered):
            body["@odata.nextLink"] = _next_link(request, page_skip + page_size)
        return JSONResponse(content=body)

    collection.__name__ = f"odata_{set_name.lower()}_collection"
    return collection


for _set_name, _row_model in _SETS:
    router.add_api_route(
        f"/{_set_name}",
        _make_collection_endpoint(_set_name, _row_model),
        methods=["GET"],
        name=f"odata_{_set_name.lower()}_collection",
    )
