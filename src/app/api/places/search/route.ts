import { NextResponse } from "next/server";
import { CITY_PLACES_CATALOG, matchCatalogForCities } from "@/lib/city-catalog";
import type { CurrencyCode, PlaceCategory } from "@/types/trip";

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

function inferCategory(type?: string, cls?: string): PlaceCategory {
  const combined = `${cls ?? ""} ${type ?? ""}`.toLowerCase();
  if (/restaurant|cafe|food|bar|bakery|ramen|sushi|market|pub|fast_food/.test(combined)) {
    return "food";
  }
  if (/hotel|hostel|guest_house|resort|motel|lodging/.test(combined)) {
    return "stay";
  }
  if (/station|airport|bus|ferry|rail|aerodrome/.test(combined)) {
    return "transit";
  }
  if (/theme_park|museum|zoo|aquarium|attraction|park|gallery|theatre/.test(combined)) {
    return "activity";
  }
  return "sight";
}

/**
 * Parses a pasted Google Maps Place URL ($0 — extracts place name + exact @lat,lng coordinates).
 * Example: https://www.google.com/maps/place/Banh+Mi+25/@21.0368,105.8498,17z/...
 */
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

    // Extract name from /maps/place/<Name>/
    const placeMatch = parsed.pathname.match(/\/maps\/place\/([^/]+)/i);
    const decodedName = placeMatch?.[1]
      ? decodeURIComponent(placeMatch[1].replace(/\+/g, " "))
      : parsed.searchParams.get("q") || "Google Maps Pin";

    // Extract coordinates from /@lat,lng or !3dlat!4dlng
    const atMatch = parsed.pathname.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    const dataMatch = raw.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
    const lat = Number(dataMatch?.[1] ?? atMatch?.[1]);
    const lng = Number(dataMatch?.[2] ?? atMatch?.[2]);

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return null;
    }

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

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") ?? "").trim();
  const city = (searchParams.get("city") ?? "").trim();

  // 1. Check if user pasted a Google Maps URL directly
  if (/^https?:\/\/.*google\./i.test(q)) {
    const parsed = parseGoogleMapsUrl(q, city);
    if (parsed) {
      return NextResponse.json({
        results: [parsed],
        source: "google-maps-url",
        fetchedAt: new Date().toISOString(),
      });
    }
  }

  // 2. Empty query: return city-relevant curated suggestions (or live city POIs)
  if (!q) {
    const cityMatches = matchCatalogForCities(city ? [city] : []).map((c) => ({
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
      return NextResponse.json({
        results: cityMatches,
        source: "curated",
      });
    }

    // If city isn't in curated catalog, try live Photon search for attractions in that city
    if (city) {
      const liveCityResults = await queryLiveGeocoders(
        `attractions ${city}`,
        city
      );
      if (liveCityResults.length > 0) {
        return NextResponse.json({
          results: liveCityResults,
          source: "live-osm",
          fetchedAt: new Date().toISOString(),
        });
      }
    }

    return NextResponse.json({
      results: CITY_PLACES_CATALOG.slice(0, 6).map((c) => ({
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
    });
  }

  // 3. Match curated catalog
  const curatedMatches: PlaceSearchResult[] = CITY_PLACES_CATALOG.filter((p) => {
    const hay = `${p.name} ${p.city} ${p.country} ${p.address}`.toLowerCase();
    return q
      .toLowerCase()
      .split(/\s+/)
      .every((t) => hay.includes(t));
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

  // 4. Query live free English OSM geocoders (Nominatim + Photon fallback)
  const queryStr =
    city && !q.toLowerCase().includes(city.toLowerCase()) ? `${q}, ${city}` : q;
  const liveResults = await queryLiveGeocoders(queryStr, city);

  const seen = new Set(curatedMatches.map((c) => c.name.toLowerCase()));
  const merged = [
    ...curatedMatches,
    ...liveResults.filter((r) => !seen.has(r.name.toLowerCase())),
  ].slice(0, 8);

  return NextResponse.json({
    results: merged,
    source: liveResults.length > 0 ? "live-osm" : "curated-fallback",
    liveAvailable: liveResults.length > 0,
    fetchedAt: new Date().toISOString(),
  });
}

async function queryLiveGeocoders(
  queryStr: string,
  cityHint: string
): Promise<PlaceSearchResult[]> {
  // Primary: OpenStreetMap Nominatim with English namedetails
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&namedetails=1&accept-language=en&limit=6&q=${encodeURIComponent(
      queryStr
    )}`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "TroupeTripPlanner/0.1 (collaborative travel planner)",
        "Accept-Language": "en",
      },
    });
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
    // Try Photon fallback below
  }

  // Secondary: Photon (fuzzy English OSM geocoder, $0, no API key)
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
