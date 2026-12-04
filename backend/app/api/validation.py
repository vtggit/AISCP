"""Shared input validation for the API routers.

The checks every router applies to caller-controlled text before it
may reach the database: the NUL-byte guard, which the eleven routers
each carried as a private copy (issue #1621), and the check that a
token subject is storable in a String(255) column.  ``echoable`` and
``validation_error_response`` are the 422 renderer: the app's handler
for ``RequestValidationError``, which answers FastAPI's
HTTPValidationError envelope after making every value a JSON response
cannot carry — a NaN, an infinity, a string holding a lone
surrogate — into text, so such a body answers the 422 instead of a
500.
"""

import math
from typing import Self

from fastapi import HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, ValidationError, model_validator

from app.auth.models import AuthUser

_NUL = chr(0)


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
