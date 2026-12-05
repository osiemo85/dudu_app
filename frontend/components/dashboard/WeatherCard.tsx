"use client";

import Link from "next/link";
import { useLanguage } from "../LanguageProvider";
import { Icon } from "../Icon";

// PLACEHOLDER: fixed sample values so the layout can be reviewed. No weather
// service is connected. Replace with a typed /api/v1 weather endpoint later and
// keep the "simulated" label until real, dated observations are wired in.
const PLACEHOLDER_WEATHER = {
  condition: ["Partly cloudy", "Mawingu kiasi"] as const,
  temperature_c: 24,
  humidity_pct: 68,
  rain_chance_pct: 40,
  wind_kph: 12,
};

export function WeatherCard({ county, area }: { county: string | null; area: string | null }) {
  const { t } = useLanguage();
  const w = PLACEHOLDER_WEATHER;
  const place = [area, county].filter(Boolean).join(", ");

  return (
    <section className="farm-card weather-card" aria-labelledby="weather-heading">
      <div className="farm-card-heading">
        <div>
          <h2 id="weather-heading">{t("Current weather", "Hali ya hewa sasa")}<span className="evidence-chip">{t("Placeholder", "Mfano")}</span></h2>
          <p className="muted-note">
            {place
              ? `${t("For", "Kwa")}: ${place}`
              : t("Add your location to see weather for your area.", "Ongeza eneo lako kuona hali ya hewa ya eneo lako.")}
          </p>
        </div>
        {!place && (
          <Link className="button button-secondary" href="/profile#location">
            {t("Add location", "Ongeza eneo")}<Icon name="arrow" size={16} />
          </Link>
        )}
      </div>

      <div className="weather-now">
        <span className="stat-icon"><Icon name="sun" size={22} /></span>
        <strong className="weather-temp">{place ? `${w.temperature_c}°C` : "—"}</strong>
        <span>{place ? t(...w.condition) : t("Unknown", "Haijulikani")}</span>
      </div>

      <dl className="profile-summary">
        <div><dt>{t("Humidity", "Unyevu")}</dt><dd>{place ? `${w.humidity_pct}%` : "—"}</dd></div>
        <div><dt>{t("Chance of rain", "Uwezekano wa mvua")}</dt><dd>{place ? `${w.rain_chance_pct}%` : "—"}</dd></div>
        <div><dt>{t("Wind", "Upepo")}</dt><dd>{place ? `${w.wind_kph} km/h` : "—"}</dd></div>
        <div><dt>{t("Updated", "Imesasishwa")}</dt><dd>{t("Not live", "Si moja kwa moja")}</dd></div>
      </dl>

      <p className="muted-note">
        {t(
          "Simulated sample values. No weather service is connected yet, so do not use these for planting or spraying decisions.",
          "Takwimu za mfano. Hakuna huduma ya hali ya hewa iliyounganishwa bado, kwa hivyo usizitumie kwa maamuzi ya kupanda au kunyunyizia.",
        )}
      </p>
    </section>
  );
}
