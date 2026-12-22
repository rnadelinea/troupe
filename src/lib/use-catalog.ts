"use client";

import { useEffect, useState } from "react";
import { loadCatalogForCities } from "@/lib/catalog-loader";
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
