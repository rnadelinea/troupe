import { loadCatalogForCities } from "@/lib/catalog-loader";
import {
  detectCountryForCities,
  doesPlaceMatchCityToken,
  matchCatalogFromList,
  normalizeDestinationToken,
  resolveCityMeta,
  type CatalogPlace,
  type PlaceListCategoryKey,
} from "@/lib/city-catalog";
import { findGuide } from "@/lib/guide";
import { FALLBACK_RATES_TO_PHP, SUPPORTED_CURRENCIES } from "@/lib/currency";
import { estimateTravelBetween } from "@/lib/travel";
import type {
  CurrencyCode,
  ExchangeRatesState,
  LocationValue,
  PlaceCategory,
  PlaceList,
  SavedPlace,
  TransportMode,
  TravelTimeValue,
} from "@/types/trip";

export type PlaceSearchSource =
  | "catalog"
  | "photon"
  | "nominatim"
  | "wikipedia"
  | "overpass"
  | "google-maps-url"
  | "estimate";

export type DiscoverCategoryFilter =
  | "all"
  | "sights"
  | "restaurants"
  | "cafes"
  | "activities"
  | "shopping";

export interface PlaceSearchResult {
  id: string;
  name: string;
  address: string;
  city: string;
  lat: number;
  lng: number;
  category: PlaceCategory;
  listCategoryKey?: PlaceListCategoryKey;
  defaultDurationMinutes: number;
  estimatedPrice?: {
    amount: number;
    currency: CurrencyCode;
  };
  klookUrl?: string;
  notes?: string;
  guideId?: string;
  source: PlaceSearchSource;
}

// ============================================================================
// 1. LIVE EXCHANGE RATES (PHP) — Direct CORS call to open.er-api.com ($0)
// ============================================================================
export async function fetchExchangeRatesClient(): Promise<ExchangeRatesState> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch("https://open.er-api.com/v6/latest/PHP", {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`FX HTTP ${res.status}`);

    const data = (await res.json()) as {
      result?: string;
      rates?: Record<string, number>;
    };
    if (data.result !== "success" || !data.rates) {
      throw new Error("Invalid FX payload");
    }

    const toPhp: Record<CurrencyCode, number> = { ...FALLBACK_RATES_TO_PHP };
    for (const code of SUPPORTED_CURRENCIES) {
      if (code === "PHP") {
        toPhp.PHP = 1;
        continue;
      }
      const foreignPerPhp = data.rates[code];
      if (typeof foreignPerPhp === "number" && foreignPerPhp > 0) {
        toPhp[code] = Number((1 / foreignPerPhp).toFixed(6));
      }
    }

    return {
      base: "PHP",
      toPhp,
      updatedAt: new Date().toISOString(),
      source: "live",
    };
  } catch {
    return {
      base: "PHP",
      toPhp: { ...FALLBACK_RATES_TO_PHP },
      updatedAt: new Date().toISOString(),
      source: "fallback",
    };
  }
}

// ============================================================================
// 2. TRAVEL TIME — Direct CORS call to OSRM + Smart Heuristic ($0)
// ============================================================================
export async function fetchTravelTimeClient(params: {
  from: LocationValue;
  to: LocationValue;
  mode?: TransportMode;
}): Promise<{
  travelTime: TravelTimeValue;
  estimatedFare?: { amount: number; currency: CurrencyCode };
  source: "maps";
  sourceLabel: string;
  fetchedAt: string;
}> {
  const { from, to, mode } = params;
  const fallback = estimateTravelBetween(from, to, mode);
  const chosenMode = mode ?? fallback.travelTime.mode;

  if (chosenMode === "drive" || chosenMode === "walk") {
    try {
      const profile = chosenMode === "walk" ? "foot" : "driving";
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const url = `https://router.project-osrm.org/route/v1/${profile}/${from.lng},${from.lat};${to.lng},${to.lat}?overview=false`;
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);

      if (res.ok) {
        const json = (await res.json()) as {
          routes?: Array<{ duration: number; distance: number }>;
        };
        const route = json.routes?.[0];
        if (route && route.duration > 0) {
          const minutes = Math.max(3, Math.round(route.duration / 60));
          const distanceKm = Math.max(
            0.1,
            Math.round((route.distance / 1000) * 10) / 10
          );
          return {
            travelTime: {
              minutes,
              distanceKm,
              mode: chosenMode,
              summary: `${distanceKm.toFixed(1)} km ${
                chosenMode === "walk" ? "walk" : "drive"
              }`,
            },
            estimatedFare: fallback.estimatedFare,
            source: "maps",
            sourceLabel: "Live Route (OSRM)",
            fetchedAt: new Date().toISOString(),
          };
        }
      }
    } catch {
      // fall through to smart estimate
    }
  }

  return {
    travelTime: fallback.travelTime,
    estimatedFare: fallback.estimatedFare,
    source: "maps",
    sourceLabel:
      chosenMode === "transit" ? "Transit Estimate" : "Route Estimate",
    fetchedAt: new Date().toISOString(),
  };
}

