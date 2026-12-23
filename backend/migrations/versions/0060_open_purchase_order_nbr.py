"""Add order_nbr to open_purchase_lines: the purchase order's name.

The column is a nullable ``TEXT`` display value: the name of the
purchase order a line belongs to, as the ERP reported it on the
latest sync.  It is part of no key; rows stored before the column
existed read as null until the next sync stores the current name
(or null when the order has none).  The downgrade drops the column.

The migration creates no database role, changes no table ownership
and grants no privilege: the application keeps using its existing
database user.

Revision ID: 0060_open_purchase_order_nbr
Revises: 0059_long_supplier_codes
Create Date: 2026-12-23
"""

import sqlalchemy as sa
from alembic import op

revision = "0060_open_purchase_order_nbr"
down_revision = "0059_long_supplier_codes"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "open_purchase_lines",
        sa.Column("order_nbr", sa.Text(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("open_purchase_lines", "order_nbr")
