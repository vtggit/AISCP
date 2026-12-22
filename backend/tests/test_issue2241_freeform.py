"""Issue #2241 proof: the OData description and answers in v4 form.

The metadata document is rooted in ``edmx:Edmx`` with a
``DataServices`` child holding the schema, key properties are
non-nullable, contexts and next links use the origin the client
used (honouring ``X-Forwarded-Proto``), every answer carries
``OData-Version: 4.0``, and ``app/nginx.conf`` maps and proxies
``/odata/`` to match.
"""

import base64
import importlib.util
import os
import re
import xml.etree.ElementTree as ElementTree
from datetime import date
from pathlib import Path

from fastapi.testclient import TestClient

import app.api.odata as odata
from app.api.drift import DriftRow
from app.main import app

try:
    from test_issue363_freeform import NGINX_CONF, _location_blocks, _parse_file
except ModuleNotFoundError:  # pragma: no cover - import mode dependent
    _helpers_path = Path(__file__).resolve().parent / "test_issue363_freeform.py"
    _helpers_spec = importlib.util.spec_from_file_location(
        "test_issue363_freeform", _helpers_path
    )
    assert _helpers_spec is not None and _helpers_spec.loader is not None
    _helpers_module = importlib.util.module_from_spec(_helpers_spec)
    _helpers_spec.loader.exec_module(_helpers_module)
    NGINX_CONF = _helpers_module.NGINX_CONF
    _location_blocks = _helpers_module._location_blocks
    _parse_file = _helpers_module._parse_file

EDM = "http://docs.oasis-open.org/odata/ns/edm"
EDMX = "http://docs.oasis-open.org/odata/ns/edmx"
ODATA_USER = "odata-machine-2241"
ODATA_PASSWORD = "feed-secret-2241"
REALM = 'Basic realm="AIERP OData"'
AS_OF = date(2026, 3, 31)


def _basic(user: str, password: str) -> str:
    """An HTTP Basic Authorization header value for user/password."""
    token = base64.b64encode(f"{user}:{password}".encode()).decode("ascii")
    return f"Basic {token}"


def _drift_rows() -> list[dict]:
    """Three made-up Drift rows, in key-tuple order."""
    rows = []
    for index, item_code in enumerate(("ITEM-A", "ITEM-B", "ITEM-C"), start=1):
        row: dict = {name: None for name in DriftRow.model_fields}
        row.update(
            item_code=item_code,
            site_code="SITE-1",
            as_of=AS_OF,
            category="seeded",
            rank=index,
            direction="up",
            units_gap=1.0,
            notes=["seeded note"],
            money_basis="seeded",
            reorder_point=10.0,
            reorder_point_units=10,
            safety_stock=5.0,
            arithmetic="seeded",
        )
        rows.append(row)
    return rows


def _map_value(map_directives, header_value: str | None) -> str:
    """The value an nginx ``map`` block gives for one header value.

    A ``~*`` pattern directive matches case-insensitively; the
    ``default`` directive is the fallback when no pattern matches.
    """
    default = None
    for directive in map_directives:
        parts = directive.rstrip(";").split()
        if parts[0] == "default":
            default = parts[1]
            continue
        pattern = parts[0].strip('"')
        assert pattern.startswith("~*"), directive
        if re.match(pattern[2:], header_value or "", re.IGNORECASE):
            return parts[1]
    return default


