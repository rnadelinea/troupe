import { resolveTravelSegment } from "@/lib/trip-helpers";
import { getEffectiveField, type ItineraryItem, type Trip } from "@/types/trip";

const STEP = 15;
const EARLIEST = 7 * 60;
const LATEST = 1440 - STEP;
const up = (minutes: number) => Math.ceil(minutes / STEP) * STEP;
const fixed = (item: ItineraryItem) => item.category === "transit" || Boolean(item.locked);
const endOf = (item: ItineraryItem) => item.startMinutes + item.durationMinutes;

/**
 * The start time for a stop dropped at `at` among the day's other stops, in
 * order. It follows the stop before it. Later stops move only if they are in
 * the way, and trains, flights and locked stops never do.
 */
export function placeInOrder(
  trip: Trip,
  stops: ItineraryItem[],
  at: number,
  minutes: number,
  moving?: ItineraryItem
): { start: number; pushed: Map<string, number> } | null {
  // A suggested ride goes with its places, so it holds nothing up
  const others = stops.filter((item) => !item.suggested);
  const index = at - stops.slice(0, at).filter((item) => item.suggested).length;
  if (others.length === 0) return null;
  const travel = (from?: ItineraryItem, to?: ItineraryItem) => {
    const segment = from && to ? resolveTravelSegment(trip, from, to) : null;
    return segment ? (getEffectiveField(segment.travelTime)?.minutes ?? 0) : 0;
  };
  const before = others[index - 1];
  const after = others[index];
  let start: number;
  if (before) {
    start = up(endOf(before) + travel(before, moving));
  } else {
    const early =
      Math.floor((after.startMinutes - minutes - travel(moving, after)) / STEP) * STEP;
    start = early >= EARLIEST ? early : after.startMinutes;
  }
  if (after && fixed(after) && start + minutes > after.startMinutes) {
    start = Math.max(
      before ? before.startMinutes + STEP : 0,
      Math.min(start, after.startMinutes - minutes)
    );
  }
  start = Math.max(0, Math.min(LATEST, start));

  const pushed = new Map<string, number>();
  let end = start + minutes;
  let last = moving;
  for (const item of others.slice(index)) {
    if (item.startMinutes >= end || fixed(item)) break;
    const next = up(end + travel(last, item));
    if (next > LATEST) break;
    pushed.set(item.id, next);
    end = next + item.durationMinutes;
    last = item;
  }
  return { start, pushed };
}

function pushStops(trip: Trip, later: ItineraryItem[], ready: number): Map<string, number> {
  const none = new Map<string, number>();
  const pushed = new Map<string, number>();
  let from = ready;
  for (const [i, item] of later.entries()) {
    if (item.startMinutes >= from) break;
    // Nobody has to be anywhere on a quarter hour here, so it moves no further than it needs to
    const next = Math.ceil(from / 5) * 5;
    if (fixed(item)) return i ? pushed : none;
    if (next > LATEST || later.slice(i + 1).some((s) => fixed(s) && s.startMinutes <= next)) return none;
    pushed.set(item.id, next);
    const segment = later[i + 1] && resolveTravelSegment(trip, item, later[i + 1]);
    from = next + item.durationMinutes + (segment ? getEffectiveField(segment.travelTime)?.minutes ?? 0 : 0);
  }
  return pushed;
}

/**
 * New times for the stops after `fromId`, so a ride from it that has you at the next one by `ready` fits before it.
 * Empty when it fits already, or when a train, flight or locked stop is in the way.
 */
export function roomForRide(trip: Trip, stops: ItineraryItem[], fromId: string, ride: { id?: string; start: number }, ready: number): Map<string, number> {
  const none = new Map<string, number>();
  const others = stops.filter((item) => !item.suggested && item.id !== ride.id);
  const at = others.findIndex((item) => item.id === fromId);
  const later = others.slice(at + 1);
  // Set to leave after the next stop is over, it isn't the way there anymore
  if (at < 0 || !later[0] || ride.start < others[at].startMinutes || ride.start >= endOf(later[0])) return none;
  return pushStops(trip, later, ready);
}

/**
 * New times for stops starting at or after a ride's departure that it runs into.
 * Never moves stops that started before the ride, nor trains, flights, or locked stops.
 */
export function roomAfterRide(
  trip: Trip,
  stops: ItineraryItem[],
  rideId: string | undefined,
  start: number,
  ready: number
): Map<string, number> {
  const others = stops.filter((item) => !item.suggested && item.id !== rideId);
  const at = others.findIndex((item) => item.startMinutes >= start && item.startMinutes < ready);
  if (at < 0) return new Map<string, number>();
  return pushStops(trip, others.slice(at), ready);
}

/** The trip with some stops at new times */
export const withTimes = (trip: Trip, times: Map<string, number>): Trip =>
  times.size ? { ...trip, items: trip.items.map((i) => (times.has(i.id) ? { ...i, startMinutes: times.get(i.id)! } : i)) } : trip;

/** How far to pull for each quarter hour before the day's first stop, after its last, or on an empty day */
const QUARTER_PX = 16;

/**
 * The time under a ride carried down the day's list, which has no hour lines. Between two stops, the
 * free time between them is spread from the middle of one to the middle of the next.
 */
export function timeInList(rows: { middle: number; start: number; end: number }[], y: number): number {
  const clamp = (minutes: number) => Math.max(0, Math.min(LATEST, minutes));
  const steps = (px: number) => Math.max(0, Math.floor(px / QUARTER_PX)) * STEP;
  if (!rows.length) return clamp(9 * 60 + steps(y));
  const index = rows.filter((row) => row.middle < y).length;
  const after = rows[index];
  if (!index) return clamp(Math.floor((after.start - 2 * STEP) / STEP) * STEP - steps(after.middle - y));
  const before = rows[index - 1];
  // A long stop can still be going on when a later one has ended
  const free = Math.max(...rows.slice(0, index).map((row) => row.end));
  // The first stretch is the moment the stop ends, which may not be on a quarter hour
  if (!after) {
    const by = steps(y - before.middle);
    return clamp(by ? up(free) + by - (free % STEP ? STEP : 0) : free);
  }
  if (after.start <= free) return clamp(free);
  const at = free + ((y - before.middle) / (after.middle - before.middle)) * (after.start - free);
  return clamp(Math.max(free, Math.floor(at / STEP) * STEP));
}
