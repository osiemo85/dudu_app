"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { blank, farmApi, formatNumber, query, type FarmOptions, type LivestockRecord, type LivestockRecordInput, type RecordPage } from "@/lib/farm";
import { useLanguage } from "../LanguageProvider";
import { Icon } from "../Icon";
import { DataTable, type Column, type SortState } from "./DataTable";
import { SeasonFilters, emptyFilters, useDebounced, type RecordFilters } from "./SeasonFilters";
import { SeasonInputs } from "./CropHistory";

const thisYear = new Date().getFullYear();
type Form = { species: string; breed: string; head_count: string; season_label: string; season_year: string; purpose: string; notes: string };
const emptyForm: Form = { species: "", breed: "", head_count: "", season_label: "", season_year: String(thisYear), purpose: "", notes: "" };
const purposes = ["Dairy", "Meat", "Eggs", "Draught", "Breeding", "Mixed", "Honey", "Wool"];

export function LivestockHistory({ options, onChange }: { options: FarmOptions | null; onChange: () => void }) {
  const { t } = useLanguage();
  const [filters, setFilters] = useState<RecordFilters>(emptyFilters);
  const debounced = useDebounced(filters);
  const [sort, setSort] = useState<SortState>({ sort: "season", order: "desc" });
  const [page, setPage] = useState<RecordPage<LivestockRecord> | null>(null);
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [form, setForm] = useState<Form>(emptyForm);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setPage(await farmApi<RecordPage<LivestockRecord>>(`/farm/livestock${query({
        season_label: debounced.season_label, season_year: debounced.season_year, species: debounced.name,
        sort: sort.sort, order: sort.order, limit: 500,
      })}`));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load animal records.");
    }
  }, [debounced, sort]);
  useEffect(() => { queueMicrotask(() => void load()); }, [load]);

  function open(record?: LivestockRecord) {
    setError("");
    setEditing(record ? record.id : "new");
    setForm(record ? {
      species: record.species, breed: record.breed ?? "", head_count: String(record.head_count), season_label: record.season_label,
      season_year: String(record.season_year), purpose: record.purpose ?? "", notes: record.notes ?? "",
    } : { ...emptyForm, season_label: filters.season_label, season_year: filters.season_year || String(thisYear) });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const body: LivestockRecordInput = {
      species: form.species, breed: blank(form.breed), head_count: Number(form.head_count), season_label: form.season_label,
      season_year: Number(form.season_year), purpose: blank(form.purpose), notes: blank(form.notes),
    };
    try {
      await farmApi(editing === "new" ? "/farm/livestock" : `/farm/livestock/${editing}`, { method: editing === "new" ? "POST" : "PUT", body });
      setEditing(null);
      await load();
      onChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(record: LivestockRecord) {
    if (!window.confirm(t(`Delete ${record.species} (${record.season_label} ${record.season_year})?`, `Futa ${record.species} (${record.season_label} ${record.season_year})?`))) return;
    try {
      await farmApi(`/farm/livestock/${record.id}`, { method: "DELETE" });
      await load();
      onChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete.");
    }
  }

  const columns: Column<LivestockRecord>[] = [
    { key: "season", label: "Season", sort: "season", render: (row) => <><strong>{row.season_label}</strong> {row.season_year}</> },
    { key: "species", label: "Animal", sort: "species", render: (row) => <>{row.species}{row.breed && <small className="cell-sub">{row.breed}</small>}</> },
    { key: "count", label: "Number", sort: "count", numeric: true, render: (row) => formatNumber(row.head_count, 0) },
    { key: "purpose", label: "Purpose", render: (row) => row.purpose ?? "—" },
    { key: "actions", label: "Actions", render: (row) => (
      <div className="row-actions">
        <button type="button" className="text-button" onClick={() => open(row)}>{t("Edit", "Hariri")}</button>
        <button type="button" className="text-button danger" onClick={() => remove(row)}>{t("Delete", "Futa")}</button>
      </div>
    ) },
  ];

  return (
    <section className="farm-card stack" aria-labelledby="animals-heading">
      <div className="farm-card-heading">
        <div>
          <h2 id="animals-heading">{t("Animals by season", "Mifugo kwa msimu")}</h2>
          <p className="muted-note">{t("Record how many animals you kept each season. Add a new record when numbers change.", "Andika idadi ya mifugo uliyokuwa nayo kila msimu. Ongeza rekodi mpya idadi ikibadilika.")}</p>
        </div>
        {editing === null && (
          <button type="button" className="button button-primary" onClick={() => open()}>
            <Icon name="plus" size={18} />{t("Add animals", "Ongeza mifugo")}
          </button>
        )}
      </div>
      {editing !== null && (
        <form className="record-form" onSubmit={save} aria-busy={busy}>
          <h3>{editing === "new" ? t("New animal record", "Rekodi mpya ya mifugo") : t("Edit animal record", "Hariri rekodi ya mifugo")}</h3>
          <div className="form-grid">
            <label className="field-label">
              {t("Type of animal", "Aina ya mnyama")}
              <input className="field" required maxLength={40} list="species-suggestions" value={form.species}
                placeholder={t("e.g. Cattle", "mf. Ng'ombe")} onChange={(event) => setForm({ ...form, species: event.target.value })} />
              <datalist id="species-suggestions">{options?.species.map((name) => <option key={name} value={name} />)}</datalist>
            </label>
            <label className="field-label">
              {t("Number", "Idadi")}
              <input className="field" required type="number" min="0" step="1" inputMode="numeric" value={form.head_count}
                onChange={(event) => setForm({ ...form, head_count: event.target.value })} />
            </label>
            <SeasonInputs label={form.season_label} year={form.season_year} options={options}
              onChange={(season_label, season_year) => setForm({ ...form, season_label, season_year })} />
            <label className="field-label">
              {t("Breed (optional)", "Aina/uzao (si lazima)")}
              <input className="field" maxLength={80} value={form.breed} onChange={(event) => setForm({ ...form, breed: event.target.value })} />
            </label>
            <label className="field-label">
              {t("Purpose (optional)", "Matumizi (si lazima)")}
              <input className="field" maxLength={60} list="purpose-suggestions" value={form.purpose}
                onChange={(event) => setForm({ ...form, purpose: event.target.value })} />
              <datalist id="purpose-suggestions">{purposes.map((item) => <option key={item} value={item} />)}</datalist>
            </label>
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
      <SeasonFilters value={filters} onChange={setFilters} options={options} nameLabel="Animal" names={options?.species} />
      {error && <p className="account-page-feedback" role="alert">{error}</p>}
      {page === null ? <p role="status">{t("Please wait…")}</p> : (
        <>
          <DataTable caption="Your animal records" columns={columns} rows={page.items} rowKey={(row) => row.id} sort={sort} onSort={setSort}
            empty={t("No animal records match. Press Add animals to record a season.", "Hakuna rekodi. Bonyeza Ongeza mifugo kuandika msimu.")} />
          <p className="muted-note">{page.total} {t("records", "rekodi")} · {t(page.note)}</p>
        </>
      )}
    </section>
  );
}
