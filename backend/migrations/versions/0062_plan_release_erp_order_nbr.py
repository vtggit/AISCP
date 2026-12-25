"""Add ``erp_order_nbr`` to plan_releases: the order's current number.

``erp_order_nbr`` is a nullable ``TEXT``: the number of the order
that currently carries a released order's lines, as read back from
the ERP holding it.  ``order_nbr`` stays the number the release was
first created with, so a release whose order has been merged into
another keeps its creation number in ``order_nbr`` and carries the
survivor's number in ``erp_order_nbr``; a release that has not been
read back, or whose order is no longer in the ERP, carries null.
The downgrade drops the column.

The migration creates no database role, changes no table ownership
and grants no privilege: the application keeps using its existing
database user.

Revision ID: 0062_plan_release_erp_order_nbr
Revises: 0061_plan_release_source_system
Create Date: 2026-12-25
"""

import sqlalchemy as sa
from alembic import op

revision = "0062_plan_release_erp_order_nbr"
down_revision = "0061_plan_release_source_system"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "plan_releases",
        sa.Column("erp_order_nbr", sa.Text(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("plan_releases", "erp_order_nbr")
