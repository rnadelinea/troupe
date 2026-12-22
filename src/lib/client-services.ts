import {
  CITY_PLACES_CATALOG,
  detectCountryForCities,
  doesPlaceMatchCityToken,
  matchCatalogForCities,
  normalizeDestinationToken,
  resolveCityMeta,
} from "@/lib/city-catalog";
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

export interface PlaceSearchResult {
  id: string;
  name: string;
  address: string;
  city: string;
  lat: number;
  lng: number;
  category: PlaceCategory;
  defaultDurationMinutes: number;
  estimatedPrice?: {
    amount: number;
    currency: CurrencyCode;
  };
  klookUrl?: string;
  source: "nominatim" | "google-maps-url" | "estimate";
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
// 3. PLACES SEARCH — Google Maps URL Parser + Catalog + Live OSM/Photon ($0)
// ============================================================================
function inferCategory(type?: string, cls?: string): PlaceCategory {
  const combined = `${cls ?? ""} ${type ?? ""}`.toLowerCase();
  if (
    /restaurant|cafe|food|bar|bakery|ramen|sushi|market|pub|fast_food/.test(
      combined
    )
  ) {
    return "food";
  }
  if (/hotel|hostel|guest_house|resort|motel|lodging/.test(combined)) {
    return "stay";
  }
  if (/station|airport|bus|ferry|rail|aerodrome/.test(combined)) {
    return "transit";
  }
  if (
    /theme_park|museum|zoo|aquarium|attraction|park|gallery|theatre/.test(
      combined
    )
  ) {
    return "activity";
  }
  return "sight";
}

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

    const placeMatch = parsed.pathname.match(/\/maps\/place\/([^/]+)/i);
    const decodedName = placeMatch?.[1]
      ? decodeURIComponent(placeMatch[1].replace(/\+/g, " "))
      : parsed.searchParams.get("q") || "Google Maps Pin";

    const atMatch = parsed.pathname.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    const dataMatch = raw.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
    const lat = Number(dataMatch?.[1] ?? atMatch?.[1]);
    const lng = Number(dataMatch?.[2] ?? atMatch?.[2]);

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

    return {
      id: `gmaps-${Date.now()}`,
      name: decodedName.trim(),
      address: `${decodedName.trim()}${cityHint ? `, ${cityHint}` : ""}`,
      city: cityHint || "Destination",
      lat,
      lng,
      category: "sight",
      defaultDurationMinutes: 90,
      source: "google-maps-url",
    };
  } catch {
    return null;
  }
}

async function queryLiveOsmGeocoders(
  queryStr: string,
  cityHint: string
): Promise<PlaceSearchResult[]> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&namedetails=1&accept-language=en&limit=6&q=${encodeURIComponent(
      queryStr
    )}`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);

    if (res.ok) {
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

      if (data.length > 0) {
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
          const category = inferCategory(item.type, item.class);
          return {
            id: `nom-${item.place_id}`,
            name: englishName,
            address: item.display_name,
            city: detectedCity,
            lat: Number(item.lat),
            lng: Number(item.lon),
            category,
            defaultDurationMinutes: category === "food" ? 75 : 90,
            source: "nominatim",
          };
        });
      }
    }
  } catch {
    // Fall back to Photon
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const url = `https://photon.komoot.io/api/?lang=en&limit=6&q=${encodeURIComponent(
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
          osm_key?: string;
          osm_value?: string;
        };
      }>;
    };

    return (json.features ?? [])
      .filter((f) => Boolean(f.properties?.name))
      .map((f, idx) => {
        const p = f.properties;
        const [lng, lat] = f.geometry.coordinates;
        const addr = [p.street, p.city, p.state, p.country]
          .filter(Boolean)
          .join(", ");
        const category = inferCategory(p.osm_value, p.osm_key);
        return {
          id: `ph-${p.osm_id ?? idx}-${Date.now()}`,
          name: p.name!,
          address: addr || cityHint || "Destination",
          city: p.city || p.state || cityHint || "Destination",
          lat,
          lng,
          category,
          defaultDurationMinutes: category === "food" ? 75 : 90,
          source: "nominatim",
        };
      });
  } catch {
    return [];
  }
}

