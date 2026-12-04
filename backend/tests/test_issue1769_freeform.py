"""Issue #1769 proof: a lone surrogate in a free-form body answers 422.

Signed in as the admin (the ``admin_headers`` fixture), a lone
surrogate — a code point U+D800 through U+DFFF, one
``str.encode("utf-8")`` refuses — in a dict key or string value at
any depth of a JSON body answers 422 with the single
``string_unicode`` error naming the value's loc, before anything is
stored:

* on ``POST /api/inventory-items``, in each of the four text fields,
  as the JSON escape (the six characters backslash-u-d-8-0-0 in the
  body), as the raw bytes ED A0 80 inside ``description``'s string
  (the same answer), as the escape in a key (the loc holds the
  escape as text) and as the escape nested in a field the model
  ignores;
* a NUL byte in each of the same fields answers 422 with an error
  whose msg holds "must not contain NUL bytes"; after all of these
  the inventory-item list is unchanged;
* a surrogate pair ("😀") in ``description`` answers 201 and comes
  back as U+1F600;
* on the stored item's ``PUT``, the escape and a NUL byte in each
  field answer the same refusals and the stored item is unchanged;
* ``POST /api/ddmrp/adjustments`` with the escape in ``note`` — an
  all-buffer window from 2031-01-01 to 2031-01-02, factor 1.5 —
  answers the same 422 with loc ``["body", "note"]`` and the
  adjustment list is unchanged;
* ``POST /api/forecast/overrides/withdrawals`` with the escape in
  ``item_code``, then in ``site_code``, answers it with that field's
  loc.

What stays: with no token, the escape body to
``POST /api/inventory-items`` answers 401 first; a body that is not
valid JSON still answers FastAPI's own 422 of type ``json_invalid``;
and no probe — escape or raw surrogate bytes — ever answers a 500.

Signed in as the non-admin (role "user"): each of those admin-only
routes refuses the request, the reads the user may make still
answer, and a request with no token is refused as unauthenticated.
"""

from fastapi.testclient import TestClient

from app.main import app

# The JSON \u escape of U+D800, as the six characters of body text it
# is: backslash, u, d, 8, 0, 0.
ESCAPE = "\\ud800"

TEXT_FIELDS = ("item_code", "description", "uom", "source_system")

CLEAN_ITEM = {
    "item_code": "I-1769",
    "description": "widget",
    "uom": "EA",
    "source_system": "acme",
}


def _surrogate_answer(loc):
    """The exact 422 body for a lone surrogate at ``loc``."""
    return {
        "detail": [
            {
                "type": "string_unicode",
                "loc": loc,
                "msg": "must not contain a lone surrogate",
            }
        ]
    }


def _json_request(client, method, path, body: bytes, headers):
    """One request carrying ``body`` verbatim as an application/json
    body: the probes control the wire bytes themselves, because a
    lone surrogate cannot ride a json= dict through a UTF-8
    encoder."""
    return client.request(
        method,
        path,
        content=body,
        headers={**headers, "Content-Type": "application/json"},
    )


def _body_with_escape(fields, target):
    """The body text of ``fields`` with the escape in place of
    ``target``'s value."""
    parts = [
        f'"{key}": "{ESCAPE if key == target else value}"'
        for key, value in fields.items()
    ]
    return "{" + ", ".join(parts) + "}"


def _assert_nul_422(response, where) -> None:
    """The 422 whose single error's msg holds the NUL message."""
    assert response.status_code == 422, (where, response.text)
    detail = response.json()["detail"]
    assert isinstance(detail, list) and detail, response.text
    assert any("must not contain NUL bytes" in error["msg"] for error in detail), (
        where,
        detail,
    )


