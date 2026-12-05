import os
import sqlite3
import re
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any
from urllib.parse import unquote

from app.core.config import settings
from app.data_access.schema import SCHEMA_SQL, SCHEMA_INDEX_SQL, SCHEMA_UPGRADES

try:
    import psycopg
    from psycopg.rows import dict_row
except ImportError:  # Raised with a clear message if DATABASE_URL is configured.
    psycopg = None
    dict_row = None

try:
    from psycopg_pool import ConnectionPool
except ImportError:
    ConnectionPool = None

# Supabase's session-mode pooler caps clients (15 on small projects), and the
# transaction-mode pooler (port 6543) cannot keep prepared statements between
# transactions. Reuse a few connections per process and never auto-prepare.
POSTGRES_OPTIONS = {"prepare_threshold": None}
POOL_MAX_SIZE = max(1, int(os.getenv("DATABASE_POOL_SIZE", "5")))
# Fail fast when every pooled connection is busy. Browsers give up after 10-15 s and the
# abandoned request keeps a worker thread, so a long wait here builds a backlog that
# stalls the whole server (even /health). Callers get a 503 and can retry instead.
POOL_TIMEOUT = max(1.0, float(os.getenv("DATABASE_POOL_TIMEOUT", "5")))
_pools: dict[str, Any] = {}
_pools_lock = threading.Lock()


def _pool(url: str):
    """One lazily opened pool per database URL (tests switch URLs within one process)."""
    with _pools_lock:
        pool = _pools.get(url)
        if pool is None:
            if ConnectionPool is None:
                raise RuntimeError("psycopg_pool is unavailable. Run `uv sync` in backend.")
            pool = ConnectionPool(
                url, min_size=0, max_size=POOL_MAX_SIZE, open=True, timeout=POOL_TIMEOUT,
                # Release idle connections so the server-side client count drops between bursts.
                max_idle=60,
                kwargs={"autocommit": False, **POSTGRES_OPTIONS},
                # Discard connections the pooler or network closed while idle.
                check=ConnectionPool.check_connection,
                name="duducare",
            )
            _pools[url] = pool
        return pool


def close_pools() -> None:
    with _pools_lock:
        for pool in _pools.values():
            pool.close()
        _pools.clear()


# Both backends may be exercised in one process (for example in integration
# tests); selecting a connection must not change which duplicate errors callers catch.
IntegrityError = (sqlite3.IntegrityError, psycopg.IntegrityError) if psycopg else sqlite3.IntegrityError


def _database_kind() -> str:
    url = settings.database_url.strip()
    if url.startswith(("postgres://", "postgresql://")):
        return "postgres"
    if url.startswith("sqlite:///"):
        return "sqlite"
    if not url:
        raise RuntimeError("Set DATABASE_URL for development, or SUPABASE_DATABASE_URL with ENV=prod.")
    raise RuntimeError("Unsupported DATABASE_URL scheme. Use postgresql://, postgres://, or sqlite:///.")


def using_postgres() -> bool:
    return _database_kind() == "postgres"


def _sqlite_path() -> str:
    """Return the path from an explicitly supplied sqlite:/// DATABASE_URL."""
    url = settings.database_url.strip()
    if _database_kind() != "sqlite":
        raise RuntimeError("A sqlite:/// DATABASE_URL is required for SQLite.")
    return unquote(url.removeprefix("sqlite:///"))


def _split_sql(script: str) -> list[str]:
    """Split fixture SQL without breaking quoted text or SQL comments."""
    statements: list[str] = []
    current: list[str] = []
    quote: str | None = None
    line_comment = False
    block_comment = False
    index = 0
    while index < len(script):
        character = script[index]
        following = script[index + 1] if index + 1 < len(script) else ""
        current.append(character)
        if line_comment:
            if character in "\r\n":
                line_comment = False
        elif block_comment:
            if character == "*" and following == "/":
                current.append(following)
                index += 1
                block_comment = False
        elif quote:
            if character == quote:
                if following == quote:
                    current.append(following)
                    index += 1
                else:
                    quote = None
        elif character == "-" and following == "-":
            line_comment = True
        elif character == "/" and following == "*":
            block_comment = True
        elif character in {"'", '"'}:
            quote = character
        elif character == ";":
            statement = "".join(current[:-1]).strip()
            if statement:
                statements.append(statement)
            current = []
        index += 1
    statement = "".join(current).strip()
    if statement:
        statements.append(statement)
    return statements


