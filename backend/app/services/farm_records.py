"""Ownership, normalisation, filtering and privacy rules for farmer-reported farm data."""
from datetime import UTC, datetime

from fastapi import HTTPException

from app.data_access import farm_repository as repo
from app.data_access.farm_repository import Filters, HECTARE_IN_ACRES
from app.models.farm import (AdminCropRecord, AdminFarmer, AdminLivestockRecord, CropRecord, CropRecordInput,
                             FarmLocationUpdate, FarmProfile, LivestockRecord, LivestockRecordInput, Plot, PlotInput,
                             RecordPage, SeasonOptions, _label)

# Coordinates are kept to 4 decimal places (about 11 m): enough to place a farm,
# without storing the full precision a browser may report.
COORDINATE_DECIMALS = 4
DEFAULT_SEASON_LABELS = ["Long rains", "Short rains", "Dry season", "Irrigated", "Whole year"]

CROP_SORTS = {
    "season": "r.season_year {d}, r.season_label {d}, r.id {d}",
    "crop": "r.crop {d}, r.season_year DESC, r.id DESC",
    "area": "(CASE r.area_unit WHEN 'hectares' THEN r.area_planted * 2.47105 ELSE r.area_planted END) {d}, r.id DESC",
    "harvest": "r.harvest_quantity {d}, r.id DESC",
    "farmer": "u.name {d}, r.season_year DESC, r.id DESC",
    "county": "u.county {d}, r.season_year DESC, r.id DESC",
    "updated": "r.updated_at {d}, r.id {d}",
}
LIVESTOCK_SORTS = {
    "season": "r.season_year {d}, r.season_label {d}, r.id {d}",
    "species": "r.species {d}, r.season_year DESC, r.id DESC",
    "count": "r.head_count {d}, r.id DESC",
    "farmer": "u.name {d}, r.season_year DESC, r.id DESC",
    "county": "u.county {d}, r.season_year DESC, r.id DESC",
    "updated": "r.updated_at {d}, r.id {d}",
}


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def acres(size: float | None, unit: str | None) -> float | None:
    if size is None:
        return None
    return round(size * HECTARE_IN_ACRES if unit == "hectares" else size, 3)


def _order(sorts: dict[str, str], sort: str, order: str) -> str:
    if sort not in sorts:
        raise HTTPException(422, f"Sort by one of: {', '.join(sorts)}.")
    return sorts[sort].format(d="ASC" if order == "asc" else "DESC")


def record_filters(*, user_id: int | None = None, season_label: str | None = None, season_year: int | None = None,
                   county: str | None = None, farmer: str | None = None, name_column: str | None = None,
                   name: str | None = None) -> Filters:
    """Shared season/year/place filters. Season labels are free text, compared case-insensitively."""
    filters = Filters()
    if user_id is not None:
        filters.add("r.user_id = ?", user_id)
    if season_label and season_label.strip():
        filters.add("LOWER(r.season_label) = LOWER(?)", _label(season_label))
    if season_year is not None:
        filters.add("r.season_year = ?", season_year)
    if county and county.strip():
        filters.add("LOWER(u.county) = LOWER(?)", " ".join(county.split()))
    if farmer and farmer.strip():
        filters.add("(LOWER(u.name) LIKE ? OR LOWER(u.email) LIKE ?)", *(f"%{farmer.strip().lower()}%",) * 2)
    if name_column and name and name.strip():
        filters.add(f"LOWER({name_column}) = LOWER(?)", _label(name))
    return filters


# ---- Profile -----------------------------------------------------------------

def get_profile(user_id: int) -> FarmProfile:
    row = repo.profile(user_id)
    if row is None:
        raise HTTPException(404, "Account not found.")
    totals = repo.counts(user_id)
    return FarmProfile(**{key: row[key] for key in ("user_id", "name", "county", "area", "location_source", "latitude",
                                                     "longitude", "accuracy_m", "location_updated_at")},
                       share_coordinates=bool(row["share_coordinates"]),
                       total_land_acres=round(float(totals["total_land_acres"] or 0), 3),
                       plot_count=int(totals["plot_count"]), crop_record_count=int(totals["crop_record_count"]),
                       livestock_record_count=int(totals["livestock_record_count"]))


def save_location(user_id: int, data: FarmLocationUpdate) -> FarmProfile:
    values = data.model_dump()
    if data.latitude is not None:
        values["latitude"] = round(data.latitude, COORDINATE_DECIMALS)
        values["longitude"] = round(data.longitude, COORDINATE_DECIMALS)
    if data.accuracy_m is not None:
        values["accuracy_m"] = round(data.accuracy_m)
    repo.save_location(user_id, values, _now())
    return get_profile(user_id)


# ---- Plots ---------------------------------------------------------------------

def _plot(row: dict) -> Plot:
    return Plot(**row, size_acres=acres(row["size"], row["unit"]))


def list_plots(user_id: int) -> list[Plot]:
    return [_plot(row) for row in repo.plots(user_id)]


def save_plot(user_id: int, data: PlotInput, plot_id: int | None = None) -> Plot:
    values = data.model_dump()
    if plot_id is None:
        plot_id = repo.insert("farm_plots", repo.PLOT_FIELDS, user_id, values, _now())
    elif not repo.update("farm_plots", repo.PLOT_FIELDS, user_id, plot_id, values, _now()):
        raise HTTPException(404, "Plot not found.")
    return next(plot for plot in list_plots(user_id) if plot.id == plot_id)


def delete_row(table: str, user_id: int, row_id: int, label: str) -> None:
    if not repo.delete(table, user_id, row_id):
        raise HTTPException(404, f"{label} not found.")


