"""The shared query filters of a decision queue's ``GET .../decisions``.

The planner, excess and stockout decision routers each list their
queue at ``GET .../decisions`` behind this one shared dependency:
``item_code`` and ``site_code``, each optional and at most 64
characters, given together or not at all.
"""

from typing import Self

from fastapi import Query
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel, ValidationError, model_validator


class _FilterPair(BaseModel):
    """Both codes together or neither; one without the other is a
    validation error (raised in FastAPI's HTTPValidationError envelope
    by the dependency below)."""

    item_code: str | None = None
    site_code: str | None = None

    @model_validator(mode="after")
    def _check_pair(self) -> Self:
        if (self.item_code is None) != (self.site_code is None):
            raise ValueError("item_code and site_code must be given together")
        return self


def decision_filters(
    item_code: str | None = Query(default=None, max_length=64),
    site_code: str | None = Query(default=None, max_length=64),
) -> tuple[str | None, str | None]:
    """The query filters of a decision queue's GET .../decisions.

    Both codes together select one item-site's history; neither selects
    the current decision of every item-site that has one.  Giving only
    one of the two answers 422 in FastAPI's HTTPValidationError
    envelope.
    """
    try:
        _FilterPair(item_code=item_code, site_code=site_code)
    except ValidationError as exc:
        raise RequestValidationError(exc.errors()) from exc
    return item_code, site_code
