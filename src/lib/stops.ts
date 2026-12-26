import type { ItineraryItem, Trip, TripDay } from "@/types/trip";

/** The plan without some stops. A hotel goes with both its check-in and its check-out */
export function withoutStops(items: ItineraryItem[], ids: string[]): ItineraryItem[] {
  const stays = new Set(items.filter((i) => i.stayId && ids.includes(i.id)).map((i) => i.stayId));
  return items.filter((i) => !ids.includes(i.id) && !(i.stayId && stays.has(i.stayId)));
}

/** A hotel's check-in and check-out are locked and unlocked together */
export function withSameLock(items: ItineraryItem[], id: string): ItineraryItem[] {
  const item = items.find((i) => i.id === id);
  if (!item?.stayId) return items;
  return items.map((i) =>
    i.stayId === item.stayId && Boolean(i.locked) !== Boolean(item.locked) ? { ...i, locked: item.locked } : i
  );
}

/** A locked day's stops as they are shown: each one locked. Their own locks return when the day is unlocked */
export function withDayLocks(trip: Trip): Trip {
  const locked = new Set(trip.days.filter((d) => d.locked).map((d) => d.id));
  if (!locked.size) return trip;
  return { ...trip, items: trip.items.map((i) => (locked.has(i.dayId) && !i.locked ? { ...i, locked: true } : i)) };
}

/** The locked day whose stops an edit would add to, take from or retime. One being unlocked is let go */
export function lockedDayTouched(before: Trip, after: Trip): TripDay | undefined {
  if (before.items === after.items) return undefined;
  const planOf = (trip: Trip, dayId: string) =>
    trip.items
      .filter((i) => i.dayId === dayId)
      .map((i) => [i.id, i.startMinutes, i.durationMinutes, Boolean(i.isAllDay)].join())
      .sort()
      .join("|");
  return after.days.find(
    (d) => d.locked && before.days.find((was) => was.id === d.id)?.locked && planOf(before, d.id) !== planOf(after, d.id)
  );
}
