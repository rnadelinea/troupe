import { airportStep } from "@/lib/bookings";
import { findGuide } from "@/lib/guide";
import { minutesOf, placeDateIssue, placeFacts } from "@/lib/place-facts";
import { wallClock, zoneForCity } from "@/lib/timezones";
import { formatMinutesToTime } from "@/lib/travel";
import { getSortedDayTimedItems } from "@/lib/trip-helpers";
import { getEffectiveField, type ItineraryItem, type LastTrain, type Trip, type TripDay } from "@/types/trip";

export const DELAYS = [15, 30, 45, 60];
export const DEFAULT_WALK_MINUTES = 15;

export function toMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

/** The date and time now where the day is spent. */
export function nowThere(day: TripDay) {
  const zone =
    zoneForCity(day.city) ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  return wallClock(new Date(), zone);
}

/** Minutes since midnight if it's this day there now, otherwise null. */
export function minutesIfToday(day: TripDay): number | null {
  const now = nowThere(day);
  return now.date === day.date ? now.minutes : null;
}

const isTime = (time?: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time ?? "");

/**
 * Minutes from the day's midnight. A train just after midnight belongs to the
 * evening before, so it counts past 1440.
 */
export function lastTrainTimes({ time, walkMinutes }: LastTrain): {
  train: number;
  leave: number;
  leaveLabel: string;
} {
  const train = toMinutes(time) + (time < "04:00" ? 1440 : 0);
  const leave = train - walkMinutes;
  return { train, leave, leaveLabel: formatMinutesToTime(leave % 1440) };
}

function flightIssue(
  trip: Trip,
  day: TripDay,
  start: number,
  end: number
): string {
  for (const f of trip.details?.flights ?? []) {
    if (f.date !== day.date || !isTime(f.departTime)) continue;
    const departs = toMinutes(f.departTime);
    const lands =
      isTime(f.arriveTime) && f.arriveTime > f.departTime
        ? toMinutes(f.arriveTime)
        : null;
    const startsTrip = day.date === trip.startDate && day.date !== trip.endDate;
    if (startsTrip && lands !== null) {
      if (start < lands) return `Flight lands at ${f.arriveTime}`;
      continue;
    }
    const goingHome = day.date === trip.endDate;
    const airportBy = Math.max(0, departs + airportStep(trip, f, "in").offset);
    if (end > airportBy && (goingHome || lands === null || start < lands)) {
      return `Be at ${f.fromCode} by ${formatMinutesToTime(airportBy)}`;
    }
  }
  return "";
}

/** What to check before keeping a stop at this day and time. */
export function getItemIssues(
  trip: Trip,
  day: TripDay,
  item: ItineraryItem,
  startMinutes = item.startMinutes
): string[] {
  const issues: string[] = [];
  const place = trip.savedPlaces.find((p) => p.id === item.savedPlaceId);
  const guide = findGuide({
    guideId: item.guideId ?? place?.guideId,
    name: item.title,
  });
  const city = getEffectiveField(item.location)?.city;
  issues.push(placeDateIssue(guide, item.title, city, day.date));
  const lastEntry = guide?.hours ? undefined : placeFacts(item.title, city, [day.date])?.lastEntry;
  if (lastEntry && !item.isAllDay && startMinutes > minutesOf(lastEntry)) {
    issues.push(`Last entry is ${formatMinutesToTime(minutesOf(lastEntry))}`);
  }

  if (!item.isAllDay) {
    const end = startMinutes + item.durationMinutes;
    // Getting to the airport is what a flight day is for
    if (item.category !== "transit") {
      issues.push(flightIssue(trip, day, startMinutes, end));
    }
    if (day.lastTrain) {
      const { leave, leaveLabel } = lastTrainTimes(day.lastTrain);
      if (end > leave) issues.push(`Leave by ${leaveLabel} for the last train`);
    }
  }
  return issues.filter(Boolean);
}

/** Only plain hours such as "9:00–17:00" count. Anything with exceptions is left alone. */
function closingMinutes(hours?: string): number | null {
  const m = hours?.match(
    /^(?:Daily )?(\d{1,2}:\d\d)–(\d{1,2}:\d\d)(?: JST)?(?:, last entry \d{1,2}:\d\d)?$/
  );
  if (!m) return null;
  const [open, close] = [toMinutes(m[1]), toMinutes(m[2])];
  return close > open ? close : null;
}

export interface DelayRow {
  item: ItineraryItem;
  startMinutes: number;
  moved: boolean;
  issue: string;
}

/**
 * The rest of a day pushed back. Stops in `pinnedIds` keep their time.
 * `nowMinutes` is null for any day but today, when the whole day can move.
 */
export function planDelay(
  trip: Trip,
  day: TripDay,
  delayMinutes: number,
  pinnedIds: ReadonlySet<string>,
  nowMinutes: number | null
): DelayRow[] {
  const ahead = getSortedDayTimedItems(trip, day.id).filter(
    (i) => nowMinutes === null || i.startMinutes > nowMinutes
  );
  const rows = ahead.map((item) => {
    const next = item.startMinutes + delayMinutes;
    const pastMidnight = next >= 1440;
    const moved = !pinnedIds.has(item.id) && !pastMidnight;
    return {
      item,
      startMinutes: moved ? next : item.startMinutes,
      moved,
      issue:
        pastMidnight && !pinnedIds.has(item.id)
          ? "Would pass midnight, so it stays put"
          : "",
    };
  });
  return rows.map((row) => {
    if (row.issue) return row;
    const end = row.startMinutes + row.item.durationMinutes;
    const clash = row.moved
      ? rows.find(
          (o) =>
            !o.moved &&
            o.startMinutes < end &&
            o.startMinutes + o.item.durationMinutes > row.startMinutes
        )
      : undefined;
    const closes = closingMinutes(
      findGuide({ guideId: row.item.guideId, name: row.item.title })?.hours ??
        placeFacts(row.item.title, getEffectiveField(row.item.location)?.city, [day.date])?.hours
    );
    const issue = clash
      ? `Overlaps ${clash.item.title}`
      : closes !== null && end > closes
        ? `Closes at ${formatMinutesToTime(closes)}`
        : getItemIssues(trip, day, row.item, row.startMinutes)[0] ?? "";
    return { ...row, issue };
  });
}
