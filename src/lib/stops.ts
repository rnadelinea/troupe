import type { ItineraryItem } from "@/types/trip";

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
