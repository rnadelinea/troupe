import { SEED_TRIPS } from "@/data/seed";
import type { Trip } from "@/types/trip";

export const STORAGE_KEY = "troupe_trips_v1";
export const IDENTITY_STORAGE_KEY = "troupe_identity_v1";
/** Trips that couldn't be read, kept so they can be recovered */
export const UNREAD_KEY = "troupe_trips_unread_v1";
export const LAST_OPEN_KEY = "troupe_last_open_v1";

const serializedTrips = new WeakMap<Trip, string>();

/** Caches JSON per trip object and strips inline `localDataUrl` blobs from localStorage writes. */
export function serializeTrip(trip: Trip): string {
  let json = serializedTrips.get(trip);
  if (json === undefined) {
    json = JSON.stringify(trip, (key, value) => (key === "localDataUrl" ? undefined : value));
    serializedTrips.set(trip, json);
  }
  return json;
}

/** Backfills legacy default member info, placeLists, checklists, and details for older persisted trips. */
export function normalizeStoredTrips(parsed: Trip[], seedTrips: Trip[] = SEED_TRIPS): Trip[] {
  return parsed.map((t) => {
    const seedMatch = seedTrips.find((s) => s.id === t.id);
    const rawDetails = t.details ?? seedMatch?.details ?? {
      flights: [],
      links: [],
      generalNotes: "",
      checklist: [],
    };
    return {
      ...t,
      members: (t.members ?? []).map((m) => {
        const isLegacyDefault =
          t.id === "trip-japan-26" &&
          m.id === "u-you" &&
          m.name === "You (Nad)" &&
          m.email === "nad@troupe.app";
        if (isLegacyDefault) {
          return {
            ...m,
            name: "Alex",
            initials: "AL",
            email: "alex@troupe.app",
          };
        }
        return {
          ...m,
          email: m.email ?? "",
        };
      }),
      placeLists:
        Array.isArray(t.placeLists) && t.placeLists.length > 0
          ? t.placeLists
          : seedMatch?.placeLists ?? [],
      savedPlaces: (t.savedPlaces ?? []).map((p) => {
        const seedPlace = seedMatch?.savedPlaces.find((sp) => sp.id === p.id);
        return {
          ...p,
          listIds: Array.isArray(p.listIds) ? p.listIds : seedPlace?.listIds ?? [],
          klookPackages: p.klookPackages ?? seedPlace?.klookPackages,
        };
      }),
      items: (t.items ?? []).map((it) => {
        const seedItem = seedMatch?.items.find((si) => si.id === it.id);
        const mergedChecklist = (it.checklist ?? seedItem?.checklist ?? []).map((c) => {
          if (Array.isArray(c.assigneeIds)) return c;
          const seedC = seedItem?.checklist?.find((sc) => sc.id === c.id);
          return {
            ...c,
            assigneeIds: seedC?.assigneeIds ?? [],
            checkedByIds: seedC?.checkedByIds ?? [],
          };
        });
        return {
          ...it,
          klookPackages: it.klookPackages ?? seedItem?.klookPackages,
          checklist: mergedChecklist,
          savedLinks: it.savedLinks ?? seedItem?.savedLinks,
        };
      }),
      details: {
        ...rawDetails,
        checklist: (rawDetails.checklist ?? []).map((c) => {
          if (Array.isArray(c.assigneeIds)) return c;
          const seedC = seedMatch?.details.checklist.find((sc) => sc.id === c.id);
          return {
            ...c,
            assigneeIds: seedC?.assigneeIds ?? [],
            checkedByIds: seedC?.checkedByIds ?? [],
          };
        }),
      },
    };
  });
}
