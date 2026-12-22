import { NextResponse } from "next/server";
import {
  doesPlaceMatchCityToken,
  matchCatalogForCities,
  resolveCityMeta,
} from "@/lib/city-catalog";
import type { PlaceList, SavedPlace } from "@/types/trip";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      cities?: string[];
      memberId?: string;
      placeLists?: PlaceList[];
      limit?: number;
    };

    const cities = (body.cities ?? []).map((c) => c.trim()).filter(Boolean);
    const memberId = body.memberId ?? "u-you";
    const lists = body.placeLists ?? [];
    const limit = Math.max(8, Math.min(24, body.limit ?? 18));
    const now = new Date().toISOString();

    const findListId = (keyword: string) =>
      lists.find((l) => l.name.toLowerCase().includes(keyword))?.id;

    const restaurantsListId = findListId("restaurant");
    const cafesListId = findListId("cafe") ?? findListId("coffee");
    const activitiesListId = findListId("activit");
    const sightsListId = findListId("sight");
    const shoppingListId = findListId("shop");

    const mapCategoryToListId = (
      key: "restaurants" | "activities" | "sights" | "shopping" | "cafes"
    ): string[] => {
      if (key === "cafes") {
        if (cafesListId) return [cafesListId];
        return restaurantsListId ? [restaurantsListId] : [];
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

    // 1. Match rich, city-balanced curated travel suggestions for the requested cities/countries
    const curated = matchCatalogForCities(cities, { limit });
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

    // 2. For any city NOT covered by curated catalog, query OpenStreetMap live for real English POIs
    const uncoveredCities = cities.filter(
      (city) =>
        !curated.some((c) => doesPlaceMatchCityToken(c.city, c.country, city) !== null)
    );

    for (const city of uncoveredCities.slice(0, 3)) {
      const cityCurrency = resolveCityMeta(city)?.currency ?? "PHP";
      const queries: Array<{
        q: string;
        category: SavedPlace["category"];
        listKey: "sights" | "restaurants";
      }> = [
        { q: `tourist attraction ${city}`, category: "sight", listKey: "sights" },
        { q: `restaurant ${city}`, category: "food", listKey: "restaurants" },
      ];

      for (const spec of queries) {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 3500);
          const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&namedetails=1&accept-language=en&limit=3&q=${encodeURIComponent(
            spec.q
          )}`;
          const res = await fetch(url, {
            signal: controller.signal,
            headers: {
              "User-Agent": "TroupeTripPlanner/0.1 (collaborative travel planner)",
              "Accept-Language": "en",
            },
          });
          clearTimeout(timer);
          if (!res.ok) continue;

          const rows = (await res.json()) as Array<{
            place_id: number;
            name?: string;
            display_name: string;
            lat: string;
            lon: string;
            namedetails?: Record<string, string>;
          }>;

          for (const row of rows) {
            const name =
              row.namedetails?.["name:en"] ||
              row.name?.trim() ||
              row.display_name.split(",")[0]?.trim();
            if (!name) continue;
            if (suggestions.some((s) => s.name.toLowerCase() === name.toLowerCase())) {
              continue;
            }
            suggestions.push({
              id: `sp-osm-${Date.now()}-${row.place_id}`,
              name,
              category: spec.category,
              defaultDurationMinutes: spec.category === "food" ? 75 : 90,
              location: {
                auto: {
                  address: row.display_name,
                  city,
                  lat: Number(row.lat),
                  lng: Number(row.lon),
                },
                manual: null,
                isOverridden: false,
                source: "nominatim",
                sourceLabel: "OpenStreetMap",
                fetchedAt: now,
              },
              budget: {
                auto: { amount: 0, currency: cityCurrency, unit: "per_person" },
                manual: null,
                isOverridden: false,
                source: "estimate",
                sourceLabel: "Estimate",
                fetchedAt: now,
              },
              listIds: mapCategoryToListId(spec.listKey),
              addedBy: memberId,
              addedAt: now,
            });
          }
        } catch {
          // ignore network timeout for optional live city suggestion
        }
      }
    }

    return NextResponse.json({
      suggestions,
      count: suggestions.length,
    });
  } catch {
    return NextResponse.json({ suggestions: [], count: 0 });
  }
}