export async function searchPlacesClient(params: {
  q: string;
  city: string;
  tripCities?: string[];
}): Promise<{
  results: PlaceSearchResult[];
  source: string;
}> {
  const q = params.q.trim();
  const city = params.city.trim();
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

  if (!q) {
    const cityMatches = matchCatalogForCities(contextCities, { limit: 16 }).map((c) => ({
      id: c.id,
      name: c.name,
      address: c.address,
      city: c.city,
      lat: c.lat,
      lng: c.lng,
      category: c.category,
      defaultDurationMinutes: c.defaultDurationMinutes,
      estimatedPrice: c.estimatedPrice,
      klookUrl: c.klookUrl,
      source: "estimate" as const,
    }));

    if (cityMatches.length > 0) {
      return { results: cityMatches, source: "curated" };
    }

    if (city) {
      const liveCity = await queryLiveOsmGeocoders(`attractions ${city}`, city);
      if (liveCity.length > 0) {
        return { results: liveCity, source: "live-osm" };
      }
    }

    return {
      results: CITY_PLACES_CATALOG.slice(0, 8).map((c) => ({
        id: c.id,
        name: c.name,
        address: c.address,
        city: c.city,
        lat: c.lat,
        lng: c.lng,
        category: c.category,
        defaultDurationMinutes: c.defaultDurationMinutes,
        estimatedPrice: c.estimatedPrice,
        klookUrl: c.klookUrl,
        source: "estimate" as const,
      })),
      source: "curated",
    };
  }

  const queryDestination = resolveCityMeta(q);
  const normTokens = normalizeDestinationToken(q).split(/\s+/).filter(Boolean);

  const curatedMatches: PlaceSearchResult[] = CITY_PLACES_CATALOG.filter((p) => {
    const hay = normalizeDestinationToken(
      `${p.name} ${p.city} ${p.country} ${p.address}`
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
  }).map((c) => ({
    id: c.id,
    name: c.name,
    address: c.address,
    city: c.city,
    lat: c.lat,
    lng: c.lng,
    category: c.category,
    defaultDurationMinutes: c.defaultDurationMinutes,
    estimatedPrice: c.estimatedPrice,
    klookUrl: c.klookUrl,
    source: "estimate",
  }));

  const queryStr =
    city && !q.toLowerCase().includes(city.toLowerCase()) ? `${q}, ${city}` : q;
  const liveResults = await queryLiveOsmGeocoders(queryStr, city);

  const seen = new Set(curatedMatches.map((c) => c.name.toLowerCase()));
  const merged = [
    ...curatedMatches,
    ...liveResults.filter((r) => !seen.has(r.name.toLowerCase())),
  ].slice(0, 12);

  return {
    results: merged,
    source: liveResults.length > 0 ? "live-osm" : "curated-fallback",
  };
}

// ============================================================================
// 4. CITY SUGGESTIONS FOR NEW TRIPS — Catalog + Live OSM Enrichment ($0)
// ============================================================================
export async function suggestPlacesForTripClient(params: {
  cities: string[];
  memberId?: string;
  placeLists?: PlaceList[];
  limit?: number;
}): Promise<SavedPlace[]> {
  const cities = params.cities.map((c) => c.trim()).filter(Boolean);
  const memberId = params.memberId ?? "u-you";
  const lists = params.placeLists ?? [];
  const now = new Date().toISOString();

  const findListId = (keyword: string) =>
    lists.find((l) => l.name.toLowerCase().includes(keyword))?.id;

  const restaurantsListId = findListId("restaurant");
  const activitiesListId = findListId("activit");
  const sightsListId = findListId("sight");
  const shoppingListId = findListId("shop");
  const cafesListId = findListId("cafe") ?? findListId("coffee");

  const mapCategoryToListId = (
    key: "restaurants" | "activities" | "sights" | "shopping" | "cafes"
  ): string[] => {
    if (key === "cafes") {
      return cafesListId
        ? [cafesListId]
        : restaurantsListId
          ? [restaurantsListId]
          : [];
    }
    if (key === "restaurants") {
      return restaurantsListId ? [restaurantsListId] : [];
    }
    if (key === "activities") {
      return activitiesListId ? [activitiesListId] : [];
    }
    if (key === "shopping") {
      return shoppingListId ? [shoppingListId] : [];
    }
    return sightsListId ? [sightsListId] : [];
  };

  const curated = matchCatalogForCities(cities, {
    limit: params.limit ?? 16,
  });
  const suggestions: SavedPlace[] = curated.map((c, idx) => ({
    id: `sp-sug-${Date.now()}-${idx}-${c.id}`,
    name: c.name,
    category: c.category,
    defaultDurationMinutes: c.defaultDurationMinutes,
    location: {
      auto: {
        address: c.address,
        city: c.city,
        lat: c.lat,
        lng: c.lng,
      },
      manual: null,
      isOverridden: false,
      source: c.klookUrl ? "klook" : "estimate",
      sourceLabel: c.klookUrl ? "Klook Activity" : "City Suggestion",
      sourceUrl: c.klookUrl,
      fetchedAt: now,
    },
    budget: {
      auto: c.estimatedPrice
        ? {
            amount: c.estimatedPrice.amount,
            currency: c.estimatedPrice.currency,
            unit: "per_person",
          }
        : { amount: 0, currency: "PHP", unit: "per_person" },
      manual: null,
      isOverridden: false,
      source: c.klookUrl ? "klook" : "estimate",
      sourceLabel: c.klookUrl ? "Klook" : "Estimate",
      sourceUrl: c.klookUrl,
      fetchedAt: now,
    },
    klookUrl: c.klookUrl,
    notes: c.notes,
    listIds: mapCategoryToListId(c.listCategoryKey),
    addedBy: memberId,
    addedAt: now,
  }));

  // Supplement any uncovered city with live English OSM lookups
  const coveredCities = new Set(
    curated.flatMap((c) => [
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

  for (const city of uncoveredCities.slice(0, 3)) {
    const liveSights = await queryLiveOsmGeocoders(`tourist attraction ${city}`, city);
    const liveFood = await queryLiveOsmGeocoders(`restaurant ${city}`, city);
    for (const item of [...liveSights.slice(0, 3), ...liveFood.slice(0, 2)]) {
      if (
        suggestions.some(
          (s) => s.name.toLowerCase() === item.name.toLowerCase()
        )
      ) {
        continue;
      }
      suggestions.push({
        id: `sp-osm-${Date.now()}-${item.id}`,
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
          source: "nominatim",
          sourceLabel: "OpenStreetMap",
          fetchedAt: now,
        },
        budget: {
          auto: { amount: 0, currency: "PHP", unit: "per_person" },
          manual: null,
          isOverridden: false,
          source: "estimate",
          sourceLabel: "Estimate",
          fetchedAt: now,
        },
        listIds: mapCategoryToListId(
          item.category === "food" ? "restaurants" : "sights"
        ),
        addedBy: memberId,
        addedAt: now,
      });
    }
  }

  return suggestions;
}
