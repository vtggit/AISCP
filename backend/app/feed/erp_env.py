"""Shared environment helpers for the Acumatica, Odoo, and AIDW feed clients.

The three clients read their configuration from the environment at call
time and fail closed on it, and each keeps its own error class, variable
names, and default timeout. These helpers carry the shared rules and
messages, taking the client-specific parts — the variable name, the
default timeout, and the error class — as arguments:

- ``require_env(name, error)``: a required variable that is unset or
  blank after trimming raises ``error`` naming the variable; a set value
  is returned unchanged, surrounding whitespace and all.
- ``ca_bundle_path(var)``: the trimmed CA-bundle path, or None when the
  variable is unset or blank after trimming.
- ``request_timeout(var, default)``: a positive finite number (an integer
  or a decimal such as ``90`` or ``12.5``) replaces ``default``; unset,
  blank, zero, negative, non-numeric, or non-finite values keep it.
- ``ensure_ca_bundle_readable(ca_bundle, var, error)``: a path that does
  not name a readable file raises ``error`` naming ``var``; None is
  accepted and means the platform default bundle.
- ``validate_base_url(base_url, error, message, *,
  insecure_message=None, allow_insecure=False, path=None)``: a URL with
  surrounding whitespace, a malformed port, a scheme other than
  ``http`` or ``https``, no host, user info, a query or a fragment, or a
  bad path raises ``error(message)`` — with ``path`` None the path must
  be empty or ``/``, and with ``path`` given the path without its first
  slash and its trailing slashes must be empty or fully match ``path``; a
  passing ``http`` URL raises ``error(insecure_message)``, or
  ``error(message)`` when ``insecure_message`` is None, unless
  ``allow_insecure``; the returned URL has any trailing slash dropped.
- ``build_client(ca_bundle, timeout, error, var, name)``: the per-call
  ``httpx.Client`` — ``verify`` is ``ca_bundle`` or the platform default
  bundle, and redirects are never followed; a constructor
  ``ssl.SSLError`` or ``OSError`` raises ``error`` naming ``var``,
  ``name``, and the exception class.
"""

import math
import os
import re
import ssl
from urllib.parse import urlsplit

import httpx

__all__ = [
    "build_client",
    "ca_bundle_path",
    "ensure_ca_bundle_readable",
    "request_timeout",
    "require_env",
    "validate_base_url",
]


def require_env(name: str, error: type[Exception]) -> str:
    value = os.environ.get(name)
    if value is None or not value.strip():
        raise error(f"{name} must be set to a non-blank value")
    return value


def ca_bundle_path(var: str) -> str | None:
    raw = os.environ.get(var)
    if raw is None:
        return None
    trimmed = raw.strip()
    return trimmed or None


def request_timeout(var: str, default: float) -> float:
    raw = os.environ.get(var)
    if raw is None:
        return default
    try:
        value = float(raw.strip())
    except ValueError:
        return default
    if not math.isfinite(value) or value <= 0:
        return default
    return value


def ensure_ca_bundle_readable(
    ca_bundle: str | None, var: str, error: type[Exception]
) -> None:
    if ca_bundle is None:
        return
    try:
        with open(ca_bundle, "rb"):
            pass
    except OSError:
        raise error(
            f"{var} names a file that does not exist or cannot be read"
        ) from None


def validate_base_url(
    base_url: str,
    error: type[Exception],
    message: str,
    *,
    insecure_message: str | None = None,
    allow_insecure: bool = False,
    path: re.Pattern[str] | None = None,
) -> str:
    if base_url != base_url.strip():
        raise error(message)
    try:
        parts = urlsplit(base_url)
        hostname = parts.hostname
        _ = parts.port  # raises ValueError on a malformed port
    except ValueError:
        raise error(message) from None
    scheme = parts.scheme.lower()
    if path is None:
        path_ok = parts.path in ("", "/")
    else:
        path_part = parts.path[1:] if parts.path.startswith("/") else parts.path
        path_part = path_part.rstrip("/")
        path_ok = not path_part or path.fullmatch(path_part) is not None
    if (
        scheme not in ("http", "https")
        or not hostname
        or parts.username is not None
        or parts.password is not None
        or parts.query
        or parts.fragment
        or not path_ok
    ):
        raise error(message)
    if scheme == "http" and not allow_insecure:
        raise error(insecure_message if insecure_message is not None else message)
    return base_url.rstrip("/")


def build_client(
    ca_bundle: str | None,
    timeout: float,
    error: type[Exception],
    var: str,
    name: str,
) -> httpx.Client:
    verify = ca_bundle if ca_bundle is not None else True
    try:
        return httpx.Client(verify=verify, timeout=timeout, follow_redirects=False)
    except (ssl.SSLError, OSError) as exc:
        raise error(
            f"{var} could not be applied to {name} ({type(exc).__name__})"
        ) from None
