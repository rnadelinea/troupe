import { normalizeImportedAttachment } from "@/lib/image-validation";
import { newInviteCode } from "@/lib/members";
import { safeUrl } from "@/lib/safe-url";
import type { ImageAttachment, PassCodeFormat, SavedPassCode, Trip, TripMember } from "@/types/trip";

/** What a saved trip holds. Anything else in the file is left out, since the database refuses it. */
const FIELDS = [
  "title", "subtitle", "startDate", "endDate", "summaryCurrency", "members", "days",
  "placeLists", "savedPlaces", "items", "tiers", "travelSegments", "details", "activityLog",
] as const;

const LISTS = ["days", "members", "placeLists", "savedPlaces", "items", "activityLog"] as const;
const DETAIL_LISTS = ["flights", "links", "checklist", "bookingScreenshots", "savedCodes"] as const;
const PASS_FORMATS = new Set<PassCodeFormat>(["QRCode", "Aztec", "PDF417", "DataMatrix"]);
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

function normalizeImportedPassCode(raw: unknown): SavedPassCode | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const s = raw as Record<string, unknown>;
  if (
    typeof s.id !== "string" || !/^[\w-]{1,128}$/.test(s.id) ||
    typeof s.label !== "string" || !s.label.trim() ||
    typeof s.format !== "string" || !PASS_FORMATS.has(s.format as PassCodeFormat) ||
    typeof s.data !== "string" || s.data.length === 0 || s.data.length > 2200 || !BASE64_RE.test(s.data) ||
    typeof s.modules !== "string" || s.modules.length === 0 || s.modules.length > 16000 || !BASE64_RE.test(s.modules) ||
    typeof s.width !== "number" || !Number.isInteger(s.width) || s.width < 1 || s.width > 400 ||
    typeof s.height !== "number" || !Number.isInteger(s.height) || s.height < 1 || s.height > 400
  ) {
    return null;
  }
  const stopId = typeof s.stopId === "string" && s.stopId.trim() && s.stopId.length <= 128 ? s.stopId.trim() : undefined;
  const flightId = !stopId && typeof s.flightId === "string" && s.flightId.trim() && s.flightId.length <= 128 ? s.flightId.trim() : undefined;
  return {
    id: s.id,
    label: s.label.trim().slice(0, 120),
    format: s.format as PassCodeFormat,
    data: s.data,
    modules: s.modules,
    width: s.width,
    height: s.height,
    ...(stopId ? { stopId } : {}),
    ...(flightId ? { flightId } : {}),
    addedBy: typeof s.addedBy === "string" && s.addedBy.trim() ? s.addedBy.trim().slice(0, 128) : "Imported",
    addedAt: typeof s.addedAt === "string" && s.addedAt.length >= 10 && s.addedAt.length <= 40 ? s.addedAt : new Date().toISOString(),
  };
}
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
    details: {
      flights: [],
      links: [],
      generalNotes: "",
      checklist: [],
      ...(copy.details as Partial<Trip["details"]> | undefined),
      ...(Array.isArray(copy.details?.savedCodes)
        ? {
            savedCodes: copy.details.savedCodes
              .map(normalizeImportedPassCode)
              .filter((c): c is SavedPassCode => c !== null)
              .slice(0, 100),
          }
        : {}),
    },
    ...(me.uid ? { ownerUid: me.uid, memberUids: [me.uid] } : {}),
  } as Trip;

  return { trip, memberId: mine.id, photos };
}
