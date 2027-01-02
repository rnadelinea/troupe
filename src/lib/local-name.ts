import { resolveCityMeta } from "@/lib/city-catalog";
import { openStore } from "@/lib/idb";
import { haversineKm } from "@/lib/travel";

const normName = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\u0e00-\u0e7f]+/g, " ")
    .trim();

export interface LocalPlaceInfo {
  localName: string;
  localAddress: string;
  source: "typed" | "bundled" | "osm";
}

export interface CountryDriverSpec {
  lang: string;
  acceptLanguage: string;
  phrase: string;
  /** True for East Asian scripts whose addresses run largest to smallest */
  largestFirst: boolean;
}

const COUNTRY_SPEC: Record<string, CountryDriverSpec> = {
  Japan: {
    lang: "ja",
    acceptLanguage: "ja",
    phrase: "ここまでお願いします。",
    largestFirst: true,
  },
  "South Korea": {
    lang: "ko",
    acceptLanguage: "ko",
    phrase: "여기로 가 주세요.",
    largestFirst: true,
  },
  Taiwan: {
    lang: "zh-Hant",
    acceptLanguage: "zh-TW,zh-Hant",
    phrase: "請載我到這裡，謝謝。",
    largestFirst: true,
  },
  "Hong Kong": {
    lang: "zh-Hant",
    acceptLanguage: "zh-HK,zh-Hant",
    phrase: "請載我到這裡，謝謝。",
    largestFirst: true,
  },
  Macau: {
    lang: "zh-Hant",
    acceptLanguage: "zh-MO,zh-Hant",
    phrase: "請載我到這裡，謝謝。",
    largestFirst: true,
  },
  Thailand: {
    lang: "th",
    acceptLanguage: "th",
    phrase: "กรุณาพาไปที่นี่",
    largestFirst: false,
  },
  Vietnam: {
    lang: "vi",
    acceptLanguage: "vi",
    phrase: "Vui lòng đưa tôi đến đây.",
    largestFirst: false,
  },
};

export function driverSpecForCity(city?: string): CountryDriverSpec | null {
  const meta = resolveCityMeta(city);
  if (!meta) return null;
  return COUNTRY_SPEC[meta.country] ?? null;
}

// ---------------------------------------------------------------- Bundled local names (loaded per city)

const bundledByCity = new Map<string, Map<string, { localName: string; localAddress: string }>>();

export function addLocalNames(
  city: string,
  entries: Array<{ name: string; localName: string; localAddress: string }>
) {
  const key = city.trim().toLowerCase();
  const map = bundledByCity.get(key) ?? new Map<string, { localName: string; localAddress: string }>();
  for (const e of entries) {
    if (!e.localName && !e.localAddress) continue;
    map.set(normName(e.name), { localName: e.localName, localAddress: e.localAddress });
  }
  bundledByCity.set(key, map);
}

export function bundledLocalName(city: string | undefined, placeName: string): LocalPlaceInfo | null {
  if (!city) return null;
  const meta = resolveCityMeta(city);
  const candidates = [city.trim().toLowerCase(), meta?.city.toLowerCase(), meta?.slug].filter(
    (k): k is string => Boolean(k)
  );
  const key = normName(placeName);
  for (const c of candidates) {
    const hit = bundledByCity.get(c)?.get(key);
    if (hit) return { ...hit, source: "bundled" };
  }
  return null;
}

// ---------------------------------------------------------------- Address ordering & match validation

export interface NominatimAddress {
  postcode?: string;
  country?: string;
  province?: string;
  state?: string;
  city?: string;
  town?: string;
  village?: string;
  city_district?: string;
  suburb?: string;
  borough?: string;
  quarter?: string;
  neighbourhood?: string;
  road?: string;
  house_number?: string;
  amenity?: string;
  tourism?: string;
  shop?: string;
  historic?: string;
  building?: string;
  leisure?: string;
}

