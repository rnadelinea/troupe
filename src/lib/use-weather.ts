import { useEffect, useMemo, useSyncExternalStore } from "react";
import {
  dayWeather, forecastUrl, inReach, readForecasts, stopWeather, weatherSpots,
  type DayWeather, type Forecast, type StopWeather,
} from "@/lib/weather";
import { getSortedDayTimedItems } from "@/lib/trip-helpers";
import type { Trip, TripDay } from "@/types/trip";

export const WEATHER_KEY = "troupe-weather";
const HOUR = 3_600_000;
/** Asked for again after this, and shown without a connection for up to a day */
const FRESH = HOUR;
const KEEP = 24 * HOUR;
/** After a failure */
const REST = 60_000;
/** So the address stays short enough */
const AT_ONCE = 50;

let known: Map<string, Forecast> | undefined;
const wanted = new Set<string>();
const asking = new Set<string>();
const waiting = new Set<() => void>();
let restUntil = 0;
let queued = false;
let version = 0;

/** What this device already has */
function forecasts(): Map<string, Forecast> {
  if (known) return known;
  known = new Map();
  try {
    const saved = JSON.parse(localStorage.getItem(WEATHER_KEY) ?? "{}") as Record<string, Forecast>;
    for (const [cell, one] of Object.entries(saved)) {
      if (Date.now() - one.at < KEEP && [one.temps, one.codes, one.light].every(Array.isArray)) known.set(cell, one);
    }
  } catch {}
  return known;
}

const isDue = (cell: string) => !asking.has(cell) && Date.now() - (forecasts().get(cell)?.at ?? 0) > FRESH;

async function fetchDue() {
  queued = false;
  if (Date.now() < restUntil || !navigator.onLine) return;
  const due = [...wanted].filter(isDue);
  for (let i = 0; i < due.length; i += AT_ONCE) void ask(due.slice(i, i + AT_ONCE));
}

/** Never fails: without a forecast there's no weather to show */
async function ask(cells: string[]) {
  cells.forEach((cell) => asking.add(cell));
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), 15_000);
  try {
    const res = await fetch(forecastUrl(cells), { signal: timeout.signal });
    if (!res.ok) throw new Error(`${res.status}`);
    const all = forecasts();
    readForecasts(await res.json(), Date.now()).forEach((one, i) => {
      if (one && cells[i]) all.set(cells[i], one);
    });
    for (const [cell, one] of all) if (Date.now() - one.at > KEEP) all.delete(cell);
    version++;
    waiting.forEach((tell) => tell());
    try {
      localStorage.setItem(WEATHER_KEY, JSON.stringify(Object.fromEntries(all)));
    } catch {}
  } catch {
    restUntil = Date.now() + REST;
  } finally {
    clearTimeout(timer);
    cells.forEach((cell) => asking.delete(cell));
  }
}

/** Days drawn together are asked about together */
function queue() {
  if (queued) return;
  queued = true;
  setTimeout(() => void fetchDue(), 0);
}

const lookAgain = () => {
  if (document.visibilityState === "visible") queue();
};
const backOnline = () => {
  restUntil = 0;
  queue();
};

let checking: ReturnType<typeof setInterval> | undefined;

function subscribe(tell: () => void) {
  if (!waiting.size) {
    document.addEventListener("visibilitychange", lookAgain);
    window.addEventListener("online", backOnline);
    checking = setInterval(lookAgain, 5 * REST);
  }
  waiting.add(tell);
  return () => {
    waiting.delete(tell);
    if (waiting.size) return;
    document.removeEventListener("visibilitychange", lookAgain);
    window.removeEventListener("online", backOnline);
    clearInterval(checking);
    // Only what is on screen is asked about again
    wanted.clear();
  };
}

const SHOWN_KEY = "troupe_weather_shown_v1";
let shown: boolean | undefined;

function isShown() {
  if (shown === undefined) {
    try {
      shown = localStorage.getItem(SHOWN_KEY) !== "off";
    } catch {
      shown = true;
    }
  }
  return shown;
}

/** On this device only, like dark mode */
export function showWeather(next: boolean) {
  shown = next;
  // Hidden, it isn't asked for either
  if (!next) wanted.clear();
  waiting.forEach((tell) => tell());
  try {
    localStorage.setItem(SHOWN_KEY, next ? "on" : "off");
  } catch {
    // The choice lasts until the app closes
  }
}

export const useWeatherShown = () => useSyncExternalStore(subscribe, isShown, () => true);

const NO_STOPS = new Map<string, StopWeather>();

/** The forecast for a day and each of its stops, once it arrives. Empty for a day too far off */
export function useWeather(trip: Trip, day: TripDay): { day: DayWeather | null; stops: Map<string, StopWeather> } {
  const now = useSyncExternalStore(subscribe, () => version, () => 0);
  const near = useWeatherShown() && inReach(day.date);
  const spots = useMemo(() => (near ? weatherSpots(trip, day) : null), [trip, day, near]);
  const cells = spots ? [...new Set([...(spots.day ? [spots.day] : []), ...spots.stops.values()])].join("|") : "";
  useEffect(() => {
    if (!cells) return;
    cells.split("|").forEach((cell) => wanted.add(cell));
    queue();
  }, [cells]);
  return useMemo(() => {
    if (!spots || typeof window === "undefined") return { day: null, stops: NO_STOPS };
    const all = forecasts();
    const stops = new Map<string, StopWeather>();
    for (const item of getSortedDayTimedItems(trip, day.id)) {
      const forecast = all.get(spots.stops.get(item.id) ?? "");
      const found = forecast && stopWeather(forecast, day.date, item.startMinutes, item.durationMinutes);
      if (found) stops.set(item.id, found);
    }
    const forecast = spots.day && all.get(spots.day);
    return { day: forecast ? dayWeather(forecast, day.date) : null, stops };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip, day, spots, now]);
}
