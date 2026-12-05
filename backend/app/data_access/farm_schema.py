"""Additive, seed-free schema for farmer-reported profiles, land, crop and livestock history.

Every row here is a farmer-provided observation. Nothing is verified or simulated.
"""

FARM_SQL = """
CREATE TABLE IF NOT EXISTS farm_profiles (
 user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 location_source TEXT CHECK(location_source IN ('manual','gps')),
 latitude REAL CHECK(latitude BETWEEN -90 AND 90),
 longitude REAL CHECK(longitude BETWEEN -180 AND 180),
 accuracy_m REAL CHECK(accuracy_m >= 0),
 share_coordinates INTEGER NOT NULL DEFAULT 0 CHECK(share_coordinates IN (0,1)),
 location_updated_at TEXT,
 updated_at TEXT NOT NULL,
 CHECK((latitude IS NULL) = (longitude IS NULL))
);
CREATE TABLE IF NOT EXISTS farm_plots (
 id INTEGER PRIMARY KEY,
 user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 name TEXT NOT NULL,
 size REAL NOT NULL CHECK(size > 0),
 unit TEXT NOT NULL CHECK(unit IN ('acres','hectares')),
 tenure TEXT CHECK(tenure IN ('owned','leased','family','communal','other')),
 notes TEXT,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS farm_crop_records (
 id INTEGER PRIMARY KEY,
 user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 plot_id BIGINT REFERENCES farm_plots(id) ON DELETE SET NULL,
 crop TEXT NOT NULL,
 variety TEXT,
 season_label TEXT NOT NULL,
 season_year INTEGER NOT NULL CHECK(season_year BETWEEN 1950 AND 2100),
 planted_on TEXT,
 area_planted REAL CHECK(area_planted > 0),
 area_unit TEXT CHECK(area_unit IN ('acres','hectares')),
 harvest_quantity REAL CHECK(harvest_quantity >= 0),
 harvest_unit TEXT,
 notes TEXT,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS farm_livestock_records (
 id INTEGER PRIMARY KEY,
 user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 species TEXT NOT NULL,
 breed TEXT,
 head_count INTEGER NOT NULL CHECK(head_count >= 0),
 season_label TEXT NOT NULL,
 season_year INTEGER NOT NULL CHECK(season_year BETWEEN 1950 AND 2100),
 purpose TEXT,
 notes TEXT,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS farm_plots_user ON farm_plots(user_id);
CREATE INDEX IF NOT EXISTS farm_crop_records_user ON farm_crop_records(user_id, season_year);
CREATE INDEX IF NOT EXISTS farm_crop_records_season ON farm_crop_records(season_year, season_label);
CREATE INDEX IF NOT EXISTS farm_livestock_records_user ON farm_livestock_records(user_id, season_year);
CREATE INDEX IF NOT EXISTS farm_livestock_records_season ON farm_livestock_records(season_year, season_label);
"""


def initialize_farm_schema(connection, *, postgres: bool) -> None:
    from app.data_access.database import _postgres_script, _split_sql

    translate = _postgres_script if postgres else _split_sql
    for statement in translate(FARM_SQL):
        connection.execute(statement)
