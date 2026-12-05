"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  downloadCsv, farmApi, formatHarvest, formatNumber, query,
  type AdminCropRecord, type AdminFarmer, type AdminLivestockRecord, type FarmOptions, type RecordPage,
} from "@/lib/farm";
import { useLanguage } from "../LanguageProvider";
import { Icon } from "../Icon";
import { DataTable, type Column, type SortState } from "./DataTable";
import { SeasonFilters, emptyFilters, useDebounced, type RecordFilters } from "./SeasonFilters";

type View = "crops" | "livestock" | "farmers";
const PAGE = 100;
const views: [View, string, string][] = [
  ["crops", "Crops", "Mazao"],
  ["livestock", "Animals", "Mifugo"],
  ["farmers", "Farmers", "Wakulima"],
];
const farmerCell = (row: { farmer: string; county: string | null; area: string | null }) => (
  <>{row.farmer}<small className="cell-sub">{[row.area, row.county].filter(Boolean).join(", ") || "—"}</small></>
);

const cropColumns: Column<AdminCropRecord>[] = [
  { key: "season", label: "Season", sort: "season", render: (row) => <><strong>{row.season_label}</strong> {row.season_year}</> },
  { key: "farmer", label: "Farmer", sort: "farmer", render: farmerCell },
  { key: "county", label: "County", sort: "county", render: (row) => row.county ?? "—" },
  { key: "crop", label: "Crop", sort: "crop", render: (row) => <>{row.crop}{row.variety && <small className="cell-sub">{row.variety}</small>}</> },
  { key: "area", label: "Area (acres)", sort: "area", numeric: true, render: (row) => (row.area_acres === null ? "—" : formatNumber(row.area_acres, 2)) },
  { key: "harvest", label: "Harvest", sort: "harvest", numeric: true,
    render: (row) => formatHarvest(row.harvest_quantity, row.harvest_unit) },
  { key: "updated", label: "Updated", sort: "updated", render: (row) => new Date(row.updated_at).toLocaleDateString() },
];
const livestockColumns: Column<AdminLivestockRecord>[] = [
  { key: "season", label: "Season", sort: "season", render: (row) => <><strong>{row.season_label}</strong> {row.season_year}</> },
  { key: "farmer", label: "Farmer", sort: "farmer", render: farmerCell },
  { key: "county", label: "County", sort: "county", render: (row) => row.county ?? "—" },
  { key: "species", label: "Animal", sort: "species", render: (row) => <>{row.species}{row.breed && <small className="cell-sub">{row.breed}</small>}</> },
  { key: "count", label: "Number", sort: "count", numeric: true, render: (row) => formatNumber(row.head_count, 0) },
  { key: "purpose", label: "Purpose", render: (row) => row.purpose ?? "—" },
  { key: "updated", label: "Updated", sort: "updated", render: (row) => new Date(row.updated_at).toLocaleDateString() },
];

