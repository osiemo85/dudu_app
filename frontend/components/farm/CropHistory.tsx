"use client";

import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import {
  blank, farmApi, formatHarvest, formatNumber, numberOrNull, query,
  type CropRecord, type CropRecordInput, type FarmOptions, type LandUnit, type Plot, type RecordPage,
} from "@/lib/farm";
import { useLanguage } from "../LanguageProvider";
import { Icon } from "../Icon";
import { DataTable, type Column, type SortState } from "./DataTable";
import { SeasonFilters, emptyFilters, useDebounced, type RecordFilters } from "./SeasonFilters";

const thisYear = new Date().getFullYear();

/** Season name is free text with local suggestions; the year is a number. */
export function SeasonInputs({
  label, year, options, onChange,
}: {
  label: string;
  year: string;
  options: FarmOptions | null;
  onChange: (label: string, year: string) => void;
}) {
  const { t } = useLanguage();
  const id = useId();
  return (
    <>
      <label className="field-label">
        {t("Season", "Msimu")}
        <input className="field" required maxLength={60} list={`${id}-seasons`} value={label}
          placeholder={t("e.g. Long rains", "mf. Masika")} onChange={(event) => onChange(event.target.value, year)} />
        <datalist id={`${id}-seasons`}>{options?.labels.map((item) => <option key={item} value={item} />)}</datalist>
        <small className="field-hint">{t("Use the name used in your area.", "Tumia jina linalotumika eneo lako.")}</small>
      </label>
      <label className="field-label">
        {t("Year", "Mwaka")}
        <input className="field" required type="number" min={1950} max={thisYear + 1} value={year}
          onChange={(event) => onChange(label, event.target.value)} />
      </label>
    </>
  );
}

type Form = {
  crop: string; variety: string; plot_id: string; season_label: string; season_year: string; planted_on: string;
  area_planted: string; area_unit: LandUnit; harvest_quantity: string; harvest_unit: string; notes: string;
};
const emptyForm: Form = {
  crop: "", variety: "", plot_id: "", season_label: "", season_year: String(thisYear), planted_on: "",
  area_planted: "", area_unit: "acres", harvest_quantity: "", harvest_unit: "", notes: "",
};

