import { getSortedDayTimedItems, getDayAllDayItems } from "@/lib/trip-helpers";
import type {
  ItemChecklistEntry,
  SharedLinkTag,
  Trip,
  TripMember,
} from "@/types/trip";

export interface QuickLinkExportItem {
  title: string;
  url: string;
  tag: string;
  note?: string;
  context?: string;
}

export interface ChecklistExportItem {
  text: string;
  isComplete: boolean;
  statusText: string;
  assigneeSummary?: string;
  context?: string;
}

const SHARED_LINK_TAG_LABEL: Record<SharedLinkTag, string> = {
  reel: "Reel",
  food: "Food",
  guide: "Guide",
  booking: "Booking",
  other: "Link",
};

function normalizeUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, "").toLowerCase();
}

export function formatCompactUrl(url: string): string {
  const cleaned = url
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/\/$/, "");
  return cleaned.length > 62 ? `${cleaned.slice(0, 59)}...` : cleaned;
}

function getOrderedItemsForDay(trip: Trip, dayId: string) {
  return [...getDayAllDayItems(trip, dayId), ...getSortedDayTimedItems(trip, dayId)];
}

export function collectTripQuickLinks(
  trip: Trip,
  dayId?: string
): QuickLinkExportItem[] {
  const seen = new Set<string>();
  const results: QuickLinkExportItem[] = [];

  const pushUnique = (item: QuickLinkExportItem) => {
    const trimmedUrl = item.url.trim();
    if (!trimmedUrl) return;
    const key = normalizeUrl(trimmedUrl);
    if (seen.has(key)) return;
    seen.add(key);
    results.push({ ...item, url: trimmedUrl });
  };

  if (!dayId) {
    for (const lnk of trip.details?.links ?? []) {
      pushUnique({
        title: lnk.title.trim() || formatCompactUrl(lnk.url),
        url: lnk.url,
        tag: SHARED_LINK_TAG_LABEL[lnk.tag] ?? "Link",
        note: lnk.note?.trim() || undefined,
      });
    }
  }

  const targetDays = dayId
    ? trip.days.filter((d) => d.id === dayId)
    : trip.days;

  for (const day of targetDays) {
    const items = getOrderedItemsForDay(trip, day.id);
    for (const it of items) {
      const ctx = dayId ? it.title : `Day ${day.dayNumber} · ${it.title}`;
      for (const vl of it.savedLinks ?? []) {
        pushUnique({
          title: vl.label.trim() || `${it.title} Link`,
          url: vl.url,
          tag: "Booking",
          context: ctx,
        });
      }
      if (it.klookUrl) {
        pushUnique({
          title: `${it.title} (Klook)`,
          url: it.klookUrl,
          tag: "Klook",
          context: ctx,
        });
      }
    }
  }

  return results;
}

function buildAssigneeSummary(
  entry: ItemChecklistEntry,
  members: TripMember[]
): string | undefined {
  const assignees = entry.assigneeIds ?? [];
  if (assignees.length === 0) return undefined;
  const memberMap = new Map(members.map((m) => [m.id, m.name.split(" ")[0]]));
  const validIds = assignees.filter((id) => memberMap.has(id));
  if (validIds.length === 0) return undefined;
  if (members.length > 1 && validIds.length >= members.length) {
    return "Everyone";
  }
  return validIds.map((id) => memberMap.get(id)!).join(", ");
}

function toChecklistExportItem(
  entry: ItemChecklistEntry,
  members: TripMember[],
  context?: string
): ChecklistExportItem {
  const assignees = entry.assigneeIds ?? [];
  const checkedSet = new Set(entry.checkedByIds ?? []);
  const checkedCount = assignees.filter((id) => checkedSet.has(id)).length;
  const isComplete =
    assignees.length > 0
      ? checkedCount === assignees.length
      : Boolean(entry.done);
  const statusText =
    assignees.length > 0
      ? `[${checkedCount}/${assignees.length}]`
      : isComplete
        ? "[x]"
        : "[ ]";

  return {
    text: entry.text.trim(),
    isComplete,
    statusText,
    assigneeSummary: buildAssigneeSummary(entry, members),
    context,
  };
}

export function collectTripChecklist(
  trip: Trip,
  dayId?: string
): ChecklistExportItem[] {
  const members = trip.members ?? [];
  const results: ChecklistExportItem[] = [];

  if (!dayId) {
    for (const entry of trip.details?.checklist ?? []) {
      if (!entry.text.trim()) continue;
      results.push(toChecklistExportItem(entry, members));
    }
  }

  const targetDays = dayId
    ? trip.days.filter((d) => d.id === dayId)
    : trip.days;

  for (const day of targetDays) {
    const items = getOrderedItemsForDay(trip, day.id);
    for (const it of items) {
      const ctx = dayId ? it.title : `Day ${day.dayNumber} · ${it.title}`;
      for (const entry of it.checklist ?? []) {
        if (!entry.text.trim()) continue;
        results.push(toChecklistExportItem(entry, members, ctx));
      }
    }
  }

  return results;
}
