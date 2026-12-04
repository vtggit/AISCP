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
"""

import math
import os

__all__ = [
    "ca_bundle_path",
    "ensure_ca_bundle_readable",
    "request_timeout",
    "require_env",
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
