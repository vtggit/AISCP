"""Issue #1667 proof: an unknown JWT ``kid`` triggers a single rate-limited JWKS refetch.

Before the fix, a token signed with a freshly rotated IdP key was
rejected for the whole ``AUTH_JWKS_CACHE_TTL`` window: the JWKS cache
kept serving the stale key set and the only way out was to wait for the
TTL to expire.

This test proves the acceptance criteria against the served app
(``app.main.app``) over real requests, with the IdP stood in for by a
stubbed ``security._fetch_jwks`` that counts its calls and serves the
IdP's current key set:

* AC-1 — a ``kid`` missing from the cached set refetches the set once
  (fetch 2 of the rotation step); the fresh set replaces the cache, so
  the next token with that ``kid`` validates with no further fetch; an
  unknown ``kid`` inside the ``JWKS_REFETCH_MIN_SECONDS`` window is
  rejected with no fetch; with ``AUTH_JWKS_CACHE_TTL`` 0 every lookup
  already fetches a fresh set, so no refetch runs.
* AC-3 / AC-5 — a refetch that raises, or that returns no usable key
  set, rejects the token (401) and leaves the cached set untouched —
  the cache is replaced only after a successful fetch.
* AC-4 / AC-6 — a burst of concurrent unknown-``kid`` requests within
  one window produces exactly one fetch (single-flight); a failed
  refetch advances the window; and after a successful refetch the new
  ``kid`` validates, with subsequent lookups served from cache.
"""

import threading
import time

from fastapi.testclient import TestClient

from app import main as app_main
from app.auth import config as auth_config
from app.auth import security

PROTECTED_PATH = "/api/inventory-items"
AUTH_DETAIL = "Authentication required. Provide a valid Bearer token."


def _assert_401(response) -> None:
    assert response.status_code == 401
    assert response.json()["detail"] == AUTH_DETAIL
    assert response.headers.get("WWW-Authenticate") == "Bearer"


def _bearer(token: str) -> TestClient:
    """A TestClient that sends *token* as the Bearer credential."""
    return TestClient(app_main.app, headers={"Authorization": f"Bearer {token}"})


