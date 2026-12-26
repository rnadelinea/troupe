import citiesJson from "../../data/cities.json";
import type { CurrencyCode, PlaceCategory } from "@/types/trip";

export type PlaceListCategoryKey =
  | "restaurants"
  | "activities"
  | "sights"
  | "shopping"
  | "cafes";

export interface CatalogPlace {
  id: string;
  name: string;
  address: string;
  city: string;
  country: string;
  lat: number;
  lng: number;
  category: PlaceCategory;
  listCategoryKey: PlaceListCategoryKey;
  defaultDurationMinutes: number;
  estimatedPrice?: {
    amount: number;
    currency: CurrencyCode;
  };
  klookUrl?: string;
  notes?: string;
  /** What it is, for Explore's rows. lib/themes.ts works it out when missing */
  theme?: string;
  source?: "curated" | "wikipedia" | "overpass";
}

export interface CityMeta {
  slug: string;
  city: string;
  country: string;
  lat: number;
  lng: number;
  currency: CurrencyCode;
  aliases: string[];
}

export const CITY_META_LIST: CityMeta[] = citiesJson as CityMeta[];

const COUNTRY_DEFAULT_CITY: Record<string, string> = {
  vietnam: "Hanoi",
  "viet nam": "Hanoi",
  japan: "Tokyo",
  "south korea": "Seoul",
  korea: "Seoul",
  taiwan: "Taipei",
  thailand: "Bangkok",
  singapore: "Singapore",
  "hong kong": "Hong Kong",
  macau: "Macau",
  macao: "Macau",
  philippines: "Manila",
  indonesia: "Bali",
  malaysia: "Kuala Lumpur",
  france: "Paris",
  "united kingdom": "London",
  uk: "London",
  italy: "Rome",
  spain: "Barcelona",
  australia: "Sydney",
  "united states": "New York",
  usa: "New York",
};

const normalized = new Map<string, string>();

/** The same few hundred names come through on every render, so each is worked out once. */
export function normalizeDestinationToken(raw: string): string {
  const known = normalized.get(raw);
  if (known !== undefined) return known;
  const token = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .normalize("NFC")
    .toLowerCase()
    // Keep local names searchable, including Japanese and Korean.
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (normalized.size > 4000) normalized.clear();
  normalized.set(raw, token);
  return token;
}

function hasWholePhrase(haystack: string, phrase: string): boolean {
  if (!haystack || !phrase) return false;
  if (haystack === phrase) return true;
  return ` ${haystack} `.includes(` ${phrase} `);
}

/** The same cities with one of them moved to the front, if it's there */
export function cityFirst(cities: string[], first: string): string[] {
  const isFirst = (city: string) => normalizeDestinationToken(city) === normalizeDestinationToken(first);
  return [...cities.filter(isFirst), ...cities.filter((city) => !isFirst(city))];
}

/** The city whose name was typed, and nothing else with it */
export function cityByName(typed: string): CityMeta | null {
  const norm = normalizeDestinationToken(typed);
  if (!norm) return null;
  return (
    CITY_META_LIST.find((m) => norm === normalizeDestinationToken(m.city) || m.aliases.includes(norm)) ?? null
  );
}

/** Keeps what was worked out for each name. Explore asks about every place, for every city of the trip. */
function remember<T>(work: (norm: string) => T): (norm: string) => T {
  const known = new Map<string, T>();
  return (norm) => {
    let answer = known.get(norm);
    if (answer === undefined) {
      if (known.size > 2000) known.clear();
      known.set(norm, (answer = work(norm)));
    }
    return answer;
  };
}

export function resolveCityMeta(rawHint?: string | null): CityMeta | null {
  const norm = rawHint && normalizeDestinationToken(rawHint);
  return norm ? cityOf(norm) : null;
}

const cityOf = remember((norm): CityMeta | null => {
  // Direct slug, city name, or alias match (whole-phrase boundary so "bus" never matches "busan")
  for (const meta of CITY_META_LIST) {
    const cityNorm = normalizeDestinationToken(meta.city);
    if (
      norm === meta.slug ||
      hasWholePhrase(norm, cityNorm) ||
      meta.aliases.some((a) => hasWholePhrase(norm, a))
    ) {
      return meta;
    }
  }

  // Country-level match (e.g. "Vietnam", "Japan")
  for (const [countryKey, defaultCity] of Object.entries(COUNTRY_DEFAULT_CITY)) {
    if (hasWholePhrase(norm, countryKey)) {
      return (
        CITY_META_LIST.find(
          (m) =>
            normalizeDestinationToken(m.city) ===
            normalizeDestinationToken(defaultCity)
        ) ?? null
      );
    }
  }

  return null;
});

export function isCountryOnlyToken(rawToken: string): string | null {
  const token = normalizeDestinationToken(rawToken);
  return token ? countryOf(token) : null;
}

const countryOf = remember((token): string | null => {
  const hasSpecificCityAlias = CITY_META_LIST.some(
    (m) =>
      hasWholePhrase(token, normalizeDestinationToken(m.city)) ||
      m.aliases.some((a) => hasWholePhrase(token, a))
  );
  if (hasSpecificCityAlias) return null;
  for (const [countryKey, defaultCity] of Object.entries(COUNTRY_DEFAULT_CITY)) {
    if (hasWholePhrase(token, countryKey)) {
      const meta = CITY_META_LIST.find(
        (m) =>
          normalizeDestinationToken(m.city) ===
          normalizeDestinationToken(defaultCity)
      );
      if (meta) return meta.country;
    }
  }
  return null;
});

