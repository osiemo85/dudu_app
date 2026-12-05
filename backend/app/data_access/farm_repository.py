"""SQL for farmer-reported farm data. Callers enforce ownership and admin access."""
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any

from app.data_access.database import database

_shared: ContextVar[Any] = ContextVar("farm_shared_connection", default=None)


@contextmanager
def shared_connection() -> Iterator[None]:
    """Run every rows()/one() call inside the block on one connection (read-heavy views)."""
    if _shared.get() is not None:
        yield
        return
    with database() as connection:
        token = _shared.set(connection)
        try:
            yield
        finally:
            _shared.reset(token)

HECTARE_IN_ACRES = 2.47105
ACRES_SQL = "CASE {unit} WHEN 'hectares' THEN {size} * 2.47105 ELSE {size} END"

CROP_COLUMNS = ("r.id, r.user_id, r.plot_id, p.name AS plot_name, r.crop, r.variety, r.season_label, r.season_year, "
                "r.planted_on, r.area_planted, r.area_unit, r.harvest_quantity, r.harvest_unit, r.notes, "
                "r.created_at, r.updated_at, u.name AS farmer, u.county, u.area")
LIVESTOCK_COLUMNS = ("r.id, r.user_id, r.species, r.breed, r.head_count, r.season_label, r.season_year, r.purpose, "
                     "r.notes, r.created_at, r.updated_at, u.name AS farmer, u.county, u.area")

CROP_FIELDS = ("plot_id", "crop", "variety", "season_label", "season_year", "planted_on", "area_planted",
               "area_unit", "harvest_quantity", "harvest_unit", "notes")
LIVESTOCK_FIELDS = ("species", "breed", "head_count", "season_label", "season_year", "purpose", "notes")
PLOT_FIELDS = ("name", "size", "unit", "tenure", "notes")


class Filters:
    """Accumulates parameterised WHERE clauses; values never enter SQL text."""
    def __init__(self) -> None:
        self.clauses: list[str] = []
        self.params: list[Any] = []

    def add(self, clause: str, *params: Any) -> None:
        self.clauses.append(clause)
        self.params.extend(params)

    @property
    def sql(self) -> str:
        return f" WHERE {' AND '.join(self.clauses)}" if self.clauses else ""


def rows(query: str, params: tuple | list = ()) -> list[dict]:
    if (connection := _shared.get()) is not None:
        return [dict(row) for row in connection.execute(query, tuple(params)).fetchall()]
    with database() as connection:
        return [dict(row) for row in connection.execute(query, tuple(params)).fetchall()]


def one(query: str, params: tuple | list = ()) -> dict | None:
    if (connection := _shared.get()) is not None:
        row = connection.execute(query, tuple(params)).fetchone()
    else:
        with database() as connection:
            row = connection.execute(query, tuple(params)).fetchone()
    return dict(row) if row else None


# ---- Profile -----------------------------------------------------------------

def profile(user_id: int) -> dict | None:
    return one("""SELECT u.id AS user_id, u.name, u.email, u.county, u.area, f.location_source, f.latitude, f.longitude,
        f.accuracy_m, COALESCE(f.share_coordinates, 0) AS share_coordinates, f.location_updated_at
        FROM users u LEFT JOIN farm_profiles f ON f.user_id = u.id WHERE u.id = ?""", (user_id,))


def save_location(user_id: int, values: dict, now: str) -> None:
    with database() as connection:
        connection.execute("UPDATE users SET county=?, area=? WHERE id=?", (values["county"], values["area"], user_id))
        connection.execute("""INSERT INTO farm_profiles(user_id, location_source, latitude, longitude, accuracy_m,
            share_coordinates, location_updated_at, updated_at) VALUES (?,?,?,?,?,?,?,?)
            ON CONFLICT(user_id) DO UPDATE SET location_source=excluded.location_source, latitude=excluded.latitude,
            longitude=excluded.longitude, accuracy_m=excluded.accuracy_m, share_coordinates=excluded.share_coordinates,
            location_updated_at=excluded.location_updated_at, updated_at=excluded.updated_at""",
            (user_id, values["location_source"], values["latitude"], values["longitude"], values["accuracy_m"],
             int(values["share_coordinates"]), now, now))


def counts(user_id: int) -> dict:
    return one(f"""SELECT
        (SELECT COUNT(*) FROM farm_plots WHERE user_id=?) AS plot_count,
        (SELECT COALESCE(SUM({ACRES_SQL.format(unit='unit', size='size')}), 0) FROM farm_plots WHERE user_id=?) AS total_land_acres,
        (SELECT COUNT(*) FROM farm_crop_records WHERE user_id=?) AS crop_record_count,
        (SELECT COUNT(*) FROM farm_livestock_records WHERE user_id=?) AS livestock_record_count""",
        (user_id, user_id, user_id, user_id)) or {}


# ---- Owned rows: plots, crops, livestock ---------------------------------------

