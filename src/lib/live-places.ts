import { useEffect, useState } from "react";
import { normalizeDestinationToken } from "@/lib/city-catalog";
import { discoverLivePlacesForCity, type PlaceSearchResult } from "@/lib/client-services";

const found = new Map<string, Promise<PlaceSearchResult[]>>();

/** Well-known places in a city the guide doesn't cover, looked up once until the app closes */
export function livePlaces(city: string): Promise<PlaceSearchResult[]> {
  const key = normalizeDestinationToken(city);
  let search = found.get(key);
  if (!search) {
    search = discoverLivePlacesForCity({ city, limit: 24 }).then((places) =>
      places.map((place) => ({ ...place, city }))
    );
    found.set(key, search);
    // Nothing found may only mean no connection, so the next visit looks again
    const forget = () => found.delete(key);
    search.then((places) => places.length || forget(), forget);
  }
  return search;
}

/** Null while looking. Without a city there is nothing to look for. */
export function useLivePlaces(city: string | null): PlaceSearchResult[] | null {
  const [got, setGot] = useState<{ city: string; places: PlaceSearchResult[] } | null>(null);
  useEffect(() => {
    if (!city) return;
    let alive = true;
    void livePlaces(city)
      .catch(() => [])
      .then((places) => {
        if (alive) setGot({ city, places });
      });
    return () => {
      alive = false;
    };
  }, [city]);
  if (!city) return NONE;
  return got?.city === city ? got.places : null;
}
const NONE: PlaceSearchResult[] = [];
