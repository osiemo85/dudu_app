import { discardBody } from "./http";

/** Typed browser contract for /api/v1/farm, /api/v1/admin/farm-records and /api/v1/dashboard. */
export type LandUnit = "acres" | "hectares";
export type Tenure = "owned" | "leased" | "family" | "communal" | "other";
export type LocationSource = "manual" | "gps";

export type FarmProfile = {
  user_id: number;
  name: string;
  county: string | null;
  area: string | null;
  location_source: LocationSource | null;
  latitude: number | null;
  longitude: number | null;
  accuracy_m: number | null;
  share_coordinates: boolean;
  location_updated_at: string | null;
  total_land_acres: number;
  plot_count: number;
  crop_record_count: number;
  livestock_record_count: number;
  evidence_status: "farmer_reported";
  note: string;
};

export type FarmLocationUpdate = {
  county: string | null;
  area: string | null;
  location_source: LocationSource | null;
  latitude: number | null;
  longitude: number | null;
  accuracy_m: number | null;
  share_coordinates: boolean;
};

export type PlotInput = { name: string; size: number; unit: LandUnit; tenure: Tenure | null; notes: string | null };
export type Plot = PlotInput & { id: number; size_acres: number; created_at: string; updated_at: string };

export type SeasonFields = { season_label: string; season_year: number };

export type CropRecordInput = SeasonFields & {
  crop: string;
  variety: string | null;
  plot_id: number | null;
  planted_on: string | null;
  area_planted: number | null;
  area_unit: LandUnit | null;
  harvest_quantity: number | null;
  harvest_unit: string | null;
  notes: string | null;
};
export type CropRecord = CropRecordInput & {
  id: number;
  plot_name: string | null;
  area_acres: number | null;
  created_at: string;
  updated_at: string;
};

export type LivestockRecordInput = SeasonFields & {
  species: string;
  breed: string | null;
  head_count: number;
  purpose: string | null;
  notes: string | null;
};
export type LivestockRecord = LivestockRecordInput & { id: number; created_at: string; updated_at: string };

export type FarmerRef = { user_id: number; farmer: string; county: string | null; area: string | null };
export type AdminCropRecord = CropRecord & FarmerRef;
export type AdminLivestockRecord = LivestockRecord & FarmerRef;
export type AdminFarmer = FarmerRef & {
  email: string;
  location_source: LocationSource | null;
  coordinates: [number, number] | null;
  coordinates_shared: boolean;
  total_land_acres: number;
  plot_count: number;
  crop_record_count: number;
  livestock_record_count: number;
  total_head: number;
  last_season: string | null;
};

export type RecordPage<T> = { items: T[]; total: number; evidence_status: "farmer_reported"; note: string };

export type FarmOptions = { labels: string[]; years: number[]; crops: string[]; species: string[]; counties: string[] };

export type CountItem = { label: string; value: number; records: number | null };
export type SeasonTrend = {
  season: string;
  season_year: number;
  season_label: string;
  crop_records: number;
  planted_acres: number;
  head_count: number;
};
export type DashboardOverview = {
  scope: "admin" | "user";
  filters: { season_label: string | null; season_year: number | null; county: string | null };
  totals: {
    farmers_reporting: number;
    crop_records: number;
    distinct_crops: number;
    planted_acres: number;
    land_acres: number;
    livestock_head: number;
    disease_cases: number;
    disease_cases_pending: number;
    animal_cases: number;
    saved_plans: number;
    users: number | null;
    admins: number | null;
  };
  mine: {
    land_acres: number;
    plots: number;
    crop_records: number;
    livestock_head: number;
    disease_cases: number;
    animal_cases: number;
    saved_plans: number;
    county: string | null;
    area: string | null;
    location_source: LocationSource | null;
  };
  crops: CountItem[];
  livestock: CountItem[];
  seasons: SeasonTrend[];
  reviewed_diseases: CountItem[];
  disease_status: CountItem[];
  counties: CountItem[] | null;
  evidence: string[];
};

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** JSON request to the FastAPI backend through the Next.js proxy. */
export async function farmApi<T>(path: string, init?: { method?: string; body?: unknown; timeoutMs?: number }): Promise<T> {
  // FormData (file uploads) sets its own multipart Content-Type.
  const json = init?.body !== undefined && !(init.body instanceof FormData);
  const response = await fetch(`/api/v1${path}`, {
    method: init?.method ?? "GET",
    cache: "no-store",
    credentials: "include",
    headers: json ? { "Content-Type": "application/json" } : undefined,
    body: init?.body === undefined ? undefined : json ? JSON.stringify(init.body) : (init.body as FormData),
    signal: AbortSignal.timeout(init?.timeoutMs ?? 15000),
  });
  if (response.status === 204) {
    discardBody(response);
    return undefined as T;
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    let message = "The service could not complete this request. Check the backend connection and try again.";
    if (data && typeof data === "object" && "detail" in data) {
      const detail = (data as { detail: unknown }).detail;
      if (typeof detail === "string") message = detail;
      else if (Array.isArray(detail) && detail[0] && typeof detail[0].msg === "string")
        message = String(detail[0].msg).replace(/^Value error, /, "");
    }
    throw new ApiError(message, response.status);
  }
  return data as T;
}

/** Build a query string, leaving out empty values. */
export function query(params: Record<string, string | number | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params))
    if (value !== null && value !== undefined && String(value).trim() !== "") search.set(key, String(value));
  const text = search.toString();
  return text ? `?${text}` : "";
}

export const blank = (value: string) => value.trim() || null;
export const numberOrNull = (value: string) => (value.trim() === "" ? null : Number(value));
export const formatNumber = (value: number, digits = 1) =>
  value.toLocaleString(undefined, { maximumFractionDigits: digits });

/** Export the visible table so admins can work with it offline. */
export function downloadCsv(filename: string, header: string[], rows: (string | number | null)[][]) {
  const cell = (value: string | number | null) => {
    const text = value === null ? "" : String(value);
    // Neutralise spreadsheet formula injection and quote every cell.
    const safe = typeof value === "string" && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const csv = [header, ...rows].map((row) => row.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: filename });
  link.click();
  URL.revokeObjectURL(url);
}

/** "18 × 90 kg bags" reads better than "18 90 kg bags" when the unit starts with a number. */
export const formatHarvest = (quantity: number | null, unit: string | null) =>
  quantity === null ? "—" : `${formatNumber(quantity, 2)}${unit ? (/^\d/.test(unit) ? ` × ${unit}` : ` ${unit}`) : ""}`;