export function CropHistory({ plots, options, onChange }: { plots: Plot[]; options: FarmOptions | null; onChange: () => void }) {
  const { t } = useLanguage();
  const [filters, setFilters] = useState<RecordFilters>(emptyFilters);
  const debounced = useDebounced(filters);
  const [sort, setSort] = useState<SortState>({ sort: "season", order: "desc" });
  const [page, setPage] = useState<RecordPage<CropRecord> | null>(null);
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [form, setForm] = useState<Form>(emptyForm);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setPage(await farmApi<RecordPage<CropRecord>>(`/farm/crops${query({
        season_label: debounced.season_label, season_year: debounced.season_year, crop: debounced.name,
        sort: sort.sort, order: sort.order, limit: 500,
      })}`));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load crop records.");
    }
  }, [debounced, sort]);
  useEffect(() => { queueMicrotask(() => void load()); }, [load]);

  function open(record?: CropRecord) {
    setError("");
    setEditing(record ? record.id : "new");
    setForm(record ? {
      crop: record.crop, variety: record.variety ?? "", plot_id: record.plot_id ? String(record.plot_id) : "",
      season_label: record.season_label, season_year: String(record.season_year), planted_on: record.planted_on ?? "",
      area_planted: record.area_planted?.toString() ?? "", area_unit: record.area_unit ?? "acres",
      harvest_quantity: record.harvest_quantity?.toString() ?? "", harvest_unit: record.harvest_unit ?? "", notes: record.notes ?? "",
    } : { ...emptyForm, season_label: filters.season_label, season_year: filters.season_year || String(thisYear) });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const area = numberOrNull(form.area_planted);
    const harvest = numberOrNull(form.harvest_quantity);
    const body: CropRecordInput = {
      crop: form.crop, variety: blank(form.variety), plot_id: form.plot_id ? Number(form.plot_id) : null,
      season_label: form.season_label, season_year: Number(form.season_year), planted_on: form.planted_on || null,
      area_planted: area, area_unit: area === null ? null : form.area_unit,
      harvest_quantity: harvest, harvest_unit: harvest === null ? null : blank(form.harvest_unit), notes: blank(form.notes),
    };
    try {
      await farmApi(editing === "new" ? "/farm/crops" : `/farm/crops/${editing}`, { method: editing === "new" ? "POST" : "PUT", body });
      setEditing(null);
      await load();
      onChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(record: CropRecord) {
    if (!window.confirm(t(`Delete ${record.crop} (${record.season_label} ${record.season_year})?`, `Futa ${record.crop} (${record.season_label} ${record.season_year})?`))) return;
    try {
      await farmApi(`/farm/crops/${record.id}`, { method: "DELETE" });
      await load();
      onChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete.");
    }
  }

  const columns: Column<CropRecord>[] = [
    { key: "season", label: "Season", sort: "season", render: (row) => <><strong>{row.season_label}</strong> {row.season_year}</> },
    { key: "crop", label: "Crop", sort: "crop", render: (row) => <>{row.crop}{row.variety && <small className="cell-sub">{row.variety}</small>}</> },
    { key: "plot", label: "Plot", render: (row) => row.plot_name ?? "—" },
    { key: "area", label: "Area", sort: "area", numeric: true,
      render: (row) => row.area_planted === null ? "—" : `${formatNumber(row.area_planted, 2)} ${row.area_unit === "hectares" ? "ha" : "ac"}` },
    { key: "harvest", label: "Harvest", sort: "harvest", numeric: true,
      render: (row) => formatHarvest(row.harvest_quantity, row.harvest_unit) },
    { key: "actions", label: "Actions", render: (row) => (
      <div className="row-actions">
        <button type="button" className="text-button" onClick={() => open(row)}>{t("Edit", "Hariri")}</button>
        <button type="button" className="text-button danger" onClick={() => remove(row)}>{t("Delete", "Futa")}</button>
      </div>
    ) },
  ];

  return (
    <section className="farm-card stack" aria-labelledby="crops-heading">
      <div className="farm-card-heading">
        <div>
          <h2 id="crops-heading">{t("Crops by season", "Mazao kwa msimu")}</h2>
          <p className="muted-note">{t("Record what you planted each season to build your farm history.", "Andika ulichopanda kila msimu ili kujenga historia ya shamba lako.")}</p>
        </div>
        {editing === null && (
          <button type="button" className="button button-primary" onClick={() => open()}>
            <Icon name="plus" size={18} />{t("Add crop", "Ongeza zao")}
          </button>
        )}
      </div>
      {editing !== null && (
        <form className="record-form" onSubmit={save} aria-busy={busy}>
          <h3>{editing === "new" ? t("New crop record", "Rekodi mpya ya zao") : t("Edit crop record", "Hariri rekodi ya zao")}</h3>
          <div className="form-grid">
            <label className="field-label">
              {t("Crop", "Zao")}
              <input className="field" required maxLength={60} list="crop-suggestions" value={form.crop}
                onChange={(event) => setForm({ ...form, crop: event.target.value })} />
              <datalist id="crop-suggestions">{options?.crops.map((crop) => <option key={crop} value={crop} />)}</datalist>
            </label>
            <label className="field-label">
              {t("Variety (optional)", "Aina (si lazima)")}
              <input className="field" maxLength={80} value={form.variety} onChange={(event) => setForm({ ...form, variety: event.target.value })} />
            </label>
            <SeasonInputs label={form.season_label} year={form.season_year} options={options}
              onChange={(season_label, season_year) => setForm({ ...form, season_label, season_year })} />
            <label className="field-label">
              {t("Plot (optional)", "Shamba (si lazima)")}
              <select className="field" value={form.plot_id} onChange={(event) => setForm({ ...form, plot_id: event.target.value })}>
                <option value="">{plots.length ? t("Not linked", "Halijaunganishwa") : t("Add land first to link a plot", "Ongeza ardhi kwanza")}</option>
                {plots.map((plot) => <option key={plot.id} value={plot.id}>{plot.name}</option>)}
              </select>
            </label>
            <label className="field-label">
              {t("Planting date (optional)", "Tarehe ya kupanda (si lazima)")}
              <input className="field" type="date" value={form.planted_on} onChange={(event) => setForm({ ...form, planted_on: event.target.value })} />
            </label>
            <div className="field-pair">
              <label className="field-label">
                {t("Area planted", "Eneo lililopandwa")}
                <input className="field" type="number" min="0.01" step="any" inputMode="decimal" value={form.area_planted}
                  onChange={(event) => setForm({ ...form, area_planted: event.target.value })} />
              </label>
              <label className="field-label">
                {t("Unit", "Kipimo")}
                <select className="field" value={form.area_unit} onChange={(event) => setForm({ ...form, area_unit: event.target.value as LandUnit })}>
                  <option value="acres">{t("Acres", "Ekari")}</option>
                  <option value="hectares">{t("Hectares", "Hekta")}</option>
                </select>
              </label>
            </div>
            <div className="field-pair">
              <label className="field-label">
                {t("Harvest (optional)", "Mavuno (si lazima)")}
                <input className="field" type="number" min="0" step="any" inputMode="decimal" value={form.harvest_quantity}
                  onChange={(event) => setForm({ ...form, harvest_quantity: event.target.value })} />
              </label>
              <label className="field-label">
                {t("Harvest unit", "Kipimo cha mavuno")}
                <input className="field" maxLength={30} list="harvest-units" value={form.harvest_unit} required={form.harvest_quantity.trim() !== ""}
                  placeholder="kg" onChange={(event) => setForm({ ...form, harvest_unit: event.target.value })} />
                <datalist id="harvest-units">{["kg", "90 kg bags", "50 kg bags", "tonnes", "crates", "litres"].map((unit) => <option key={unit} value={unit} />)}</datalist>
              </label>
            </div>
            <label className="field-label form-grid-wide">
              {t("Notes (optional)", "Maelezo (si lazima)")}
              <textarea className="field" rows={2} maxLength={1000} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
            </label>
          </div>
          <div className="account-page-actions">
            <button className="button button-primary" disabled={busy}>{busy ? t("Saving…", "Inahifadhi…") : t("Save", "Hifadhi")}</button>
            <button type="button" className="button button-secondary" onClick={() => setEditing(null)} disabled={busy}>{t("Cancel", "Ghairi")}</button>
          </div>
        </form>
      )}
      <SeasonFilters value={filters} onChange={setFilters} options={options} nameLabel="Crop" names={options?.crops} />
      {error && <p className="account-page-feedback" role="alert">{error}</p>}
      {page === null ? <p role="status">{t("Please wait…")}</p> : (
        <>
          <DataTable caption="Your crop records" columns={columns} rows={page.items} rowKey={(row) => row.id} sort={sort} onSort={setSort}
            empty={t("No crop records match. Press Add crop to record a season.", "Hakuna rekodi. Bonyeza Ongeza zao kuandika msimu.")} />
          <p className="muted-note">{page.total} {t("records", "rekodi")} · {t(page.note)}</p>
        </>
      )}
    </section>
  );
}
