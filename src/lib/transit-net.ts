import { useEffect, useMemo, useSyncExternalStore } from "react";
import { resolveCityMeta } from "@/lib/city-catalog";
import { getBasePath } from "@/lib/firebase";
import type { BusNet } from "@/lib/buses";
import type { TimedBusNet } from "@/lib/timed-buses";
import { priced, type Fares } from "@/lib/fares";
import { isCurrent, type Network, type WalkNet } from "@/lib/transit";
import { dayRoute, kmBetween } from "@/lib/day-route";
import type { Trip, TripDay } from "@/types/trip";

/** Cities with files in public/transit. Buses are either measured, as in Seoul, or have a timetable. Some cities publish neither */
const COVERED: Record<string, { subway?: true; buses?: "measured" | "timed" }> = {
  seoul: { subway: true, buses: "measured" },
  busan: { subway: true },
  osaka: { subway: true },
  kyoto: { subway: true },
  nagoya: { subway: true, buses: "timed" },
  kanazawa: { subway: true, buses: "timed" },
  nara: { subway: true },
  takayama: { subway: true, buses: "timed" },
  taipei: { subway: true },
  kaohsiung: { subway: true },
  taichung: { subway: true },
};
/** What a city without a subway starts from */
const NO_SUBWAY = { lines: [], stations: [], legs: [], splits: [], changes: [], fares: { base: 0, step: 0, rows: [] } };
/** A stop this close to a city uses its trains. Kyoto and Osaka are 43 km apart, and the nearer one counts */
const NEAR_CITY_KM = 30;
const NONE: Network[] = [];

const nets = new Map<string, Network>();
let fares: Fares | undefined;
let faresTask: Promise<Fares> | undefined;
/** One for each set of fares, and the same one every time, or everything drawn from it would be worked out again */
const pricedNets = new Map<string, Network>();
const loading = new Map<string, Promise<void>>();
const pendingRetry = new Set<string>();
let listeningOnline = false;
const waiting = new Set<() => void>();
let version = 0;

function loadFares(): Promise<Fares> {
  if (fares) return Promise.resolve(fares);
  faresTask ??= read<Fares>("fares")
    .then((prices) => {
      fares = prices;
      return prices;
    })
    .catch((error) => {
      faresTask = undefined;
      throw error;
    });
  return faresTask;
}

function scheduleRetry(slug: string) {
  pendingRetry.add(slug);
  if (listeningOnline || typeof window === "undefined") return;
  listeningOnline = true;
  window.addEventListener("online", () => {
    listeningOnline = false;
    const slugs = [...pendingRetry];
    pendingRetry.clear();
    slugs.forEach((s) => void load(s));
  }, { once: true });
}

/** The covered cities of a day: the ones it's named after, and the ones its stops are in, as a day in Osaka can still say Kyoto */
export function citiesOf(trip: Trip, day?: TripDay): string[] {
  if (!day) return [];
  const named = [day.city, day.transferToCity].map((city) => resolveCityMeta(city)?.slug);
  const visited = dayRoute(trip, day).map(({ spot }) => {
    if (!spot) return undefined;
    const [nearest] = Object.keys(COVERED).flatMap((slug) => {
      const city = resolveCityMeta(slug);
      return city ? [{ slug, away: kmBetween(city, spot) }] : [];
    }).sort((a, b) => a.away - b.away);
    return nearest && nearest.away <= NEAR_CITY_KM ? nearest.slug : undefined;
  });
  return [...new Set([...named, ...visited])].filter((slug): slug is string => Boolean(slug && slug in COVERED));
}

async function read<T>(file: string): Promise<T> {
  const res = await fetch(`${getBasePath().replace(/\/+$/, "")}/transit/${file}.json`);
  if (!res.ok) throw new Error(`${res.status}`);
  return (await res.json()) as T;
}

const current = <T extends { until: string }>(net?: T) => (net && isCurrent(net) ? net : undefined);

/**
 * Fetches a city's transit once. Never fails: without it there's nothing to suggest.
 * Its parts are shown together, or a suggestion would change to another as each arrives.
 */
export function load(slug: string): Promise<void> {
  let task = loading.get(slug);
  if (!task) {
    const { subway, buses: kind } = COVERED[slug];
    task = Promise.all([
      subway && read<Network>(slug),
      kind && read<BusNet | TimedBusNet>(`${slug}-buses`),
      subway && read<WalkNet>(`${slug}-walks`),
      loadFares(),
    ])
      .then(([found, buses, walks, prices]) => {
        const timed = kind === "timed" ? current(buses as TimedBusNet) : undefined;
        const net: Network | undefined = found ?? (timed && {
          ...NO_SUBWAY, city: timed.city, operator: timed.source, source: timed.source, currency: "JPY", updated: timed.updated, until: timed.until,
        });
        pendingRetry.delete(slug);
        fares = prices;
        if (!net || !current(net)) return;
        // Past its date, a line whose times were read by hand is only a guess
        const lines = net.lines.map((line) => (line.until && !isCurrent({ until: line.until }) ? { ...line, rough: 1 as const } : line));
        nets.set(slug, { ...net, lines, buses: kind === "measured" ? current(buses as BusNet) : undefined, timed, walks });
        version++;
        waiting.forEach((tell) => tell());
      })
      .catch(() => {
        loading.delete(slug);
        scheduleRetry(slug);
      });
    loading.set(slug, task);
  }
  return task;
}

function netOn(slug: string, date: string): Network[] {
  const net = nets.get(slug);
  if (!net) return [];
  const since = [...(fares?.subway[slug] ?? []), ...(fares?.bus[slug] ?? [])].filter(({ from }) => from <= date).length;
  const key = `${slug} ${since}`;
  let found = pricedNets.get(key);
  if (!found) pricedNets.set(key, found = priced(net, slug, fares, date));
  return [found];
}

/** The networks of a day's cities that have arrived so far, at that day's fares */
export const networksOf = (trip: Trip, day?: TripDay): Network[] => citiesOf(trip, day).flatMap((slug) => netOn(slug, day!.date));

function subscribe(tell: () => void) {
  waiting.add(tell);
  return () => void waiting.delete(tell);
}

/** The networks of a day's cities, fetched when first needed */
export function useNetworks(trip: Trip, day?: TripDay): Network[] {
  const now = useSyncExternalStore(subscribe, () => version, () => 0);
  const slugs = useMemo(() => citiesOf(trip, day).join("|"), [trip, day]);
  const date = day?.date ?? "";
  useEffect(() => {
    if (slugs) slugs.split("|").forEach((slug) => void load(slug));
  }, [slugs]);
  return useMemo(() => {
    const found = slugs ? slugs.split("|").flatMap((slug) => netOn(slug, date)) : NONE;
    return found.length ? found : NONE;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slugs, date, now]);
}