// ============================================================================
// 3. GEO HELPERS & COORDINATE RESOLUTION
// ============================================================================
function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const resolvedCoordsCache = new Map<
  string,
  { lat: number; lng: number; city: string; country?: string } | null
>();

export async function resolveCityCoordsClient(
  city: string
): Promise<{ lat: number; lng: number; city: string; country?: string } | null> {
  const trimmed = city.trim();
  if (!trimmed || trimmed.toLowerCase() === "destination") return null;

  const meta = resolveCityMeta(trimmed);
  if (meta) {
    return {
      lat: meta.lat,
      lng: meta.lng,
      city: meta.city,
      country: meta.country,
    };
  }

  const key = normalizeDestinationToken(trimmed);
  if (!key) return null;
  if (resolvedCoordsCache.has(key)) {
    return resolvedCoordsCache.get(key) ?? null;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const url = `https://photon.komoot.io/api/?lang=en&limit=1&q=${encodeURIComponent(
      trimmed
    )}`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) {
      resolvedCoordsCache.set(key, null);
      return null;
    }
    const json = (await res.json()) as {
      features?: Array<{
        geometry: { coordinates: [number, number] };
        properties: { name?: string; city?: string; country?: string };
      }>;
    };
    const first = json.features?.[0];
    if (!first) {
      resolvedCoordsCache.set(key, null);
      return null;
    }
    const [lng, lat] = first.geometry.coordinates;
    const out = {
      lat,
      lng,
      city: first.properties.city || first.properties.name || trimmed,
      country: first.properties.country,
    };
    resolvedCoordsCache.set(key, out);
    return out;
  } catch {
    resolvedCoordsCache.set(key, null);
    return null;
  }
}

function inferCategory(type?: string, cls?: string): {
  category: PlaceCategory;
  listCategoryKey: PlaceListCategoryKey;
} {
  const combined = `${cls ?? ""} ${type ?? ""}`.toLowerCase();
  if (/\bcafe|coffee|bakery|tea\b/.test(combined)) {
    return { category: "food", listCategoryKey: "cafes" };
  }
  if (
    /restaurant|food|bar|ramen|sushi|pub|fast_food|food_court/.test(combined)
  ) {
    return { category: "food", listCategoryKey: "restaurants" };
  }
  if (/mall|department_store|marketplace|market|shop|souvenir/.test(combined)) {
    return { category: "other", listCategoryKey: "shopping" };
  }
  if (/hotel|hostel|guest_house|resort|motel|lodging/.test(combined)) {
    return { category: "stay", listCategoryKey: "sights" };
  }
  if (/station|airport|bus|ferry|rail|aerodrome/.test(combined)) {
    return { category: "transit", listCategoryKey: "sights" };
  }
  if (
    /theme_park|museum|zoo|aquarium|park|gallery|theatre|theater/.test(combined)
  ) {
    return { category: "activity", listCategoryKey: "activities" };
  }
  return { category: "sight", listCategoryKey: "sights" };
}

export function catalogPlaceToSearchResult(c: CatalogPlace): PlaceSearchResult {
  return {
    id: c.id,
    name: c.name,
    address: c.address,
    city: c.city,
    lat: c.lat,
    lng: c.lng,
    category: c.category,
    listCategoryKey: c.listCategoryKey,
    defaultDurationMinutes: c.defaultDurationMinutes,
    estimatedPrice: c.estimatedPrice,
    klookUrl: c.klookUrl,
    notes: c.notes,
    guideId: findGuide({ guideId: c.id })?.id,
    source: "catalog",
  };
}

