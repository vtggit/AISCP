"""Issue #1802 proof: the OData query layer lives in app.odata.query.

The option parsers and row shaping the /odata collection endpoints
share moved out of ``backend/app/api/odata.py`` into
``app.odata.query``: the eleven names the router serves with are
public there (``KEY_PROPERTIES``, ``SUPPORTED_OPTIONS``,
``edm_type_of``, ``odata_error``, ``parse_page_value``,
``parse_orderby``, ``ordered_rows``, ``parse_filter``,
``apply_filter``, ``filterable_properties`` and ``next_link``), and
the helpers only they use keep their private names.  The proof shows
the moved code lives in the new module, behaves as before, and that
the router serves through it — the feed's credential set and the
Drift set's ranked function stubbed, no database.
"""

import base64
import json
from datetime import date

from fastapi import Request
from fastapi.testclient import TestClient
from pydantic import BaseModel

import app.api.odata as odata_api
from app.main import app
from app.odata.query import (
    KEY_PROPERTIES,
    SUPPORTED_OPTIONS,
    _as_utc,
    _clause_matches,
    _parse_literal,
    _project_row,
    apply_filter,
    edm_type_of,
    filterable_properties,
    next_link,
    odata_error,
    ordered_rows,
    parse_filter,
    parse_orderby,
    parse_page_value,
)

ODATA_USER = "odata-machine-1802"
ODATA_PASSWORD = "feed-secret-1802"


def _basic(user: str, password: str) -> str:
    """An HTTP Basic Authorization header value for user/password."""
    token = base64.b64encode(f"{user}:{password}".encode()).decode("ascii")
    return f"Basic {token}"


class _DateOnly(BaseModel):
    """A row model whose only date field is a nullable ``as_of``."""

    as_of: date | None


class _SmallRow(BaseModel):
    """A small row model: a key, a nullable date and a list field."""

    item_code: str
    site_code: str
    as_of: date | None
    notes: list[str]


