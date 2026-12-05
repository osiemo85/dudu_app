"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent, type KeyboardEvent } from "react";
import { farmApi, formatNumber, type FarmOptions, type FarmProfile, type Plot } from "@/lib/farm";
import { useLanguage } from "./LanguageProvider";
import { FarmLocation } from "./farm/FarmLocation";
import { PlotsSection } from "./farm/PlotsSection";
import { CropHistory } from "./farm/CropHistory";
import { LivestockHistory } from "./farm/LivestockHistory";
import { discardBody } from "@/lib/http";

type Account = {
  id: number;
  name: string;
  email: string;
  role: "user" | "admin";
  county: string | null;
  area: string | null;
};

const tabs = [
  ["account", "Account", "Akaunti"],
  ["location", "Location", "Eneo"],
  ["land", "Land", "Ardhi"],
  ["crops", "Crops", "Mazao"],
  ["animals", "Animals", "Mifugo"],
] as const;
type Tab = (typeof tabs)[number][0];

export function ProfilePage() {
  const { t } = useLanguage();
  const [account, setAccount] = useState<Account | null>(null);
  const [profile, setProfile] = useState<FarmProfile | null>(null);
  const [plots, setPlots] = useState<Plot[]>([]);
  const [options, setOptions] = useState<FarmOptions | null>(null);
  const [tab, setTab] = useState<Tab>("account");
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const read = () => {
      const fromHash = window.location.hash.slice(1);
      if (tabs.some(([id]) => id === fromHash)) setTab(fromHash as Tab);
    };
    queueMicrotask(read);
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  const refreshFarm = useCallback(async () => {
    const [nextProfile, nextPlots, nextOptions] = await Promise.all([
      farmApi<FarmProfile>("/farm/profile"),
      farmApi<Plot[]>("/farm/plots"),
      farmApi<FarmOptions>("/farm/options"),
    ]);
    setProfile(nextProfile);
    setPlots(nextPlots);
    setOptions(nextOptions);
  }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const response = await fetch("/api/v1/auth/me", { cache: "no-store", signal: AbortSignal.timeout(10000) });
        if (!response.ok) discardBody(response);
        if (response.status !== 401 && !response.ok) throw Error();
        const user: Account | null = response.ok ? await response.json() : null;
        if (user) await refreshFarm();
        if (active) {
          setAccount(user);
          setName(user?.name || "");
          setError("");
        }
      } catch {
        if (active) setError("Account service unavailable. Please retry.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [retry, refreshFarm]);

  function choose(next: Tab) {
    setTab(next);
    history.replaceState(null, "", `#${next}`);
  }

  function tabKeys(event: KeyboardEvent<HTMLDivElement>) {
    const index = tabs.findIndex(([id]) => id === tab);
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = tabs[(index + step + tabs.length) % tabs.length][0];
    choose(next);
    document.getElementById(`profile-tab-${next}`)?.focus();
  }

  async function saveAccount(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      // Only the name is sent; location is saved from the Location tab.
      const response = await fetch("/api/v1/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() }),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) { discardBody(response); throw Error(); }
      const user: Account = await response.json();
      setAccount(user);
      setName(user.name);
      setSaved(true);
      window.dispatchEvent(new Event("account-changed"));
    } catch {
      setError("Could not save your profile. Please retry.");
    } finally {
      setBusy(false);
    }
  }

  const onFarmChange = () => void refreshFarm().catch(() => setError("Could not refresh your farm summary."));

  return (
    <>
      <div className="page-intro">
        <div>
          <p className="eyebrow">{t("YOUR FARM PROFILE", "WASIFU WA SHAMBA LAKO")}</p>
          <h1>{t("Profile")}</h1>
          <p>{t("Your location, land, crops and animals, season by season.", "Eneo, ardhi, mazao na mifugo yako, msimu kwa msimu.")}</p>
        </div>
      </div>
      {loading ? (
        <p role="status">{t("Please wait…")}</p>
      ) : account && profile ? (
        <div className="profile-layout">
          <dl className="profile-summary" aria-label={t("Farm summary", "Muhtasari wa shamba")}>
            <div><dt>{t("Location", "Eneo")}</dt><dd>{[profile.area, profile.county].filter(Boolean).join(", ") || t("Not set", "Haijawekwa")}</dd></div>
            <div><dt>{t("Land", "Ardhi")}</dt><dd>{formatNumber(profile.total_land_acres, 2)} {t("acres", "ekari")}</dd></div>
            <div><dt>{t("Crop records", "Rekodi za mazao")}</dt><dd>{profile.crop_record_count}</dd></div>
            <div><dt>{t("Animal records", "Rekodi za mifugo")}</dt><dd>{profile.livestock_record_count}</dd></div>
          </dl>
          <div className="profile-tabs" role="tablist" aria-label={t("Profile sections", "Sehemu za wasifu")} onKeyDown={tabKeys}>
            {tabs.map(([id, en, sw]) => (
              <button key={id} id={`profile-tab-${id}`} type="button" role="tab" aria-selected={tab === id}
                aria-controls={`profile-panel-${id}`} tabIndex={tab === id ? 0 : -1} onClick={() => choose(id)}>
                {t(en, sw)}
              </button>
            ))}
          </div>
          <div id={`profile-panel-${tab}`} role="tabpanel" aria-labelledby={`profile-tab-${tab}`}>
            {tab === "account" && (
              <form className="farm-card stack" onSubmit={saveAccount} aria-busy={busy}>
                <h2>{t("Account", "Akaunti")}</h2>
                <label className="field-label">
                  {t("Name")}
                  <input className="field" value={name} autoComplete="name" required maxLength={120} disabled={busy}
                    onChange={(event) => { setName(event.target.value); setSaved(false); }} />
                </label>
                <label className="field-label">
                  {t("Email")}
                  <input className="field" type="email" value={account.email} readOnly />
                </label>
                <p className="page-description">
                  {t("Your county and area are shown to people you chat with; expert locations also appear in the expert directory. Confirm location separately when requesting advice.",
                    "Kaunti na eneo lako vitaonekana kwa watu unaozungumza nao; maeneo ya wataalamu pia yataonekana kwenye orodha yao. Thibitisha eneo unapohitaji ushauri.")}
                </p>
                <div className="account-page-actions">
                  <button className="button button-primary" disabled={busy || !name.trim()}>
                    {busy ? t("Saving…", "Inahifadhi…") : t("Save profile", "Hifadhi wasifu")}
                  </button>
                  {account.role === "admin" && (
                    <>
                      <Link className="button button-secondary" href="/admin/farm-records">{t("Farm records (all farmers)", "Rekodi za mashamba (wakulima wote)")}</Link>
                      <Link className="account-admin-link" href="/disease/admin/disease_cases">{t("Information databases")}</Link>
                    </>
                  )}
                </div>
                {saved && <p className="account-page-feedback" role="status">{t("Profile saved.")}</p>}
              </form>
            )}
            {tab === "location" && <FarmLocation profile={profile} options={options} onSaved={setProfile} />}
            {tab === "land" && <PlotsSection plots={plots} onChange={onFarmChange} />}
            {tab === "crops" && <CropHistory plots={plots} options={options} onChange={onFarmChange} />}
            {tab === "animals" && <LivestockHistory options={options} onChange={onFarmChange} />}
          </div>
          <p className="muted-note">{t(profile.note)}</p>
        </div>
      ) : (
        !error && (
          <section className="account-page-section stack">
            <p>{t("Log in to view your profile.", "Ingia kuona wasifu wako.")}</p>
            <div className="account-page-actions">
              <Link className="button button-primary" href="/account/login">{t("Log in")}</Link>
              <Link className="button button-secondary" href="/account/register">{t("Register")}</Link>
            </div>
          </section>
        )
      )}
      {error && (
        <div className="account-page-feedback" role="alert">
          {t(error)}
          {!account && (
            <button className="button button-secondary" onClick={() => setRetry((value) => value + 1)}>{t("Retry")}</button>
          )}
        </div>
      )}
    </>
  );
}
