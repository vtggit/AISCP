"""Pydantic models for inventory_items — AIERP's item master read model.

An inventory item mirrors the ERP's stock item: AIERP reads it, never owns it.
The ERP remains authoritative for identity, description, and unit of measure.
"""

from typing import Self

from pydantic import BaseModel, model_validator

_NUL = chr(0)


class InventoryItemCreate(BaseModel):
    """Payload for creating an inventory item."""

    item_code: str
    description: str | None = None
    uom: str | None = None
    source_system: str | None = None

    @model_validator(mode="after")
    def _check_business_rules(self) -> Self:
        for value in (
            self.item_code,
            self.description,
            self.uom,
            self.source_system,
        ):
            if value is not None and _NUL in value:
                raise ValueError("must not contain NUL bytes")
        return self


class InventoryItemUpdate(BaseModel):
    """Payload for updating an inventory item; every field optional."""

    item_code: str | None = None
    description: str | None = None
    uom: str | None = None
    source_system: str | None = None

    @model_validator(mode="after")
    def _check_business_rules(self) -> Self:
        for value in (
            self.item_code,
            self.description,
            self.uom,
            self.source_system,
        ):
            if value is not None and _NUL in value:
                raise ValueError("must not contain NUL bytes")
        return self


class InventoryItemResponse(BaseModel):
    """Response model for an inventory item record."""

    id: str
    item_code: str
    description: str | None = None
    uom: str | None = None
    source_system: str | None = None
    created_at: str
    updated_at: str
