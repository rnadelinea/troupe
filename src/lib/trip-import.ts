import { normalizeImportedAttachment } from "@/lib/image-validation";
import { newInviteCode } from "@/lib/members";
import { safeUrl } from "@/lib/safe-url";
import type {
  ImageAttachment,
  PassCodeFormat,
  PassLock,
  SavedPassCode,
  SealedPassPayload,
  Trip,
  TripMember,
} from "@/types/trip";

/** What a saved trip holds. Anything else in the file is left out, since the database refuses it. */
const FIELDS = [
  "title", "subtitle", "startDate", "endDate", "summaryCurrency", "members", "days",
  "placeLists", "savedPlaces", "items", "tiers", "travelSegments", "details", "passLock", "activityLog",
] as const;

const LISTS = ["days", "members", "placeLists", "savedPlaces", "items", "activityLog"] as const;
const DETAIL_LISTS = ["flights", "links", "checklist", "bookingScreenshots", "savedCodes"] as const;
const PASS_FORMATS = new Set<PassCodeFormat>(["QRCode", "Aztec", "PDF417", "DataMatrix"]);
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const LOCK_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;

function decodedBase64Length(b64: string): number {
  const pad = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - pad;
}

function normalizeImportedPassLock(raw: unknown): PassLock | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const l = raw as Record<string, unknown>;
  if (
    l.v !== 1 ||
    l.iterations !== 600000 ||
    typeof l.id !== "string" || !LOCK_ID_RE.test(l.id) ||
    typeof l.salt !== "string" || !BASE64_RE.test(l.salt) || decodedBase64Length(l.salt) !== 16 ||
    typeof l.iv !== "string" || !BASE64_RE.test(l.iv) || decodedBase64Length(l.iv) !== 12 ||
    typeof l.check !== "string" || !BASE64_RE.test(l.check) || decodedBase64Length(l.check) !== 35
  ) {
    return undefined;
  }
  return {
    v: 1,
    id: l.id,
    salt: l.salt,
    iterations: 600000,
    iv: l.iv,
    check: l.check,
  };
}

function normalizeImportedSealedPayload(raw: unknown): SealedPassPayload | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const s = raw as Record<string, unknown>;
  if (
    s.v !== 1 ||
    typeof s.lockId !== "string" || !LOCK_ID_RE.test(s.lockId) ||
    typeof s.iv !== "string" || !BASE64_RE.test(s.iv) || decodedBase64Length(s.iv) !== 12 ||
    typeof s.ct !== "string" || s.ct.length < 24 || s.ct.length > 18000 || !BASE64_RE.test(s.ct)
  ) {
    return null;
  }
  return { v: 1, lockId: s.lockId, iv: s.iv, ct: s.ct };
}

function normalizeImportedPassCode(raw: unknown): SavedPassCode | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const s = raw as Record<string, unknown>;
  if (
    typeof s.id !== "string" || !/^[\w-]{1,128}$/.test(s.id) ||
    typeof s.label !== "string" || !s.label.trim() ||
    typeof s.format !== "string" || !PASS_FORMATS.has(s.format as PassCodeFormat)
  ) {
    return null;
  }
  const stopId = typeof s.stopId === "string" && s.stopId.trim() && s.stopId.length <= 128 ? s.stopId.trim() : undefined;
  const flightId = !stopId && typeof s.flightId === "string" && s.flightId.trim() && s.flightId.length <= 128 ? s.flightId.trim() : undefined;
  const base = {
    id: s.id,
    label: s.label.trim().slice(0, 120),
    format: s.format as PassCodeFormat,
    ...(stopId ? { stopId } : {}),
    ...(flightId ? { flightId } : {}),
    addedBy: typeof s.addedBy === "string" && s.addedBy.trim() ? s.addedBy.trim().slice(0, 128) : "Imported",
    addedAt: typeof s.addedAt === "string" && s.addedAt.length >= 10 && s.addedAt.length <= 40 ? s.addedAt : new Date().toISOString(),
  };

  if (s.sealed !== undefined) {
    const sealed = normalizeImportedSealedPayload(s.sealed);
    if (!sealed) return null;
    // Always blank plaintext fields when importing a sealed code
    return { ...base, data: "", modules: "", width: 0, height: 0, sealed };
  }

  if (
    typeof s.data !== "string" || s.data.length === 0 || s.data.length > 2200 || !BASE64_RE.test(s.data) ||
    typeof s.modules !== "string" || s.modules.length === 0 || s.modules.length > 16000 || !BASE64_RE.test(s.modules) ||
    typeof s.width !== "number" || !Number.isInteger(s.width) || s.width < 1 || s.width > 400 ||
    typeof s.height !== "number" || !Number.isInteger(s.height) || s.height < 1 || s.height > 400
  ) {
    return null;
  }
  return {
    ...base,
    data: s.data,
    modules: s.modules,
    width: s.width,
    height: s.height,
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

  const importedPassLock = normalizeImportedPassLock(copy.passLock);
  const hasInvalidLock = copy.passLock !== undefined && copy.passLock !== null && !importedPassLock;
  const rawCodes = Array.isArray(copy.details?.savedCodes)
    ? copy.details.savedCodes
        .map(normalizeImportedPassCode)
        .filter((c): c is SavedPassCode => c !== null)
        .slice(0, 100)
    : undefined;
  // Drop sealed codes that belong to an invalid/unusable passLock on import
  const cleanedCodes = rawCodes && hasInvalidLock
    ? rawCodes.filter((c) => !c.sealed)
    : rawCodes;
  const droppedLockedCodes = rawCodes && cleanedCodes ? rawCodes.length - cleanedCodes.length : 0;
  const { passLock: _droppedPassLock, ...copyWithoutLock } = copy;
  const trip = {
    ...copyWithoutLock,
    ...(importedPassLock ? { passLock: importedPassLock } : {}),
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
      ...(cleanedCodes ? { savedCodes: cleanedCodes } : {}),
    },
    ...(me.uid ? { ownerUid: me.uid, memberUids: [me.uid] } : {}),
  } as Trip;

  return { trip, memberId: mine.id, photos, droppedLockedCodes };
}
