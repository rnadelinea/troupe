import type { ItineraryItem } from "@/types/trip";

/** The plan without some stops. A hotel goes with both its check-in and its check-out */
export function withoutStops(items: ItineraryItem[], ids: string[]): ItineraryItem[] {
  const stays = new Set(items.filter((i) => i.stayId && ids.includes(i.id)).map((i) => i.stayId));
  return items.filter((i) => !ids.includes(i.id) && !(i.stayId && stays.has(i.stayId)));
}
