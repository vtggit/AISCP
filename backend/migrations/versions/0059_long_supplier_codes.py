"""Make ``supplier_code`` unbounded in the three synced tables.

A vendor's name, which a supplier code can be, is longer than the
64 characters the column held in ``lead_time_observations``,
``open_purchase_lines`` and ``supplier_terms``.  The upgrade widens
the column to ``TEXT`` in each of them; the other tables holding a
``supplier_code`` already store it as ``TEXT``.

The downgrade restores ``VARCHAR(64)`` in each of them.  It first
checks all three tables for a ``supplier_code`` longer than 64
characters and fails with an error naming the table, without
altering any table, when such a value exists, so a value is never
silently truncated and no row is deleted or deduplicated.  When no
such value exists, each column is altered with
``left(supplier_code, 64)``, which then changes nothing, and no row
is deleted.

``supplier_code`` is part of no unique or primary-key constraint in
any of the three tables (their keys are ``business_key`` and, for
``supplier_terms``, ``(source_system, business_key)``), so the
widening and the guarded narrowing need no deduplication.

The migration creates no database role, changes no table ownership
and grants no privilege: the application keeps using its existing
database user.

Revision ID: 0059_long_supplier_codes
Revises: 0058_parameter_writeback_pending
Create Date: 2026-12-23
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy import text

revision = "0059_long_supplier_codes"
down_revision = "0058_parameter_writeback_pending"
branch_labels = None
depends_on = None

_TABLES = (
    ("lead_time_observations", False),
    ("open_purchase_lines", True),
    ("supplier_terms", False),
)


def upgrade() -> None:
    for table, nullable in _TABLES:
        op.alter_column(
            table,
            "supplier_code",
            type_=sa.Text(),
            existing_type=sa.String(length=64),
            existing_nullable=nullable,
        )


def downgrade() -> None:
    offenders = []
    for table, _nullable in _TABLES:
        result = op.get_bind().execute(
            text(
                f"SELECT count(*) FROM {table} "
                "WHERE supplier_code IS NOT NULL "
                "AND length(supplier_code) > 64"
            )
        )
        count = result.scalar_one()
        if count:
            offenders.append(f"{table} ({count} row{'s' if count != 1 else ''})")
    if offenders:
        raise RuntimeError(
            "cannot downgrade 0059_long_supplier_codes: "
            + ", ".join(offenders)
            + " have a supplier_code longer than 64 characters; "
            "shorten those values before downgrading"
        )
    for table, nullable in _TABLES:
        op.alter_column(
            table,
            "supplier_code",
            type_=sa.String(length=64),
            existing_type=sa.Text(),
            existing_nullable=nullable,
            postgresql_using="left(supplier_code, 64)",
        )
