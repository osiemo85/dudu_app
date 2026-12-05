"use client";

import { useLanguage } from "../LanguageProvider";

export type Bar = { label: string; value: number; detail?: string };

/**
 * Ranked horizontal bars for one series: a single hue, values labelled in text
 * colour, hover/focus tooltip, and a table view so nothing depends on colour or length alone.
 */
export function BarList({
  title,
  unit,
  bars,
  empty,
  format = (value) => value.toLocaleString(undefined, { maximumFractionDigits: 1 }),
}: {
  title: string;
  unit: string;
  bars: Bar[];
  empty: string;
  format?: (value: number) => string;
}) {
  const { t } = useLanguage();
  const max = Math.max(...bars.map((bar) => bar.value), 0);
  return (
    <section className="chart-card" aria-label={t(title)}>
      <header>
        <h3>{t(title)}</h3>
        <span>{t(unit)}</span>
      </header>
      {bars.length === 0 ? (
        <p className="chart-empty">{t(empty)}</p>
      ) : (
        <>
          <ol className="bar-list">
            {bars.map((bar) => {
              const tip = `${bar.label}: ${format(bar.value)} ${t(unit)}${bar.detail ? ` · ${bar.detail}` : ""}`;
              return (
                <li key={bar.label} title={tip} tabIndex={0} aria-label={tip}>
                  <span className="bar-label">{bar.label}</span>
                  <span className="bar-track" aria-hidden="true">
                    <span className="bar-fill" style={{ width: max ? `${Math.max((bar.value / max) * 100, bar.value ? 2 : 0)}%` : 0 }} />
                  </span>
                  <span className="bar-value">{format(bar.value)}</span>
                  {bar.detail && <span className="bar-detail">{bar.detail}</span>}
                </li>
              );
            })}
          </ol>
          <details className="chart-table">
            <summary>{t("Show as table", "Onyesha kama jedwali")}</summary>
            <table className="data-table">
              <thead>
                <tr><th scope="col">{t(title)}</th><th scope="col" className="numeric">{t(unit)}</th><th scope="col">{t("Details", "Maelezo")}</th></tr>
              </thead>
              <tbody>
                {bars.map((bar) => (
                  <tr key={bar.label}><td>{bar.label}</td><td className="numeric">{format(bar.value)}</td><td>{bar.detail ?? "—"}</td></tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </section>
  );
}