export function AdminFarmRecords() {
  const { t } = useLanguage();
  const [access, setAccess] = useState<"checking" | "allowed" | "denied">("checking");
  const [view, setView] = useState<View>("crops");
  const [options, setOptions] = useState<FarmOptions | null>(null);
  const [filters, setFilters] = useState<RecordFilters>(emptyFilters);
  const debounced = useDebounced(filters);
  const [sort, setSort] = useState<SortState>({ sort: "season", order: "desc" });
  const [offset, setOffset] = useState(0);
  const [crops, setCrops] = useState<RecordPage<AdminCropRecord> | null>(null);
  const [livestock, setLivestock] = useState<RecordPage<AdminLivestockRecord> | null>(null);
  const [farmers, setFarmers] = useState<AdminFarmer[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/v1/auth/me", { credentials: "include", cache: "no-store" })
      .then(async (response) => response.ok && ((await response.json()) as { role: string }).role === "admin")
      .then((allowed) => {
        setAccess(allowed ? "allowed" : "denied");
        if (allowed) return farmApi<FarmOptions>("/farm/options").then(setOptions);
      })
      .catch(() => setAccess("denied"));
  }, []);

  const params = (limit: number, from: number) => query({
    season_label: debounced.season_label, season_year: debounced.season_year, county: debounced.county,
    farmer: debounced.farmer, [view === "crops" ? "crop" : "species"]: debounced.name,
    sort: sort.sort, order: sort.order, limit, offset: from,
  });

  useEffect(() => {
    if (access !== "allowed") return;
    let active = true;
    const request = view === "farmers"
      ? farmApi<AdminFarmer[]>(`/admin/farm-records/farmers${query({ county: debounced.county, farmer: debounced.farmer })}`).then((data) => active && setFarmers(data))
      : view === "crops"
        ? farmApi<RecordPage<AdminCropRecord>>(`/admin/farm-records/crops${params(PAGE, offset)}`).then((data) => active && setCrops(data))
        : farmApi<RecordPage<AdminLivestockRecord>>(`/admin/farm-records/livestock${params(PAGE, offset)}`).then((data) => active && setLivestock(data));
    request.then(() => active && setError("")).catch((err) => active && setError(err instanceof Error ? err.message : "Could not load records."));
    return () => { active = false; };
    // params is derived from the listed values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [access, view, debounced, sort, offset]);

  function switchView(next: View) {
    setView(next);
    setOffset(0);
    setSort({ sort: next === "farmers" ? "farmer" : "season", order: "desc" });
  }

  async function exportCsv() {
    try {
      if (view === "crops") {
        const data = await farmApi<RecordPage<AdminCropRecord>>(`/admin/farm-records/crops${params(500, 0)}`);
        downloadCsv("crop-records.csv",
          ["season", "year", "farmer", "county", "area", "crop", "variety", "plot", "planted_on", "area_acres", "harvest", "harvest_unit", "evidence"],
          data.items.map((r) => [r.season_label, r.season_year, r.farmer, r.county, r.area, r.crop, r.variety, r.plot_name, r.planted_on,
            r.area_acres, r.harvest_quantity, r.harvest_unit, "farmer_reported"]));
      } else if (view === "livestock") {
        const data = await farmApi<RecordPage<AdminLivestockRecord>>(`/admin/farm-records/livestock${params(500, 0)}`);
        downloadCsv("animal-records.csv", ["season", "year", "farmer", "county", "area", "animal", "breed", "number", "purpose", "evidence"],
          data.items.map((r) => [r.season_label, r.season_year, r.farmer, r.county, r.area, r.species, r.breed, r.head_count, r.purpose, "farmer_reported"]));
      } else if (farmers) {
        downloadCsv("farmers.csv", ["farmer", "county", "area", "location_source", "coordinates_shared", "land_acres", "plots", "crop_records", "animal_records", "animals_latest", "last_season"],
          farmers.map((f) => [f.farmer, f.county, f.area, f.location_source, f.coordinates_shared ? "yes" : "no", f.total_land_acres, f.plot_count,
            f.crop_record_count, f.livestock_record_count, f.total_head, f.last_season]));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not export.");
    }
  }

  if (access === "checking") return <p role="status">{t("Checking administrator access…")}</p>;
  if (access === "denied")
    return (
      <section className="farm-card stack">
        <h1 className="page-title">{t("Administrator access required", "Unahitaji ruhusa ya msimamizi")}</h1>
        <p>{t("Farm records across all farmers are visible only to administrator accounts. Your own records are on your profile.",
          "Rekodi za wakulima wote zinaonekana kwa wasimamizi tu. Rekodi zako ziko kwenye wasifu wako.")}</p>
        <div className="account-page-actions">
          <Link className="button button-primary" href="/profile#crops">{t("My records", "Rekodi zangu")}</Link>
          <Link className="button button-secondary" href="/account/login">{t("Log in")}</Link>
        </div>
      </section>
    );

  const farmerColumns: Column<AdminFarmer>[] = [
    { key: "farmer", label: "Farmer", render: farmerCell },
    { key: "location", label: "Coordinates", render: (row) => row.coordinates
      ? <>{row.coordinates[0].toFixed(4)}, {row.coordinates[1].toFixed(4)}<small className="cell-sub">{row.location_source === "gps" ? t("Device GPS, shared", "GPS, imeshirikiwa") : t("Manual, shared", "Mwenyewe, imeshirikiwa")}</small></>
      : <span className="muted-note">{row.location_source ? t("Not shared", "Haijashirikiwa") : t("None", "Hakuna")}</span> },
    { key: "land", label: "Land (acres)", numeric: true, render: (row) => formatNumber(row.total_land_acres, 2) },
    { key: "crops", label: "Crop records", numeric: true, render: (row) => row.crop_record_count },
    { key: "animals", label: "Animals (latest)", numeric: true, render: (row) => formatNumber(row.total_head, 0) },
    { key: "season", label: "Last season", render: (row) => row.last_season ?? "—" },
  ];
  const page = view === "crops" ? crops : view === "livestock" ? livestock : null;

  return (
    <div className="stack">
      <div className="page-intro">
        <div>
          <p className="eyebrow">{t("ADMINISTRATION", "USIMAMIZI")}</p>
          <h1>{t("Farm records", "Rekodi za mashamba")}</h1>
          <p>{t("Crops, animals and land reported by all farmers. Filter by any season and year.", "Mazao, mifugo na ardhi iliyoripotiwa na wakulima wote. Chuja kwa msimu na mwaka wowote.")}</p>
        </div>
        <Link className="button button-secondary" href="/disease/admin/disease_cases"><Icon name="clipboard" size={18} />{t("Crop health databases", "Hifadhidata za afya ya mazao")}</Link>
      </div>
      <div className="profile-tabs" role="tablist" aria-label={t("Record type", "Aina ya rekodi")}>
        {views.map(([id, en, sw]) => (
          <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => switchView(id)}>{t(en, sw)}</button>
        ))}
      </div>
      <section className="farm-card stack" role="tabpanel">
        <SeasonFilters value={filters} onChange={(next) => { setFilters(next); setOffset(0); }} options={options} admin
          nameLabel={view === "farmers" ? undefined : view === "crops" ? "Crop" : "Animal"}
          names={view === "crops" ? options?.crops : options?.species} />
        {view === "farmers" && (filters.season_label || filters.season_year) && (
          <p className="muted-note">{t("Season filters apply to the Crops and Animals tables.", "Vichujio vya msimu vinatumika kwa jedwali la Mazao na Mifugo.")}</p>
        )}
        {error && <p className="account-page-feedback" role="alert">{error}</p>}
        {view === "crops" && crops && (
          <DataTable caption="Crop records, all farmers" columns={cropColumns} rows={crops.items} rowKey={(row) => row.id} sort={sort}
            onSort={(next) => { setSort(next); setOffset(0); }} empty={t("No crop records match these filters.", "Hakuna rekodi zinazolingana.")} />
        )}
        {view === "livestock" && livestock && (
          <DataTable caption="Animal records, all farmers" columns={livestockColumns} rows={livestock.items} rowKey={(row) => row.id} sort={sort}
            onSort={(next) => { setSort(next); setOffset(0); }} empty={t("No animal records match these filters.", "Hakuna rekodi zinazolingana.")} />
        )}
        {view === "farmers" && farmers && (
          <DataTable caption="Farmers" columns={farmerColumns} rows={farmers} rowKey={(row) => row.user_id}
            empty={t("No farmers match these filters.", "Hakuna wakulima wanaolingana.")} />
        )}
        <div className="table-footer">
          <span className="muted-note">
            {page ? `${page.total === 0 ? 0 : offset + 1}–${Math.min(offset + PAGE, page.total)} ${t("of", "kati ya")} ${page.total}` : farmers ? `${farmers.length} ${t("farmers", "wakulima")}` : ""}
            {" · "}{t("Farmer-reported records. Not verified by an extension officer or official census.", "Rekodi zilizoripotiwa na wakulima. Hazijathibitishwa na afisa ugani au sensa rasmi.")}
          </span>
          <div className="account-page-actions">
            {page && offset > 0 && <button type="button" className="button button-secondary" onClick={() => setOffset(Math.max(0, offset - PAGE))}>{t("Previous", "Iliyotangulia")}</button>}
            {page && offset + PAGE < page.total && <button type="button" className="button button-secondary" onClick={() => setOffset(offset + PAGE)}>{t("Next", "Inayofuata")}</button>}
            <button type="button" className="button button-secondary" onClick={exportCsv}><Icon name="download" size={18} />{t("Export CSV", "Pakua CSV")}</button>
          </div>
        </div>
      </section>
    </div>
  );
}
