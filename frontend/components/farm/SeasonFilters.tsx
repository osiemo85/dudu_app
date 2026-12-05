"use client";

import { useEffect, useId, useState } from "react";
import type { FarmOptions } from "@/lib/farm";
import { useLanguage } from "../LanguageProvider";

export type RecordFilters = {
  season_label: string;
  season_year: string;
  name: string;
  county: string;
  farmer: string;
};
export const emptyFilters: RecordFilters = { season_label: "", season_year: "", name: "", county: "", farmer: "" };

/**
 * One filter row. Season names are free text with suggestions: seasons differ by
 * area, so there is no fixed national list.
 */
export function SeasonFilters({
  value,
  onChange,
  options,
  nameLabel,
  names,
  admin = false,
}: {
  value: RecordFilters;
  onChange: (value: RecordFilters) => void;
  options: FarmOptions | null;
  nameLabel?: string;
  names?: string[];
  admin?: boolean;
}) {
  const { t } = useLanguage();
  const id = useId();
  const set = (patch: Partial<RecordFilters>) => onChange({ ...value, ...patch });
  const active = Object.values(value).some((item) => item.trim());
  return (
    <div className="filter-bar" role="search" aria-label={t("Filter records", "Chuja rekodi")}>
      <label className="field-label">
        {t("Season", "Msimu")}
        <input className="field" list={`${id}-seasons`} value={value.season_label} placeholder={t("Any season", "Msimu wowote")}
          onChange={(event) => set({ season_label: event.target.value })} />
        <datalist id={`${id}-seasons`}>
          {options?.labels.map((label) => <option key={label} value={label} />)}
        </datalist>
      </label>
      <label className="field-label">
        {t("Year", "Mwaka")}
        <select className="field" value={value.season_year} onChange={(event) => set({ season_year: event.target.value })}>
          <option value="">{t("Any year", "Mwaka wowote")}</option>
          {options?.years.map((year) => <option key={year} value={year}>{year}</option>)}
        </select>
      </label>
      {nameLabel && (
        <label className="field-label">
          {t(nameLabel)}
          <input className="field" list={`${id}-names`} value={value.name} placeholder={t("All", "Zote")}
            onChange={(event) => set({ name: event.target.value })} />
          <datalist id={`${id}-names`}>
            {names?.map((name) => <option key={name} value={name} />)}
          </datalist>
        </label>
      )}
      {admin && (
        <>
          <label className="field-label">
            {t("County")}
            <input className="field" list={`${id}-counties`} value={value.county} placeholder={t("All counties", "Kaunti zote")}
              onChange={(event) => set({ county: event.target.value })} />
            <datalist id={`${id}-counties`}>
              {options?.counties.map((county) => <option key={county} value={county} />)}
            </datalist>
          </label>
          <label className="field-label">
            {t("Farmer", "Mkulima")}
            <input className="field" type="search" value={value.farmer} placeholder={t("Name or email", "Jina au barua pepe")}
              onChange={(event) => set({ farmer: event.target.value })} />
          </label>
        </>
      )}
      {active && (
        <button type="button" className="button button-secondary filter-clear" onClick={() => onChange(emptyFilters)}>
          {t("Clear filters", "Futa vichujio")}
        </button>
      )}
    </div>
  );
}

/** Debounce text filters so typing does not fire a request per keystroke. */
export function useDebounced<T>(value: T, delay = 350): T {
  const [current, setCurrent] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setCurrent(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return current;
}
