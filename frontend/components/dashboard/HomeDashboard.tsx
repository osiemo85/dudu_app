"use client";

import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { farmApi, formatNumber, query, type DashboardOverview, type FarmOptions } from "@/lib/farm";
import { useLanguage } from "../LanguageProvider";
import { Icon, type IconName } from "../Icon";
import { useDebounced } from "../farm/SeasonFilters";
import { BarList } from "./BarList";
import { WeatherCard } from "./WeatherCard";

type Account = { name: string; role: "user" | "admin" };

const statusLabels: Record<string, [string, string, string]> = {
  pending: ["Awaiting expert review", "Inasubiri mtaalamu", "…"],
  approved: ["Expert approved", "Imeidhinishwa", "✓"],
  rejected: ["Expert rejected", "Imekataliwa", "✕"],
};

function Stat({ icon, label, value, sub, href }: { icon: IconName; label: string; value: string; sub?: string; href?: string }) {
  const body = (
    <>
      <span className="stat-icon"><Icon name={icon} size={20} /></span>
      <span className="stat-label">{label}</span>
      <strong className="stat-value">{value}</strong>
      {sub && <span className="stat-sub">{sub}</span>}
    </>
  );
  return href ? <Link className="stat-tile" href={href}>{body}</Link> : <div className="stat-tile">{body}</div>;
}

