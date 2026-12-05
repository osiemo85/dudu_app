"""System-wide overview for the home dashboard.

Admins see every aggregate, including users and counties. Farmers see system-wide
crop/livestock/disease aggregates (never another farmer's rows) plus their own summary.
"""
from app.data_access.farm_repository import Filters, one, rows, shared_connection
from app.models.farm import (CountItem, DashboardFilters, DashboardOverview, DashboardTotals, MyFarmSummary,
                             SeasonTrend)
from app.models.user_plans import Account
from app.services import farm_records
from app.services.farm_records import record_filters

CROP_ACRES = "CASE r.area_unit WHEN 'hectares' THEN r.area_planted * 2.47105 ELSE r.area_planted END"
PLOT_ACRES = "CASE p.unit WHEN 'hectares' THEN p.size * 2.47105 ELSE p.size END"


def _num(value) -> float:
    return round(float(value or 0), 2)


def _county_only(county: str | None) -> Filters:
    return record_filters(county=county)


def overview(account: Account, season_label: str | None, season_year: int | None, county: str | None) -> DashboardOverview:
    # About a dozen read queries: one pooled connection instead of one connection each.
    with shared_connection():
        return _overview(account, season_label, season_year, county)


def _overview(account: Account, season_label: str | None, season_year: int | None, county: str | None) -> DashboardOverview:
    admin = account.role == "admin"
    seasonal = record_filters(season_label=season_label, season_year=season_year, county=county)
    crop_from = f" FROM farm_crop_records r JOIN users u ON u.id=r.user_id{seasonal.sql}"
    livestock_from = f" FROM farm_livestock_records r JOIN users u ON u.id=r.user_id{seasonal.sql}"

    crop_totals = one(f"SELECT COUNT(*) AS n, COUNT(DISTINCT r.crop) AS crops, COALESCE(SUM({CROP_ACRES}), 0) AS acres{crop_from}",
                      seasonal.params)
    farmers = one(f"SELECT COUNT(*) AS n FROM (SELECT r.user_id{crop_from} UNION SELECT r.user_id{livestock_from}) reporting",
                  [*seasonal.params, *seasonal.params])
    place = _county_only(county)
    land = one(f"SELECT COALESCE(SUM({PLOT_ACRES}), 0) AS acres FROM farm_plots p JOIN users u ON u.id=p.user_id{place.sql}",
               place.params)
    herd = farm_records.latest_livestock(rows(
        f"SELECT r.id, r.user_id, r.species, r.head_count, r.season_year{livestock_from}", seasonal.params))

    crops = [CountItem(label=row["crop"], value=_num(row["acres"]), records=int(row["n"])) for row in rows(
        f"SELECT r.crop, COUNT(*) AS n, COALESCE(SUM({CROP_ACRES}), 0) AS acres{crop_from} GROUP BY r.crop", seasonal.params)]
    crops.sort(key=lambda item: (-(item.records or 0), -item.value, item.label))
    species: dict[str, list[int]] = {}
    for row in herd:
        totals = species.setdefault(row["species"], [0, 0])
        totals[0] += int(row["head_count"])
        totals[1] += 1
    livestock = sorted((CountItem(label=name, value=head, records=farms) for name, (head, farms) in species.items()),
                       key=lambda item: (-item.value, item.label))

    trend_rows: dict[tuple[int, str], SeasonTrend] = {}
    def trend(year, label) -> SeasonTrend:
        key = (int(year), label)
        if key not in trend_rows:
            trend_rows[key] = SeasonTrend(season=f"{label} {year}", season_year=int(year), season_label=label,
                                          crop_records=0, planted_acres=0, head_count=0)
        return trend_rows[key]
    for row in rows(f"""SELECT r.season_year, r.season_label, COUNT(*) AS n, COALESCE(SUM({CROP_ACRES}), 0) AS acres{crop_from}
            GROUP BY r.season_year, r.season_label""", seasonal.params):
        item = trend(row["season_year"], row["season_label"])
        item.crop_records, item.planted_acres = int(row["n"]), _num(row["acres"])
    for row in rows(f"SELECT r.season_year, r.season_label, COALESCE(SUM(r.head_count), 0) AS head{livestock_from} GROUP BY r.season_year, r.season_label",
                    seasonal.params):
        trend(row["season_year"], row["season_label"]).head_count = int(row["head"])
    seasons = sorted(trend_rows.values(), key=lambda item: (item.season_year, item.season_label))[-12:]

    # Disease cases carry their own free-text season, so only the county filter applies to them.
    case_filter = Filters()
    if county and county.strip():
        case_filter.add("LOWER(c.county) = LOWER(?)", " ".join(county.split()))
    status = {row["expert_approval"]: int(row["n"]) for row in rows(
        f"SELECT c.expert_approval, COUNT(*) AS n FROM disease_cases c{case_filter.sql} GROUP BY c.expert_approval", case_filter.params)}
    reviewed_filter = Filters()
    reviewed_filter.clauses, reviewed_filter.params = [*case_filter.clauses, "c.expert_approval = 'approved'"], list(case_filter.params)
    reviewed = [CountItem(label=row["common_name"], value=int(row["n"])) for row in rows(
        f"""SELECT d.common_name, COUNT(*) AS n FROM disease_cases c JOIN diseases d ON d.id=c.reviewed_disease_id{reviewed_filter.sql}
        GROUP BY d.common_name ORDER BY n DESC, d.common_name LIMIT 8""", reviewed_filter.params)]
    other = one("""SELECT (SELECT COUNT(*) FROM animal_cases) AS animal_cases, (SELECT COUNT(*) FROM saved_plans) AS saved_plans,
        (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM users WHERE role='admin') AS admins""")

    totals = DashboardTotals(
        farmers_reporting=int(farmers["n"]), crop_records=int(crop_totals["n"]), distinct_crops=int(crop_totals["crops"]),
        planted_acres=_num(crop_totals["acres"]), land_acres=_num(land["acres"]),
        livestock_head=sum(int(row["head_count"]) for row in herd), disease_cases=sum(status.values()),
        disease_cases_pending=status.get("pending", 0), animal_cases=int(other["animal_cases"]),
        saved_plans=int(other["saved_plans"]),
        users=int(other["users"]) if admin else None, admins=int(other["admins"]) if admin else None)

    counties = None
    if admin:
        counties = [CountItem(label=row["county"] or "Not set", value=int(row["n"])) for row in rows(
            f"""SELECT u.county, COUNT(DISTINCT reporting.user_id) AS n FROM (SELECT r.user_id{crop_from}
            UNION SELECT r.user_id{livestock_from}) reporting JOIN users u ON u.id=reporting.user_id
            GROUP BY u.county ORDER BY n DESC""", [*seasonal.params, *seasonal.params])]

    return DashboardOverview(
        scope="admin" if admin else "user",
        filters=DashboardFilters(season_label=season_label or None, season_year=season_year, county=county or None),
        totals=totals, mine=_mine(account), crops=crops[:10], livestock=livestock[:10], seasons=seasons,
        reviewed_diseases=reviewed,
        disease_status=[CountItem(label=name, value=status.get(name, 0)) for name in ("pending", "approved", "rejected")],
        counties=counties,
        evidence=[
            "Crop, land and livestock figures are farmer-reported and unverified.",
            "Livestock totals use each farmer's latest record per species, so herds are not double-counted across seasons.",
            "Diagnosis counts include only expert-reviewed disease cases; unreviewed AI possibilities are excluded.",
            "Season names are entered by farmers and differ by area; they are not one national calendar.",
        ])


def _mine(account: Account) -> MyFarmSummary:
    profile = farm_records.get_profile(account.id)
    mine = Filters()
    mine.add("r.user_id = ?", account.id)
    head = sum(int(row["head_count"]) for row in farm_records.latest_livestock(rows(
        f"SELECT r.id, r.user_id, r.species, r.head_count, r.season_year FROM farm_livestock_records r{mine.sql}", mine.params)))
    counts = one("""SELECT (SELECT COUNT(*) FROM disease_cases WHERE user_id=?) AS disease_cases,
        (SELECT COUNT(*) FROM animal_cases WHERE user_id=?) AS animal_cases,
        (SELECT COUNT(*) FROM saved_plans WHERE user_id=?) AS saved_plans""", (account.id,) * 3)
    return MyFarmSummary(land_acres=profile.total_land_acres, plots=profile.plot_count, crop_records=profile.crop_record_count,
                         livestock_head=head, disease_cases=int(counts["disease_cases"]), animal_cases=int(counts["animal_cases"]),
                         saved_plans=int(counts["saved_plans"]), county=profile.county, area=profile.area,
                         location_source=profile.location_source)
