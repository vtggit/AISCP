"""Issue #1736 proof: the four modules no longer carry the unused
names, and the app still serves a non-admin the way it serves an admin.

AC-3 — none of the four modules has its removed name: ``app.config``
no ``CORS_ORIGINS``, ``app.auth.config`` no ``AUTH_ALGORITHM`` (the
``AUTH_ALGORITHMS`` list stays), ``app.auth.dependencies`` no
``get_current_user`` — and no ``AUTH_ENABLED`` import of its own — and
``app.auth.authorization`` no ``require_any_role`` (``require_role``
stays).

Identity — the proof also runs as a NON-ADMIN (role "user"): a second
pass in the same test after a full reload, with the page booted the
production way (the token it would take from the URL hash as
``#access_token=...`` — the development token, role "user" — sent as
its Bearer token), ``GET /api/auth/config`` answering publicly and
``GET /api/auth/me`` resolving the viewer — sees the page still
render (the adoption list answers the same body as the admin's) while
the admin-only adoption control is absent (refused with the role
detail) and no token is still a 401.
"""

from fastapi.testclient import TestClient

import app.auth.authorization as auth_authorization
import app.auth.config as auth_config
import app.auth.dependencies as auth_dependencies
import app.config as app_config
from app.db.connection import get_cursor
from app.main import app

VIEWER_TOKEN = "dev-secret-token:user"
ADMIN_TOKEN = "dev-secret-token:admin"
ADOPTIONS = "/api/empirical-adoptions"
ROLE_DETAIL = "Role 'admin' is required to perform this action."


def test_issue1736_freeform() -> None:
    # -- AC-3: none of the four modules has its removed name -----------
    removed = (
        (app_config, "CORS_ORIGINS"),
        (auth_config, "AUTH_ALGORITHM"),
        (auth_dependencies, "get_current_user"),
        (auth_dependencies, "AUTH_ENABLED"),
        (auth_authorization, "require_any_role"),
    )
    for module, name in removed:
        assert not hasattr(module, name), f"{module.__name__}.{name} still exists"

    # The keepers stay: the database settings, the algorithm list,
    # the gate, and the single-role dependency.
    assert isinstance(app_config.DB_NAME, str) and app_config.DB_NAME
    assert auth_config.AUTH_ALGORITHMS and all(
        isinstance(algorithm, str) and algorithm
        for algorithm in auth_config.AUTH_ALGORITHMS
    )
    assert callable(auth_dependencies.require_authenticated_user)
    assert callable(auth_authorization.require_role)

    admin = TestClient(app, headers={"Authorization": f"Bearer {ADMIN_TOKEN}"})
    anon = TestClient(app)

    # One stored adoption so the list body the viewer's pass renders
    # is not empty.
    with get_cursor() as cur:
        cur.execute(
            "INSERT INTO empirical_adoptions "
            "(item_code, site_code, adopted_by, adopted_by_name, note) "
            "VALUES (%s, %s, %s, %s, %s)",
            ("I1736", "S1736", "seed-user", "Seed", "seeded for the proof"),
        )
    try:
        # -- Identity: a second pass after a full reload, as the
        #     NON-ADMIN (role "user").  The page is booted the
        #     production way: the token it would take from the URL
        #     hash as #access_token=... is the development token
        #     (role "user") sent as its Bearer token;
        #     GET /api/auth/config answers publicly and
        #     GET /api/auth/me resolves the viewer.
        viewer = TestClient(app, headers={"Authorization": f"Bearer {VIEWER_TOKEN}"})
        config = anon.get("/api/auth/config")
        assert config.status_code == 200
        assert config.json()["authEnabled"] is True
        me = viewer.get("/api/auth/me")
        assert me.status_code == 200, me.text
        me_body = me.json()
        assert me_body["authenticated"] is True
        assert me_body["user"]["roles"] == ["user"]
        assert "admin" not in me_body["user"]["roles"]
        # The page still renders for the viewer — the list answers
        # the same body as the admin's — while the admin-only
        # adoption control is absent (refused) and no token is
        # still a 401.
        page = viewer.get(ADOPTIONS)
        assert page.status_code == 200, page.text
        assert page.json() == admin.get(ADOPTIONS).json()
        refused = viewer.put(
            ADOPTIONS, json={"item_code": "I1736", "site_code": "S1736"}
        )
        assert refused.status_code == 403, refused.text
        assert refused.json()["detail"] == ROLE_DETAIL
        assert anon.get(ADOPTIONS).status_code == 401
    finally:
        with get_cursor() as cur:
            cur.execute(
                "DELETE FROM empirical_adoptions WHERE item_code = %s",
                ("I1736",),
            )