def test_issue1769_freeform(client, admin_headers, user_headers) -> None:
    # --- Creates: the escape in each text field answers 422 --------
    items_before = client.get("/api/inventory-items", headers=admin_headers).json()

    for field in TEXT_FIELDS:
        fields = {}
        if field != "item_code":
            fields["item_code"] = "I-1769"
        fields[field] = "value"
        body = _body_with_escape(fields, field).encode("utf-8")
        response = _json_request(
            client, "POST", "/api/inventory-items", body, admin_headers
        )
        assert response.status_code == 422, (field, response.text)
        assert response.json() == _surrogate_answer(["body", field]), (
            field,
            response.text,
        )

    # The same answer for the raw bytes ED A0 80 inside
    # description's string: unpaired surrogate bytes straight in the
    # body, not a \u escape.
    raw_body = b'{"item_code": "I-1769", "description": "\xed\xa0\x80"}'
    response = _json_request(
        client, "POST", "/api/inventory-items", raw_body, admin_headers
    )
    assert response.status_code == 422, response.text
    assert response.json() == _surrogate_answer(["body", "description"]), response.text

    # The same answer for the escape in a key: the loc holds the
    # escape as text.
    key_body = ('{"' + ESCAPE + '": {"item_code": "I-1769"}}').encode("utf-8")
    response = _json_request(
        client, "POST", "/api/inventory-items", key_body, admin_headers
    )
    assert response.status_code == 422, response.text
    assert response.json() == _surrogate_answer(["body", ESCAPE]), response.text

    # And for the escape nested in a field the model ignores.
    nested_body = (
        '{"item_code": "I-1769", "extra": [{"x": "' + ESCAPE + '"}]}'
    ).encode("utf-8")
    response = _json_request(
        client, "POST", "/api/inventory-items", nested_body, admin_headers
    )
    assert response.status_code == 422, response.text
    assert response.json() == _surrogate_answer(
        ["body", "extra", 0, "x"]
    ), response.text

    # --- NUL bytes: each field refuses with the NUL message --------
    for field in TEXT_FIELDS:
        body = dict(CLEAN_ITEM)
        body[field] = "a\x00b"
        response = client.post("/api/inventory-items", json=body, headers=admin_headers)
        _assert_nul_422(response, field)

    # After all of these, the inventory-item list is unchanged.
    items_after = client.get("/api/inventory-items", headers=admin_headers).json()
    assert items_after == items_before, (items_before, items_after)

    # --- A surrogate pair is stored --------------------------------
    pair = client.post(
        "/api/inventory-items",
        json={"item_code": "I-1769", "description": "\U0001f600"},
        headers=admin_headers,
    )
    assert pair.status_code == 201, pair.text
    assert pair.json()["description"] == "\U0001f600", pair.text
    item_id = pair.json()["id"]
    fetched = client.get(f"/api/inventory-items/{item_id}", headers=admin_headers)
    assert fetched.status_code == 200, fetched.text
    assert fetched.json()["description"] == "\U0001f600", fetched.text

    # --- Updates: the same refusals on the stored item -------------
    stored_before = fetched.json()
    for field in TEXT_FIELDS:
        body = _body_with_escape({field: "value"}, field).encode("utf-8")
        response = _json_request(
            client, "PUT", f"/api/inventory-items/{item_id}", body, admin_headers
        )
        assert response.status_code == 422, (field, response.text)
        assert response.json() == _surrogate_answer(["body", field]), (
            field,
            response.text,
        )

        response = client.put(
            f"/api/inventory-items/{item_id}",
            json={field: "a\x00b"},
            headers=admin_headers,
        )
        _assert_nul_422(response, field)

    stored_after = client.get(
        f"/api/inventory-items/{item_id}", headers=admin_headers
    ).json()
    assert stored_after == stored_before, (stored_before, stored_after)

    # --- The DDMRP adjustment: the escape in note --------------------
    adjustments_before = client.get(
        "/api/ddmrp/adjustments", headers=admin_headers
    ).json()
    adjustment_body = (
        '{"start_on": "2031-01-01", "end_on": "2031-01-02", '
        '"factor": 1.5, "note": "' + ESCAPE + '"}'
    ).encode("utf-8")
    response = _json_request(
        client, "POST", "/api/ddmrp/adjustments", adjustment_body, admin_headers
    )
    assert response.status_code == 422, response.text
    assert response.json() == _surrogate_answer(["body", "note"]), response.text
    adjustments_after = client.get(
        "/api/ddmrp/adjustments", headers=admin_headers
    ).json()
    assert adjustments_after == adjustments_before, (
        adjustments_before,
        adjustments_after,
    )

    # --- The forecast withdrawal: the escape in each code ------------
    withdrawal_fields = {
        "item_code": "I-1769",
        "site_code": "S-1",
        "period_start": "2031-01-01",
        "reason": "r",
    }
    for field in ("item_code", "site_code"):
        body = _body_with_escape(withdrawal_fields, field).encode("utf-8")
        response = _json_request(
            client,
            "POST",
            "/api/forecast/overrides/withdrawals",
            body,
            admin_headers,
        )
        assert response.status_code == 422, (field, response.text)
        assert response.json() == _surrogate_answer(["body", field]), (
            field,
            response.text,
        )

    # --- What stays ----------------------------------------------------
    # With no token, the escape body answers 401 first.
    with TestClient(app) as unauth:
        response = _json_request(
            unauth,
            "POST",
            "/api/inventory-items",
            ('{"item_code": "' + ESCAPE + '"}').encode("utf-8"),
            {},
        )
        assert response.status_code == 401, response.text

    # A body that is not valid JSON still answers FastAPI's own 422.
    response = _json_request(
        client, "POST", "/api/inventory-items", b'{"item_code": 1', admin_headers
    )
    assert response.status_code == 422, response.text
    detail = response.json()["detail"]
    assert isinstance(detail, list) and detail, response.text
    assert detail[0]["type"] == "json_invalid", detail

    # --- The non-admin: the admin-only routes refuse, the reads
    #     answer, and no token is still refused as unauthenticated. ----
    assert (
        client.post(
            "/api/inventory-items",
            json={"item_code": "I-NA"},
            headers=user_headers,
        ).status_code
        == 403
    )
    assert (
        client.put(
            f"/api/inventory-items/{item_id}",
            json={"description": "renamed"},
            headers=user_headers,
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/ddmrp/adjustments",
            json={
                "start_on": "2031-01-01",
                "end_on": "2031-01-02",
                "factor": 1.5,
            },
            headers=user_headers,
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/forecast/overrides/withdrawals",
            json=withdrawal_fields,
            headers=user_headers,
        ).status_code
        == 403
    )
    assert client.get("/api/inventory-items", headers=user_headers).status_code == 200
    assert client.get("/api/ddmrp/adjustments", headers=user_headers).status_code == 200
    assert (
        client.get("/api/forecast/overrides", headers=user_headers).status_code == 200
    )
    with TestClient(app) as unauth:
        assert (
            unauth.post("/api/inventory-items", json={"item_code": "I-NA"}).status_code
            == 401
        )