export function HomeDashboard({ account }: { account: Account }) {
  const { t } = useLanguage();
  const id = useId();
  const [season, setSeason] = useState("");
  const [year, setYear] = useState("");
  const [county, setCounty] = useState("");
  // Debounce the query value, not a new object on every render. Otherwise each
  // debounce update starts another request and invalidates the pending result.
  const filterQuery = useDebounced(query({ season_label: season, season_year: year, county }));
  const [options, setOptions] = useState<FarmOptions | null>(null);
  const [data, setData] = useState<DashboardOverview | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const admin = account.role === "admin";

  useEffect(() => {
    farmApi<FarmOptions>("/farm/options").then(setOptions).catch(() => setOptions(null));
  }, []);

  useEffect(() => {
    let active = true;
    farmApi<DashboardOverview>(`/dashboard/overview${filterQuery}`)
      .then((overview) => { if (active) { setData(overview); setError(""); } })
      .catch((err) => active && setError(err instanceof Error ? err.message : "Could not load the dashboard."));
    return () => { active = false; };
  }, [filterQuery, retry]);

  const filtered = Boolean(season.trim() || year || county.trim());
  const scopeText = [data?.filters.season_label, data?.filters.season_year, data?.filters.county].filter(Boolean).join(" · ");

  return (
    <div className="dashboard stack">
      <div className="page-intro dashboard-intro">
        <div>
          <p className="eyebrow">{admin ? t("SYSTEM OVERVIEW · ADMINISTRATOR", "MUHTASARI WA MFUMO · MSIMAMIZI") : t("SYSTEM OVERVIEW", "MUHTASARI WA MFUMO")}</p>
          <h1>{t("Hello", "Habari")}, {account.name.split(" ")[0]}</h1>
          <p>{scopeText ? `${t("Showing", "Inaonyesha")}: ${scopeText}` : t("All seasons and years across Duducare.", "Misimu na miaka yote katika Duducare.")}</p>
        </div>
      </div>

      <div className="filter-bar dashboard-filters" role="search" aria-label={t("Dashboard filters", "Vichujio vya dashibodi")}>
        <label className="field-label">
          {t("Season", "Msimu")}
          <input className="field" list={`${id}-seasons`} value={season} placeholder={t("Any season", "Msimu wowote")} onChange={(event) => setSeason(event.target.value)} />
          <datalist id={`${id}-seasons`}>{options?.labels.map((label) => <option key={label} value={label} />)}</datalist>
        </label>
        <label className="field-label">
          {t("Year", "Mwaka")}
          <select className="field" value={year} onChange={(event) => setYear(event.target.value)}>
            <option value="">{t("Any year", "Mwaka wowote")}</option>
            {options?.years.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        {admin && (
          <label className="field-label">
            {t("County")}
            <input className="field" list={`${id}-counties`} value={county} placeholder={t("All counties", "Kaunti zote")} onChange={(event) => setCounty(event.target.value)} />
            <datalist id={`${id}-counties`}>{options?.counties.map((name) => <option key={name} value={name} />)}</datalist>
          </label>
        )}
        {filtered && (
          <button type="button" className="button button-secondary filter-clear" onClick={() => { setSeason(""); setYear(""); setCounty(""); }}>
            {t("Clear filters", "Futa vichujio")}
          </button>
        )}
      </div>

      {error && (
        <div className="account-page-feedback" role="alert">
          {t(error)}
          <button className="button button-secondary" onClick={() => setRetry((value) => value + 1)}>{t("Retry")}</button>
        </div>
      )}
      {!data ? (!error && <p role="status">{t("Loading dashboard…", "Inapakia dashibodi…")}</p>) : (
        <>
          <section aria-label={t("Key figures", "Takwimu kuu")} className="stat-grid">
            <Stat icon="user" label={t("Farmers reporting", "Wakulima walioripoti")} value={formatNumber(data.totals.farmers_reporting, 0)}
              sub={admin && data.totals.users !== null ? `${data.totals.users} ${t("accounts", "akaunti")} · ${data.totals.admins} ${data.totals.admins === 1 ? t("admin", "msimamizi") : t("admins", "wasimamizi")}` : undefined}
              href={admin ? "/admin/farm-records" : undefined} />
            <Stat icon="plant" label={t("Crop records", "Rekodi za mazao")} value={formatNumber(data.totals.crop_records, 0)}
              sub={`${data.totals.distinct_crops} ${t("different crops", "mazao tofauti")}`} />
            <Stat icon="leaf" label={t("Area planted", "Eneo lililopandwa")} value={`${formatNumber(data.totals.planted_acres)} ac`}
              sub={`${formatNumber(data.totals.land_acres)} ${t("acres of land registered", "ekari za ardhi zimesajiliwa")}`} />
            <Stat icon="farm" label={t("Animals (latest count)", "Mifugo (idadi ya karibuni)")} value={formatNumber(data.totals.livestock_head, 0)}
              sub={`${data.livestock.length} ${t("types", "aina")}`} />
            <Stat icon="scan" label={t("Crop disease cases", "Visa vya magonjwa ya mazao")} value={formatNumber(data.totals.disease_cases, 0)}
              sub={`${data.totals.disease_cases_pending} ${t("awaiting review", "zinasubiri ukaguzi")}`} href={admin ? "/disease/admin/disease_cases" : undefined} />
            <Stat icon="clipboard" label={t("Animal health checks", "Ukaguzi wa afya ya mifugo")} value={formatNumber(data.totals.animal_cases, 0)}
              sub={`${data.totals.saved_plans} ${t("saved planting plans", "mipango ya upandaji")}`} />
          </section>

          <div className="farm-weather-row">
          <section className="farm-card my-farm" aria-labelledby="my-farm-heading">
            <div className="farm-card-heading">
              <div>
                <h2 id="my-farm-heading">{t("My farm", "Shamba langu")}</h2>
                <p className="muted-note">
                  {data.mine.county
                    ? `${[data.mine.area, data.mine.county].filter(Boolean).join(", ")}${data.mine.location_source === "gps" ? ` · ${t("GPS saved", "GPS imehifadhiwa")}` : ""}`
                    : t("Add your location so advice and records use the right area.", "Ongeza eneo lako ili ushauri na rekodi zitumie eneo sahihi.")}
                </p>
              </div>
              <Link className="button button-secondary" href={data.mine.county ? "/profile#crops" : "/profile#location"}>
                {data.mine.county ? t("Update records", "Sasisha rekodi") : t("Add location", "Ongeza eneo")}<Icon name="arrow" size={16} />
              </Link>
            </div>
            <dl className="profile-summary">
              <div><dt>{t("Land", "Ardhi")}</dt><dd>{formatNumber(data.mine.land_acres, 2)} ac · {data.mine.plots} {t("plots", "mashamba")}</dd></div>
              <div><dt>{t("Crop records", "Rekodi za mazao")}</dt><dd>{data.mine.crop_records}</dd></div>
              <div><dt>{t("Animals", "Mifugo")}</dt><dd>{formatNumber(data.mine.livestock_head, 0)}</dd></div>
              <div><dt>{t("Health checks", "Ukaguzi wa afya")}</dt><dd>{data.mine.disease_cases + data.mine.animal_cases}</dd></div>
            </dl>
          </section>
          <WeatherCard county={data.mine.county} area={data.mine.area} />
          </div>

          <div className="chart-grid">
            <BarList title="Crops reported" unit="records" empty="No crop records for these filters yet."
              bars={data.crops.map((item) => ({ label: item.label, value: item.records ?? 0, detail: `${formatNumber(item.value)} ac` }))} />
            <BarList title="Animals kept" unit="animals" empty="No animal records for these filters yet."
              bars={data.livestock.map((item) => ({ label: item.label, value: item.value, detail: `${item.records} ${item.records === 1 ? t("farm", "shamba") : t("farms", "mashamba")}` }))} />
            <BarList title="Crop records by season" unit="records" empty="No seasons recorded yet."
              bars={data.seasons.map((item) => ({ label: item.season, value: item.crop_records,
                detail: `${formatNumber(item.planted_acres)} ac · ${formatNumber(item.head_count, 0)} ${t("animals", "mifugo")}` }))} />
            <BarList title="Expert-reviewed diagnoses" unit="cases" empty="No expert-approved diagnoses yet."
              bars={data.reviewed_diseases.map((item) => ({ label: item.label, value: item.value }))} />
            {data.counties && (
              <BarList title="Farmers by county" unit="farmers" empty="No farmers have reported records yet."
                bars={data.counties.map((item) => ({ label: item.label, value: item.value }))} />
            )}
            <section className="chart-card" aria-label={t("Disease case review status", "Hali ya ukaguzi wa visa")}>
              <header><h3>{t("Disease case review status", "Hali ya ukaguzi wa visa")}</h3><span>{t("cases", "visa")}</span></header>
              <ul className="status-list">
                {data.disease_status.map((item) => {
                  const [en, sw, mark] = statusLabels[item.label] ?? [item.label, item.label, "•"];
                  return (
                    <li key={item.label} className={`status-${item.label}`}>
                      <span aria-hidden="true" className="status-mark">{mark}</span>
                      <span>{t(en, sw)}</span>
                      <strong>{formatNumber(item.value, 0)}</strong>
                    </li>
                  );
                })}
              </ul>
              <p className="muted-note">{t("Unreviewed AI possibilities are not counted as diagnoses.", "Uwezekano wa AI ambao haujakaguliwa hauhesabiwi kama utambuzi.")}</p>
            </section>
          </div>

          <section className="tools-section">
            <div className="section-heading">
              <h2>{t("What would you like to do?")}</h2>
            </div>
            <div className="tool-grid">
              {([
                ["/health", "scan", "Health checks", "Crops and animals. Find the right next step.", "gold"],
                ["/planting", "plant", "Plan your planting", "Find crop options for your area and season.", "green"],
                ["/profile#crops", "farm", "Record this season", "Add crops, animals and land to your history.", "rust"],
                ["/chat", "chat", "Chat with an expert", "Choose an expert and keep the conversation going.", "blue"],
              ] as [string, IconName, string, string, string][]).map(([href, icon, title, text, tone]) => (
                <Link className="tool-card" href={href} key={href}>
                  <span className={`tool-icon ${tone}`}><Icon name={icon} size={25} /></span>
                  <h3>{t(title)}</h3>
                  <p>{t(text)}</p>
                  <span className="tool-arrow"><Icon name="arrow" size={18} /></span>
                </Link>
              ))}
            </div>
          </section>

          <section className="panel evidence-note">
            <span className="tool-icon green"><Icon name="book" /></span>
            <h2>{t("About these numbers", "Kuhusu takwimu hizi")}</h2>
            <ul className="evidence-list">
              {data.evidence.map((line) => <li key={line}>{t(line)}</li>)}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
