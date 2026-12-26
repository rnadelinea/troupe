import { isCountryOnlyToken, normalizeDestinationToken, resolveCityMeta } from "@/lib/city-catalog";
import { getEffectiveField, type SavedPlace } from "@/types/trip";

type Place = SavedPlace | { name: string; city: string; guideId?: string };

/** A free-form stop or a catalog result can share a name with a place in another city. */
export function placeNameKey(name: string, city: string) {
  const where = isCountryOnlyToken(city) ? city : resolveCityMeta(city)?.city ?? city;
  return JSON.stringify([normalizeDestinationToken(where), normalizeDestinationToken(name) || name.trim()]);
}

export function placeMatchKey(place: Place) {
  const city = "location" in place ? getEffectiveField(place.location)?.city : place.city;
  return placeNameKey(place.name, city ?? "");
}

type Lookup = (place: Place) => SavedPlace | undefined;
const lookups = new WeakMap<SavedPlace[], Lookup>();

/** Prefer a saved ID, then the guide ID (which survives renames), then the local name. */
export function savedPlaceLookup(places: SavedPlace[]) {
  const known = lookups.get(places);
  if (known) return known;
  const byId = new Map<string, SavedPlace>();
  const byGuide = new Map<string, SavedPlace>();
  const byName = new Map<string, SavedPlace>();
  for (const place of places) {
    byId.set(place.id, place);
    if (place.guideId) byGuide.set(place.guideId, place);
    byName.set(placeMatchKey(place), place);
  }
  const lookup: Lookup = (place) => {
    const exact = "location" in place ? byId.get(place.id) : undefined;
    if (exact) return exact;
    const guide = place.guideId ? byGuide.get(place.guideId) : undefined;
    if (guide) return guide;
    const named = byName.get(placeMatchKey(place));
    if (named?.guideId && place.guideId && named.guideId !== place.guideId) return undefined;
    return named;
  };
  lookups.set(places, lookup);
  return lookup;
}
