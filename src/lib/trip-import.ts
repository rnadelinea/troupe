import { normalizeImportedAttachment } from "@/lib/image-validation";
import { newInviteCode } from "@/lib/members";
import { safeUrl } from "@/lib/safe-url";
import type { ImageAttachment, Trip, TripMember } from "@/types/trip";

/** What a saved trip holds. Anything else in the file is left out, since the database refuses it. */
const FIELDS = [
  "title", "subtitle", "startDate", "endDate", "summaryCurrency", "members", "days",
  "placeLists", "savedPlaces", "items", "tiers", "travelSegments", "details", "activityLog",
] as const;

const LISTS = ["days", "members", "placeLists", "savedPlaces", "items", "activityLog"] as const;
const DETAIL_LISTS = ["flights", "links", "checklist", "bookingScreenshots"] as const;
const isMap = (value: unknown) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
/** Missing is fine. Anything but a list of things would stop the app from opening, every time. */
const isList = (value: unknown) => value == null || (Array.isArray(value) && value.every(isMap));

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const random = (length: number) =>
  Array.from(crypto.getRandomValues(new Uint8Array(length)), (n) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[n & 31]).join("");

export interface ImportedPhoto {
  attachment: ImageAttachment;
  dataUrl: string;
}

/**
 * The trip as a file that readTripFile opens, photos inside.
 * Who owns it and the invite stay behind.
 */
export async function writeTripFile(trip: Trip, photoOf: (photo: ImageAttachment) => Promise<string | null>) {
  // Where each photo was kept is only known on the original
  const originals = new Map<string, ImageAttachment>();
  const serialized = JSON.stringify(
    Object.fromEntries(FIELDS.filter((key) => key in trip).map((key) => [key, trip[key]])),
    (key, value) => {
      if (key === "uid" || key === "cloud" || key === "code") return undefined;
      if (value && typeof value === "object" && typeof value.mimeType === "string" && value.mimeType.startsWith("image/") && typeof value.id === "string") {
        originals.set(value.id, value);
      }
      return value;
    }
  );
  const found: ImageAttachment[] = [];
  const copy = JSON.parse(serialized, (_, value) => {
    if (value && typeof value === "object" && typeof value.mimeType === "string" && value.mimeType.startsWith("image/")) {
      found.push(value);
    }
    return value;
  }) as Trip;

  let missing = 0;
  for (const photo of found) {
    const data = await photoOf(originals.get(photo.id) ?? photo).catch(() => null);
    if (data) photo.localDataUrl = data;
    else missing += 1;
  }
  return { text: JSON.stringify(copy), missing };
}

/**
 * Turns a trip file into a new trip that belongs to whoever opened it.
 * Throws if the file isn't a trip.
 */
export function readTripFile(text: string, me: { uid: string | null; email: string | null }) {
  const raw = JSON.parse(text) as Record<string, unknown>;
  if (
    !raw || typeof raw.title !== "string" || !raw.title.trim() ||
    !DAY.test(String(raw.startDate)) || !DAY.test(String(raw.endDate)) ||
    !Array.isArray(raw.days) || !raw.days.length ||
    !Array.isArray(raw.members) || !raw.members.length ||
    !LISTS.every((key) => isList(raw[key])) ||
    ![raw.tiers, raw.travelSegments, raw.details].every((value) => value == null || isMap(value)) ||
    !DETAIL_LISTS.every((key) => isList((raw.details as Record<string, unknown> | undefined)?.[key]))
  ) {
    throw new Error("Not a trip file");
  }

  const id = `trip-${random(10).toLowerCase()}`;
  const rawPhotoDataUrls = new WeakMap<object, string>();
  const photos: ImportedPhoto[] = [];
  // Photos travel inside the file and are stored on their own once the trip exists
  const copy = JSON.parse(
    JSON.stringify(Object.fromEntries(FIELDS.filter((key) => key in raw).map((key) => [key, raw[key]]))),
    function (key, value) {
      if (key === "tripId") return id;
      if (key === "cloud" || key === "code") return undefined;
      // A link that runs code instead of opening a page
      if (typeof value === "string" && /url$/i.test(key) && key !== "localDataUrl") {
        return safeUrl(value);
      }
      if (key === "localDataUrl") {
        if (typeof value === "string" && this && typeof this === "object") {
          rawPhotoDataUrls.set(this as object, value);
        }
        return undefined;
      }
      // Normalize after all sibling metadata fields have been parsed (JSON key order is arbitrary).
      if (key !== "" && value && typeof value === "object" && !Array.isArray(value) && rawPhotoDataUrls.has(value)) {
        const dataUrl = rawPhotoDataUrls.get(value)!;
        const normalized = normalizeImportedAttachment(value, dataUrl);
        if (normalized) {
          photos.push({ attachment: normalized, dataUrl });
          return normalized;
        }
      }
      return value;
    }
  ) as Trip;

  const email = me.email?.toLowerCase();
  const members = copy.members as TripMember[];
  const mine =
    members.find((m) => email && m.email?.toLowerCase() === email) ??
    members.find((m) => m.role === "owner") ??
    members[0];

  const trip = {
    ...copy,
    id,
    inviteCode: newInviteCode(),
    summaryCurrency: "PHP",
    members: members.map((member) => {
      const rest = { ...member };
      delete rest.uid;
      if (member !== mine) return { ...rest, role: rest.role === "owner" ? "editor" : rest.role };
      return { ...rest, role: "owner", email: rest.email || me.email || "", ...(me.uid ? { uid: me.uid } : {}) };
    }),
    placeLists: copy.placeLists ?? [],
    savedPlaces: copy.savedPlaces ?? [],
    items: copy.items ?? [],
    travelSegments: copy.travelSegments ?? {},
    activityLog: copy.activityLog ?? [],
    details: { flights: [], links: [], generalNotes: "", checklist: [], ...(copy.details as Partial<Trip["details"]> | undefined) },
    ...(me.uid ? { ownerUid: me.uid, memberUids: [me.uid] } : {}),
  } as Trip;

  return { trip, memberId: mine.id, photos };
}
