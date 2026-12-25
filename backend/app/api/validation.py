"""Shared input validation for the API routers.

The checks every router applies to caller-controlled text before it
may reach the database: the NUL-byte guard, which the eleven routers
each carried as a private copy (issue #1621), and the check that a
token subject is storable in a String(255) column.  ``refuse_lone_surrogates``
is the app's router-level gate for the one value a UTF-8 store cannot
carry: a JSON body whose dict keys or string values hold a lone
surrogate (a code point U+D800 through U+DFFF) answers 422 before the
body model's validation runs, so the value never reaches the
database.  ``echoable`` and ``validation_error_response`` are the 422
renderer: the app's handler for ``RequestValidationError``, which
answers FastAPI's HTTPValidationError envelope after making every
value a JSON response cannot carry — a NaN, an infinity, a string
holding a lone surrogate — into text, so such a body answers the 422
instead of a 500.
"""

import json
import math
from typing import Self

from fastapi import HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, ValidationError, model_validator

from app.auth.models import AuthUser
from app.numeric import finite_number

_NUL = chr(0)


def format_thousands(value) -> str:
    """A finite number with thousands separators, or "0".

    The integer part is grouped in threes with commas from 1,000
    upward, grouped by hand and never through a locale: a whole
    number reads without a decimal point (2500.0 reads "2,500"),
    a fractional number keeps its fractional part (1234.6 reads
    "1,234.6"). Anything that is not a finite number — None, a
    string, a bool, NaN, an infinity — reads "0", the way a
    missing number reads in the text this formats for.
    """
    number = finite_number(value)
    if number is None:
        return "0"
    if number.is_integer():
        digits = str(int(number))
        sign = ""
        if digits.startswith("-"):
            sign, digits = "-", digits[1:]
        grouped = ""
        while len(digits) > 3:
            grouped = "," + digits[-3:] + grouped
            digits = digits[:-3]
        return sign + digits + grouped
    text = str(number)
    if "e" in text or "E" in text:
        return text  # exponent form: no integer part to group
    sign, rest = "", text
    if rest.startswith("-"):
        sign, rest = "-", rest[1:]
    integer, _, fraction = rest.partition(".")
    grouped = ""
    while len(integer) > 3:
        grouped = "," + integer[-3:] + grouped
        integer = integer[:-3]
    return sign + integer + grouped + ("." + fraction if fraction else "")


def echoable(value):
    """The value with what a JSON response cannot carry made into text.

    A NaN becomes ``"NaN"``, an infinity ``"Infinity"`` or
    ``"-Infinity"``; a string's characters UTF-8 cannot encode become
    backslash escapes; dict keys and values and every list and tuple
    are walked, a tuple coming back as a list, or as text when it is
    a dict key, a list cannot be one; every other value — int,
    finite float, None, bool, storable text — is returned unchanged.
    """
    if isinstance(value, float) and not math.isfinite(value):
        if math.isnan(value):
            return "NaN"
        return "Infinity" if value > 0 else "-Infinity"
    if isinstance(value, str):
        return value.encode("utf-8", "backslashreplace").decode("utf-8")
    if isinstance(value, dict):
        result = {}
        for key, item in value.items():
            echoed_key = echoable(key)
            if isinstance(echoed_key, list):
                echoed_key = str(echoed_key)
            result[echoed_key] = echoable(item)
        return result
    if isinstance(value, (list, tuple)):
        return [echoable(item) for item in value]
    return value


