import { useEffect, useMemo, useSyncExternalStore } from "react";
import { resolveCityMeta } from "@/lib/city-catalog";
import { getBasePath } from "@/lib/firebase";
import { isCurrent, type Network } from "@/lib/transit";
import type { TripDay } from "@/types/trip";

/** Cities with a file in public/transit */
const COVERED = new Set(["seoul", "busan"]);
const NONE: Network[] = [];

const nets = new Map<string, Network>();
const loading = new Map<string, Promise<void>>();
const waiting = new Set<() => void>();
let version = 0;

const slugsOf = (day?: Pick<TripDay, "city" | "transferToCity">) =>
  [...new Set([day?.city, day?.transferToCity].map((city) => resolveCityMeta(city)?.slug))]
    .filter((slug): slug is string => Boolean(slug && COVERED.has(slug)));

/** Fetches a city's subway once. Never fails: without it there's nothing to suggest. */
function load(slug: string): Promise<void> {
  let task = loading.get(slug);
  if (!task) {
    task = fetch(`${getBasePath().replace(/\/+$/, "")}/transit/${slug}.json`)
      .then(async (res) => {
        if (!res.ok) throw new Error(`${res.status}`);
        const net = (await res.json()) as Network;
        if (!isCurrent(net)) return;
        nets.set(slug, net);
        version++;
        waiting.forEach((tell) => tell());
      })
      .catch(() => {
        loading.delete(slug);
        window.addEventListener("online", () => void load(slug), { once: true });
      });
    loading.set(slug, task);
  }
  return task;
}

/** The subways of a day's cities that have arrived so far */
export const networksOf = (day?: Pick<TripDay, "city" | "transferToCity">): Network[] =>
  slugsOf(day).flatMap((slug) => nets.get(slug) ?? []);

function subscribe(tell: () => void) {
  waiting.add(tell);
  return () => void waiting.delete(tell);
}

/** The subways of a day's cities, fetched when first needed */
export function useNetworks(day?: Pick<TripDay, "city" | "transferToCity">): Network[] {
  const now = useSyncExternalStore(subscribe, () => version, () => 0);
  const slugs = slugsOf(day).join("|");
  useEffect(() => {
    if (slugs) slugs.split("|").forEach((slug) => void load(slug));
  }, [slugs]);
  return useMemo(() => {
    const found = slugs ? slugs.split("|").flatMap((slug) => nets.get(slug) ?? []) : NONE;
    return found.length ? found : NONE;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slugs, now]);
}