/** Builds a natural street address from Nominatim parts, largest-to-smallest for East Asia. */
export function formatLocalAddress(parts: NominatimAddress | undefined, country: string): string {
  if (!parts) return "";
  const spec = COUNTRY_SPEC[country];
  const dedupe = (items: Array<string | undefined>) => {
    const out: string[] = [];
    for (const raw of items) {
      const v = raw?.trim();
      if (!v || out.includes(v)) continue;
      out.push(v);
    }
    return out;
  };

  if (country === "Japan") {
    const seq = dedupe([
      parts.province ?? parts.state,
      parts.city ?? parts.town ?? parts.village,
      parts.city_district ?? parts.borough ?? parts.suburb,
      parts.quarter ?? parts.neighbourhood,
      parts.road,
      parts.house_number,
    ]);
    return seq.join("");
  }

  if (country === "South Korea") {
    const seq = dedupe([
      parts.province ?? parts.state,
      parts.city ?? parts.town ?? parts.village,
      parts.borough ?? parts.city_district ?? parts.suburb,
      parts.road ?? parts.quarter ?? parts.neighbourhood,
      parts.house_number,
    ]);
    return seq.join(" ");
  }

  if (spec?.largestFirst) {
    const seq = dedupe([
      parts.state ?? parts.province,
      parts.city ?? parts.town ?? parts.village,
      parts.city_district ?? parts.suburb ?? parts.borough,
      parts.road ?? parts.neighbourhood,
      parts.house_number,
    ]);
    return seq.join("");
  }

  const seq = dedupe([
    [parts.house_number, parts.road].filter(Boolean).join(" "),
    parts.neighbourhood ?? parts.quarter ?? parts.suburb,
    parts.city_district ?? parts.borough,
    parts.city ?? parts.town ?? parts.village,
    parts.state ?? parts.province,
  ]);
  return seq.join(", ");
}

/** Generic place words and common district/city tokens that shouldn't alone satisfy a name match. */
const GENERIC_TOKENS = new Set([
  "hotel", "inn", "hostel", "resort", "ryokan", "guesthouse", "stay", "palace",
  "station", "terminal", "airport", "port", "pier", "park", "garden", "museum",
  "temple", "shrine", "castle", "tower", "bridge", "market", "street", "road",
  "store", "shop", "main", "cafe", "coffee", "restaurant", "ramen", "bar",
  "center", "centre", "building", "hall", "square", "plaza", "mall", "the", "and",
  "kyoto", "osaka", "tokyo", "nara", "nagoya", "takayama", "kobe", "shiga",
  "seoul", "busan", "jeju", "taipei", "taichung", "tainan", "kaohsiung", "bangkok", "hanoi", "danang", "singapore",
  "dotonbori", "shinsaibashi", "namba", "umeda", "arashiyama", "gion", "shibuya",
  "shinjuku", "asakusa", "myeongdong", "hongdae", "gangnam",
]);

/** Branches and annexes (e.g. 別館 / 支店 / 分店 / 2호점) shouldn't match the main store unless asked for. */
const BRANCH_MARKERS = /(別館|支店|分店|新館|東館|西館|南館|北館|annex|branch|2号店|3号店|호점)/i;

export interface NominatimCandidate {
  lat: string | number;
  lon: string | number;
  name?: string;
  display_name?: string;
  namedetails?: Record<string, string>;
  address?: NominatimAddress;
}

function tokensOf(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\u0e00-\u0e7f]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

