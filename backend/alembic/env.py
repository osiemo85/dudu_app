from logging.config import fileConfig

from alembic import context
from sqlalchemy import create_engine, pool

from app.core.config import settings


config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

# The demo currently manages its schema with explicit migration operations rather
# than SQLAlchemy ORM metadata. New revisions must declare their operations.
target_metadata = None


def database_url() -> str:
    url = settings.database_url.strip()
    if not url:
        raise RuntimeError("Set DATABASE_URL, or SUPABASE_DATABASE_URL with ENV=prod, before running Alembic.")
    # Use the same psycopg 3 driver as FastAPI for standard Supabase URLs.
    if url.startswith(("postgres://", "postgresql://")):
        return "postgresql+psycopg://" + url.split("://", 1)[1]
    return url


def run_migrations_offline() -> None:
    context.configure(
        url=database_url(),
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    # prepare_threshold=None keeps migrations working through Supabase's transaction pooler.
    connectable = create_engine(database_url(), poolclass=pool.NullPool,
                                connect_args={"prepare_threshold": None} if database_url().startswith("postgresql") else {})
    with connectable.connect() as connection:
        context.configure(connection=connection, target_metadata=target_metadata, compare_type=True)
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
