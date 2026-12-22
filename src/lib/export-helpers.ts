import { getSortedDayTimedItems, getDayAllDayItems } from "@/lib/trip-helpers";
import type {
  ItemChecklistEntry,
  Trip,
  TripMember,
} from "@/types/trip";

export interface ChecklistExportItem {
  text: string;
  isComplete: boolean;
  /** "Everyone", "Alex, Maya" or "Alex +3" */
  assigneeSummary?: string;
  /** "2/4 done", once it takes more than one person */
  progress?: string;
  context?: string;
}

export function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "trip"
  );
}

export const citiesOfTrip = (trip: Trip) =>
  trip.days.flatMap((d) => (d.transferToCity ? [d.city, d.transferToCity] : [d.city]));

function getOrderedItemsForDay(trip: Trip, dayId: string) {
  return [...getDayAllDayItems(trip, dayId), ...getSortedDayTimedItems(trip, dayId)];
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
  const first = memberMap.get(validIds[0])!;
  return validIds.length > 2
    ? `${first} +${validIds.length - 1}`
    : validIds.map((id) => memberMap.get(id)!).join(", ");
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
  return {
    text: entry.text.trim(),
    isComplete,
    progress: assignees.length > 1 ? `${checkedCount}/${assignees.length} done` : undefined,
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
      const ctx = it.title;
      for (const entry of it.checklist ?? []) {
        if (!entry.text.trim()) continue;
        results.push(toChecklistExportItem(entry, members, ctx));
      }
    }
  }

  return results;
}
