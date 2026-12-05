"use client";

import { useState, type FormEvent } from "react";
import { blank, farmApi, formatNumber, type LandUnit, type Plot, type PlotInput, type Tenure } from "@/lib/farm";
import { useLanguage } from "../LanguageProvider";
import { Icon } from "../Icon";

const tenures: [Tenure, string, string][] = [
  ["owned", "Owned", "Inamilikiwa"],
  ["family", "Family land", "Ardhi ya familia"],
  ["leased", "Leased / rented", "Imekodishwa"],
  ["communal", "Communal", "Ya jamii"],
  ["other", "Other", "Nyingine"],
];
const emptyForm = { name: "", size: "", unit: "acres" as LandUnit, tenure: "" as Tenure | "", notes: "" };

export function PlotsSection({ plots, onChange }: { plots: Plot[]; onChange: () => void }) {
  const { t } = useLanguage();
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const total = plots.reduce((sum, plot) => sum + plot.size_acres, 0);

  function open(plot?: Plot) {
    setError("");
    setEditing(plot ? plot.id : "new");
    setForm(plot ? { name: plot.name, size: String(plot.size), unit: plot.unit, tenure: plot.tenure ?? "", notes: plot.notes ?? "" } : emptyForm);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const body: PlotInput = { name: form.name, size: Number(form.size), unit: form.unit, tenure: form.tenure || null, notes: blank(form.notes) };
    try {
      await farmApi<Plot>(editing === "new" ? "/farm/plots" : `/farm/plots/${editing}`, { method: editing === "new" ? "POST" : "PUT", body });
      setEditing(null);
      onChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(plot: Plot) {
    if (!window.confirm(t(`Delete "${plot.name}"? Crop records keep their data but lose the plot link.`, `Futa "${plot.name}"? Rekodi za mazao zitabaki bila kiungo cha shamba hili.`))) return;
    try {
      await farmApi(`/farm/plots/${plot.id}`, { method: "DELETE" });
      onChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete.");
    }
  }

  return (
    <section className="farm-card stack" aria-labelledby="plots-heading">
      <div className="farm-card-heading">
        <div>
          <h2 id="plots-heading">{t("Land", "Ardhi")}</h2>
          <p className="muted-note">
            {plots.length
              ? `${formatNumber(total, 2)} ${t("acres in total", "ekari kwa jumla")} · ${plots.length} ${plots.length === 1 ? t("plot", "shamba") : t("plots", "mashamba")}`
              : t("Add each piece of land you farm.", "Ongeza kila kipande cha ardhi unacholima.")}
          </p>
        </div>
        {editing === null && (
          <button type="button" className="button button-primary" onClick={() => open()}>
            <Icon name="plus" size={18} />{t("Add land", "Ongeza ardhi")}
          </button>
        )}
      </div>
      {editing !== null && (
        <form className="record-form" onSubmit={save} aria-busy={busy}>
          <h3>{editing === "new" ? t("New plot", "Shamba jipya") : t("Edit plot", "Hariri shamba")}</h3>
          <div className="form-grid">
            <label className="field-label">
              {t("Name", "Jina")}
              <input className="field" required maxLength={80} value={form.name} placeholder={t("e.g. Home plot", "mf. Shamba la nyumbani")}
                onChange={(event) => setForm({ ...form, name: event.target.value })} />
            </label>
            <div className="field-pair">
              <label className="field-label">
                {t("Size", "Ukubwa")}
                <input className="field" required type="number" min="0.01" step="any" inputMode="decimal" value={form.size}
                  onChange={(event) => setForm({ ...form, size: event.target.value })} />
              </label>
              <label className="field-label">
                {t("Unit", "Kipimo")}
                <select className="field" value={form.unit} onChange={(event) => setForm({ ...form, unit: event.target.value as LandUnit })}>
                  <option value="acres">{t("Acres", "Ekari")}</option>
                  <option value="hectares">{t("Hectares", "Hekta")}</option>
                </select>
              </label>
            </div>
            <label className="field-label">
              {t("Ownership (optional)", "Umiliki (si lazima)")}
              <select className="field" value={form.tenure} onChange={(event) => setForm({ ...form, tenure: event.target.value as Tenure | "" })}>
                <option value="">{t("Not stated", "Haijaelezwa")}</option>
                {tenures.map(([value, en, sw]) => <option key={value} value={value}>{t(en, sw)}</option>)}
              </select>
            </label>
            <label className="field-label">
              {t("Notes (optional)", "Maelezo (si lazima)")}
              <input className="field" maxLength={1000} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
            </label>
          </div>
          <div className="account-page-actions">
            <button className="button button-primary" disabled={busy}>{busy ? t("Saving…", "Inahifadhi…") : t("Save", "Hifadhi")}</button>
            <button type="button" className="button button-secondary" onClick={() => setEditing(null)} disabled={busy}>{t("Cancel", "Ghairi")}</button>
          </div>
        </form>
      )}
      {error && <p className="account-page-feedback" role="alert">{error}</p>}
      {plots.length > 0 && (
        <ul className="plot-list">
          {plots.map((plot) => (
            <li key={plot.id}>
              <div>
                <strong>{plot.name}</strong>
                <span>
                  {formatNumber(plot.size, 2)} {plot.unit === "acres" ? t("acres", "ekari") : t("hectares", "hekta")}
                  {plot.unit === "hectares" && ` (${formatNumber(plot.size_acres, 2)} ${t("acres", "ekari")})`}
                  {plot.tenure && ` · ${t(...(tenures.find(([value]) => value === plot.tenure)!.slice(1) as [string, string]))}`}
                </span>
                {plot.notes && <small>{plot.notes}</small>}
              </div>
              <div className="row-actions">
                <button type="button" className="text-button" onClick={() => open(plot)}>{t("Edit", "Hariri")}</button>
                <button type="button" className="text-button danger" onClick={() => remove(plot)}>{t("Delete", "Futa")}</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