async def validation_error_response(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    """The 422 in FastAPI's ``{"detail": [...]}`` envelope,
    renderer-safe.

    ``exc.errors()`` goes through ``jsonable_encoder`` and then
    through ``echoable``: for every error a JSON response can carry
    the body is exactly the default handler's, and an error whose
    value a JSON response cannot carry answers the same 422 with that
    value as text.  The body is built from the error structure only —
    the raw request payload is never serialized here.
    """
    return JSONResponse(
        status_code=422,
        content={"detail": echoable(jsonable_encoder(exc.errors()))},
    )


def reject_nul_bytes(*values: str | None, detail: str) -> None:
    """Raise a 422 ``HTTPException`` carrying ``detail`` when any value
    given, that is not None, holds a NUL byte; otherwise return None.
    """
    for value in values:
        if value is not None and _NUL in value:
            raise HTTPException(status_code=422, detail=detail)
    return None


def _lone_surrogate_loc(data):
    """The ``body``-relative loc of the first dict key or string value
    ``str.encode("utf-8")`` refuses, or None.

    The walk is an explicit stack, not recursion: a body nested past
    the interpreter's recursion limit gets the same answer.
    """
    stack: list[tuple[object, list[object]]] = [(data, ["body"])]
    while stack:
        node, loc = stack.pop()
        if isinstance(node, dict):
            # Push each pair's value, then its key, in reverse, so a
            # key is checked before its value, pair by pair, in the
            # body's own order.
            for key, value in reversed(list(node.items())):
                child = loc + [key]
                stack.append((value, child))
                stack.append((key, child))
            continue
        if isinstance(node, (list, tuple)):
            for index, value in reversed(list(enumerate(node))):
                stack.append((value, loc + [index]))
            continue
        if isinstance(node, str):
            try:
                node.encode("utf-8")
            except UnicodeEncodeError:
                return loc
    return None


def _is_json_body(request: Request) -> bool:
    """True when the body is one the gate looks at: the content type
    is absent, application/json or an application/*+json type."""
    raw = request.headers.get("content-type") or ""
    content_type = raw.split(";", 1)[0].strip().lower()
    if not content_type or content_type == "application/json":
        return True
    return content_type.startswith("application/") and content_type.endswith("+json")


def _malformed_json_error(reason: str, position: int) -> RequestValidationError:
    """The single-error 422 FastAPI's own malformed-JSON handler
    answers: one ``json_invalid`` error at the failing position."""
    return RequestValidationError(
        [
            {
                "type": "json_invalid",
                "loc": ("body", position),
                "msg": "JSON decode error",
                "input": {},
                "ctx": {"error": reason},
            }
        ]
    )


def _lone_surrogate_error(loc: list) -> RequestValidationError:
    """The single-error 422 for a lone surrogate at ``loc``.

    The loc goes through ``echoable``: a key that itself holds the
    surrogate is named by its backslash-escape text, which a JSON
    response can carry.
    """
    return RequestValidationError(
        [
            {
                "type": "string_unicode",
                "loc": echoable(loc),
                "msg": "must not contain a lone surrogate",
            }
        ]
    )


async def refuse_lone_surrogates(request: Request) -> None:
    """Refuse a JSON body holding a lone surrogate, with a 422.

    A code point U+D800 through U+DFFF in a dict key or string value
    at any depth cannot be stored as UTF-8, so the body answers 422
    in FastAPI's HTTPValidationError envelope before the body model's
    validation runs.  Only a route that takes a body is looked at:
    FastAPI never reads the body of a route with no body field, so
    nothing in it can reach the database.  On a route that takes
    one, FastAPI parses the body before any dependency runs and
    answers a body that is not valid JSON itself; should the
    refusal's own decode fail, a decode or encoding error answers
    FastAPI's malformed-JSON 422, and any other error leaves the
    body to FastAPI and the body model, so no body answers a 500.
    """
    route = request.scope.get("route")
    if getattr(route, "body_field", None) is None:
        return None
    if not _is_json_body(request):
        return None
    body = await request.body()
    if not body:
        return None
    try:
        data = await request.json()
    except json.JSONDecodeError as exc:
        raise _malformed_json_error(exc.msg, exc.pos) from exc
    except UnicodeDecodeError as exc:
        raise _malformed_json_error(exc.reason, exc.start) from exc
    except (ValueError, RecursionError):
        return None
    loc = _lone_surrogate_loc(data)
    if loc is not None:
        raise _lone_surrogate_error(loc)
    return None


class _StorableSubject(BaseModel):
    value: str = Field(max_length=255)

    @model_validator(mode="after")
    def _no_nul(self) -> Self:
        if _NUL in self.value:
            raise ValueError("must not contain NUL bytes")
        return self


def require_storable_subject(user: AuthUser) -> None:
    """The token subject is stored in a String(255) decided_by,
    adopted_by or designated_by column; a hostile token whose subject
    would not fit there answers 422 instead of a database error."""
    try:
        _StorableSubject(value=user.sub)
    except ValidationError as exc:
        raise RequestValidationError(exc.errors()) from exc
    return None