def _jwks_fixture():
    """Build three RSA keys, their JWKS entries, and a JWT minter.

    Stands in for the IdP.  Returns ``(entries, mint)``: ``entries``
    maps the key ids ``"k1"``, ``"k2"`` and ``"k9"`` to their JWKS
    entries, and ``mint(kid)`` signs a token under *kid* whose issuer,
    audience, sub and expiry all satisfy
    ``security._validate_token_jwt``.
    """
    from base64 import urlsafe_b64encode

    import jwt as pyjwt
    from cryptography.hazmat.primitives.asymmetric import rsa

    def _b64(value: int) -> str:
        raw = value.to_bytes((value.bit_length() + 7) // 8, "big")
        return urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")

    keys = {}
    entries = {}
    for kid in ("k1", "k2", "k9"):
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        numbers = key.public_key().public_numbers()
        keys[kid] = key
        entries[kid] = {
            "kty": "RSA",
            "kid": kid,
            "use": "sig",
            "alg": "RS256",
            "n": _b64(numbers.n),
            "e": _b64(numbers.e),
        }

    def mint(kid: str) -> str:
        now = int(time.time())
        payload = {
            "iss": security.AUTH_ISSUER,
            "aud": security.AUTH_AUDIENCE,
            "sub": "jwks-refetch-user",
            "preferred_username": "jwks-refetch",
            "iat": now,
            "exp": now + 300,
        }
        return pyjwt.encode(
            payload,
            keys[kid],
            algorithm="RS256",
            headers={"kid": kid},
        )

    return entries, mint


def test_issue1667_freeform(client, monkeypatch):
    entries, mint = _jwks_fixture()

    # --- Setup: production mode, empty JWKS cache, counting IdP stub --
    assert security.JWKS_REFETCH_MIN_SECONDS == 60
    monkeypatch.setattr(auth_config, "AUTH_MODE", "production")
    monkeypatch.setattr(auth_config, "AUTH_JWKS_CACHE_TTL", 3600)
    security._cached_jwks.cache_clear()
    security._last_jwks_refetch = None

    state = {"keys": [entries["k1"]], "fetches": 0, "fail": None}

    def fetch_jwks():
        state["fetches"] += 1
        if state["fail"] is not None:
            failure, state["fail"] = state["fail"], None
            if isinstance(failure, Exception):
                raise failure
            return failure
        return {"keys": list(state["keys"])}

    monkeypatch.setattr(security, "_fetch_jwks", fetch_jwks)

    # Under production mode the dev bearer token is no longer a valid
    # credential (it is not even a JWT) — and rejects without a fetch.
    _assert_401(client.get(PROTECTED_PATH))
    assert state["fetches"] == 0

    # --- AC-1: the IdP serves k1; a k1 token validates, 1 fetch -------
    assert _bearer(mint("k1")).get(PROTECTED_PATH).status_code == 200
    assert state["fetches"] == 1

    # --- AC-1: the IdP rotates to k1 + k2; a k2 token refetches once --
    state["keys"] = [entries["k1"], entries["k2"]]
    assert _bearer(mint("k2")).get(PROTECTED_PATH).status_code == 200
    assert state["fetches"] == 2

    # The fresh set replaced the cache: a second k2 token validates
    # with no further fetch.
    assert _bearer(mint("k2")).get(PROTECTED_PATH).status_code == 200
    assert state["fetches"] == 2

    # --- AC-1: unknown kid inside the window — rejected, no fetch ----
    # k9 never belongs to the IdP's set, and the last refetch ran
    # moments ago, so the window rejects without fetching.
    _assert_401(_bearer(mint("k9")).get(PROTECTED_PATH))
    assert state["fetches"] == 2

    # --- AC-1: after the window elapses, exactly one more fetch ------
    security._last_jwks_refetch -= security.JWKS_REFETCH_MIN_SECONDS + 1
    _assert_401(_bearer(mint("k9")).get(PROTECTED_PATH))
    assert state["fetches"] == 3

    # --- AC-1: TTL=0 fetches on every lookup, so no refetch runs -----
    monkeypatch.setattr(auth_config, "AUTH_JWKS_CACHE_TTL", 0)
    _assert_401(_bearer(mint("k9")).get(PROTECTED_PATH))
    assert state["fetches"] == 4  # exactly one fetch for that call
    _assert_401(_bearer(mint("k9")).get(PROTECTED_PATH))
    assert state["fetches"] == 5  # ... and one per call

    # --- AC-3: a refetch that raises fails closed --------------------
    monkeypatch.setattr(auth_config, "AUTH_JWKS_CACHE_TTL", 3600)
    security._last_jwks_refetch -= security.JWKS_REFETCH_MIN_SECONDS + 1
    state["fail"] = RuntimeError("IdP unreachable")
    _assert_401(_bearer(mint("k9")).get(PROTECTED_PATH))
    assert state["fetches"] == 6  # the failed refetch was the only call

    # AC-5: the cached set survived the failed refetch — k1 still
    # validates with no further fetch.
    assert _bearer(mint("k1")).get(PROTECTED_PATH).status_code == 200
    assert state["fetches"] == 6

    # AC-6: the failed refetch advanced the window — k9 is rejected
    # again with no fetch.
    _assert_401(_bearer(mint("k9")).get(PROTECTED_PATH))
    assert state["fetches"] == 6

    # --- AC-3/AC-5: a refetch with no usable set also fails closed ---
    security._last_jwks_refetch -= security.JWKS_REFETCH_MIN_SECONDS + 1
    state["fail"] = {"keys": []}
    _assert_401(_bearer(mint("k9")).get(PROTECTED_PATH))
    assert state["fetches"] == 7

    # The cache was not cleared: k1 still validates from it, and the
    # window advanced with the unusable refetch.
    assert _bearer(mint("k1")).get(PROTECTED_PATH).status_code == 200
    assert state["fetches"] == 7
    _assert_401(_bearer(mint("k9")).get(PROTECTED_PATH))
    assert state["fetches"] == 7

    # --- AC-4: concurrent unknown-kid requests — one fetch only ------
    # The IdP serves k1 alone again; the cache is repopulated from it
    # so the burst below races only on the refetch path.
    state["keys"] = [entries["k1"]]
    security._cached_jwks.cache_clear()
    security._last_jwks_refetch = None
    assert _bearer(mint("k1")).get(PROTECTED_PATH).status_code == 200
    assert state["fetches"] == 8

    # The IdP rotates to k1 + k2 again; a burst of concurrent k2
    # requests must coalesce into exactly one fetch (single-flight).
    state["keys"] = [entries["k1"], entries["k2"]]
    results: list[bool] = []
    results_lock = threading.Lock()

    def present_k2() -> None:
        validated = security.validate_token(mint("k2")) is not None
        with results_lock:
            results.append(validated)

    workers = [threading.Thread(target=present_k2) for _ in range(8)]
    for worker in workers:
        worker.start()
    for worker in workers:
        worker.join()

    assert state["fetches"] == 9  # exactly one refetch for the whole burst
    assert any(results)  # the thread that won the refetch validated

    # AC-6: after the successful refetch the new kid validates, and
    # subsequent lookups for it are served from the cache.
    assert security.validate_token(mint("k2")) is not None
    assert state["fetches"] == 9

    # Leave the process-global JWKS state as the other tests found it.
    security._cached_jwks.cache_clear()
    security._last_jwks_refetch = None