def test_issue2241_freeform(client, monkeypatch):
    monkeypatch.setenv("AIERP_ODATA_USER", ODATA_USER)
    monkeypatch.setenv("AIERP_ODATA_PASSWORD", ODATA_PASSWORD)
    monkeypatch.setitem(odata._RANKED_FUNCTIONS, "Drift", _drift_rows)
    good = {"Authorization": _basic(ODATA_USER, ODATA_PASSWORD)}

    # The service document, on the default origin.
    service = client.get("/odata/", headers=good)
    assert service.status_code == 200, service.text
    assert service.headers["OData-Version"] == "4.0"
    document = service.json()
    assert document["@odata.context"] == "http://testserver/odata/$metadata"
    service_names = [entry["name"] for entry in document["value"]]
    assert len(service_names) == 8

    # The description, read strictly: exactly the root, the element
    # in it and the schema — no descendant search, so an Edm-rooted
    # document or a schema found only deeper down would fail here.
    metadata = client.get("/odata/$metadata", headers=good)
    assert metadata.status_code == 200, metadata.text
    assert metadata.headers["OData-Version"] == "4.0"
    assert metadata.headers["content-type"].startswith("application/xml")
    root = ElementTree.fromstring(metadata.text)
    assert root.tag == f"{{{EDMX}}}Edmx"
    assert root.get("Version") == "4.0"
    assert root.find(f"{{{EDM}}}Schema") is None
    root_children = list(root)
    assert len(root_children) == 1
    data_services = root_children[0]
    assert data_services.tag == f"{{{EDMX}}}DataServices"
    data_services_children = list(data_services)
    assert len(data_services_children) == 1
    schema = data_services_children[0]
    assert schema.tag == f"{{{EDM}}}Schema"
    assert schema.get("Namespace") == "AIERP"

    entity_types = schema.findall(f"{{{EDM}}}EntityType")
    assert [element.get("Name") for element in entity_types] == service_names
    container = schema.find(f"{{{EDM}}}EntityContainer")
    assert container is not None
    entity_sets = container.findall(f"{{{EDM}}}EntitySet")
    assert [element.get("Name") for element in entity_sets] == service_names

    declared: dict[str, list[str]] = {}
    for element in entity_types:
        set_name = element.get("Name")
        key_refs = [
            ref.get("Name")
            for ref in element.findall(f"{{{EDM}}}Key/{{{EDM}}}PropertyRef")
        ]
        expected_keys = (
            ["item_code", "site_code", "period"]
            if set_name == "Forecast"
            else ["item_code", "site_code"]
        )
        assert key_refs == expected_keys
        properties = {
            prop.get("Name"): prop for prop in element.findall(f"{{{EDM}}}Property")
        }
        declared[set_name] = list(properties)
        for key_name in key_refs:
            assert properties[key_name].get("Nullable") == "false"

    # Each row a set answers carries exactly the declared fields.
    for set_name in service_names:
        response = client.get(f"/odata/{set_name}", headers=good)
        assert response.status_code == 200, response.text
        assert response.headers["OData-Version"] == "4.0"
        body = response.json()
        assert body["@odata.context"] == f"http://testserver/odata/$metadata#{set_name}"
        if set_name == "Drift":
            assert len(body["value"]) == 3
        for row in body["value"]:
            assert set(row) == set(declared[set_name])

    # Addresses, for a host with a port and one without, and for
    # each forwarded-proto spelling.
    forwarded_cases = [
        (None, "http"),
        ("https", "https"),
        ("HTTPS, http", "https"),
        ("http", "http"),
        ("http, https", "http"),
        ("ftp", "http"),
        ("httpsx", "http"),
    ]
    for host in ("example.org", "example.org:8443"):
        for forwarded, expected_scheme in forwarded_cases:
            origin = f"{expected_scheme}://{host}"
            request_headers = dict(good)
            if forwarded is not None:
                request_headers["X-Forwarded-Proto"] = forwarded
            service_response = client.get(
                f"http://{host}/odata/", headers=request_headers
            )
            assert service_response.status_code == 200, service_response.text
            assert service_response.headers["OData-Version"] == "4.0"
            assert (
                service_response.json()["@odata.context"] == f"{origin}/odata/$metadata"
            )
            set_response = client.get(
                f"http://{host}/odata/Drift",
                params={"$top": "2"},
                headers=request_headers,
            )
            assert set_response.status_code == 200, set_response.text
            assert set_response.headers["OData-Version"] == "4.0"
            set_body = set_response.json()
            assert set_body["@odata.context"] == f"{origin}/odata/$metadata#Drift"
            assert [row["item_code"] for row in set_body["value"]] == [
                "ITEM-A",
                "ITEM-B",
            ]
            next_link = set_body["@odata.nextLink"]
            assert next_link == f"{origin}/odata/Drift?$top=2&$skip=2"
            next_response = client.get(next_link, headers=request_headers)
            assert next_response.status_code == 200, next_response.text
            assert next_response.headers["OData-Version"] == "4.0"
            next_body = next_response.json()
            assert next_body["@odata.context"] == f"{origin}/odata/$metadata#Drift"
            assert [row["item_code"] for row in next_body["value"]] == ["ITEM-C"]
            assert set(next_body["value"][0]) == set(declared["Drift"])

    # A refused option answers 400 in the OData error format, with
    # the version header.
    refused = client.get("/odata/Drift", params={"$select": "item_code"}, headers=good)
    assert refused.status_code == 400
    assert refused.headers["OData-Version"] == "4.0"
    assert refused.json() == {
        "error": {"code": "BadRequest", "message": "unsupported query option"}
    }

    # A signed-in non-admin user token is not a machine credential,
    # and neither is no credential: both answer 401 with the realm.
    dev_token = os.environ.get("AUTH_DEV_TOKEN", "dev-secret-token")
    user_response = client.get(
        "/odata/",
        headers={"Authorization": f"Bearer {dev_token}:user"},
    )
    assert user_response.status_code == 401
    assert user_response.headers["OData-Version"] == "4.0"
    assert user_response.headers["WWW-Authenticate"] == REALM
    assert user_response.json() == {"detail": "Invalid OData machine credential."}
    with TestClient(app) as anonymous:
        anonymous_response = anonymous.get("/odata/")
        assert anonymous_response.status_code == 401
        assert anonymous_response.headers["OData-Version"] == "4.0"
        assert anonymous_response.headers["WWW-Authenticate"] == REALM
        assert anonymous_response.json() == {
            "detail": "Invalid OData machine credential."
        }

    # A feed that is not set up answers 503, keeping its body.
    monkeypatch.delenv("AIERP_ODATA_USER", raising=False)
    monkeypatch.delenv("AIERP_ODATA_PASSWORD", raising=False)
    not_configured = client.get("/odata/", headers=good)
    assert not_configured.status_code == 503
    assert not_configured.headers["OData-Version"] == "4.0"
    assert not_configured.json() == {"detail": "OData feed not configured"}
    metadata_unconfigured = client.get("/odata/$metadata", headers=good)
    assert metadata_unconfigured.status_code == 503
    assert metadata_unconfigured.headers["OData-Version"] == "4.0"
    assert metadata_unconfigured.json() == {"detail": "OData feed not configured"}

    # The page server: the new location, exactly, and the map above
    # the server block giving https for the same headers as above.
    text = NGINX_CONF.read_text(encoding="utf-8")
    locations = _location_blocks(text)
    assert locations["/odata/"] == [
        "proxy_pass http://backend:9000;",
        "proxy_set_header Host $http_host;",
        "proxy_set_header X-Real-IP $remote_addr;",
        "proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;",
        "proxy_set_header X-Forwarded-Proto $client_scheme;",
        "absolute_redirect off;",
    ]
    _, top_blocks = _parse_file(text)
    map_positions = [
        position
        for position, (header, _) in enumerate(top_blocks)
        if header == "map $http_x_forwarded_proto $client_scheme"
    ]
    server_positions = [
        position
        for position, (header, _) in enumerate(top_blocks)
        if header == "server"
    ]
    assert len(map_positions) == 1
    assert map_positions[0] < server_positions[0]
    map_directives = top_blocks[map_positions[0]][1][0]
    assert '"~*^https(\\s*,|$)" https;' in map_directives
    assert "default $scheme;" in map_directives
    for forwarded, expected_scheme in forwarded_cases:
        assert _map_value(map_directives, forwarded) == (
            "https" if expected_scheme == "https" else "$scheme"
        )