export function detectCountryForCities(cities: string[]): string | null {
  for (const raw of cities) {
    const norm = normalizeDestinationToken(raw);
    if (!norm) continue;
    for (const [countryKey, defaultCity] of Object.entries(COUNTRY_DEFAULT_CITY)) {
      if (hasWholePhrase(norm, countryKey)) {
        const meta = CITY_META_LIST.find(
          (m) =>
            normalizeDestinationToken(m.city) ===
            normalizeDestinationToken(defaultCity)
        );
        if (meta) return meta.country;
      }
    }
    const meta = resolveCityMeta(raw);
    if (meta) return meta.country;
  }
  return null;
}

export function doesPlaceMatchCityToken(
  placeCity: string,
  placeCountry: string,
  rawToken: string
): "city" | "country" | null {
  const token = normalizeDestinationToken(rawToken);
  if (!token) return null;

  const pCity = normalizeDestinationToken(placeCity);
  const pCountry = normalizeDestinationToken(placeCountry);

  const countryOnly = isCountryOnlyToken(rawToken);
  const resolved = resolveCityMeta(rawToken);
  if (
    !countryOnly &&
    resolved &&
    normalizeDestinationToken(resolved.city) === pCity
  ) {
    return "city";
  }

  if (hasWholePhrase(token, pCity) || hasWholePhrase(pCity, token)) {
    return "city";
  }

  const normalizedCountryToken = token.replace(/\bviet nam\b/g, "vietnam");
  if (
    hasWholePhrase(normalizedCountryToken, pCountry) ||
    hasWholePhrase(pCountry, normalizedCountryToken)
  ) {
    return "country";
  }

  return null;
}

export interface MatchCatalogOptions {
  limit?: number;
  /** When true, places matching the first city in `cities` come first before other trip cities */
  prioritizeFirstCity?: boolean;
}

/**
 * Matches places from a provided list for one or more requested cities/countries,
 * balancing fairly across every requested city (round-robin).
 */
export function matchCatalogFromList(
  places: CatalogPlace[],
  cities: string[],
  options: MatchCatalogOptions = {}
): CatalogPlace[] {
  const { limit = 16, prioritizeFirstCity = false } = options;
  const cleanedTokens = Array.from(
    new Set(cities.map((c) => c.trim()).filter(Boolean))
  );
  if (cleanedTokens.length === 0 || places.length === 0) return [];

  const buckets: CatalogPlace[][] = [];
  const countryFallbackBuckets: CatalogPlace[][] = [];

  for (const token of cleanedTokens) {
    const cityDirect: CatalogPlace[] = [];
    const countryWide: CatalogPlace[] = [];

    for (const place of places) {
      const matchKind = doesPlaceMatchCityToken(place.city, place.country, token);
      if (matchKind === "city") {
        cityDirect.push(place);
      } else if (matchKind === "country") {
        countryWide.push(place);
      }
    }

    if (cityDirect.length > 0) {
      buckets.push(cityDirect);
    } else if (countryWide.length > 0) {
      const byCity = new Map<string, CatalogPlace[]>();
      for (const p of countryWide) {
        const list = byCity.get(p.city) ?? [];
        list.push(p);
        byCity.set(p.city, list);
      }
      for (const list of byCity.values()) {
        countryFallbackBuckets.push(list);
      }
    }
  }

  const seen = new Set<string>();
  const result: CatalogPlace[] = [];

  const pushUnique = (place: CatalogPlace) => {
    if (seen.has(place.id) || result.length >= limit) return;
    seen.add(place.id);
    result.push(place);
  };

  if (prioritizeFirstCity && buckets.length > 0) {
    const [firstBucket, ...otherBuckets] = buckets;
    for (const p of firstBucket.slice(0, Math.min(8, limit))) {
      pushUnique(p);
    }
    const maxLen = Math.max(0, ...otherBuckets.map((b) => b.length));
    for (let i = 0; i < maxLen && result.length < limit; i++) {
      for (const b of otherBuckets) {
        if (b[i]) pushUnique(b[i]);
      }
    }
    for (const p of firstBucket) {
      pushUnique(p);
    }
  } else {
    const activeBuckets = buckets.length > 0 ? buckets : countryFallbackBuckets;
    const maxLen = Math.max(0, ...activeBuckets.map((b) => b.length));
    for (let i = 0; i < maxLen && result.length < limit; i++) {
      for (const b of activeBuckets) {
        if (b[i]) pushUnique(b[i]);
      }
    }
  }

  if (result.length < limit && countryFallbackBuckets.length > 0) {
    const maxLen = Math.max(0, ...countryFallbackBuckets.map((b) => b.length));
    for (let i = 0; i < maxLen && result.length < limit; i++) {
      for (const b of countryFallbackBuckets) {
        if (b[i]) pushUnique(b[i]);
      }
    }
  }

  return result;
}
