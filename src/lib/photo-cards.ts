import colorsJson from "../../data/photo-colors.json";
import {
  doesPlaceMatchCityToken,
  isCountryOnlyToken,
  normalizeDestinationToken,
  resolveCityMeta,
} from "@/lib/city-catalog";
import type { PlaceSearchResult } from "@/lib/client-services";
import { findGuide } from "@/lib/guide";
import { placeArt } from "@/lib/place-art";
import { plainArt, type PlaceArt } from "@/lib/plain-art";
import { checkedPhoto } from "@/lib/place-photos";
import { themeOf, themesFor } from "@/lib/themes";
import type { SavedPlace } from "@/types/trip";

const COLORS = colorsJson as Record<string, string>;
const keyOf = normalizeDestinationToken;

/** The photo PlacePhoto shows for a place, as "<folder>/<id>", or null when it has no clean one */
export function photoOf(item: Pick<PlaceSearchResult, "name" | "city" | "guideId">): string | null {
  const checked = checkedPhoto(item.name, item.city)?.url?.match(/(?:places|non-commercial-photos)\/[^/]+(?=\.webp$)/)?.[0];
  if (checked) return checked;
  const guide = findGuide(item);
  const cover = guide?.photos?.[0];
  if (cover) {
    // Frames from a reel may have a caption on them. A place elsewhere may share the name
    return cover.startsWith("ig_") || keyOf(guide.city) !== keyOf(item.city)
      ? null
      : `guide/${cover.replace(/\.webp$/, "")}`;
  }
  return null;
}

/** Whether a place is in one of the trip's cities. "Japan" as a stop means anywhere in it, "Kyoto, Japan" doesn't. */
export function inArea(item: Pick<PlaceSearchResult, "city">, cities: string[]): boolean {
  const country = resolveCityMeta(item.city)?.country ?? "";
  return cities.some((city) => {
    const match = doesPlaceMatchCityToken(item.city, country, city);
    return match === "city" || (match === "country" && isCountryOnlyToken(city) !== null);
  });
}

/** Deals one from each pile in turn, so the same kind doesn't come up over and over */
function deal<T>(items: T[], pileOf: (item: T) => string): T[] {
  const piles = new Map<string, T[]>();
  for (const item of items) piles.set(pileOf(item), [...(piles.get(pileOf(item)) ?? []), item]);
  const dealt: T[] = [];
  for (let turn = 0; dealt.length < items.length; turn++)
    for (const pile of piles.values()) if (pile[turn]) dealt.push(pile[turn]);
  return dealt;
}

/** Every place with a photo in these cities. The order stays the same however many are saved or skipped. */
export function photoDeck(catalog: PlaceSearchResult[], cities: string[]): PlaceSearchResult[] {
  const seen = new Set<string>();
  const items = catalog.filter((item) => {
    const id = `${keyOf(item.city)}|${keyOf(item.name) || item.name}`;
    if (seen.has(id) || !inArea(item, cities) || !photoOf(item)) return false;
    seen.add(id);
    return true;
  });
  return deal(deal(items, (item) => `${item.city}|${themeOf(item)}`), (item) => item.city);
}

/** The cities in a deck, in the order the trip visits them */
export function citiesIn(deck: PlaceSearchResult[], cities: string[]): string[] {
  const at = (city: string) => {
    const stop = cities.findIndex((name) => inArea({ city }, [name]));
    return stop < 0 ? cities.length : stop;
  };
  return [...new Set(deck.map((item) => item.city))].sort((a, b) => at(a) - at(b));
}

export const savedAs = (item: Pick<PlaceSearchResult, "name">, saved: SavedPlace[]) =>
  saved.find((place) => keyOf(place.name) === keyOf(item.name));

/** What is still to look at */
export function cardsLeft(
  deck: PlaceSearchResult[],
  { saved, skipped, city }: { saved: SavedPlace[]; skipped: string[]; city: string | null }
): PlaceSearchResult[] {
  const gone = new Set(skipped);
  const names = new Set(saved.map((place) => keyOf(place.name)));
  return deck.filter(
    (item) => (!city || item.city === city) && !gone.has(item.id) && !names.has(keyOf(item.name))
  );
}

export interface Choice {
  item: PlaceSearchResult;
  way: "save" | "skip";
}
/** The last choice that still stands, and the ones before it. One undone somewhere else is passed over. */
export function lastChoice(
  history: Choice[],
  { saved, skipped }: { saved: SavedPlace[]; skipped: string[] }
): { choice: Choice; before: Choice[] } | null {
  for (let i = history.length - 1; i >= 0; i--) {
    const choice = history[i];
    if (choice.way === "skip" ? skipped.includes(choice.item.id) : savedAs(choice.item, saved))
      return { choice, before: history.slice(0, i) };
  }
  return null;
}

/** Skips are yours alone: they stay on this device and are never part of the shared trip */
const SKIPPED_KEY = "troupe_skipped_photos_v1";
type Store = Pick<Storage, "getItem" | "setItem">;
function allSkipped(store: Store): Record<string, string[]> {
  try {
    const all = JSON.parse(store.getItem(SKIPPED_KEY) ?? "{}");
    return all && typeof all === "object" && !Array.isArray(all) ? all : {};
  } catch {
    return {};
  }
}
export function readSkipped(store: Store, tripId: string): string[] {
  const mine = allSkipped(store)[tripId];
  return Array.isArray(mine) ? mine.filter((id) => typeof id === "string") : [];
}
export function writeSkipped(store: Store, tripId: string, ids: string[]) {
  const all = allSkipped(store);
  if (ids.length) all[tripId] = ids;
  else delete all[tripId];
  try {
    store.setItem(SKIPPED_KEY, JSON.stringify(all));
  } catch {
    // Storage is full: they stay skipped until the app closes
  }
}

/** The drawing on a card's stamp: the place's own, or the one for its kind */
export function stampFor(item: PlaceSearchResult): PlaceArt {
  const theme = themeOf(item);
  return (
    placeArt(item.name) ??
    placeArt(themesFor([item]).find((t) => t.id === theme)?.art ?? "") ??
    plainArt(item.category)
  );
}

/** The photo's main color, or its drawing's until the photo has been measured */
export const tintOf = (item: PlaceSearchResult) => COLORS[photoOf(item) ?? ""] ?? stampFor(item).sky;

/** How far a card goes before letting go counts, in its own widths */
export const FAR = 0.3;
/** Pixels a millisecond that count as a flick */
const FAST = 0.45;
/** Where a card let go of at `dx` with this speed ends up. Right saves, left skips. */
export function wayOf(dx: number, speed: number, width: number): Choice["way"] | null {
  const flicked = Math.abs(speed) > FAST;
  // Flicked back towards the middle is a change of mind
  if (flicked && Math.sign(speed) !== Math.sign(dx)) return null;
  if (Math.abs(dx) < (flicked ? 24 : width * FAR)) return null;
  return dx > 0 ? "save" : "skip";
}
