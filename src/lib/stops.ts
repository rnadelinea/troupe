import type { ImageAttachment, ItineraryItem, SavedPlace, StopBackup, StopPlace, Trip, TripDay } from "@/types/trip";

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

/** A hotel's check-in and check-out share booked state */
export function withSameBooked(items: ItineraryItem[], id: string): ItineraryItem[] {
  const item = items.find((i) => i.id === id);
  if (!item?.stayId) return items;
  return items.map((i) =>
    i.stayId === item.stayId && Boolean(i.booked) !== Boolean(item.booked) ? { ...i, booked: item.booked } : i
  );
}

/** A locked day's stops as they are shown: each one locked. Their own locks return when the day is unlocked */
export function withDayLocks(trip: Trip): Trip {
  const locked = new Set(trip.days.filter((d) => d.locked).map((d) => d.id));
  if (!locked.size) return trip;
  return { ...trip, items: trip.items.map((i) => (locked.has(i.dayId) && !i.locked ? { ...i, locked: true } : i)) };
}

/** Fields traded between a stop and its backup; shared with cell sync projection */
export const PLACE_FIELDS = [
  "title",
  "category",
  "savedPlaceId",
  "guideId",
  "notes",
  "checklist",
  "savedLinks",
  "attachments",
  "location",
  "budget",
  "klookUrl",
  "klookPackages",
] as const satisfies readonly (keyof StopPlace)[];

/** A saved place as a stop */
export function stopFrom(place: SavedPlace): StopPlace {
  return {
    title: place.name,
    category: place.category,
    savedPlaceId: place.id,
    ...(place.guideId ? { guideId: place.guideId } : {}),
    // Only what someone wrote. The guide's own words stay on the place
    notes: place.location.source === "manual" ? place.notes ?? "" : "",
    checklist: place.checklist ? [...place.checklist] : [],
    savedLinks: place.savedLinks
      ? [...place.savedLinks]
      : place.klookUrl
        ? [{ id: `vl-${Date.now()}`, label: "Book on Klook", url: place.klookUrl }]
        : [],
    attachments: place.attachments ? [...place.attachments] : [],
    location: { ...place.location },
    budget: { ...place.budget },
    klookUrl: place.klookUrl,
    klookPackages: place.klookPackages ? [...place.klookPackages] : undefined,
  };
}

/** Hotels, flights and rides are booked, so they have no backup */
export const canHaveBackup = (item: Pick<ItineraryItem, "category" | "stay" | "flightPart">) =>
  !item.stay && !item.flightPart && item.category !== "stay" && item.category !== "transit";

/** The backup takes the stop's place, at the same time. The one it replaces is kept, whole, to go back to */
export function withBackupIn(item: ItineraryItem): ItineraryItem {
  if (!item.backup) return item;
  const { original, ...next } = item.backup;
  const { title, category, savedPlaceId, guideId, notes, checklist, savedLinks, attachments, location, budget, klookUrl, klookPackages } = item;
  const was: StopPlace = { title, category, savedPlaceId, guideId, notes, checklist, savedLinks, attachments, location, budget, klookUrl, klookPackages };
  const backup: StopBackup = original ? was : { ...was, original: true };
  // The optional ones are cleared first, or what the backup leaves out would stay from the other
  return {
    ...item,
    savedPlaceId: undefined, guideId: undefined, checklist: undefined, savedLinks: undefined,
    attachments: undefined, klookUrl: undefined, klookPackages: undefined,
    ...next,
    backup,
  };
}

/** A stop's photos, and those of the one it can be swapped for */
export const stopPhotos = (item: ItineraryItem): ImageAttachment[] =>
  [...(item.attachments ?? []), ...(item.backup?.attachments ?? [])];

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
