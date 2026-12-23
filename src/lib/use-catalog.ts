"use client";

import { useEffect, useMemo, useState } from "react";
import { resolveCityMeta, normalizeDestinationToken } from "@/lib/city-catalog";
import { loadCatalogIndex, loadCatalogForCities, type CatalogIndexFile } from "@/lib/catalog-loader";
import {
  catalogPlaceToSearchResult,
  type PlaceSearchResult,
} from "@/lib/client-services";

/** The suggested places for some cities, or null while they load. */
export function useCatalog(cities: string[]): PlaceSearchResult[] | null {
  const key = cities.join("|");
  const [loaded, setLoaded] = useState<{ key: string; places: PlaceSearchResult[] } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadCatalogForCities(key ? key.split("|") : [])
      .then(({ places }) => places.map(catalogPlaceToSearchResult))
      .catch(() => [])
      .then((places) => {
        if (!cancelled) setLoaded({ key, places });
      });
    return () => {
      cancelled = true;
    };
  }, [key]);

  return loaded?.key === key ? loaded.places : null;
}

/** Keep itinerary cities first and include day trips without modifying the itinerary. */
export function useDiscoveryCities(cities: string[]) {
  const [index, setIndex] = useState<CatalogIndexFile | null>(null);
  useEffect(() => {
    void loadCatalogIndex().then(setIndex);
  }, []);
  return useMemo(() => {
    if (!index) return cities;
    const countries = new Set(cities.map(city => resolveCityMeta(city)?.country));
    const known = new Set(cities.map(normalizeDestinationToken));
    const extra = index.cities.filter(entry =>
      entry.count > 0 && countries.has(entry.country) && !known.has(normalizeDestinationToken(entry.city))
    );
    // The nearest to the trip first
    const stops = cities.map(resolveCityMeta).filter(meta => meta !== null);
    const away = (city: string) => {
      const to = resolveCityMeta(city);
      return to ? Math.min(...stops.map(at => Math.hypot(at.lat - to.lat, (at.lng - to.lng) * 0.82))) : Infinity;
    };
    return [...cities, ...extra.map(entry => entry.city).sort((a, b) => away(a) - away(b))];
  }, [cities, index]);
}
