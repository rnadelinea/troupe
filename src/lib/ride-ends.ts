import { withFlightStops } from "@/lib/bookings";
import { walkTo } from "@/lib/day-plan";
import { dayRoute, kmBetween, type RouteStop } from "@/lib/day-route";
import { walkToStation } from "@/lib/suggest-ride";
import type { Network } from "@/lib/transit";
import { getSortedDayTimedItems } from "@/lib/trip-helpers";
import type { ItineraryItem, Trip, TripDay } from "@/types/trip";

/** A pin nudged by less than this is still the same place */
const SAME_KM = 0.1;

const endOf = (item: ItineraryItem) => item.startMinutes + item.durationMinutes;

const samePlace = (a: RouteStop | undefined, b: RouteStop | undefined) =>
  a?.item.id === b?.item.id && (a?.spot && b?.spot ? kmBetween(a.spot, b.spot) < SAME_KM : Boolean(a?.spot) === Boolean(b?.spot));

/** Each day's stops and rides, worked out once. Airports count as places too */
function daysOf(trip: Trip) {
  const planned = withFlightStops(trip);
  const done = new Map<string, { order: ItineraryItem[]; stops: RouteStop[] }>();
  return {
    planned,
    on(day: TripDay) {
      let found = done.get(day.id);
      if (!found) done.set(day.id, found = { order: getSortedDayTimedItems(planned, day.id), stops: dayRoute(planned, day) });
      return found;
    },
  };
}
type Days = ReturnType<typeof daysOf>;

/** A train someone added themselves. A suggested ride can lead to its station, or on from it */
const isTrain = (item?: ItineraryItem) => item?.ride?.mode === "rail" && !item.suggested;

/** A ride added as it was suggested belongs to the two places around it. Null once they're no longer next to each other */
function followed(was: ItineraryItem, ride: ItineraryItem, day: TripDay, oldDay: TripDay, before: Days, after: Days, nets: Network[]): ItineraryItem | null {
  const { order, stops } = before.on(oldDay);
  const at = order.findIndex((i) => i.id === was.id);
  const beside = [order[at - 1], order[at + 1]];
  const [from, to] = beside.map((i): RouteStop | undefined => i && (stops.find((s) => s.item.id === i.id) ?? (isTrain(i) ? { item: i, spot: null } : undefined)));
  const trains = beside.filter(isTrain).length;
  // Part of a longer journey someone put together
  if (!from || !to || trains > 1 || (!from.spot && !isTrain(from.item)) || (!to.spot && !isTrain(to.item))) return ride;
  const now = after.on(day);
  const places = now.stops.filter((s) => s.spot);
  const placed = !trains ? places : now.order.flatMap((item): RouteStop[] =>
    isTrain(item) ? [{ item, spot: null }] : places.filter((s) => s.item.id === item.id));
  const i = placed.findIndex((s) => s.item.id === from.item.id);
  const [nowFrom, nowTo] = [placed[i], placed[i + 1]];
  if (i < 0 || !samePlace(from, nowFrom) || !samePlace(to, nowTo)) return null;
  if (from.item.ride?.to !== nowFrom.item.ride?.to || to.item.ride?.from !== nowTo.item.ride?.from) return null;
  // It leaves after the first place, so it moves along when that ends at another time
  const startMinutes = ride.startMinutes !== was.startMinutes ? ride.startMinutes
    : ride.startMinutes + endOf(nowFrom.item) - endOf(from.item);
  if (startMinutes < nowFrom.item.startMinutes || startMinutes >= nowTo.item.startMinutes) return null;
  // A train doesn't wait
  if (nowTo.item.ride && startMinutes + ride.durationMinutes > nowTo.item.startMinutes) return null;
  // A bus with a timetable doesn't move along. The next one is another suggestion
  if (startMinutes !== ride.startMinutes && ride.ride?.mode === "bus" && nets.some((net) => net.timed)) return null;
  return startMinutes === ride.startMinutes ? ride : { ...ride, startMinutes };
}

/** The walk to a station starts at the place before it. From another place it's another walk, or none we know of */
function rewalked(was: ItineraryItem, item: ItineraryItem, day: TripDay, oldDay: TripDay, before: Days, after: Days, nets: Network[]): ItineraryItem {
  const { ride } = item;
  if (!ride || !walkTo(item) || walkTo(was) !== walkTo(item) || was.ride?.from !== ride.from) return item;
  const last = (days: Days, on: TripDay, it: ItineraryItem, counts: (s: RouteStop) => boolean) => {
    const { order, stops } = days.on(on);
    const at = order.findIndex((i) => i.id === it.id);
    return stops.filter((s) => counts(s) && order.findIndex((i) => i.id === s.item.id) < at).at(-1);
  };
  const from = last(before, oldDay, was, () => true);
  if (!from) return item;
  // Something new that isn't on the map says nothing about where the walk starts
  if (samePlace(from, last(after, day, item, (s) => Boolean(s.spot) || s.item.id === from.item.id))) return item;
  const walkMinutes = walkToStation(after.planned, day, nets, ride.from, item.startMinutes, item.id)?.minutes;
  return { ...item, ride: { ...ride, walkMinutes } };
}

/**
 * The trip after an edit, with its rides still leading somewhere. One that was suggested and never changed goes with its
 * places, and a new suggestion takes over. Any other ride stays, but loses a walk from a place that's gone.
 */
export function withRidesFollowing(before: Trip, after: Trip, netsOn: (day: TripDay) => Network[]): Trip {
  if (before.items === after.items && before.savedPlaces === after.savedPlaces && before.days === after.days &&
    before.details?.flights === after.details?.flights) return after;
  const rides = new Map(before.items.filter((i) => i.ride).map((i) => [i.id, i]));
  if (!rides.size) return after;
  const [then, now] = [daysOf(before), daysOf(after)];
  let gone = 0;
  let changed = false;
  const items = after.items.flatMap((item) => {
    const was = rides.get(item.id);
    const day = after.days.find((d) => d.id === item.dayId);
    const oldDay = was && before.days.find((d) => d.id === was.dayId);
    // Nothing on a locked day changes
    if (!was || !item.ride || !day || !oldDay || day.locked) return [item];
    const next = item.suggested ? followed(was, item, day, oldDay, then, now, netsOn(day)) : rewalked(was, item, day, oldDay, then, now, netsOn(day));
    if (next !== item) changed = true;
    if (!next) gone++;
    return next ? [next] : [];
  });
  if (!changed) return after;
  const [event, ...log] = after.activityLog;
  // The history says why a ride isn't there anymore
  const activityLog = gone && event && event !== before.activityLog[0]
    ? [{ ...event, detail: [event.detail, "removed its transit"].filter(Boolean).join(" · ") }, ...log]
    : after.activityLog;
  return { ...after, items, activityLog };
}

/** Whether an edit to something else took a ride with it */
export const lostRide = (before: Trip, after: Trip | null) =>
  Boolean(after) && before.items.some((i) => i.suggested && !after!.items.some((j) => j.id === i.id));

/** "Moved to 14:00 and removed the old transit" */
export const withRideNote = (message: string, before: Trip, after: Trip | null) =>
  lostRide(before, after) ? `${message} and removed the old transit` : message;