/** Rejects candidates over 300 m from the pin, wrong branches, or missing distinctive name words. */
export function matchesLocalCandidate(
  placeName: string,
  pin: { lat: number; lng: number },
  candidate: NominatimCandidate
): boolean {
  const lat = Number(candidate.lat);
  const lng = Number(candidate.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (haversineKm(pin.lat, pin.lng, lat, lng) > 0.3) return false;

  const localCandidateName = candidate.name?.trim() || "";
  if (BRANCH_MARKERS.test(localCandidateName) && !BRANCH_MARKERS.test(placeName)) {
    return false;
  }

  const allWanted = tokensOf(placeName);
  if (!allWanted.length) return false;
  const distinctive = allWanted.filter((t) => !GENERIC_TOKENS.has(t));
  const required = distinctive.length > 0 ? distinctive : allWanted;

  // Compare against comparable Latin/English names; reject native-only results we cannot verify
  const comparable = [
    candidate.namedetails?.["name:en"],
    candidate.namedetails?.["int_name"],
    candidate.namedetails?.["alt_name:en"],
    candidate.namedetails?.["official_name:en"],
    /[a-z]{2,}/i.test(localCandidateName) ? localCandidateName : undefined,
    candidate.display_name,
  ]
    .filter(Boolean)
    .join(" ");

  if (!/[a-z0-9]{2,}/i.test(comparable)) return false;
  const candidateTokens = new Set(tokensOf(comparable));
  return required.every((t) => candidateTokens.has(t));
}

export function extractLocalName(candidate: NominatimCandidate, lang: string): string {
  const nd = candidate.namedetails;
  const pick =
    nd?.[`name:${lang}`] ??
    (lang === "zh-Hant" ? nd?.["name:zh-Hant"] ?? nd?.["name:zh-TW"] ?? nd?.["name:zh-HK"] ?? nd?.["name:zh"] : undefined) ??
    nd?.["name"] ??
    candidate.name ??
    "";
  return pick.trim();
}

// ---------------------------------------------------------------- Local IndexedDB cache + live lookup

const localNameStore = openStore("troupe_local_names_v1", "names");
let lastNominatimAt = 0;

function cacheKey(city: string, placeName: string, lat: number, lng: number): string {
  return `${city.trim().toLowerCase()}::${normName(placeName)}::${lat.toFixed(4)},${lng.toFixed(4)}`;
}

export async function getCachedLocalName(
  city: string,
  placeName: string,
  lat: number,
  lng: number
): Promise<LocalPlaceInfo | null> {
  const raw = await localNameStore.run<unknown>("readonly", (store) =>
    store.get(cacheKey(city, placeName, lat, lng))
  );
  if (!raw || typeof raw !== "object") return null;
  const entry = raw as { localName?: string; localAddress?: string };
  if (!entry.localName && !entry.localAddress) return null;
  return {
    localName: entry.localName ?? "",
    localAddress: entry.localAddress ?? "",
    source: "osm",
  };
}

async function saveCachedLocalName(
  city: string,
  placeName: string,
  lat: number,
  lng: number,
  value: { localName: string; localAddress: string }
): Promise<void> {
  await localNameStore.write((store) =>
    store.put(value, cacheKey(city, placeName, lat, lng)) as IDBRequest<unknown>
  );
}

async function waitNominatimSlot(): Promise<void> {
  const wait = Math.max(0, 1050 - (Date.now() - lastNominatimAt));
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastNominatimAt = Date.now();
}

export type LocalLookupResult =
  | { status: "found"; info: LocalPlaceInfo }
  | { status: "not_found" }
  | { status: "offline" }
  | { status: "error" };

/**
 * Looks up a place's native-script name and address via Nominatim (1 req/s, explicit open only).
 * Distinguishes offline, network failure and genuinely not found.
 */
export async function lookupLocalName(params: {
  name: string;
  city: string;
  lat: number;
  lng: number;
}): Promise<LocalLookupResult> {
  const meta = resolveCityMeta(params.city);
  const spec = meta ? COUNTRY_SPEC[meta.country] : null;
  if (!meta || !spec) return { status: "not_found" };

  const cached = await getCachedLocalName(params.city, params.name, params.lat, params.lng);
  if (cached) return { status: "found", info: cached };

  if (typeof navigator !== "undefined" && navigator.onLine === false) return { status: "offline" };

  await waitNominatimSlot();
  const delta = 0.008;
  const viewbox = `${(params.lng - delta).toFixed(5)},${(params.lat + delta).toFixed(5)},${(params.lng + delta).toFixed(5)},${(params.lat - delta).toFixed(5)}`;
  const url =
    `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&namedetails=1&limit=5&bounded=1` +
    `&viewbox=${encodeURIComponent(viewbox)}` +
    `&accept-language=${encodeURIComponent(spec.acceptLanguage)}` +
    `&q=${encodeURIComponent(`${params.name} ${params.city}`)}`;

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
    if (!res.ok) return { status: "error" };
    const rows = (await res.json()) as NominatimCandidate[];
    const hit = rows.find((row) =>
      matchesLocalCandidate(params.name, { lat: params.lat, lng: params.lng }, row)
    );
    if (!hit) return { status: "not_found" };

    const localName = extractLocalName(hit, spec.lang);
    const localAddress = formatLocalAddress(hit.address, meta.country);
    if (!localName && !localAddress) return { status: "not_found" };

    await saveCachedLocalName(params.city, params.name, params.lat, params.lng, {
      localName,
      localAddress,
    });
    return { status: "found", info: { localName, localAddress, source: "osm" } };
  } catch {
    return { status: "error" };
  }
}
