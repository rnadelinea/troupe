import { airportStep } from "@/lib/bookings";
import { findGuide, isGuideEvent } from "@/lib/guide";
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

/** How long the walk to a train or bus is. Nothing else has one. */
export const walkTo = ({ ride }: Pick<ItineraryItem, "ride">) =>
  ride?.mode === "rail" || ride?.mode === "bus" ? ride.walkMinutes ?? 0 : 0;

/** When to set off for a stop: earlier than it starts if there's a walk to its train or bus. */
export const leaveAt = (item: Pick<ItineraryItem, "ride" | "startMinutes">) =>
  item.startMinutes - walkTo(item);

/** "09:06". The walk to a train just after midnight starts the evening before. */
export const leaveLabel = (item: Pick<ItineraryItem, "ride" | "startMinutes">) =>
  formatMinutesToTime((leaveAt(item) + 1440) % 1440);

/** The longest wait that still reads as changing from one ride to the next */
export const CHANGE_WITHIN = 90;
/** Any less than this and a transfer is easy to miss */
const TIGHT_CHANGE = 5;
/** Offered between a ride and the next, until its real time is typed in */
const USUAL_CHANGE = 10;

type Ride = Pick<ItineraryItem, "ride" | "startMinutes" | "durationMinutes">;

const samePlace = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Minutes to change between two rides at the same station, or null when it isn't a change. */
export function changeWait(before: Ride | undefined, after: Pick<Ride, "ride" | "startMinutes">): number | null {
  if (!before?.ride || !after.ride || before.ride.mode === "walk" || after.ride.mode === "walk") return null;
  if (!after.ride.from.trim() || !samePlace(before.ride.to, after.ride.from)) return null;
  const wait = after.startMinutes - (before.startMinutes + before.durationMinutes);
  return wait >= 0 && wait <= CHANGE_WITHIN ? wait : null;
}

/** The minutes to transfer, only when there are too few of them to go unsaid. */
export function tightTransfer(...rides: Parameters<typeof changeWait>): number | null {
  const wait = changeWait(...rides);
  return wait !== null && wait < TIGHT_CHANGE ? wait : null;
}

/** When the next ride starts out, straight after one that ends then. */
export const nextRideStart = (end: number) => Math.min(end + USUAL_CHANGE, 1439);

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

/** Only plain hours such as "9:00–17:00" count. Anything with exceptions is left alone. */
function hoursIssue(hours: string | undefined, officialLastEntry: string | undefined, start: number, end: number): string {
  const m = hours?.match(
    /^(?:Daily )?(\d{1,2}:\d\d)–(\d{1,2}:\d\d)(?: JST)?(?:, last entry (\d{1,2}:\d\d))?$/
  );
  const lastEntry = officialLastEntry ?? m?.[3];
  if (lastEntry && start > minutesOf(lastEntry.padStart(5, "0"))) {
    return `Last entry is ${formatMinutesToTime(minutesOf(lastEntry.padStart(5, "0")))}`;
  }
  if (!m) return "";
  const [open, close] = [toMinutes(m[1]), toMinutes(m[2])];
  if (close <= open) return "";
  if (start < open) return `Opens at ${formatMinutesToTime(open)}`;
  return end > close ? `Closes at ${formatMinutesToTime(close)}` : "";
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
  if (!item.isAllDay) {
    const official = guide?.hours ? null : placeFacts(item.title, city, [day.date]);
    // A guide entry for an event has that event's hours, not every day's
    const hours = guide?.hours ? (isGuideEvent(guide.id) ? undefined : guide.hours) : official?.hours;
    issues.push(hoursIssue(hours, official?.lastEntry, startMinutes, startMinutes + item.durationMinutes));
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

export interface DelayRow {
  item: ItineraryItem;
  startMinutes: number;
  moved: boolean;
  issue: string;
}

/**
 * The rest of a day pushed back. Locked stops, and those in `pinnedIds`, keep their time.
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
    const pinned = pinnedIds.has(item.id) || Boolean(item.locked);
    const moved = !pinned && !pastMidnight;
    return {
      item,
      startMinutes: moved ? next : item.startMinutes,
      moved,
      issue:
        pastMidnight && !pinned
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
            o.startMinutes - walkTo(o.item) < end &&
            o.startMinutes + o.item.durationMinutes > row.startMinutes - walkTo(row.item)
        )
      : undefined;
    const issue = clash
      ? `Overlaps ${clash.item.title}`
      : getItemIssues(trip, day, row.item, row.startMinutes)[0] ?? "";
    return { ...row, issue };
  });
}