// ============================================================================
// 4. GOOGLE MAPS URL PARSER + CITY-BIASED PHOTON + BOUNDED NOMINATIM ($0)
// ============================================================================
function parseGoogleMapsUrl(
  raw: string,
  cityHint: string
): PlaceSearchResult | null {
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    if (!host.includes("google.") || !parsed.pathname.includes("/maps")) {
      return null;
    }

    const qParam = parsed.searchParams.get("q") || parsed.searchParams.get("query") || "";
    const qCoordMatch = qParam.match(/^(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)$/);

    const placeMatch = parsed.pathname.match(/\/maps\/place\/([^/]+)/i);
    const decodedName = placeMatch?.[1]
      ? decodeURIComponent(placeMatch[1].replace(/\+/g, " "))
      : qCoordMatch
        ? "Google Maps Pin"
        : qParam || "Google Maps Pin";

    const atMatch = parsed.pathname.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    const dataMatch = raw.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);

    const lat = Number(dataMatch?.[1] ?? qCoordMatch?.[1] ?? atMatch?.[1]);
    const lng = Number(dataMatch?.[2] ?? qCoordMatch?.[2] ?? atMatch?.[2]);

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

    return {
      id: `gmaps-${Date.now()}`,
      name: decodedName.trim(),
      address: `${decodedName.trim()}${cityHint ? `, ${cityHint}` : ""}`,
      city: cityHint || "Destination",
      lat,
      lng,
      category: "sight",
      listCategoryKey: "sights",
      defaultDurationMinutes: 90,
      source: "google-maps-url",
    };
  } catch {
    return null;
  }
}

async function queryPhotonSearch(
  queryStr: string,
  cityHint: string,
  cityCoords: { lat: number; lng: number } | null
): Promise<PlaceSearchResult[]> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const biasParams = cityCoords
      ? `&lat=${cityCoords.lat}&lon=${cityCoords.lng}&location_bias_scale=0.35`
      : "";
    const url = `https://photon.komoot.io/api/?lang=en&limit=10${biasParams}&q=${encodeURIComponent(
      queryStr
    )}`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return [];

    const json = (await res.json()) as {
      features?: Array<{
        geometry: { coordinates: [number, number] };
        properties: {
          osm_id?: number;
          name?: string;
          city?: string;
          state?: string;
          country?: string;
          street?: string;
          housenumber?: string;
          osm_key?: string;
          osm_value?: string;
        };
      }>;
    };

    const items = (json.features ?? [])
      .filter((f) => Boolean(f.properties?.name))
      .map((f, idx) => {
        const p = f.properties;
        const [lng, lat] = f.geometry.coordinates;
        const streetLine = [p.housenumber, p.street].filter(Boolean).join(" ");
        const addr = [streetLine, p.city, p.state, p.country]
          .filter(Boolean)
          .join(", ");
        const inferred = inferCategory(p.osm_value, p.osm_key);
        const distanceKm = cityCoords
          ? haversineKm(cityCoords.lat, cityCoords.lng, lat, lng)
          : 0;
        return {
          distanceKm,
          result: {
            id: `ph-${p.osm_id ?? idx}-${Math.round(lat * 1000)}`,
            name: p.name!,
            address: addr || cityHint || "Destination",
            city: p.city || p.state || cityHint || "Destination",
            lat,
            lng,
            category: inferred.category,
            listCategoryKey: inferred.listCategoryKey,
            defaultDurationMinutes: inferred.category === "food" ? 75 : 90,
            source: "photon" as const,
          },
        };
      });

    // Prefer nearby matches within 80km when searching inside a known city
    if (cityCoords) {
      items.sort((a, b) => {
        const aLocal = a.distanceKm <= 80 ? 0 : 1;
        const bLocal = b.distanceKm <= 80 ? 0 : 1;
        if (aLocal !== bLocal) return aLocal - bLocal;
        return a.distanceKm - b.distanceKm;
      });
    }

    return items.map((x) => x.result);
  } catch {
    return [];
  }
}