def insert(table: str, fields: tuple[str, ...], user_id: int, values: dict, now: str) -> int:
    columns = ("user_id", *fields, "created_at", "updated_at")
    with database() as connection:
        cursor = connection.execute(
            f"INSERT INTO {table}({', '.join(columns)}) VALUES ({', '.join('?' for _ in columns)})",
            (user_id, *(values[name] for name in fields), now, now))
        return int(cursor.lastrowid)


def update(table: str, fields: tuple[str, ...], user_id: int, row_id: int, values: dict, now: str) -> bool:
    assignments = ", ".join(f"{name}=?" for name in fields)
    with database() as connection:
        cursor = connection.execute(f"UPDATE {table} SET {assignments}, updated_at=? WHERE id=? AND user_id=?",
                                    (*(values[name] for name in fields), now, row_id, user_id))
        return cursor.rowcount > 0


def delete(table: str, user_id: int, row_id: int) -> bool:
    with database() as connection:
        return connection.execute(f"DELETE FROM {table} WHERE id=? AND user_id=?", (row_id, user_id)).rowcount > 0


def plots(user_id: int) -> list[dict]:
    return rows("SELECT id, name, size, unit, tenure, notes, created_at, updated_at FROM farm_plots WHERE user_id=? ORDER BY name, id", (user_id,))


def plot_owned(user_id: int, plot_id: int) -> bool:
    return one("SELECT 1 AS ok FROM farm_plots WHERE id=? AND user_id=?", (plot_id, user_id)) is not None


def crop_records(filters: Filters, order_by: str, limit: int, offset: int) -> tuple[list[dict], int]:
    base = f" FROM farm_crop_records r JOIN users u ON u.id=r.user_id LEFT JOIN farm_plots p ON p.id=r.plot_id{filters.sql}"
    total = one(f"SELECT COUNT(*) AS n{base}", filters.params)["n"]
    items = rows(f"SELECT {CROP_COLUMNS}{base} ORDER BY {order_by} LIMIT ? OFFSET ?", [*filters.params, limit, offset])
    return items, int(total)


def livestock_records(filters: Filters, order_by: str, limit: int, offset: int) -> tuple[list[dict], int]:
    base = f" FROM farm_livestock_records r JOIN users u ON u.id=r.user_id{filters.sql}"
    total = one(f"SELECT COUNT(*) AS n{base}", filters.params)["n"]
    items = rows(f"SELECT {LIVESTOCK_COLUMNS}{base} ORDER BY {order_by} LIMIT ? OFFSET ?", [*filters.params, limit, offset])
    return items, int(total)


def farmers(filters: Filters) -> list[dict]:
    plot_acres = ACRES_SQL.format(unit="unit", size="size")
    return rows(f"""SELECT u.id AS user_id, u.name AS farmer, u.email, u.county, u.area, f.location_source,
        f.latitude, f.longitude, COALESCE(f.share_coordinates, 0) AS share_coordinates,
        (SELECT COUNT(*) FROM farm_plots WHERE user_id=u.id) AS plot_count,
        (SELECT COALESCE(SUM({plot_acres}), 0) FROM farm_plots WHERE user_id=u.id) AS total_land_acres,
        (SELECT COUNT(*) FROM farm_crop_records WHERE user_id=u.id) AS crop_record_count,
        (SELECT COUNT(*) FROM farm_livestock_records WHERE user_id=u.id) AS livestock_record_count
        FROM users u LEFT JOIN farm_profiles f ON f.user_id=u.id{filters.sql} ORDER BY u.name, u.id""", filters.params)


def latest_seasons() -> list[dict]:
    return rows("""SELECT user_id, season_year, season_label FROM farm_crop_records
        UNION ALL SELECT user_id, season_year, season_label FROM farm_livestock_records""")


def livestock_rows(filters: Filters) -> list[dict]:
    return rows(f"""SELECT r.id, r.user_id, r.species, r.head_count, r.season_year, r.season_label
        FROM farm_livestock_records r JOIN users u ON u.id=r.user_id{filters.sql}""", filters.params)


def option_values() -> dict[str, list]:
    def column(query: str) -> list:
        return [next(iter(row.values())) for row in rows(query)]
    return {
        "labels": column("""SELECT DISTINCT season_label FROM farm_crop_records UNION SELECT DISTINCT season_label FROM farm_livestock_records
            UNION SELECT DISTINCT label FROM seasons"""),
        "years": column("SELECT DISTINCT season_year FROM farm_crop_records UNION SELECT DISTINCT season_year FROM farm_livestock_records"),
        "crops": column("SELECT DISTINCT crop FROM farm_crop_records UNION SELECT DISTINCT name FROM crops"),
        "species": column("SELECT DISTINCT species FROM farm_livestock_records"),
        "counties": column("SELECT DISTINCT county FROM users WHERE county IS NOT NULL UNION SELECT DISTINCT name FROM counties"),
    }
