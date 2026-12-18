"""Issue #2154 proof: the projected-excess setting of the Aggregate screen.

``aggregate.projected_excess_multiple`` is registered — scope "system",
type "number", default 3, bounds 1 to 24, the first key in key order —
and the settings API serves, sets and resets it the way every other
system setting is handled:

* the default in force — ``GET /api/settings`` lists the key once and
  first, the entry carrying the registry metadata (allowed null,
  min 1, max 24, default 3, the description), value 3 from source
  "default", not editable for the non-admin caller and editable for
  the admin;
* an admin sets it — a PUT of 5 answers 200 with value 5 from source
  "system" and the non-admin caller then reads 5, a PUT of 2.5 is
  kept as 2.5, each of 0.5, 0, -3, 25, 1000, "5", true and null
  answers 422 with the value still 2.5, and the bounds 1 and 24 are
  each accepted;
* not for a non-admin — the caller's PUT of 4 and DELETE each answer
  403 with the value still 24, and the admin's DELETE answers 200
  with the entry back to value 3 from source "default" and
  updated_by null;
* the identity requirement at the API boundary: the caller is the
  signed-in non-admin (role "user") — the reads that user may make
  still answer while the admin-only controls are refused, and a
  request with no token is still refused as unauthenticated.
"""

from pathlib import Path

from fastapi.testclient import TestClient

from app.main import app
from app.settings import registry as settings_registry
from app.settings.registry import get_setting

KEY = "aggregate.projected_excess_multiple"
DESCRIPTION = (
    "How many times a month's projected demand the projected "
    "on-hand must reach before the Aggregate screen flags that "
    "month as projected excess."
)


def _entry(entries: list[dict], key: str) -> dict:
    """The one entry with *key*, asserted present exactly once."""
    found = [entry for entry in entries if entry["key"] == key]
    assert len(found) == 1, (key, entries)
    return found[0]


def test_issue2154_freeform(client, admin_token) -> None:
    admin = TestClient(app, headers={"Authorization": f"Bearer {admin_token}"})
    anon = TestClient(app)

    # -- Registered, with the default in force -------------------------
    assert get_setting(KEY) is not None

    # The section heading that introduces the registrations is written
    # exactly once in the registry module.
    banner = Path(settings_registry.__file__).read_text()
    assert banner.count("# The registered settings") == 1

    # The caller is the signed-in non-admin (role "user"), and the
    # reads that user may make still answer.
    me = client.get("/api/auth/me")
    assert me.status_code == 200, me.text
    me_body = me.json()
    assert me_body["authenticated"] is True
    assert me_body["user"]["roles"] == ["user"]
    assert "admin" not in me_body["user"]["roles"]

    listed = client.get("/api/settings")
    assert listed.status_code == 200, listed.text
    body = listed.json()
    keys = [entry["key"] for entry in body]
    assert keys.count(KEY) == 1
    assert keys[0] == KEY
    entry = _entry(body, KEY)
    assert entry["scope"] == "system"
    assert entry["type"] == "number"
    assert entry["allowed"] is None
    assert entry["min"] == 1
    assert entry["max"] == 24
    assert entry["default"] == 3
    assert entry["description"] == DESCRIPTION
    assert entry["value"] == 3
    assert entry["source"] == "default"
    assert entry["updated_by"] is None
    assert entry["editable"] is False
    admin_entry = _entry(admin.get("/api/settings").json(), KEY)
    assert admin_entry["editable"] is True

    # Without a token the settings routes refuse as unauthenticated.
    assert anon.get("/api/settings").status_code == 401
    assert anon.put(f"/api/settings/{KEY}", json={"value": 5}).status_code == 401

    # -- An admin sets it -----------------------------------------------
    put = admin.put(f"/api/settings/{KEY}", json={"value": 5})
    assert put.status_code == 200, put.text
    assert put.json()["value"] == 5
    assert put.json()["source"] == "system"
    assert _entry(client.get("/api/settings").json(), KEY)["value"] == 5

    put = admin.put(f"/api/settings/{KEY}", json={"value": 2.5})
    assert put.status_code == 200, put.text
    assert put.json()["value"] == 2.5

    # -- Refused values --------------------------------------------------
    for refused in (0.5, 0, -3, 25, 1000, "5", True, None):
        put = admin.put(f"/api/settings/{KEY}", json={"value": refused})
        assert put.status_code == 422, (refused, put.text)
    assert _entry(client.get("/api/settings").json(), KEY)["value"] == 2.5

    # The bounds 1 and 24 are each accepted.
    for bound in (1, 24):
        put = admin.put(f"/api/settings/{KEY}", json={"value": bound})
        assert put.status_code == 200, (bound, put.text)
        assert put.json()["value"] == bound

    # -- Not for a non-admin ---------------------------------------------
    put = client.put(f"/api/settings/{KEY}", json={"value": 4})
    assert put.status_code == 403, put.text
    delete = client.delete(f"/api/settings/{KEY}")
    assert delete.status_code == 403, delete.text
    assert _entry(client.get("/api/settings").json(), KEY)["value"] == 24

    # -- Reset -------------------------------------------------------------
    reset = admin.delete(f"/api/settings/{KEY}")
    assert reset.status_code == 200, reset.text
    entry = reset.json()
    assert entry["value"] == 3
    assert entry["source"] == "default"
    assert entry["updated_by"] is None
    assert _entry(client.get("/api/settings").json(), KEY)["value"] == 3