async function queryNominatimBounded(
  queryStr: string,
  cityHint: string,
  cityCoords: { lat: number; lng: number } | null
): Promise<PlaceSearchResult[]> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const viewbox = cityCoords
      ? `&viewbox=${(cityCoords.lng - 0.35).toFixed(4)},${(
          cityCoords.lat + 0.35
        ).toFixed(4)},${(cityCoords.lng + 0.35).toFixed(4)},${(
          cityCoords.lat - 0.35
        ).toFixed(4)}&bounded=0`
      : "";
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&namedetails=1&accept-language=en&limit=8${viewbox}&q=${encodeURIComponent(
      queryStr
    )}`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return [];

    const data = (await res.json()) as Array<{
      place_id: number;
      name?: string;
      display_name: string;
      lat: string;
      lon: string;
      class?: string;
      type?: string;
      namedetails?: Record<string, string>;
      address?: {
        city?: string;
        town?: string;
        village?: string;
        state?: string;
      };
    }>;

    return data.map((item) => {
      const englishName =
        item.namedetails?.["name:en"] ||
        item.namedetails?.["int_name"] ||
        item.name?.trim() ||
        item.display_name.split(",")[0]?.trim() ||
        queryStr;
      const detectedCity =
        item.address?.city ??
        item.address?.town ??
        item.address?.state ??
        cityHint ??
        "Destination";
      const inferred = inferCategory(item.type, item.class);
      return {
        id: `nom-${item.place_id}`,
        name: englishName,
        address: item.display_name,
        city: detectedCity,
        lat: Number(item.lat),
        lng: Number(item.lon),
        category: inferred.category,
        listCategoryKey: inferred.listCategoryKey,
        defaultDurationMinutes: inferred.category === "food" ? 75 : 90,
        source: "nominatim" as const,
      };
    });
  } catch {
    return [];
  }
}

// ============================================================================
// 5. LIVE DISCOVERY — Wikipedia Geosearch + OSM Overpass ($0, zero-key)
// ============================================================================
const SKIP_WIKI_RE =
  /^(list of|outline of|index of|history of|timeline of|demographics of|economy of|geography of|culture of|climate of|district|ward|prefecture|province|municipality|borough|arrondissement|county|embassy|consulate|hospital|university|college|school of|station|railway station|metro station|subway station|airport)/i;

function classifyWikiLive(
  title: string,
  description: string,
  extract: string
): { category: PlaceCategory; listCategoryKey: PlaceListCategoryKey; duration: number } | null {
  if (SKIP_WIKI_RE.test(title.trim())) return null;
  const text = `${title} ${description} ${extract}`.toLowerCase();
  if (/\b(disambiguation|district of|ward of|administrative|municipality in|electoral|embassy|university|hospital|elementary|high school|cemetery)\b/.test(text)) {
    return null;
  }
  if (/\b(market|bazaar|shopping mall|department store|shopping street|arcade)\b/.test(text)) {
    return { category: "other", listCategoryKey: "shopping", duration: 90 };
  }
  if (/\b(restaurant|diner|izakaya|steakhouse|ramen|bistro|eatery|food hall)\b/.test(text)) {
    return { category: "food", listCategoryKey: "restaurants", duration: 75 };
  }
  if (/\b(cafe|coffeehouse|coffee shop|bakery|tea house|teahouse)\b/.test(text)) {
    return { category: "food", listCategoryKey: "cafes", duration: 60 };
  }
  if (/\b(museum|gallery|theme park|amusement park|zoo|aquarium|observatory|theater|theatre|opera|concert hall|stadium)\b/.test(text)) {
    return { category: "activity", listCategoryKey: "activities", duration: 120 };
  }
  return { category: "sight", listCategoryKey: "sights", duration: 75 };
}

async function fetchWikipediaGeosearchClient(
  coords: { lat: number; lng: number; city: string; country?: string }
): Promise<PlaceSearchResult[]> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    const url =
      `https://en.wikipedia.org/w/api.php?action=query&generator=geosearch` +
      `&ggscoord=${coords.lat}|${coords.lng}` +
      `&ggsradius=10000&ggslimit=24&prop=coordinates|description|extracts` +
      `&exintro=1&explaintext=1&exsentences=1&exlimit=24&format=json&origin=*`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return [];

    const json = (await res.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            pageid: number;
            title?: string;
            description?: string;
            extract?: string;
            coordinates?: Array<{ lat: number; lon: number }>;
          }
        >;
      };
    };

    const pages = Object.values(json.query?.pages ?? {});
    const out: PlaceSearchResult[] = [];
    for (const page of pages) {
      const title = page.title?.trim();
      const coord = page.coordinates?.[0];
      if (!title || !coord) continue;
      const cls = classifyWikiLive(
        title,
        page.description ?? "",
        page.extract ?? ""
      );
      if (!cls) continue;
      const note = page.extract?.trim()
        ? page.extract.trim().length > 180
          ? `${page.extract.trim().slice(0, 177).trimEnd()}…`
          : page.extract.trim()
        : page.description?.trim() || undefined;
      out.push({
        id: `wk-live-${page.pageid}`,
        name: title,
        address: [title, coords.city, coords.country].filter(Boolean).join(", "),
        city: coords.city,
        lat: coord.lat,
        lng: coord.lon,
        category: cls.category,
        listCategoryKey: cls.listCategoryKey,
        defaultDurationMinutes: cls.duration,
        notes: note,
        source: "wikipedia",
      });
    }
    return out;
  } catch {
    return [];
  }
}

