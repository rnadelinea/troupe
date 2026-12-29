import type { ImageAttachment, StayBooking } from "../types/trip";

export const IMAGE_DATA_URL_RE = /^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/]+={0,2})$/;
export const IMAGE_ID_RE = /^[\w-]{1,128}$/;
export const MAX_DATA_URL_CHARS = 500_000;
export const MAX_IMAGE_BYTES = 380_000;

export type AllowedImageMime = ImageAttachment["mimeType"];

export interface ParsedImageDataUrl {
  mimeType: AllowedImageMime;
  sizeBytes: number;
}

/** Validates an inline image data URL against Firestore and Cloudflare photo limits. */
export function parseImageDataUrl(dataUrl: unknown): ParsedImageDataUrl | null {
  if (typeof dataUrl !== "string" || dataUrl.length === 0 || dataUrl.length > MAX_DATA_URL_CHARS) {
    return null;
  }
  const match = IMAGE_DATA_URL_RE.exec(dataUrl);
  if (!match) return null;
  const mimeType = match[1].toLowerCase() as AllowedImageMime;
  const base64 = match[2];
  if (base64.length === 0 || base64.length % 4 === 1) return null;
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  if (padding > 0 && base64.length % 4 !== 0) return null;
  const sizeBytes = Math.floor((base64.length * 3) / 4) - padding;
  if (sizeBytes < 1 || sizeBytes > MAX_IMAGE_BYTES) return null;
  return { mimeType, sizeBytes };
}

function clampText(value: unknown, fallback: string, maxLen: number): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : fallback;
}

function clampDimension(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 1;
  const rounded = Math.round(value);
  if (rounded < 1) return 1;
  if (rounded > 4096) return 4096;
  return rounded;
}

function validIsoDate(value: unknown): string {
  if (typeof value === "string" && value.length >= 10 && value.length <= 40) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) {
      const iso = new Date(parsed).toISOString();
      if (/^\d{4}-/.test(iso)) return iso;
    }
  }
  return new Date().toISOString();
}

/** A booking from a trip file, with only the fields known here */
export function cleanBooking(raw: unknown): StayBooking | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const from = raw as Record<string, unknown>;
  const text = (key: string, max = 300) => {
    const value = from[key];
    return typeof value === "string" && value.trim() ? { [key]: value.trim().slice(0, max) } : {};
  };
  const number = (key: string) => {
    const value = from[key];
    return typeof value === "number" && Number.isInteger(value) && value > 0 && value < 100 ? { [key]: value } : {};
  };
  const isDate = (value: unknown) => typeof value === "string" && /^\d{4}-\d\d-\d\d$/.test(value) && !Number.isNaN(Date.parse(value));
  if (!isDate(from.checkIn) || !isDate(from.checkOut) || typeof from.name !== "string" || !from.name.trim()) return undefined;
  return {
    ...text("name", 120), ...text("checkIn"), ...text("checkOut"),
    ...text("localName"), ...text("address"), ...text("localAddress"), ...text("reference", 30), ...text("bookedWith", 60),
    ...text("phone", 30), ...text("guest", 120), ...text("room", 120), ...text("cancellation", 600), ...text("included"),
    ...text("requests"), ...text("bring"),
    ...number("rooms"), ...number("adults"), ...number("children"), ...number("extraBeds"),
    ...(from.cityTax === true ? { cityTax: true } : {}),
  } as unknown as StayBooking;
}

/** Sanitizes an imported ImageAttachment against its inline data URL; returns null if unusable. */
export function normalizeImportedAttachment(raw: unknown, dataUrl: unknown): ImageAttachment | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const parsed = parseImageDataUrl(dataUrl);
  if (!parsed) return null;
  const source = raw as Record<string, unknown>;
  if (typeof source.id !== "string" || !IMAGE_ID_RE.test(source.id)) return null;
  const stopId =
    typeof source.stopId === "string" && source.stopId.trim().length > 0 && source.stopId.length <= 128
      ? source.stopId.trim()
      : undefined;
  const booking = cleanBooking(source.booking);
  return {
    id: source.id,
    label: clampText(source.label, "Photo", 120),
    mimeType: parsed.mimeType,
    width: clampDimension(source.width),
    height: clampDimension(source.height),
    sizeBytes: parsed.sizeBytes,
    uploadedBy: clampText(source.uploadedBy, "Imported", 128),
    uploadedAt: validIsoDate(source.uploadedAt),
    ...(stopId ? { stopId } : {}),
    ...(booking ? { booking } : {}),
    ...(source.notBoardingPass === true ? { notBoardingPass: true } : {}),
  };
}
