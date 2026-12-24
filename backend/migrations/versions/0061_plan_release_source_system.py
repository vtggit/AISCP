"""Add ``source_system`` to plan_releases: which ERP holds the order.

``source_system`` is ``TEXT`` not null, defaulting to
``'acumatica'``, with the check constraint
``ck_plan_releases_source_system`` allowing only ``'acumatica'``
and ``'odoo'``.  Every row stored before the column existed is a
release to Acumatica, and so is a row stored without naming one:
the default covers both.  The Acumatica readback and reconciliation
queries scope to ``source_system = 'acumatica'`` in SQL, so an
order number held by both ERPs is never asked about or stored on
the other ERP's row.

The downgrade refuses to run when any stored row has a
``source_system`` other than ``'acumatica'``: dropping the column
would lose the discriminator and turn an Odoo release into an
Acumatica one.  When every row is Acumatica's it drops the
constraint and then the column.

The migration creates no database role, changes no table ownership
and grants no privilege: the application keeps using its existing
database user.

Revision ID: 0061_plan_release_source_system
Revises: 0060_open_purchase_order_nbr
Create Date: 2026-12-24
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy import text

revision = "0061_plan_release_source_system"
down_revision = "0060_open_purchase_order_nbr"
branch_labels = None
depends_on = None

_CONSTRAINT_NAME = "ck_plan_releases_source_system"


def upgrade() -> None:
    op.add_column(
        "plan_releases",
        sa.Column(
            "source_system",
            sa.Text(),
            server_default=sa.text("'acumatica'"),
            nullable=False,
        ),
    )
    op.create_check_constraint(
        _CONSTRAINT_NAME,
        "plan_releases",
        "source_system IN ('acumatica', 'odoo')",
    )


def downgrade() -> None:
    count = (
        op.get_bind()
        .execute(
            text(
                "SELECT count(*) FROM plan_releases "
                "WHERE source_system IS DISTINCT FROM 'acumatica'"
            )
        )
        .scalar_one()
    )
    if count:
        raise RuntimeError(
            "cannot downgrade 0061_plan_release_source_system: "
            f"{count} plan_releases row{'s' if count != 1 else ''} "
            "have a source_system other than 'acumatica'; "
            "move those releases before downgrading"
        )
    op.drop_constraint(_CONSTRAINT_NAME, "plan_releases")
    op.drop_column("plan_releases", "source_system")
