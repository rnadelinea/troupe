import {
  CITY_META_LIST,
  isCountryOnlyToken,
  normalizeDestinationToken,
  resolveCityMeta,
  type CatalogPlace,
} from "@/lib/city-catalog";
import { getBasePath } from "@/lib/firebase";
import { loadCityDetails } from "@/lib/place-details";

export interface CatalogIndexEntry {
  slug: string;
  city: string;
  country: string;
  count: number;
  updatedAt: string;
}

export interface CatalogIndexFile {
  updatedAt: string;
  cities: CatalogIndexEntry[];
}

interface CityCatalogFile {
  slug: string;
  city: string;
  country: string;
  updatedAt: string;
  places: CatalogPlace[];
}

let indexPromise: Promise<CatalogIndexFile | null> | null = null;
const cityFilePromises = new Map<string, Promise<CityCatalogFile | null>>();

function catalogBaseUrl(): string {
  return `${getBasePath().replace(/\/+$/, "")}/catalog`;
}

export function loadCatalogIndex(): Promise<CatalogIndexFile | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (!indexPromise) {
    indexPromise = fetch(`${catalogBaseUrl()}/index.json`)
      .then((res) => (res.ok ? (res.json() as Promise<CatalogIndexFile>) : null))
      .catch(() => null)
      .then(index => {
        if (!index) indexPromise = null;
        return index;
      });
  }
  return indexPromise;
}

function fetchCityCatalogFile(slug: string): Promise<CityCatalogFile | null> {
  if (typeof window === "undefined" || !slug) return Promise.resolve(null);
  if (!cityFilePromises.has(slug)) {
    const details = loadCityDetails(slug);
    const p = fetch(`${catalogBaseUrl()}/${encodeURIComponent(slug)}.json`)
      .then((res) => (res.ok ? (res.json() as Promise<CityCatalogFile>) : null))
      .catch(() => null)
      .then(file => {
        if (!file) cityFilePromises.delete(slug);
        return file;
      })
      // Which places are shown, and in what order, depends on who has a photo
      .then((file) => details.then(() => file));
    cityFilePromises.set(slug, p);
  }
  return cityFilePromises.get(slug)!;
}

/**
 * Loads local catalog entries for one or more city or country names in parallel.
 * Handles both direct cities (e.g. "Tokyo") and country tokens (e.g. "Vietnam").
 */
export async function loadCatalogForCities(cities: string[]): Promise<{
  places: CatalogPlace[];
  updatedAt: string | null;
}> {
  const cleaned = Array.from(new Set(cities.map((c) => c.trim()).filter(Boolean)));
  if (cleaned.length === 0) return { places: [], updatedAt: null };

  const index = await loadCatalogIndex();
  const availableSlugs = new Map<string, CatalogIndexEntry>();
  if (index) {
    for (const entry of index.cities) {
      if (entry.count > 0) availableSlugs.set(entry.slug, entry);
    }
  }

  const targetSlugs = new Set<string>();
  for (const token of cleaned) {
    const countryName = isCountryOnlyToken(token);
    if (countryName) {
      const countryNorm = normalizeDestinationToken(countryName);
      for (const meta of CITY_META_LIST) {
        if (normalizeDestinationToken(meta.country) === countryNorm) {
          if (!index || availableSlugs.has(meta.slug)) {
            targetSlugs.add(meta.slug);
          }
        }
      }
      continue;
    }

    const meta = resolveCityMeta(token);
    if (meta && (!index || availableSlugs.has(meta.slug))) {
      targetSlugs.add(meta.slug);
    }
  }

  if (targetSlugs.size === 0) {
    return { places: [], updatedAt: index?.updatedAt ?? null };
  }

  const files = await Promise.all(
    Array.from(targetSlugs).map((slug) => fetchCityCatalogFile(slug))
  );

  const seen = new Set<string>();
  const places: CatalogPlace[] = [];
  let latestUpdatedAt: string | null = null;

  for (const file of files) {
    if (!file) continue;
    if (file.updatedAt && (!latestUpdatedAt || file.updatedAt > latestUpdatedAt)) {
      latestUpdatedAt = file.updatedAt;
    }
    for (const p of file.places) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      places.push(p);
    }
  }

  return { places, updatedAt: latestUpdatedAt ?? index?.updatedAt ?? null };
}