# ---- Crop records ----------------------------------------------------------------

def _crop(row: dict, admin: bool = False) -> CropRecord:
    model = AdminCropRecord if admin else CropRecord
    fields = set(model.model_fields) - {"area_acres"}
    return model(**{key: row[key] for key in fields if key in row}, area_acres=acres(row["area_planted"], row["area_unit"]))


def save_crop(user_id: int, data: CropRecordInput, record_id: int | None = None) -> CropRecord:
    if data.plot_id is not None and not repo.plot_owned(user_id, data.plot_id):
        raise HTTPException(422, "Choose one of your own plots, or leave the plot empty.")
    values = data.model_dump(mode="json")
    if record_id is None:
        record_id = repo.insert("farm_crop_records", repo.CROP_FIELDS, user_id, values, _now())
    elif not repo.update("farm_crop_records", repo.CROP_FIELDS, user_id, record_id, values, _now()):
        raise HTTPException(404, "Crop record not found.")
    filters = Filters()
    filters.add("r.id = ?", record_id)
    filters.add("r.user_id = ?", user_id)
    return _crop(repo.crop_records(filters, "r.id", 1, 0)[0][0])


def list_crops(filters: Filters, sort: str, order: str, limit: int, offset: int, admin: bool = False) -> RecordPage:
    items, total = repo.crop_records(filters, _order(CROP_SORTS, sort, order), limit, offset)
    return RecordPage(items=[_crop(row, admin) for row in items], total=total)


# ---- Livestock records -----------------------------------------------------------

def _livestock(row: dict, admin: bool = False) -> LivestockRecord:
    model = AdminLivestockRecord if admin else LivestockRecord
    return model(**{key: row[key] for key in model.model_fields if key in row})


def save_livestock(user_id: int, data: LivestockRecordInput, record_id: int | None = None) -> LivestockRecord:
    values = data.model_dump()
    if record_id is None:
        record_id = repo.insert("farm_livestock_records", repo.LIVESTOCK_FIELDS, user_id, values, _now())
    elif not repo.update("farm_livestock_records", repo.LIVESTOCK_FIELDS, user_id, record_id, values, _now()):
        raise HTTPException(404, "Livestock record not found.")
    filters = Filters()
    filters.add("r.id = ?", record_id)
    filters.add("r.user_id = ?", user_id)
    return _livestock(repo.livestock_records(filters, "r.id", 1, 0)[0][0])


def list_livestock(filters: Filters, sort: str, order: str, limit: int, offset: int, admin: bool = False) -> RecordPage:
    items, total = repo.livestock_records(filters, _order(LIVESTOCK_SORTS, sort, order), limit, offset)
    return RecordPage(items=[_livestock(row, admin) for row in items], total=total)


# ---- Admin farmer directory --------------------------------------------------------

def list_farmers(county: str | None, farmer: str | None) -> list[AdminFarmer]:
    with repo.shared_connection():
        return _list_farmers(county, farmer)


def _list_farmers(county: str | None, farmer: str | None) -> list[AdminFarmer]:
    filters = record_filters(county=county, farmer=farmer)
    latest: dict[int, tuple[int, str]] = {}
    for row in repo.latest_seasons():
        key = (int(row["season_year"]), row["season_label"])
        if row["user_id"] not in latest or key > latest[row["user_id"]]:
            latest[row["user_id"]] = key
    head: dict[int, int] = {}
    for row in latest_livestock(repo.livestock_rows(Filters())):
        head[row["user_id"]] = head.get(row["user_id"], 0) + int(row["head_count"])
    result = []
    for row in repo.farmers(filters):
        shared = bool(row["share_coordinates"]) and row["latitude"] is not None
        season = latest.get(row["user_id"])
        result.append(AdminFarmer(
            user_id=row["user_id"], farmer=row["farmer"], email=row["email"], county=row["county"], area=row["area"],
            location_source=row["location_source"],
            # Coordinates leave the farmer's own account only with their explicit sharing choice.
            coordinates=(row["latitude"], row["longitude"]) if shared else None,
            coordinates_shared=shared, total_land_acres=round(float(row["total_land_acres"] or 0), 3),
            plot_count=int(row["plot_count"]), crop_record_count=int(row["crop_record_count"]),
            livestock_record_count=int(row["livestock_record_count"]), total_head=head.get(row["user_id"], 0),
            last_season=f"{season[1]} {season[0]}" if season else None))
    return result


def latest_livestock(records: list[dict]) -> list[dict]:
    """Herds are re-recorded each season; count each farmer's latest record per species, not the sum of seasons."""
    latest: dict[tuple[int, str], dict] = {}
    for row in records:
        key = (row["user_id"], row["species"])
        if key not in latest or (row["season_year"], row["id"]) > (latest[key]["season_year"], latest[key]["id"]):
            latest[key] = row
    return list(latest.values())


def options() -> SeasonOptions:
    values = repo.option_values()
    labels = sorted({*DEFAULT_SEASON_LABELS, *(value for value in values["labels"] if value)}, key=str.lower)
    return SeasonOptions(labels=labels, years=sorted({int(year) for year in values["years"]}, reverse=True),
                         crops=sorted({value for value in values["crops"] if value}, key=str.lower),
                         species=sorted({*("Cattle", "Goats", "Sheep", "Chickens", "Pigs", "Rabbits", "Donkeys", "Camels",
                                           "Ducks", "Bees (hives)", "Fish"),
                                         *(value for value in values["species"] if value)}, key=str.lower),
                         counties=sorted({value for value in values["counties"] if value}, key=str.lower))
