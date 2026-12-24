import type { ItineraryItem } from "@/types/trip";

/** Several stops to a day, all by the same number of minutes. All-day ones have no time to shift */
export function moveStops(
  items: ItineraryItem[],
  ids: string[],
  { dayId, shift, by, at }: { dayId: string; shift: number; by: string; at: string }
): ItineraryItem[] {
  return items.map((i) =>
    ids.includes(i.id)
      ? { ...i, dayId, startMinutes: i.isAllDay ? i.startMinutes : i.startMinutes + shift, updatedBy: by, updatedAt: at }
      : i
  );
}

/** The plan without some stops. A hotel goes with both its check-in and its check-out */
export function withoutStops(items: ItineraryItem[], ids: string[]): ItineraryItem[] {
  const stays = new Set(items.filter((i) => i.stayId && ids.includes(i.id)).map((i) => i.stayId));
  return items.filter((i) => !ids.includes(i.id) && !(i.stayId && stays.has(i.stayId)));
}