const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

function buildOverpassQueryForCategory(
  lat: number,
  lng: number,
  category: DiscoverCategoryFilter
): string {
  const r = 5000;
  let clauses = "";
  if (category === "restaurants") {
    clauses = `
  nwr(around:${r},${lat},${lng})["amenity"~"^(restaurant|fast_food|food_court)$"]["name:en"];
  nwr(around:${r},${lat},${lng})["amenity"="restaurant"]["name"]["cuisine"];`;
  } else if (category === "cafes") {
    clauses = `
  nwr(around:${r},${lat},${lng})["amenity"="cafe"]["name:en"];
  nwr(around:${r},${lat},${lng})["amenity"="cafe"]["name"];`;
  } else if (category === "activities") {
    clauses = `
  nwr(around:${r},${lat},${lng})["tourism"~"^(museum|gallery|theme_park|zoo|aquarium)$"]["name"];`;
  } else if (category === "shopping") {
    clauses = `
  nwr(around:${r},${lat},${lng})["amenity"="marketplace"]["name"];
  nwr(around:${r},${lat},${lng})["shop"~"^(mall|department_store|souvenir)$"]["name"];`;
  } else if (category === "sights") {
    clauses = `
  nwr(around:${r},${lat},${lng})["tourism"~"^(attraction|viewpoint|monument)$"]["name"];`;
  } else {
    clauses = `
  nwr(around:${r},${lat},${lng})["tourism"~"^(attraction|museum|viewpoint|gallery|theme_park)$"]["name"];
  nwr(around:${r},${lat},${lng})["amenity"="restaurant"]["name:en"];
  nwr(around:${r},${lat},${lng})["amenity"="cafe"]["name:en"];
  nwr(around:${r},${lat},${lng})["amenity"="marketplace"]["name"];
  nwr(around:${r},${lat},${lng})["shop"~"^(mall|department_store)$"]["name"];`;
  }

  return `[out:json][timeout:7];(${clauses});out center 50;`;
}