def _postgres_script(script: str) -> list[str]:
    """Translate the small SQLite-only fixture dialect used by this demo."""
    script = re.sub(r"(?mi)^\s*PRAGMA[^;]*;\s*", "", script)
    script = re.sub(r"\bid\s+INTEGER\s+PRIMARY\s+KEY(?:\s+AUTOINCREMENT)?", "id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY", script, flags=re.I)
    script = re.sub(r"\s+COLLATE\s+NOCASE", "", script, flags=re.I)
    statements = []
    for statement in _split_sql(script):
        idempotent = bool(re.search(r"\bINSERT\s+OR\s+IGNORE\s+INTO\b", statement, re.I))
        statement = re.sub(r"\bINSERT\s+OR\s+IGNORE\s+INTO\b", "INSERT INTO", statement, flags=re.I)
        if idempotent:
            statement += " ON CONFLICT DO NOTHING"
        statements.append(statement)
        insert = re.search(r"\bINSERT\s+INTO\s+([a-z_]\w*)\s*\(([^)]+)\)", statement, re.I)
        if insert and "id" in {column.strip().lower() for column in insert[2].split(",")}:
            # Explicit fixture IDs do not advance PostgreSQL identity sequences.
            # Advance before the next insert can allocate an overlapping ID and
            # silently skip a required record via ON CONFLICT DO NOTHING.
            table = insert[1]
            statements.append(
                f"SELECT setval(pg_get_serial_sequence('{table}', 'id'), "
                f"COALESCE((SELECT MAX(id) FROM {table}), 1), true)"
            )
    return statements


class _PostgresCursor:
    def __init__(self, cursor: Any, lastrowid: int | None = None):
        self._cursor = cursor
        self.lastrowid = lastrowid

    @property
    def rowcount(self) -> int:
        return self._cursor.rowcount

    def fetchone(self):
        return self._cursor.fetchone()

    def fetchall(self):
        return self._cursor.fetchall()


class _PostgresConnection:
    """Compatibility wrapper for existing repositories' SQLite-style calls."""
    def __init__(self, connection: Any):
        self._connection = connection

    def execute(self, query: str, parameters: tuple[Any, ...] = ()) -> _PostgresCursor:
        cursor = self._connection.cursor(row_factory=dict_row)
        capture_insert = bool(re.match(r"(?is)^\s*INSERT\b", query)) and not re.search(r"\bRETURNING\b", query, re.I)
        if capture_insert:
            # Read this insert's actual row, including on tables with no id.
            # LASTVAL() is session-wide: it can be undefined, refer to an older
            # insert, or return an unrelated sequence advanced by a trigger.
            query = query.rstrip().removesuffix(";") + " RETURNING *"
        cursor.execute(query.replace("?", "%s"), parameters)
        lastrowid = None
        if capture_insert:
            inserted = cursor.fetchone()
            if inserted and inserted.get("id") is not None:
                lastrowid = int(inserted["id"])
        return _PostgresCursor(cursor, lastrowid)

    def commit(self) -> None:
        self._connection.commit()

    def close(self) -> None:
        self._connection.close()


