import { normalizeDestinationToken } from "@/lib/city-catalog";
import { guideDateIssue, weeklyClosure, type GuideEntry } from "@/lib/guide";

interface Fact<T> {
  value: T;
  /** The days it was confirmed for, when hours change with the season */
  from?: string;
  to?: string;
  url?: string;
  checked: string;
}
export interface Price {
  amount: number;
  currency: string;
  covers?: string;
}
export interface Facts {
  open?: Fact<string>[];
  close?: Fact<string>[];
  last_entry?: Fact<string>[];
  always_open?: Fact<boolean>[];
  closed_days?: Fact<number[]>[];
  closed_dates?: Fact<string[]>[];
  price?: Fact<Price>[];
  booking?: Fact<string>[];
  good_to_know?: Fact<string>[];
}
interface Entry {
  name: string;
  city: string;
  facts: Facts;
}

const byName = new Map<string, Entry[]>();
const token = (name: string) => normalizeDestinationToken(name.replace(/\s*\([^)]*\)\s*$/, ""));
/** Called with each city that place-details.ts loads */
export function addFacts(city: string, places: Array<Omit<Entry, "city">>) {
  for (const { name, facts } of places) byName.set(token(name), [...(byName.get(token(name)) ?? []), { name, city, facts }]);
}

/** Facts confirmed on a place's official site. The city settles it when it is known. */
function find(name: string, city?: string): Facts | null {
  const found = byName.get(token(name)) ?? [];
  if (city) {
    const here = normalizeDestinationToken(city);
    return found.find((e) => normalizeDestinationToken(e.city) === here)?.facts ?? null;
  }
  return found.length === 1 ? found[0].facts : null;
}
const covers = (f: Fact<unknown>, date: string) => (!f.from || f.from <= date) && (!f.to || f.to >= date);
/** What holds on a date. A seasonal value goes before a year-round one. */
function on<T>(list: Fact<T>[] | undefined, date: string): Fact<T> | undefined {
  const valid = (list ?? []).filter((f) => covers(f, date));
  return valid.find((f) => f.from || f.to) ?? valid[0];
}
const short = (time: string) => time.replace(/^0/, "");
export const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

export interface PlaceFacts {
  /** "9:00–17:00" */
  hours?: string;
  lastEntry?: string;
  closedDays?: number[];
  closedDates?: string[];
  prices: Price[];
  booking?: string;
  tip?: string;
  source?: string;
  checked?: string;
}

/** The confirmed facts of a place on one of these dates, the first that has opening hours. */
export function placeFacts(name: string, city: string | undefined, dates: string[]): PlaceFacts | null {
  const facts = find(name, city);
  if (!facts || !dates.length) return null;
  const date = dates.find((d) => on(facts.open, d)) ?? dates[0];
  const open = on(facts.open, date);
  const close = on(facts.close, date);
  const last = on(facts.last_entry, date);
  const always = on(facts.always_open, date);
  const days = on(facts.closed_days, date);
  const closed = on(facts.closed_dates, date);
  const prices = (facts.price ?? []).filter((f) => covers(f, date));
  const booking = on(facts.booking, date);
  const tip = on(facts.good_to_know, date);
  const used = [open, close, last, always, days, closed, ...prices, booking, tip].filter((f) => f !== undefined);
  if (!used.length) return null;
  return {
    hours: open && close ? `${short(open.value)}–${short(close.value)}` : always?.value ? "Always open" : undefined,
    lastEntry: last?.value,
    closedDays: days?.value.length ? days.value : undefined,
    closedDates: closed?.value,
    prices: prices.map((f) => f.value),
    booking: booking?.value,
    tip: tip?.value,
    source: used.find((f) => f.url)?.url,
    checked: used.map((f) => f.checked).sort()[0],
  };
}

/** Why a place doesn't suit a date, from the guide first and then its official site. */
export function placeDateIssue(guide: GuideEntry | null, name: string, city: string | undefined, date: string): string {
  const issue = guideDateIssue(guide, date);
  if (issue || guide?.hours) return issue;
  const facts = placeFacts(name, city, [date]);
  if (facts?.closedDates?.includes(date)) return "Closed on this date";
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return facts?.closedDays?.includes(weekday) ? `Usually closed on ${weeklyClosure({ closedDays: [weekday] })}` : "";
}
