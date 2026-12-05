"""Farmer-reported profile location, land plots, crop and livestock history."""
from alembic import op
from app.data_access.farm_schema import initialize_farm_schema

revision = "20261205_01"
down_revision = "20261126_02"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    initialize_farm_schema(bind.connection.driver_connection, postgres=bind.dialect.name == "postgresql")


def downgrade() -> None:
    # Preserve farmer-reported history rather than dropping data.
    pass
