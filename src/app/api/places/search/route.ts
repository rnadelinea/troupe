import { NextResponse } from "next/server";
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
  source: "nominatim" | "estimate";
}

const POPULAR_PLACES: PlaceSearchResult[] = [
  {
    id: "pop-meiji",
    name: "Meiji Jingu Shrine",
    address: "1-1 Yoyogikamizonocho, Shibuya-ku, Tokyo",
    city: "Tokyo",
    lat: 35.6764,
    lng: 139.6993,
    category: "sight",
    defaultDurationMinutes: 90,
    estimatedPrice: { amount: 0, currency: "JPY" },
    source: "estimate",
  },
  {
    id: "pop-tsukiji",
    name: "Tsukiji Outer Market",
    address: "4-16-2 Tsukiji, Chuo City, Tokyo",
    city: "Tokyo",
    lat: 35.6655,
    lng: 139.7707,
    category: "food",
    defaultDurationMinutes: 90,
    estimatedPrice: { amount: 2500, currency: "JPY" },
    source: "estimate",
  },
  {
    id: "pop-fushimi",
    name: "Fushimi Inari Taisha",
    address: "68 Fukakusa Yabunouchicho, Fushimi Ward, Kyoto",
    city: "Kyoto",
    lat: 34.9671,
    lng: 135.7727,
    category: "sight",
    defaultDurationMinutes: 120,
    estimatedPrice: { amount: 0, currency: "JPY" },
    source: "estimate",
  },
  {
    id: "pop-kinkakuji",
    name: "Kinkaku-ji (Golden Pavilion)",
    address: "1 Kinkakujicho, Kita Ward, Kyoto",
    city: "Kyoto",
    lat: 35.0394,
    lng: 135.7292,
    category: "sight",
    defaultDurationMinutes: 75,
    estimatedPrice: { amount: 500, currency: "JPY" },
    source: "estimate",
  },
  {
    id: "pop-osaka-castle",
    name: "Osaka Castle Park",
    address: "1-1 Osakajo, Chuo Ward, Osaka",
    city: "Osaka",
    lat: 34.6873,
    lng: 135.5262,
    category: "sight",
    defaultDurationMinutes: 105,
    estimatedPrice: { amount: 600, currency: "JPY" },
    source: "estimate",
  },
  {
    id: "pop-kuromon",
    name: "Kuromon Ichiba Market",
    address: "2-4-1 Nipponbashi, Chuo Ward, Osaka",
    city: "Osaka",
    lat: 34.6655,
    lng: 135.5064,
    category: "food",
    defaultDurationMinutes: 90,
    estimatedPrice: { amount: 2800, currency: "JPY" },
    source: "estimate",
  },
  {
    id: "pop-myeongdong",
    name: "Myeongdong Night Market",
    address: "Myeongdong-gil, Jung-gu, Seoul",
    city: "Seoul",
    lat: 37.5636,
    lng: 126.9827,
    category: "food",
    defaultDurationMinutes: 120,
    estimatedPrice: { amount: 25000, currency: "KRW" },
    source: "estimate",
  },
  {
    id: "pop-jewel",
    name: "Jewel Changi Airport Rain Vortex",
    address: "78 Airport Blvd, Singapore",
    lat: 1.3602,
    lng: 103.9898,
    city: "Singapore",
    category: "sight",
    defaultDurationMinutes: 90,
    estimatedPrice: { amount: 8, currency: "SGD" },
    source: "estimate",
  },
];

function inferCategory(type?: string, cls?: string): PlaceCategory {
  const combined = `${cls ?? ""} ${type ?? ""}`.toLowerCase();
  if (/restaurant|cafe|food|bar|bakery|ramen|sushi|market/.test(combined)) return "food";
  if (/hotel|hostel|guest_house|resort|motel/.test(combined)) return "stay";
  if (/station|airport|bus|ferry|rail/.test(combined)) return "transit";
  if (/theme_park|museum|zoo|aquarium|attraction|park/.test(combined)) return "activity";
  return "sight";
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") ?? "").trim();
  const city = (searchParams.get("city") ?? "").trim();

  if (!q) {
    const local = city
      ? POPULAR_PLACES.filter((p) =>
          p.city.toLowerCase().includes(city.toLowerCase())
        )
      : POPULAR_PLACES;
    return NextResponse.json({
      results: local.length > 0 ? local : POPULAR_PLACES.slice(0, 6),
      source: "curated",
    });
  }

  const curatedMatches = POPULAR_PLACES.filter((p) => {
    const hay = `${p.name} ${p.city} ${p.address}`.toLowerCase();
    return q
      .toLowerCase()
      .split(/\s+/)
      .every((t) => hay.includes(t));
  });

  try {
    const queryStr = city && !q.toLowerCase().includes(city.toLowerCase())
      ? `${q}, ${city}`
      : q;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6&q=${encodeURIComponent(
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

    if (!res.ok) throw new Error(`Nominatim ${res.status}`);
    const data = (await res.json()) as Array<{
      place_id: number;
      name?: string;
      display_name: string;
      lat: string;
      lon: string;
      class?: string;
      type?: string;
      address?: {
        city?: string;
        town?: string;
        village?: string;
        state?: string;
        suburb?: string;
      };
    }>;

    const liveResults: PlaceSearchResult[] = data.map((item) => {
      const detectedCity =
        item.address?.city ??
        item.address?.town ??
        item.address?.state ??
        city ??
        "Destination";
      const shortName =
        item.name?.trim() || item.display_name.split(",")[0]?.trim() || q;
      const category = inferCategory(item.type, item.class);

      return {
        id: `nom-${item.place_id}`,
        name: shortName,
        address: item.display_name,
        city: detectedCity,
        lat: Number(item.lat),
        lng: Number(item.lon),
        category,
        defaultDurationMinutes: category === "food" ? 75 : 90,
        source: "nominatim",
      };
    });

    // Deduplicate curated + live
    const seen = new Set(curatedMatches.map((c) => c.name.toLowerCase()));
    const merged = [
      ...curatedMatches,
      ...liveResults.filter((r) => !seen.has(r.name.toLowerCase())),
    ].slice(0, 8);

    return NextResponse.json({
      results: merged,
      source: "nominatim",
      fetchedAt: new Date().toISOString(),
    });
  } catch {
    return NextResponse.json({
      results: curatedMatches,
      source: "curated-fallback",
      fetchedAt: new Date().toISOString(),
    });
  }
}
