import { useEffect, useSyncExternalStore } from "react";
import { resolveCityMeta } from "@/lib/city-catalog";
import { getBasePath } from "@/lib/firebase";
import { addFacts, type Facts } from "@/lib/place-facts";
import { addKlook, type KlookOption } from "@/lib/place-klook";
import { addLocalNames } from "@/lib/local-name";
import { addPhotos, type PhotoCredit } from "@/lib/place-photos";

/** What a city's file has, as scripts/place-details.mjs writes it */
export interface CityDetails {
  city: string;
  photos: PhotoCredit[];
  facts: Array<{ name: string; facts: Facts }>;
  klook: Record<string, KlookOption[]>;
  localNames?: Array<{ name: string; localName: string; localAddress: string }>;
}

const loading = new Map<string, Promise<void>>();
const pendingRetry = new Set<string>();
let listeningOnline = false;
const waiting = new Set<() => void>();
let version = 0;
let telling: ReturnType<typeof setTimeout> | undefined;

function scheduleRetry(slug: string) {
  pendingRetry.add(slug);
  if (listeningOnline || typeof window === "undefined") return;
  listeningOnline = true;
  window.addEventListener("online", () => {
    listeningOnline = false;
    const slugs = [...pendingRetry];
    pendingRetry.clear();
    slugs.forEach((s) => void loadCityDetails(s));
  }, { once: true });
}

/** From here on checkedPhoto, placeFacts, klookOptions and bundledLocalName know the city's places */
export function addPlaceDetails({ city, photos, facts, klook, localNames }: CityDetails) {
  addPhotos(city, photos);
  addFacts(city, facts);
  addKlook(klook);
  if (localNames?.length) addLocalNames(city, localNames);
  // A country's cities arrive together, and the screen is drawn again once
  telling ??= setTimeout(() => {
    telling = undefined;
    version++;
    waiting.forEach((tell) => tell());
  });
}

/** Fetches the details of these cities, each once. Never fails: without them a place has its drawing and no facts. */
export async function loadPlaceDetails(cities: Array<string | undefined>): Promise<void> {
  const slugs = new Set(cities.map((city) => resolveCityMeta(city)?.slug));
  await Promise.all([...slugs].map((slug) => slug && loadCityDetails(slug)));
}
export function loadCityDetails(slug: string): Promise<void> {
  let task = loading.get(slug);
  if (!task) {
    const url = `${getBasePath().replace(/\/+$/, "")}/details/${slug}.json`;
    task = fetch(url)
      .then(async (res) => {
        if (!res.ok) throw new Error(`${res.status}`);
        pendingRetry.delete(slug);
        addPlaceDetails(await res.json());
        // The first time the app opens, its worker isn't there yet to keep the file for later without a connection
        const worker = typeof navigator !== "undefined" ? navigator.serviceWorker : undefined;
        if (worker && !worker.controller) {
          worker.addEventListener("controllerchange", () => void fetch(url).catch(() => {}), { once: true });
        }
      })
      .catch(() => {
        loading.delete(slug);
        scheduleRetry(slug);
      });
    loading.set(slug, task);
  }
  return task;
}

function subscribe(tell: () => void) {
  waiting.add(tell);
  return () => void waiting.delete(tell);
}

/** Draws the component again when details arrive, and fetches those of `cities`. Changes whenever there are more. */
export function usePlaceDetails(cities?: string): number {
  useEffect(() => {
    if (cities) void loadPlaceDetails(cities.split("|"));
  }, [cities]);
  return useSyncExternalStore(subscribe, () => version, () => 0);
}
