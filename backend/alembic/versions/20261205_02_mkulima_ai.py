"""Mkulima AI knowledge documents and embedded passages."""
from alembic import op
from app.mkulima.schema import initialize_mkulima_schema

revision = "20261205_02"
down_revision = "20261205_01"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    initialize_mkulima_schema(bind.connection.driver_connection, postgres=bind.dialect.name == "postgresql")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS mkulima_chunks")
    op.execute("DROP TABLE IF EXISTS mkulima_documents")
