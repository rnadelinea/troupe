import guideJson from "../../data/guide.json";
import updates from "../../data/place-facts.app.json";
import { normalizeDestinationToken } from "@/lib/city-catalog";
import type { Trip } from "@/types/trip";

export interface GuideEntry {
  /** Same id as the entry in data/curated-places.json, except for tips */
  id: string;
  name: string;
  city: string;
  /** Transit and money tips: shown with the reels, never saved as a place */
  tip?: boolean;
  must?: boolean;
  summary?: string;
  cost?: string;
  hours?: string;
  access?: string;
  alert?: string;
  /** The only dates it runs, within the season the guide was researched for */
  dates?: string[];
  datesLabel?: string;
  closed?: string[];
  /** Weekdays it shuts, 0 for Sunday */
  closedDays?: number[];
  /** Months it shuts every year, 1–12 */
  closedMonths?: number[];
  bullets?: string[];
  links: Array<{ label: string; url: string }>;
  /** Instagram post codes */
  reels?: string[];
  creator?: string;
  /** File names in public/guide */
  photos: string[];
}

/** Text changed through the guide's MCP server. null takes an entry out. */
const CHANGES = updates.guide as Record<string, Partial<GuideEntry> | null>;
export const GUIDE = (guideJson as GuideEntry[])
  .filter((g) => CHANGES[g.id] !== null)
  .map((g) => (CHANGES[g.id] ? { ...g, ...CHANGES[g.id] } : g));

/** Event dates and alerts were checked for these days only. */
export const GUIDE_SEASON = { start: "2027-01-31", end: "2027-02-10" };

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "Tuesdays", for places that shut on the same day each week. */
export const weeklyClosure = (entry: Pick<GuideEntry, "closedDays"> | null): string | undefined =>
  entry?.closedDays?.length
    ? entry.closedDays.map((d) => `${WEEKDAYS[d]}s`).join(" and ")
    : undefined;

const byId = new Map(GUIDE.map((g) => [g.id, g]));
const byName = new Map(
  GUIDE.filter((g) => !g.tip).map((g) => [normalizeDestinationToken(g.name), g])
);

/** Finds a place's guide entry by id, or by name for places saved another way. */
export function findGuide(place: {
  guideId?: string;
  name?: string;
}): GuideEntry | null {
  return (
    (place.guideId ? byId.get(place.guideId) : undefined) ??
    byName.get(normalizeDestinationToken(place.name ?? "")) ??
    // "Universal Studios Japan (1-Day Pass)"
    byName.get(normalizeDestinationToken((place.name ?? "").replace(/\s*\([^)]*\)\s*$/, ""))) ??
    null
  );
}

export function guidePhotoUrls(entry: GuideEntry | null): string[] {
  const base = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/+$/, "");
  return (entry?.photos ?? []).map((file) => `${base}/guide/${file}`);
}

export const guidePhotoUrl = (entry: GuideEntry | null): string | null =>
  entry?.photos?.[0]
    ? `${(process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/+$/, "")}/guide/${entry.photos[0]}`
    : null;

export function inGuideSeason(trip: Pick<Trip, "startDate" | "endDate">): boolean {
  return trip.startDate <= GUIDE_SEASON.end && trip.endDate >= GUIDE_SEASON.start;
}

/** Events of one winter. Outside the days they were checked for, nobody knows if they're on */
const EVENTS = new Set([
  "jp-setsubun-mantoro", "jp-gion-setsubun", "jp-nara-rurie", "jp-nara-strawberry", "jp-miyama-lantern",
  "jp-hida-ice-gorge", "jp-akigami-ice-forest", "jp-shinhotaka-snowshoe", "jp-kyoto-winter-openings",
  "jp-osaka-castle-illuminage", "jp-nagoya-mirai-tower", "jp-nagoya-washi-illusion",
]);
/** An event the trip can't count on, or a place shut for all of it. Not suggested, though a search still finds it */
export function notOnThen(id: string, trip: Pick<Trip, "startDate" | "endDate">): boolean {
  if (EVENTS.has(id)) return !inGuideSeason(trip);
  const shut = byId.get(id)?.closedMonths;
  if (!shut) return false;
  const [from, to] = [trip.startDate, trip.endDate].map((d) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1);
  return Array.from({ length: to - from + 1 }, (_, i) => ((from + i) % 12) + 1).every((month) => shut.includes(month));
}

/** Why a place doesn't suit a date, or "" if nothing is known against it. */
export function guideDateIssue(entry: GuideEntry | null, date: string): string {
  if (!entry) return "";
  if (
    entry.closed?.includes(date) ||
    entry.closedMonths?.includes(Number(date.slice(5, 7)))
  ) {
    return entry.alert ?? "Closed on this date";
  }
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  if (entry.closedDays?.includes(weekday)) {
    return `Usually closed on ${WEEKDAYS[weekday]}s`;
  }
  const checked = date >= GUIDE_SEASON.start && date <= GUIDE_SEASON.end;
  if (checked && entry.dates && !entry.dates.includes(date)) {
    return `Guide dates: ${entry.datesLabel}`;
  }
  return "";
}