interface OverpassElement {
  id: number;
  type: string;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

interface OverpassResponse {
  elements?: OverpassElement[];
}

async function fetchOverpassLiveClient(
  coords: { lat: number; lng: number; city: string; country?: string },
  category: DiscoverCategoryFilter
): Promise<PlaceSearchResult[]> {
  const query = buildOverpassQueryForCategory(coords.lat, coords.lng, category);
  let json: OverpassResponse | null = null;

  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        json = (await res.json()) as OverpassResponse;
        if (json.elements) break;
      }
    } catch {
      // try next mirror
    }
  }

  if (!json?.elements) return [];

  const scored = json.elements
    .map((el) => {
      const tags = el.tags ?? {};
      const name = (tags["name:en"] || tags.int_name || tags.name || "").trim();
      const lat = el.lat ?? el.center?.lat;
      const lng = el.lon ?? el.center?.lon;
      if (!name || !/[a-zA-Z]/.test(name) || !Number.isFinite(lat) || !Number.isFinite(lng)) {
        return null;
      }
      const amenity = tags.amenity ?? "";
      const tourism = tags.tourism ?? "";
      const shop = tags.shop ?? "";
      let listCategoryKey: PlaceListCategoryKey = "sights";
      let placeCat: PlaceCategory = "sight";
      let duration = 75;
      if (amenity === "cafe") {
        placeCat = "food";
        listCategoryKey = "cafes";
        duration = 60;
      } else if (/^(restaurant|fast_food|food_court)$/.test(amenity)) {
        placeCat = "food";
        listCategoryKey = "restaurants";
        duration = 75;
      } else if (amenity === "marketplace" || /^(mall|department_store|souvenir)$/.test(shop)) {
        placeCat = "other";
        listCategoryKey = "shopping";
        duration = 90;
      } else if (/^(museum|gallery|theme_park|zoo|aquarium)$/.test(tourism)) {
        placeCat = "activity";
        listCategoryKey = "activities";
        duration = 120;
      }

      let score = 0;
      if (tags["name:en"]) score += 5;
      if (tags.wikipedia || tags.wikidata) score += 6;
      if (tags.int_name) score += 3;
      if (tags.website) score += 2;
      if (tags["addr:street"]) score += 2;
      if (tags.cuisine) score += 1;

      const street = [tags["addr:housenumber"], tags["addr:street"]]
        .filter(Boolean)
        .join(" ");
      const address = [street, coords.city, coords.country].filter(Boolean).join(", ");
      const noteBits: string[] = [];
      if (tags.cuisine) noteBits.push(`Cuisine: ${tags.cuisine.replace(/;/g, ", ")}`);
      if (tags.opening_hours && tags.opening_hours.length < 48) {
        noteBits.push(`Hours: ${tags.opening_hours}`);
      }

      return {
        score,
        item: {
          id: `ov-live-${el.type[0]}${el.id}`,
          name,
          address: address || coords.city,
          city: coords.city,
          lat: lat!,
          lng: lng!,
          category: placeCat,
          listCategoryKey,
          defaultDurationMinutes: duration,
          notes: noteBits.length > 0 ? noteBits.join(" · ") : undefined,
          source: "overpass" as const,
        },
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x))
    .sort((a, b) => b.score - a.score);

  return scored.map((s) => s.item);
}

export async function discoverLivePlacesForCity(params: {
  city: string;
  category?: DiscoverCategoryFilter;
  excludeNames?: Set<string>;
  limit?: number;
}): Promise<PlaceSearchResult[]> {
  const category = params.category ?? "all";
  const limit = params.limit ?? 18;
  const exclude = new Set(
    Array.from(params.excludeNames ?? []).map((n) => normalizeDestinationToken(n))
  );

  const coords = await resolveCityCoordsClient(params.city);
  if (!coords) return [];

  const needsWiki =
    category === "all" || category === "sights" || category === "activities";

  const [wikiItems, overpassItems] = await Promise.all([
    needsWiki ? fetchWikipediaGeosearchClient(coords) : Promise.resolve([]),
    fetchOverpassLiveClient(coords, category),
  ]);

  const combined =
    category === "sights" || category === "activities"
      ? [...wikiItems, ...overpassItems]
      : [...overpassItems, ...wikiItems];

  const kept: PlaceSearchResult[] = [];
  for (const item of combined) {
    if (kept.length >= limit) break;
    if (category !== "all" && item.listCategoryKey !== category) continue;
    const normName = normalizeDestinationToken(item.name);
    if (!normName || exclude.has(normName)) continue;

    const tooClose = kept.some(
      (k) =>
        normalizeDestinationToken(k.name) === normName ||
        haversineKm(k.lat, k.lng, item.lat, item.lng) < 0.1
    );
    if (tooClose) continue;

    exclude.add(normName);
    kept.push(item);
  }

  return kept;
}

