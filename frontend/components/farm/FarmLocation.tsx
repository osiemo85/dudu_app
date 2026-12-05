"use client";

import { useId, useState, type FormEvent } from "react";
import { blank, farmApi, type FarmOptions, type FarmProfile, type LocationSource } from "@/lib/farm";
import { useLanguage } from "../LanguageProvider";
import { Icon } from "../Icon";

type Coordinates = { latitude: number; longitude: number; accuracy_m: number | null; source: LocationSource };

/**
 * County/area plus optional coordinates. GPS is requested only after the farmer
 * presses the button below the explanation; nothing is saved until they press Save.
 */
export function FarmLocation({
  profile,
  options,
  onSaved,
}: {
  profile: FarmProfile;
  options: FarmOptions | null;
  onSaved: (profile: FarmProfile) => void;
}) {
  const { t } = useLanguage();
  const id = useId();
  const [county, setCounty] = useState(profile.county ?? "");
  const [area, setArea] = useState(profile.area ?? "");
  const [coordinates, setCoordinates] = useState<Coordinates | null>(
    profile.latitude !== null && profile.longitude !== null && profile.location_source
      ? { latitude: profile.latitude, longitude: profile.longitude, accuracy_m: profile.accuracy_m, source: profile.location_source }
      : null,
  );
  const [manualLat, setManualLat] = useState("");
  const [manualLng, setManualLng] = useState("");
  const [manualOpen, setManualOpen] = useState(false);
  const [share, setShare] = useState(profile.share_coordinates);
  const [locating, setLocating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "status" | "alert"; text: string } | null>(null);

  function locate() {
    setMessage(null);
    if (!("geolocation" in navigator)) {
      setMessage({ kind: "alert", text: t("This browser cannot share a location. Enter your county and area, or type coordinates manually.", "Kivinjari hiki hakiwezi kutoa eneo. Andika kaunti na eneo, au weka viwianishi mwenyewe.") });
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setCoordinates({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy_m: position.coords.accuracy ?? null,
          source: "gps",
        });
        setLocating(false);
        setMessage({ kind: "status", text: t("Location found. Check it, then press Save location.", "Eneo limepatikana. Likague, kisha bonyeza Hifadhi eneo.") });
      },
      (error) => {
        setLocating(false);
        setMessage({
          kind: "alert",
          text: error.code === error.PERMISSION_DENIED
            ? t("Location permission was declined. You can still enter your county, area and coordinates manually.", "Ruhusa ya eneo imekataliwa. Bado unaweza kuandika kaunti, eneo na viwianishi mwenyewe.")
            : t("Your location could not be found. Try again outdoors, or enter it manually.", "Eneo lako halikupatikana. Jaribu tena ukiwa nje, au liandike mwenyewe."),
        });
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 },
    );
  }

  function useManual() {
    const latitude = Number(manualLat);
    const longitude = Number(manualLng);
    if (!manualLat.trim() || !manualLng.trim() || !Number.isFinite(latitude) || !Number.isFinite(longitude)
      || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
      setMessage({ kind: "alert", text: t("Enter a latitude between -90 and 90 and a longitude between -180 and 180.", "Weka latitudo kati ya -90 na 90 na longitudo kati ya -180 na 180.") });
      return;
    }
    setCoordinates({ latitude, longitude, accuracy_m: null, source: "manual" });
    setManualOpen(false);
    setMessage({ kind: "status", text: t("Coordinates added. Press Save location to keep them.", "Viwianishi vimeongezwa. Bonyeza Hifadhi eneo kuvihifadhi.") });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const saved = await farmApi<FarmProfile>("/farm/location", {
        method: "PUT",
        body: {
          county: blank(county),
          area: blank(area),
          location_source: coordinates?.source ?? null,
          latitude: coordinates?.latitude ?? null,
          longitude: coordinates?.longitude ?? null,
          accuracy_m: coordinates?.accuracy_m ?? null,
          share_coordinates: Boolean(coordinates) && share,
        },
      });
      onSaved(saved);
      setMessage({ kind: "status", text: t("Location saved.", "Eneo limehifadhiwa.") });
      window.dispatchEvent(new Event("account-changed"));
    } catch (error) {
      setMessage({ kind: "alert", text: error instanceof Error ? error.message : t("Could not save location.") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="farm-card stack" onSubmit={save} aria-busy={busy}>
      <div className="farm-card-heading">
        <h2>{t("Farm location", "Eneo la shamba")}</h2>
        {profile.location_updated_at && (
          <span className="evidence-chip">{t("Updated", "Imesasishwa")} {new Date(profile.location_updated_at).toLocaleDateString()}</span>
        )}
      </div>
      <div className="form-grid">
        <label className="field-label">
          {t("County")}
          <input className="field" list={`${id}-counties`} value={county} maxLength={100} autoComplete="address-level1"
            onChange={(event) => setCounty(event.target.value)} disabled={busy} />
          <datalist id={`${id}-counties`}>
            {options?.counties.map((name) => <option key={name} value={name} />)}
          </datalist>
        </label>
        <label className="field-label">
          {t("Area / ward / village", "Eneo / wadi / kijiji")}
          <input className="field" value={area} maxLength={100} autoComplete="address-level2"
            onChange={(event) => setArea(event.target.value)} disabled={busy} />
        </label>
      </div>

      <div className="location-gps">
        <p className="page-description">
          {t(
            "Optional: add your farm's position. Your browser will ask permission first. We keep it rounded to about 10 m and use it only for your profile and records. It stays private unless you choose to share it below.",
            "Si lazima: ongeza mahali shamba lako lilipo. Kivinjari kitaomba ruhusa kwanza. Tunalihifadhi kwa usahihi wa takriban mita 10 na kulitumia kwa wasifu na rekodi zako tu. Linabaki faragha usipochagua kulishiriki hapa chini.",
          )}
        </p>
        <div className="account-page-actions">
          <button type="button" className="button button-secondary" onClick={locate} disabled={locating || busy}>
            <Icon name="pin" size={18} />
            {locating ? t("Finding location…", "Inatafuta eneo…") : t("Use my current location", "Tumia eneo langu la sasa")}
          </button>
          <button type="button" className="button button-secondary" onClick={() => setManualOpen((open) => !open)}
            aria-expanded={manualOpen} disabled={busy}>
            {t("Enter coordinates manually", "Weka viwianishi mwenyewe")}
          </button>
        </div>
        {manualOpen && (
          <div className="form-grid manual-coordinates">
            <label className="field-label">
              {t("Latitude", "Latitudo")}
              <input className="field" inputMode="decimal" value={manualLat} placeholder="-0.3712" onChange={(event) => setManualLat(event.target.value)} />
            </label>
            <label className="field-label">
              {t("Longitude", "Longitudo")}
              <input className="field" inputMode="decimal" value={manualLng} placeholder="35.9399" onChange={(event) => setManualLng(event.target.value)} />
            </label>
            <button type="button" className="button button-secondary" onClick={useManual}>{t("Use these coordinates", "Tumia viwianishi hivi")}</button>
          </div>
        )}
        {coordinates ? (
          <div className="coordinate-summary">
            <div>
              <strong>{coordinates.latitude.toFixed(4)}, {coordinates.longitude.toFixed(4)}</strong>
              <span className="evidence-chip">
                {coordinates.source === "gps"
                  ? `${t("From device GPS", "Kutoka GPS ya kifaa")}${coordinates.accuracy_m ? ` · ±${Math.round(coordinates.accuracy_m)} m` : ""}`
                  : t("Entered manually", "Imeandikwa mwenyewe")}
              </span>
            </div>
            <button type="button" className="text-button" onClick={() => { setCoordinates(null); setShare(false); }} disabled={busy}>
              {t("Remove coordinates", "Ondoa viwianishi")}
            </button>
          </div>
        ) : (
          <p className="muted-note">{t("No coordinates saved. County and area are enough to use the app.", "Hakuna viwianishi. Kaunti na eneo vinatosha kutumia programu.")}</p>
        )}
        <label className="check-row">
          <input type="checkbox" checked={share && Boolean(coordinates)} disabled={!coordinates || busy}
            onChange={(event) => setShare(event.target.checked)} />
          <span>
            {t("Share my exact coordinates with administrators and extension staff", "Shiriki viwianishi vyangu kamili na wasimamizi na maafisa ugani")}
            <small>{t("If unticked, they see only your county and area.", "Usipoweka alama, wataona kaunti na eneo lako tu.")}</small>
          </span>
        </label>
      </div>
      <div className="account-page-actions">
        <button className="button button-primary" disabled={busy}>{busy ? t("Saving…", "Inahifadhi…") : t("Save location", "Hifadhi eneo")}</button>
      </div>
      {message && <p className="account-page-feedback" role={message.kind}>{message.text}</p>}
    </form>
  );
}