def test_issue1802_freeform(monkeypatch):
    # The moved code lives in app.odata.query: the nine public
    # functions and the helpers only they use.
    for moved in (
        edm_type_of,
        odata_error,
        parse_page_value,
        parse_orderby,
        ordered_rows,
        parse_filter,
        apply_filter,
        filterable_properties,
        next_link,
        _project_row,
        _parse_literal,
        _as_utc,
        _clause_matches,
    ):
        assert moved.__module__ == "app.odata.query"

    assert KEY_PROPERTIES == ("item_code", "site_code")
    assert {"$top", "$skip", "$format", "$orderby", "$filter"} <= SUPPORTED_OPTIONS
    from app.api.odata import _ordered_rows

    assert _ordered_rows is ordered_rows

    # parse_page_value: leading zeros carry no weight, hostile
    # spellings and out-of-bounds values are None, and without a
    # maximum a 31-digit value skips past every row at 10**9.
    assert parse_page_value("007", 1, 1000) == 7
    for bad in ("0", "1001", "-1", "1.5", "", " 5", "\u0667"):
        assert parse_page_value(bad, 1, 1000) is None
    assert parse_page_value("9" * 31, 0, None) == 10**9

    # parse_orderby: declared names with an optional asc, nothing else.
    assert parse_orderby("as_of asc, item_code", {"as_of", "item_code"}) == [
        "as_of",
        "item_code",
    ]
    assert parse_orderby("as_of desc", {"as_of"}) is None
    assert parse_orderby("not_declared", {"as_of"}) is None
    assert parse_orderby("", {"as_of"}) is None
    assert parse_orderby("as_of,", {"as_of"}) is None

    # edm_type_of: scalar, nullable and list annotations.
    assert edm_type_of(int) == ("Edm.Int32", False)
    assert edm_type_of(date | None) == ("Edm.Date", True)
    assert edm_type_of(list[str]) == ("Edm.String", False)

    # filterable_properties: the date-typed fields, by EDM type.
    assert filterable_properties(_DateOnly) == {"as_of": "Edm.Date"}

    # parse_filter: the gt-or-eq shape as two clauses; lt is refused.
    clauses = parse_filter(
        "as_of gt 2026-01-01 or as_of eq 2026-01-02", {"as_of": "Edm.Date"}
    )
    assert clauses == (
        ("as_of", "gt", (date(2026, 1, 1), None), "Edm.Date"),
        ("as_of", "eq", (date(2026, 1, 2), None), "Edm.Date"),
    )
    assert parse_filter("as_of lt 2026-01-01", {"as_of": "Edm.Date"}) is None

    # apply_filter: on or after the date, never a row whose date is null.
    ge_clauses = parse_filter("as_of ge 2026-01-02", {"as_of": "Edm.Date"})
    kept = apply_filter(
        [
            {"as_of": date(2026, 1, 1)},
            {"as_of": date(2026, 1, 2)},
            {"as_of": date(2026, 1, 3)},
            {"as_of": None},
        ],
        ge_clauses,
    )
    assert [row["as_of"] for row in kept] == [date(2026, 1, 2), date(2026, 1, 3)]

    # ordered_rows: projects (a list joined with "; ", a date in ISO
    # form) and orders by the key, or by a named property with nulls
    # first.
    raw_rows = [
        {
            "item_code": "A",
            "site_code": "SITE-1",
            "as_of": date(2026, 1, 2),
            "notes": ["first", "second"],
            "extra": "dropped",
        },
        {
            "item_code": "B",
            "site_code": "SITE-1",
            "as_of": None,
            "notes": [],
        },
    ]
    by_key = ordered_rows(raw_rows, _SmallRow, None)
    assert [row["item_code"] for row in by_key] == ["A", "B"]
    assert set(by_key[0]) == {"item_code", "site_code", "as_of", "notes"}
    assert by_key[0]["notes"] == "first; second"
    assert by_key[0]["as_of"] == "2026-01-02"
    by_as_of = ordered_rows(raw_rows, _SmallRow, ["as_of"])
    assert [row["item_code"] for row in by_as_of] == ["B", "A"]

    # odata_error: a 400 with the OData v4 error body and its target.
    response = odata_error("bad value", "$top")
    assert response.status_code == 400
    assert json.loads(response.body) == {
        "error": {"code": "BadRequest", "message": "bad value", "target": "$top"}
    }

    # next_link: the request's $top and $filter carried forward
    # percent-encoded, $format dropped, $skip added.
    request = Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/odata/Drift",
            "root_path": "",
            "scheme": "http",
            "server": ("testserver", 80),
            "headers": [],
            "query_string": b"$top=10&$filter=as_of%20ge%202026-01-01&$format=json",
        }
    )
    assert next_link(request, 10) == (
        "http://testserver/odata/Drift"
        "?$top=10&$filter=as_of%20ge%202026-01-01&$skip=10"
    )

    # The router serves through the moved code: the feed's credential
    # set and the Drift set's ranked function replaced by a stub.
    monkeypatch.setenv("AIERP_ODATA_USER", ODATA_USER)
    monkeypatch.setenv("AIERP_ODATA_PASSWORD", ODATA_PASSWORD)
    monkeypatch.setitem(
        odata_api._RANKED_FUNCTIONS,
        "Drift",
        lambda: [
            {
                "item_code": "ITEM-C",
                "site_code": "SITE-1",
                "as_of": date(2026, 3, 1),
            },
            {
                "item_code": "ITEM-A",
                "site_code": "SITE-1",
                "as_of": date(2026, 1, 1),
            },
            {
                "item_code": "ITEM-B",
                "site_code": "SITE-1",
                "as_of": date(2026, 2, 1),
            },
        ],
    )
    headers = {"Authorization": _basic(ODATA_USER, ODATA_PASSWORD)}
    with TestClient(app) as client:
        response = client.get(
            "/odata/Drift",
            params={"$top": "1", "$orderby": "item_code"},
            headers=headers,
        )
        assert response.status_code == 200
        body = response.json()
        assert body["@odata.context"] == "http://testserver/odata/$metadata#Drift"
        assert [row["item_code"] for row in body["value"]] == ["ITEM-A"]
        assert "$top=1" in body["@odata.nextLink"]
        assert "$orderby=item_code" in body["@odata.nextLink"]
        assert "$skip=1" in body["@odata.nextLink"]

        response = client.get(
            "/odata/Drift", params={"$select": "item_code"}, headers=headers
        )
        assert response.status_code == 400
        assert response.json() == {
            "error": {"code": "BadRequest", "message": "unsupported query option"}
        }