// ============================================================================
// 6. HYBRID PLACES SEARCH — Local Catalog (0ms) + Biased Live Photon/Nominatim
// ============================================================================
export async function searchPlacesClient(params: {
  q: string;
  city: string;
  tripCities?: string[];
  category?: DiscoverCategoryFilter;
  skipLive?: boolean;
}): Promise<{
  results: PlaceSearchResult[];
  source: string;
}> {
  const q = params.q.trim();
  const city = params.city.trim();
  const category = params.category ?? "all";
  const contextCities = Array.from(
    new Set(
      [city, ...(params.tripCities ?? [])]
        .map((c) => c.trim())
        .filter((c) => Boolean(c) && c.toLowerCase() !== "destination")
    )
  );
  const tripCountry = detectCountryForCities(contextCities);

  if (/^https?:\/\/.*google\./i.test(q)) {
    const parsed = parseGoogleMapsUrl(q, city);
    if (parsed) {
      return { results: [parsed], source: "google-maps-url" };
    }
  }

  const { places: catalogPlaces } = await loadCatalogForCities(contextCities);
  const filterByCategory = (items: PlaceSearchResult[]) =>
    category === "all"
      ? items
      : items.filter((i) => i.listCategoryKey === category);

  // Empty query -> show local catalog suggestions for the active city (or live discovery if empty)
  if (!q) {
    const cityMatches = filterByCategory(
      matchCatalogFromList(catalogPlaces, contextCities, {
        limit: 24,
        prioritizeFirstCity: true,
      }).map(catalogPlaceToSearchResult)
    );

    if (cityMatches.length > 0 || params.skipLive) {
      return { results: cityMatches.slice(0, 16), source: "catalog" };
    }

    if (city) {
      const liveCity = await discoverLivePlacesForCity({
        city,
        category,
        limit: 12,
      });
      if (liveCity.length > 0) {
        return { results: liveCity, source: "live-discovery" };
      }
    }

    return { results: [], source: "empty" };
  }

  const queryDestination = resolveCityMeta(q);
  const normTokens = normalizeDestinationToken(q).split(/\s+/).filter(Boolean);

  const catalogMatches: PlaceSearchResult[] = filterByCategory(
    catalogPlaces
      .filter((p) => {
        const hay = normalizeDestinationToken(
          `${p.name} ${p.city} ${p.country} ${p.address} ${p.notes ?? ""} ${p.listCategoryKey}`
        );
        if (!normTokens.every((t) => hay.includes(t))) return false;
        if (contextCities.length > 0 && !queryDestination) {
          const inTrip =
            contextCities.some(
              (tc) => doesPlaceMatchCityToken(p.city, p.country, tc) !== null
            ) ||
            (tripCountry &&
              normalizeDestinationToken(p.country) ===
                normalizeDestinationToken(tripCountry));
          return Boolean(inTrip);
        }
        return true;
      })
      .map(catalogPlaceToSearchResult)
  );

  if (params.skipLive) {
    return { results: catalogMatches.slice(0, 12), source: "catalog" };
  }

  const cityCoords = city ? await resolveCityCoordsClient(city) : null;
  const queryStr =
    city && !q.toLowerCase().includes(city.toLowerCase()) ? `${q} ${city}` : q;

  let liveResults = await queryPhotonSearch(queryStr, city, cityCoords);
  let liveSource = liveResults.length > 0 ? "photon" : "";

  if (liveResults.length < 3) {
    const nomResults = await queryNominatimBounded(
      city && !q.toLowerCase().includes(city.toLowerCase()) ? `${q}, ${city}` : q,
      city,
      cityCoords
    );
    if (nomResults.length > 0) {
      const seenLive = new Set(liveResults.map((r) => normalizeDestinationToken(r.name)));
      liveResults = [
        ...liveResults,
        ...nomResults.filter((r) => !seenLive.has(normalizeDestinationToken(r.name))),
      ];
      liveSource = liveSource ? "photon" : "nominatim";
    }
  }

  const seen = new Set(catalogMatches.map((c) => normalizeDestinationToken(c.name)));
  const merged = [
    ...catalogMatches,
    ...filterByCategory(liveResults).filter(
      (r) => !seen.has(normalizeDestinationToken(r.name))
    ),
  ].slice(0, 14);

  return {
    results: merged,
    source:
      liveResults.length > 0
        ? catalogMatches.length > 0
          ? "hybrid"
          : liveSource || "photon"
        : catalogMatches.length > 0
          ? "catalog"
          : "empty",
  };
}

