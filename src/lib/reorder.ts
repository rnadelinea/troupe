import { resolveTravelSegment } from "@/lib/trip-helpers";
import { getEffectiveField, type ItineraryItem, type Trip } from "@/types/trip";

const STEP = 15;
const EARLIEST = 7 * 60;
const LATEST = 1440 - STEP;
const up = (minutes: number) => Math.ceil(minutes / STEP) * STEP;
const fixed = (item: ItineraryItem) => item.category === "transit" || Boolean(item.locked);
const endOf = (item: ItineraryItem) => item.startMinutes + item.durationMinutes;

/**
 * The start time for a stop dropped at `index` among the day's other stops, in
 * order. It follows the stop before it. Later stops move only if they are in
 * the way, and trains, flights and locked stops never do.
 */
export function placeInOrder(
  trip: Trip,
  others: ItineraryItem[],
  index: number,
  minutes: number,
  moving?: ItineraryItem
): { start: number; pushed: Map<string, number> } | null {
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