def _initialize_schema(connection: Any, *, postgres: bool) -> None:
    """Create/extend empty tables without reading or inserting local fixtures."""
    if postgres:
        tables = {row[0] for row in connection.execute(
            "SELECT table_name FROM information_schema.tables WHERE table_schema=current_schema()"
        )}
    else:
        tables = {row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    if "weather_samples" in tables and "weather_forecasts" not in tables:
        connection.execute("ALTER TABLE weather_samples RENAME TO weather_forecasts")
    translate = _postgres_script if postgres else _split_sql
    for statement in translate(SCHEMA_SQL):
        connection.execute(statement)
    for table, columns in SCHEMA_UPGRADES.items():
        if postgres:
            existing = {row[0] for row in connection.execute(
                "SELECT column_name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=%s", (table,)
            )}
        else:
            existing = {row[1] for row in connection.execute(f"PRAGMA table_info({table})")}
        for column, definition in columns.items():
            if column not in existing:
                connection.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")
    for statement in translate(SCHEMA_INDEX_SQL):
        connection.execute(statement)
    from app.data_access.messaging_schema import initialize_messaging_schema
    initialize_messaging_schema(connection, postgres=postgres)
    from app.data_access.farm_schema import initialize_farm_schema
    initialize_farm_schema(connection, postgres=postgres)
    from app.mkulima.schema import initialize_mkulima_schema
    initialize_mkulima_schema(connection, postgres=postgres)


def _initialize_postgres() -> None:
    if psycopg is None:
        raise RuntimeError("DATABASE_URL is set but psycopg is unavailable. Run `uv sync` in backend.")
    with psycopg.connect(settings.database_url, autocommit=False, **POSTGRES_OPTIONS) as connection:
        if not settings.load_demo_seed:
            _initialize_schema(connection, postgres=True)
            connection.commit()
            return
        # Supabase is storage only. These fixtures remain simulated, editable data.
        for path in (settings.seed_path,):
            for statement in _postgres_script(path.read_text(encoding="utf-8")):
                connection.execute(statement)
        connection.execute("""ALTER TABLE outbreaks ADD COLUMN IF NOT EXISTS latitude REAL, ADD COLUMN IF NOT EXISTS longitude REAL,
            ADD COLUMN IF NOT EXISTS image_path TEXT, ADD COLUMN IF NOT EXISTS expert_approval TEXT NOT NULL DEFAULT 'not_required',
            ADD COLUMN IF NOT EXISTS expert_review_note TEXT, ADD COLUMN IF NOT EXISTS llm_identified INTEGER NOT NULL DEFAULT 0,
            ADD COLUMN IF NOT EXISTS created_at TEXT, ADD COLUMN IF NOT EXISTS image_description TEXT, ADD COLUMN IF NOT EXISTS user_symptoms TEXT""")
        connection.execute("""ALTER TABLE crops ADD COLUMN IF NOT EXISTS category TEXT, ADD COLUMN IF NOT EXISTS description TEXT,
            ADD COLUMN IF NOT EXISTS rain_needed_months INTEGER, ADD COLUMN IF NOT EXISTS rain_needs_notes TEXT,
            ADD COLUMN IF NOT EXISTS rain_needs_source_id BIGINT REFERENCES sources(id)""")
        connection.execute("ALTER TABLE seasons ADD COLUMN IF NOT EXISTS name TEXT, ADD COLUMN IF NOT EXISTS description TEXT")
        connection.execute("ALTER TABLE weather_forecasts ADD COLUMN IF NOT EXISTS area TEXT, ADD COLUMN IF NOT EXISTS rainy_months INTEGER")
        connection.execute("UPDATE seasons SET name=label, description=basis WHERE name IS NULL OR description IS NULL")
        connection.execute("UPDATE crops SET description=summary WHERE description IS NULL")
        connection.execute("UPDATE crops SET category=CASE name WHEN 'Maize' THEN 'Cereal' WHEN 'Sorghum' THEN 'Cereal' WHEN 'Bean' THEN 'Legume' WHEN 'Potato' THEN 'Root' END WHERE category IS NULL")
        connection.execute("""UPDATE crops SET rain_needed_months=CASE name WHEN 'Maize' THEN 4 WHEN 'Bean' THEN 3 WHEN 'Potato' THEN 3 WHEN 'Sorghum' THEN 2 END,
            rain_needs_notes='Fictional duration for testing; not locally validated.' WHERE rain_needed_months IS NULL""")
        for path in (settings.seed_path.parent / "planting_tables.sql",):
            for statement in _postgres_script(path.read_text(encoding="utf-8")):
                connection.execute(statement)
        connection.execute("""ALTER TABLE management_plans ADD COLUMN IF NOT EXISTS source_id BIGINT REFERENCES sources(id),
            ADD COLUMN IF NOT EXISTS rain_needed_months INTEGER, ADD COLUMN IF NOT EXISTS rain_requirement_notes TEXT,
            ADD COLUMN IF NOT EXISTS weeding_count INTEGER, ADD COLUMN IF NOT EXISTS fertility_notes TEXT""")
        connection.execute("""INSERT INTO sources(name, source_date, geographic_scope, evidence_status, limitations)
            VALUES ('Planting management test fixtures', '2025-01-15', 'Selected demonstration areas', 'simulated',
            'Fictional management stages for testing, not locally validated agronomic advice.')
            ON CONFLICT(name, source_date, geographic_scope) DO NOTHING""")
        connection.execute("""UPDATE management_plans SET source_id=(SELECT id FROM sources
            WHERE name='Planting management test fixtures' AND source_date='2025-01-15'
            AND geographic_scope='Selected demonstration areas')
            WHERE source_id IS NULL AND (title LIKE 'Demo plan: %' OR title='Demo management plan')""")
        connection.execute("""ALTER TABLE management_stages ADD COLUMN IF NOT EXISTS start_day_after_planting INTEGER,
            ADD COLUMN IF NOT EXISTS end_day_after_planting INTEGER, ADD COLUMN IF NOT EXISTS timing_notes TEXT,
            ADD COLUMN IF NOT EXISTS activity_type TEXT, ADD COLUMN IF NOT EXISTS weeding_round INTEGER""")
        connection.execute("""CREATE TABLE IF NOT EXISTS stage_treatments (id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
            management_stage_id BIGINT NOT NULL REFERENCES management_stages(id), treatment_type TEXT NOT NULL CHECK(treatment_type IN ('non_chemical','pesticide')),
            name TEXT NOT NULL, timing_notes TEXT, guidance TEXT, source_id BIGINT REFERENCES sources(id), UNIQUE(management_stage_id,treatment_type,name))""")
        connection.execute("ALTER TABLE disease_cases ADD COLUMN IF NOT EXISTS user_id BIGINT")
        for path in (settings.seed_path.parent / "management_enrichment.sql", settings.seed_path.parent / "management_input_examples.sql", settings.seed_path.parent / "user_plans.sql"):
            for statement in _postgres_script(path.read_text(encoding="utf-8")):
                connection.execute(statement)
        connection.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS name TEXT NOT NULL DEFAULT ''")
        connection.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'user'")
        # Explicit fixture IDs must advance identity sequences before API inserts.
        from app.data_access.messaging_schema import initialize_messaging_schema
        initialize_messaging_schema(connection, postgres=True)
        _initialize_schema(connection, postgres=True)
        connection.execute("""DO $$ DECLARE item record; BEGIN FOR item IN SELECT table_name FROM information_schema.columns
            WHERE table_schema='public' AND column_name='id' LOOP EXECUTE format('SELECT setval(pg_get_serial_sequence(%L, %L), COALESCE((SELECT MAX(id) FROM %I),1), true)', item.table_name, 'id', item.table_name); END LOOP; END $$""")
        connection.commit()


def initialize_database() -> None:
    if using_postgres():
        _initialize_postgres()
        return
    sqlite_path = _sqlite_path()
    if sqlite_path != ":memory:":
        Path(sqlite_path).parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(sqlite_path)
    try:
        if not settings.load_demo_seed:
            _initialize_schema(connection, postgres=False)
            connection.commit()
            return
        tables = {row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if "weather_samples" in tables and "weather_forecasts" not in tables:
            connection.execute("ALTER TABLE weather_samples RENAME TO weather_forecasts")
        connection.executescript(settings.seed_path.read_text(encoding="utf-8"))
        existing_columns = {row[1] for row in connection.execute("PRAGMA table_info(outbreaks)")}
        migrations = {
            "latitude": "REAL",
            "longitude": "REAL",
            "image_path": "TEXT",
            "expert_approval": "TEXT NOT NULL DEFAULT 'not_required'",
            "expert_review_note": "TEXT",
            "llm_identified": "INTEGER NOT NULL DEFAULT 0",
            "created_at": "TEXT",
            "image_description": "TEXT",
            "user_symptoms": "TEXT",
        }
        for column, definition in migrations.items():
            if column not in existing_columns:
                connection.execute(f"ALTER TABLE outbreaks ADD COLUMN {column} {definition}")
        # Extend existing records without replacing the tables used by the app.
        crop_columns = {row[1] for row in connection.execute("PRAGMA table_info(crops)")}
        new_crop_rain_column = "rain_needed_months" not in crop_columns
        for table, columns in {
            "seasons": {"name": "TEXT", "description": "TEXT"},
            "crops": {"category": "TEXT", "description": "TEXT", "rain_needed_months": "INTEGER CHECK(rain_needed_months BETWEEN 1 AND 12)", "rain_needs_notes": "TEXT", "rain_needs_source_id": "INTEGER REFERENCES sources(id)"},
            "weather_forecasts": {"area": "TEXT", "rainy_months": "INTEGER CHECK(rainy_months BETWEEN 0 AND 12)"},
        }.items():
            existing = {row[1] for row in connection.execute(f"PRAGMA table_info({table})")}
            for column, definition in columns.items():
                if column not in existing:
                    connection.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")
        connection.execute("UPDATE seasons SET name = label WHERE name IS NULL")
        connection.execute("UPDATE seasons SET description = basis WHERE description IS NULL")
        connection.execute("UPDATE crops SET description = summary WHERE description IS NULL")
        connection.execute("UPDATE crops SET category = CASE name WHEN 'Maize' THEN 'Cereal' WHEN 'Sorghum' THEN 'Cereal' WHEN 'Bean' THEN 'Legume' WHEN 'Potato' THEN 'Root' END WHERE category IS NULL")
        # Fill only missing fields on the known demo crops; preserve contributor edits.
        if new_crop_rain_column:
            connection.execute("UPDATE crops SET rain_needed_months = CASE name WHEN 'Maize' THEN 4 WHEN 'Bean' THEN 3 WHEN 'Potato' THEN 3 WHEN 'Sorghum' THEN 2 END, rain_needs_notes = 'Fictional duration for testing; not locally validated.' WHERE name IN ('Maize', 'Bean', 'Potato', 'Sorghum')")
        # Rename only the original untouched sample suppliers; retain their IDs and links.
        if connection.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='suppliers'").fetchone():
            connection.execute("""
                UPDATE suppliers SET name = (SELECT name || ' Agrovet' FROM areas WHERE id=suppliers.area_id)
                WHERE description='Simulated supplier; no verified stock or contact.'
                  AND name = 'Fictional ' || (SELECT name FROM areas WHERE id=suppliers.area_id) || ' Supplier'
                  AND NOT EXISTS (SELECT 1 FROM suppliers other WHERE other.name =
                    (SELECT name || ' Agrovet' FROM areas WHERE id=suppliers.area_id))
            """)
        connection.executescript((settings.seed_path.parent / "planting_tables.sql").read_text(encoding="utf-8"))
        # Repair the known fixtures from databases initialized before the source
        # link migration was added. Run once and never overwrite edited records.
        connection.execute("CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY)")
        migration = "planting_rain_fixture_sources_v1"
        if not connection.execute("SELECT 1 FROM schema_migrations WHERE name = ?", (migration,)).fetchone():
            connection.execute("""
                UPDATE crops SET rain_needs_source_id = (
                    SELECT id FROM sources WHERE name = 'Planting crop rain test fixtures'
                    AND source_date = '2025-01-15' AND geographic_scope = 'Selected demonstration areas'
                )
                WHERE rain_needs_source_id IS NULL
                  AND rain_needs_notes = 'Fictional duration for testing; not locally validated.'
                  AND ((name = 'Maize' AND rain_needed_months = 4)
                    OR (name = 'Bean' AND rain_needed_months = 3)
                    OR (name = 'Potato' AND rain_needed_months = 3)
                    OR (name = 'Sorghum' AND rain_needed_months = 2))
            """)
            connection.execute("INSERT INTO schema_migrations(name) VALUES (?)", (migration,))
        # Backfill only untouched original fixture suppliers once. Existing
        # contributor-provided contact details are never overwritten.
        migration = "demo_supplier_contacts_v1"
        if not connection.execute("SELECT 1 FROM schema_migrations WHERE name = ?", (migration,)).fetchone():
            connection.execute("""
                UPDATE suppliers SET
                  contact_phone = COALESCE(contact_phone, CASE name
                    WHEN 'Thika Agrovet' THEN '+254 000 000 001'
                    WHEN 'Njoro Agrovet' THEN '+254 000 000 002'
                    WHEN 'Kerugoya Agrovet' THEN '+254 000 000 003'
                    WHEN 'Kangundo Agrovet' THEN '+254 000 000 004' END),
                  contact_email = COALESCE(contact_email, CASE name
                    WHEN 'Thika Agrovet' THEN 'thika@example.invalid'
                    WHEN 'Njoro Agrovet' THEN 'njoro@example.invalid'
                    WHEN 'Kerugoya Agrovet' THEN 'kerugoya@example.invalid'
                    WHEN 'Kangundo Agrovet' THEN 'kangundo@example.invalid' END)
                WHERE name IN ('Thika Agrovet','Njoro Agrovet','Kerugoya Agrovet','Kangundo Agrovet')
                  AND description='Simulated supplier; no verified stock or contact.' AND is_verified=0
            """)
            connection.execute("INSERT INTO schema_migrations(name) VALUES (?)", (migration,))
        # Plans predate source attribution; add it without changing contributor records.
        plan_columns = {row[1] for row in connection.execute("PRAGMA table_info(management_plans)")}
        if "source_id" not in plan_columns:
            connection.execute("ALTER TABLE management_plans ADD COLUMN source_id INTEGER REFERENCES sources(id)")
        connection.execute("INSERT OR IGNORE INTO sources(name,source_date,geographic_scope,evidence_status,limitations) VALUES ('Planting management test fixtures','2025-01-15','Selected demonstration areas','simulated','Fictional management stages for testing, not locally validated agronomic advice.')")
        connection.execute("UPDATE management_plans SET source_id=(SELECT id FROM sources WHERE name='Planting management test fixtures' AND source_date='2025-01-15' AND geographic_scope='Selected demonstration areas') WHERE source_id IS NULL AND (title LIKE 'Demo plan: %' AND overall_notes='Fictional plan for interface testing, dated 2025-01-15. Confirm each step with a local extension officer.' OR title='Demo management plan' AND overall_notes='Fictional steps for testing; consult local extension advice.')")
        for table, columns in {
            "management_plans": {"rain_needed_months": "INTEGER CHECK(rain_needed_months BETWEEN 1 AND 12)", "rain_requirement_notes": "TEXT", "weeding_count": "INTEGER CHECK(weeding_count >= 0)", "fertility_notes": "TEXT"},
            "management_stages": {"start_day_after_planting": "INTEGER", "end_day_after_planting": "INTEGER", "timing_notes": "TEXT", "activity_type": "TEXT", "weeding_round": "INTEGER CHECK(weeding_round > 0)"},
        }.items():
            existing = {row[1] for row in connection.execute(f"PRAGMA table_info({table})")}
            for column, definition in columns.items():
                if column not in existing:
                    connection.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")
        connection.execute("""CREATE TABLE IF NOT EXISTS stage_treatments (
            id INTEGER PRIMARY KEY, management_stage_id INTEGER NOT NULL REFERENCES management_stages(id),
            treatment_type TEXT NOT NULL CHECK(treatment_type IN ('non_chemical','pesticide')),
            name TEXT NOT NULL, timing_notes TEXT, guidance TEXT, source_id INTEGER REFERENCES sources(id),
            UNIQUE(management_stage_id, treatment_type, name))""")
        migration = "management_test_details_v1"
        if not connection.execute("SELECT 1 FROM schema_migrations WHERE name=?", (migration,)).fetchone():
            connection.executescript((settings.seed_path.parent / "management_enrichment.sql").read_text(encoding="utf-8"))
            connection.execute("INSERT INTO schema_migrations(name) VALUES (?)", (migration,))
        migration = "management_demo_harvest_timing_v2"
        if not connection.execute("SELECT 1 FROM schema_migrations WHERE name=?", (migration,)).fetchone():
            connection.execute("""UPDATE management_stages SET
                start_day_after_planting=(SELECT CASE WHEN v.maturity_days IS NOT NULL THEN max(0,v.maturity_days-10) END FROM management_plans p JOIN area_season_varieties av ON av.id=p.area_season_variety_id JOIN varieties v ON v.id=av.variety_id WHERE p.id=management_stages.management_plan_id),
                end_day_after_planting=(SELECT v.maturity_days FROM management_plans p JOIN area_season_varieties av ON av.id=p.area_season_variety_id JOIN varieties v ON v.id=av.variety_id WHERE p.id=management_stages.management_plan_id)
                WHERE stage_name='Harvest' AND start_day_after_planting=90 AND end_day_after_planting=110
                  AND timing_notes='Fictional test timing relative to planting; not field guidance.'
                  AND management_plan_id IN (SELECT id FROM management_plans WHERE rain_requirement_notes='Fictional test duration only; rain distribution and intensity are unknown.')""")
            connection.execute("INSERT INTO schema_migrations(name) VALUES (?)", (migration,))
        migration = "management_input_examples_v1"
        if not connection.execute("SELECT 1 FROM schema_migrations WHERE name=?", (migration,)).fetchone():
            connection.executescript((settings.seed_path.parent / "management_input_examples.sql").read_text(encoding="utf-8"))
            connection.execute("INSERT INTO schema_migrations(name) VALUES (?)", (migration,))
        case_columns = {row[1] for row in connection.execute("PRAGMA table_info(disease_cases)")}
        if "user_id" not in case_columns:
            connection.execute("ALTER TABLE disease_cases ADD COLUMN user_id INTEGER")
        connection.executescript((settings.seed_path.parent / "user_plans.sql").read_text(encoding="utf-8"))
        user_columns = {row[1] for row in connection.execute("PRAGMA table_info(users)")}
        if "name" not in user_columns:
            connection.execute("ALTER TABLE users ADD COLUMN name TEXT NOT NULL DEFAULT ''")
        if "role" not in user_columns:
            connection.execute("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'")
        from app.data_access.messaging_schema import initialize_messaging_schema
        initialize_messaging_schema(connection, postgres=False)
        _initialize_schema(connection, postgres=False)
        connection.commit()
    finally:
        connection.close()


@contextmanager
def database() -> Iterator[Any]:
    if using_postgres():
        if psycopg is None:
            raise RuntimeError("DATABASE_URL is set but psycopg is unavailable. Run `uv sync` in backend.")
        # The pooled connection returns to the pool instead of closing.
        with _pool(settings.database_url).connection() as raw_connection:
            connection = _PostgresConnection(raw_connection)
            try:
                yield connection
                connection.commit()
            except BaseException:
                raw_connection.rollback()
                raise
        return
    connection = sqlite3.connect(_sqlite_path())
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    try:
        yield connection
        connection.commit()
    finally:
        connection.close()