// ============================================================================
// 7. CITY SUGGESTIONS FOR NEW TRIPS — Local Catalog + Live Discovery ($0)
// ============================================================================
export function placeResultToSavedPlace(
  item: PlaceSearchResult,
  opts: {
    memberId: string;
    placeLists?: PlaceList[];
    explicitListIds?: string[];
  }
): SavedPlace {
  const now = new Date().toISOString();
  const lists = opts.placeLists ?? [];

  const findListId = (keyword: string) =>
    lists.find((l) => l.name.toLowerCase().includes(keyword))?.id;

  let listIds: string[] = opts.explicitListIds ?? [];
  if (!opts.explicitListIds && lists.length > 0) {
    const key = item.listCategoryKey;
    const restaurantsListId = findListId("restaurant");
    const activitiesListId = findListId("activit");
    const sightsListId = findListId("sight");
    const shoppingListId = findListId("shop");
    const cafesListId = findListId("cafe") ?? findListId("coffee");

    if (key === "cafes") {
      listIds = cafesListId
        ? [cafesListId]
        : restaurantsListId
          ? [restaurantsListId]
          : [];
    } else if (key === "restaurants") {
      listIds = restaurantsListId ? [restaurantsListId] : [];
    } else if (key === "activities") {
      listIds = activitiesListId ? [activitiesListId] : [];
    } else if (key === "shopping") {
      listIds = shoppingListId ? [shoppingListId] : [];
    } else if (sightsListId) {
      listIds = [sightsListId];
    }
  }

  const locationSource =
    item.source === "google-maps-url"
      ? "maps"
      : item.klookUrl
        ? "klook"
        : item.source === "photon" ||
            item.source === "nominatim" ||
            item.source === "overpass"
          ? "nominatim"
          : "estimate";

  const sourceLabel =
    item.source === "google-maps-url"
      ? "Google Maps URL"
      : item.klookUrl
        ? "Klook Activity"
        : item.source === "catalog"
          ? "Local Catalog"
          : item.source === "wikipedia"
            ? "Wikipedia"
            : item.source === "overpass" ||
                item.source === "photon" ||
                item.source === "nominatim"
              ? "OpenStreetMap"
              : "City Suggestion";

  return {
    id: `sp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: item.name,
    category: item.category,
    defaultDurationMinutes: item.defaultDurationMinutes,
    location: {
      auto: {
        address: item.address,
        city: item.city,
        lat: item.lat,
        lng: item.lng,
      },
      manual: null,
      isOverridden: false,
      source: locationSource,
      sourceLabel,
      sourceUrl: item.klookUrl,
      fetchedAt: now,
    },
    budget: {
      auto: item.estimatedPrice
        ? {
            amount: item.estimatedPrice.amount,
            currency: item.estimatedPrice.currency,
            unit: "per_person",
          }
        : { amount: 0, currency: "PHP", unit: "per_person" },
      manual: null,
      isOverridden: false,
      source: item.klookUrl ? "klook" : "estimate",
      sourceLabel: item.klookUrl ? "Klook" : "Estimate",
      sourceUrl: item.klookUrl,
      fetchedAt: now,
    },
    klookUrl: item.klookUrl,
    notes: item.notes,
    ...(item.guideId ? { guideId: item.guideId } : {}),
    listIds,
    addedBy: opts.memberId,
    addedAt: now,
  };
}

export async function suggestPlacesForTripClient(params: {
  cities: string[];
  memberId?: string;
  placeLists?: PlaceList[];
  limit?: number;
}): Promise<SavedPlace[]> {
  const cities = params.cities.map((c) => c.trim()).filter(Boolean);
  const memberId = params.memberId ?? "u-you";
  const lists = params.placeLists ?? [];
  const limit = params.limit ?? 16;

  const { places: catalogPlaces } = await loadCatalogForCities(cities);
  const matched = matchCatalogFromList(catalogPlaces, cities, { limit });

  const suggestions: SavedPlace[] = matched.map((c) =>
    placeResultToSavedPlace(catalogPlaceToSearchResult(c), {
      memberId,
      placeLists: lists,
    })
  );

  // Supplement uncovered cities with live Wikipedia + Overpass discovery
  const coveredCities = new Set(
    matched.flatMap((c) => [
      normalizeDestinationToken(c.city),
      normalizeDestinationToken(c.country),
    ])
  );
  const uncoveredCities = cities.filter((city) => {
    const norm = normalizeDestinationToken(city);
    return !Array.from(coveredCities).some(
      (cc) => cc.includes(norm) || norm.includes(cc)
    );
  });

  const existingNames = new Set(
    suggestions.map((s) => normalizeDestinationToken(s.name))
  );

  for (const city of uncoveredCities.slice(0, 3)) {
    const live = await discoverLivePlacesForCity({
      city,
      category: "all",
      excludeNames: existingNames,
      limit: 6,
    });
    for (const item of live) {
      const norm = normalizeDestinationToken(item.name);
      if (existingNames.has(norm)) continue;
      existingNames.add(norm);
      suggestions.push(
        placeResultToSavedPlace(item, { memberId, placeLists: lists })
      );
    }
  }

  return suggestions;
}
