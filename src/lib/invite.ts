import { formatDayShortDate } from "@/lib/trip-helpers";
import type { MemberRole } from "@/types/trip";

export const PROFILE_STORAGE_KEY = "troupe_profile_v1";

export interface SavedUserProfile {
  name: string;
  email: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidEmail(value: string): boolean {
  return EMAIL_PATTERN.test(value.trim());
}

export function computeInitials(name: string, fallback = "TR"): string {
  const initials = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return initials || fallback;
}

export function loadSavedUserProfile(): SavedUserProfile | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedUserProfile>;
    if (
      typeof parsed?.name !== "string" &&
      typeof parsed?.email !== "string"
    ) {
      return null;
    }
    const name = typeof parsed.name === "string" ? parsed.name.trim() : "";
    const email = typeof parsed.email === "string" ? parsed.email.trim() : "";
    if (!name && !email) return null;
    return { name, email };
  } catch {
    return null;
  }
}

export function saveUserProfile(profile: SavedUserProfile): void {
  if (typeof window === "undefined") return;
  try {
    const payload: SavedUserProfile = {
      name: profile.name.trim(),
      email: profile.email.trim(),
    };
    window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}

export function buildInviteUrl(
  inviteCode: string,
  options?: { email?: string; role?: Exclude<MemberRole, "owner"> }
): string {
  const baseUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}${window.location.pathname}`
      : "https://rnadelinea.github.io/troupe/";
  const params = new URLSearchParams();
  params.set("join", inviteCode.trim().toUpperCase());
  if (options?.email && isValidEmail(options.email)) {
    params.set("email", options.email.trim());
  }
  if (options?.role === "viewer" || options?.role === "editor") {
    params.set("role", options.role);
  }
  return `${baseUrl}?${params.toString()}`;
}

export function formatTripDateRange(startDate: string, endDate: string): string {
  if (!startDate) return "";
  if (!endDate || startDate === endDate) return formatDayShortDate(startDate);
  return `${formatDayShortDate(startDate)} – ${formatDayShortDate(endDate)}`;
}

export function buildInviteMessage(params: {
  tripTitle: string;
  tripSubtitle?: string;
  startDate: string;
  endDate: string;
  inviterName: string;
  inviteUrl: string;
}): { subject: string; body: string; shareText: string } {
  const dateRange = formatTripDateRange(params.startDate, params.endDate);
  const subtitlePart = params.tripSubtitle ? ` (${params.tripSubtitle})` : "";
  const datePart = dateRange ? ` (${dateRange})` : "";

  const subject = `You're invited to join "${params.tripTitle}" on Troupe`;
  const shareText = `Hey! ${params.inviterName} invited you to plan "${params.tripTitle}"${subtitlePart}${datePart} together on Troupe.\n\nTap the link to view the itinerary and join the trip:`;
  const body = `${shareText}\n${params.inviteUrl}`;

  return { subject, body, shareText };
}

export function buildEmailInviteMessage(params: {
  tripTitle: string;
  tripSubtitle?: string;
  startDate: string;
  endDate: string;
  inviterName: string;
  role: Exclude<MemberRole, "owner">;
  inviteUrl: string;
}): { subject: string; body: string } {
  const dateRange = formatTripDateRange(params.startDate, params.endDate);
  const subtitlePart = params.tripSubtitle ? ` (${params.tripSubtitle})` : "";
  const datePart = dateRange ? ` (${dateRange})` : "";
  const roleLabel = params.role === "editor" ? "an editor" : "a viewer";

  const subject = `You're invited to join "${params.tripTitle}" on Troupe`;
  const body = `Hi!\n\n${params.inviterName} invited you to join "${params.tripTitle}"${subtitlePart}${datePart} on Troupe as ${roleLabel}.\n\nOpen the link below to view the itinerary and join the trip:\n${params.inviteUrl}`;

  return { subject, body };
}

export function ensureInviteUrlInMessage(
  message: string,
  inviteUrl: string
): string {
  const trimmed = message.trim();
  const joinUrlRegex = /https?:\/\/[^\s]*\?[^\s]*\bjoin=[^\s]+/i;
  if (joinUrlRegex.test(trimmed)) {
    return trimmed.replace(joinUrlRegex, inviteUrl);
  }
  if (trimmed.includes(inviteUrl)) {
    return trimmed;
  }
  return trimmed ? `${trimmed}\n\n${inviteUrl}` : inviteUrl;
}

export function isEmailJsConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_EMAILJS_SERVICE_ID &&
      process.env.NEXT_PUBLIC_EMAILJS_TEMPLATE_ID &&
      process.env.NEXT_PUBLIC_EMAILJS_PUBLIC_KEY
  );
}

export async function sendInviteEmailViaEmailJs(params: {
  toEmail: string;
  inviterName: string;
  inviterEmail: string;
  tripTitle: string;
  tripDates: string;
  inviteUrl: string;
  inviteCode: string;
  role: Exclude<MemberRole, "owner">;
  subject: string;
  message: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const serviceId = process.env.NEXT_PUBLIC_EMAILJS_SERVICE_ID;
  const templateId = process.env.NEXT_PUBLIC_EMAILJS_TEMPLATE_ID;
  const publicKey = process.env.NEXT_PUBLIC_EMAILJS_PUBLIC_KEY;

  if (!serviceId || !templateId || !publicKey) {
    return {
      ok: false,
      error: "EmailJS is not configured for this build.",
    };
  }

  try {
    const res = await fetch("https://api.emailjs.com/api/v1.0/email/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        service_id: serviceId,
        template_id: templateId,
        user_id: publicKey,
        template_params: {
          to_email: params.toEmail.trim(),
          reply_to: params.inviterEmail.trim(),
          from_name: params.inviterName.trim(),
          trip_title: params.tripTitle,
          trip_dates: params.tripDates,
          invite_url: params.inviteUrl,
          invite_code: params.inviteCode,
          role: params.role,
          subject: params.subject,
          message: params.message,
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      return {
        ok: false,
        error: errText.trim() || `Email service responded with status ${res.status}`,
      };
    }

    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : "Network error while sending invite email.",
    };
  }
}

export function buildMailtoUrl(
  toEmail: string,
  subject: string,
  body: string
): string {
  const params = new URLSearchParams({ subject, body });
  return `mailto:${encodeURIComponent(toEmail.trim())}?${params.toString().replace(/\+/g, "%20")}`;
}

export function buildGmailComposeUrl(
  toEmail: string,
  subject: string,
  body: string
): string {
  const params = new URLSearchParams({
    view: "cm",
    fs: "1",
    to: toEmail.trim(),
    su: subject,
    body,
  });
  return `https://mail.google.com/mail/?${params.toString()}`;
}

function legacyCopyText(text: string): boolean {
  if (typeof document === "undefined") return false;
  const previousFocus = document.activeElement as HTMLElement | null;
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.cssText = "position:fixed;inset-block-start:0;opacity:0";
  document.body.append(field);
  field.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    previousFocus?.focus?.({ preventScroll: true });
  }
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return legacyCopyText(text);
    }
  }
  return legacyCopyText(text);
}
