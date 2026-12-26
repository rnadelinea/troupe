import { formatMinutesToTime } from "@/lib/travel";
import { zoneForAirport } from "@/lib/timezones";
import type { AirportStep, FlightDetail, FlightPart, ItineraryItem, Trip, TripDay } from "@/types/trip";

const DAY = 1440;
const HALF_HOUR = 30;
export const CHECK_IN = 15 * 60;
export const CHECK_OUT = 10 * 60;
/** A flight this soon after another at the same airport is a connection */
const CONNECTION = 12 * 60;

const isTime = (time?: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time ?? "");
const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86_400_000;

// ---------------------------------------------------------------- Flights

/** Between countries takes passport control, both ways. Unknown airports count as abroad. */
function isDomestic(f: FlightDetail): boolean {
  const [from, to] = [zoneForAirport(f.fromCode ?? ""), zoneForAirport(f.toCode ?? "")];
  return from !== null && from === to;
}

/** Departure and landing, in minutes since the epoch on each airport's own clock. */
function flightTimes(f: FlightDetail): { departs: number; lands: number | null } | null {
  if (!isTime(f.departTime) || Number.isNaN(dayNumber(f.date))) return null;
  const midnight = dayNumber(f.date) * DAY;
  const departs = midnight + toMinutes(f.departTime);
  if (!isTime(f.arriveTime)) return { departs, lands: null };
  const lands = midnight + toMinutes(f.arriveTime);
  return { departs, lands: lands > departs ? lands : lands + DAY };
}

/** Time in the airport before or after a flight: what was set, or the usual. */
export function airportStep(trip: Trip, f: FlightDetail, part: "in" | "out"): AirportStep {
  const set = f.airport?.[part];
  if (set) return set;
  const times = flightTimes(f);
  const none = { offset: 0, minutes: 0 };
  if (!times || (part === "out" && times.lands === null)) return none;
  const others = (trip.details?.flights ?? []).flatMap((o) => {
    const t = o.id === f.id ? null : flightTimes(o);
    return t ? [{ f: o, ...t }] : [];
  });
  if (part === "in") {
    const connects = others.some(
      ({ f: o, lands }) =>
        lands !== null &&
        o.toCode === f.fromCode &&
        lands <= times.departs &&
        times.departs - lands < CONNECTION
    );
    const minutes = connects ? 0 : isDomestic(f) ? 120 : 180;
    return { offset: -minutes, minutes };
  }
  const lands = times.lands!;
  const goesOn = others.some(
    ({ f: o, departs }) =>
      o.fromCode === f.toCode && departs >= lands && departs - lands < CONNECTION
  );
  // Landing back home isn't part of the plan
  const isHome =
    trip.startDate !== trip.endDate && Math.floor(lands / DAY) >= dayNumber(trip.endDate);
  return goesOn || isHome ? none : { offset: 0, minutes: isDomestic(f) ? 30 : 60 };
}

const nothing = { auto: null, manual: null, isOverridden: false, source: "manual" as const };

/** A day's flights as stops: getting through the airport, flying, and getting out again. */
export function flightStops(trip: Trip, day: TripDay): ItineraryItem[] {
  const midnight = dayNumber(day.date) * DAY;
  const stops: ItineraryItem[] = [];
  for (const f of trip.details?.flights ?? []) {
    const times = flightTimes(f);
    if (!times) continue;
    const { departs, lands } = times;
    const add = (flightPart: FlightPart, title: string, start: number, minutes: number) => {
      const from = Math.max(0, start - midnight);
      const left = start + minutes - midnight - from;
      if (minutes <= 0 || left <= 0 || from >= DAY) return;
      stops.push({
        // What runs past midnight goes on as a second stop the next day
        id: `${f.id}~${flightPart}${start < midnight ? "~on" : ""}`,
        dayId: day.id,
        flightId: f.id,
        flightPart,
        title,
        category: "transit",
        startMinutes: from,
        durationMinutes: left,
        notes: "",
        location: nothing,
        budget: nothing,
        addedBy: f.addedBy,
        updatedAt: f.addedAt,
      });
    };
    const before = airportStep(trip, f, "in");
    const after = airportStep(trip, f, "out");
    add("in", `Check in at ${f.fromCode}`, departs + before.offset, before.minutes);
    add("fly", `Fly ${f.fromCode} to ${f.toCode}`, departs, (lands ?? departs + 60) - departs);
    if (lands !== null) {
      add(
        "out",
        isDomestic(f) ? `Collect bags at ${f.toCode}` : `Immigration and bags at ${f.toCode}`,
        lands + after.offset,
        after.minutes
      );
    }
  }
  return stops.sort((a, b) => a.startMinutes - b.startMinutes);
}

/** The trip as planned on screen, with its flights among the stops. */
export function withFlightStops(trip: Trip): Trip {
  const stops = trip.days.flatMap((d) => flightStops(trip, d));
  return stops.length > 0 ? { ...trip, items: [...trip.items, ...stops] } : trip;
}

/** The flight after one of its stops moves and stretches by so many minutes. */
export function shiftFlight(
  trip: Trip,
  stop: ItineraryItem,
  { move = 0, stretch = 0 }: { move?: number; stretch?: number }
): FlightDetail | null {
  const f = trip.details?.flights.find((o) => o.id === stop.flightId);
  const times = f && flightTimes(f);
  if (!f || !times || !stop.flightPart) return null;
  if (stop.flightPart !== "fly") {
    const step = airportStep(trip, f, stop.flightPart);
    const next = { offset: step.offset + move, minutes: Math.max(15, step.minutes + stretch) };
    return { ...f, airport: { ...f.airport, [stop.flightPart]: next } };
  }
  const clock = (m: number) => formatMinutesToTime(((m % DAY) + DAY) % DAY);
  const departs = times.departs + move;
  const lands = Math.max(departs + 15, (times.lands ?? times.departs + 60) + move + stretch);
  return {
    ...f,
    date: new Date(Math.floor(departs / DAY) * 86_400_000).toISOString().slice(0, 10),
    departTime: clock(departs),
    arriveTime: times.lands === null && !stretch ? f.arriveTime : clock(lands),
  };
}

/** The flight without its time in one airport. */
export const withoutAirport = (f: FlightDetail, part: "in" | "out"): FlightDetail => ({
  ...f,
  airport: { ...f.airport, [part]: { offset: 0, minutes: 0 } },
});

// ---------------------------------------------------------------- Finding room

interface Span {
  startMinutes: number;
  durationMinutes: number;
}

function busyOn(trip: Trip, day: TripDay, exceptId?: string): Span[] {
  return [
    ...trip.items.filter((i) => i.dayId === day.id && !i.isAllDay && i.id !== exceptId),
    ...flightStops(trip, day),
  ].sort((a, b) => a.startMinutes - b.startMinutes);
}

const endOf = (s: Span) => s.startMinutes + s.durationMinutes;
const roundUp = (minutes: number) => Math.ceil(minutes / 15) * 15;

/** A new stop after this would be at night. Then it goes in an earlier gap, if the day has one */
const LATE = 18 * 60;
const USUAL_STOP = 90;

/** When a new stop starts: after the day's last one, and never before landing. */
export function nextStart(trip: Trip, day: TripDay, now: number | null): number {
  const stops = trip.items.filter((i) => i.dayId === day.id && !i.isAllDay);
  const arrivals = flightStops(trip, day).filter((e) => e.flightPart === "out");
  const after = roundUp(Math.max(9 * 60, now ?? 0, ...[...stops, ...arrivals].map((s) => endOf(s) + 30)));
  if (after <= LATE) return after;
  let gap = roundUp(Math.max(9 * 60, now ?? 0, ...arrivals.map((s) => endOf(s) + 30)));
  for (const s of busyOn(trip, day)) {
    if (s.startMinutes < gap + USUAL_STOP + 30 && endOf(s) + 30 > gap) gap = roundUp(endOf(s) + 30);
  }
  return Math.min(21 * 60, gap);
}

/** The first gap from the usual check-in time on. */
function checkInTime(busy: Span[]): number {
  let start = CHECK_IN;
  for (const s of busy) {
    if (s.startMinutes < start + HALF_HOUR && endOf(s) > start) start = roundUp(endOf(s));
  }
  return start <= DAY - HALF_HOUR ? start : CHECK_IN;
}

/** When a new check-in on this day would start */
export const usualCheckIn = (trip: Trip, day: TripDay) => checkInTime(busyOn(trip, day));

/** The last gap up to the usual check-out time, with half an hour to get going. */
function checkOutTime(busy: Span[]): number {
  let start = CHECK_OUT;
  for (const s of [...busy].reverse()) {
    if (s.startMinutes < start + 2 * HALF_HOUR && endOf(s) > start - HALF_HOUR) {
      start = Math.floor((s.startMinutes - 2 * HALF_HOUR) / 15) * 15;
    }
  }
  return start >= 0 ? start : CHECK_OUT;
}

// ---------------------------------------------------------------- Stays

const sleepsIn = (day: TripDay) => (day.transferToCity || day.city).trim().toLowerCase();

/** Nights until the trip moves to another city, or ends. */
export function usualNights(trip: Trip, dayId: string): number {
  const at = trip.days.findIndex((d) => d.id === dayId);
  const last = trip.days.length - 1;
  if (at < 0 || at >= last) return 0;
  let nights = 1;
  while (at + nights < last && sleepsIn(trip.days[at + nights]) === sleepsIn(trip.days[at])) {
    nights++;
  }
  return nights;
}

export const checkOutOf = (trip: Trip, item: ItineraryItem) =>
  item.stayId
    ? trip.items.find((i) => i.stayId === item.stayId && i.stay === "out")
    : undefined;

/** Nights between a hotel's check-in and check-out, or 0 without a check-out. */
export function nightsOf(trip: Trip, item: ItineraryItem): number {
  const out = checkOutOf(trip, item);
  if (!out) return 0;
  const at = (id: string) => trip.days.findIndex((d) => d.id === id);
  return Math.max(0, at(out.dayId) - at(item.dayId));
}

/** Nights from a check-in to a date, kept to at least one and to the end of the trip. */
export function nightsUntil(days: TripDay[], checkIn: number, date: string): number {
  const at = days.findIndex((d) => d.date >= date);
  return Math.max(1, (at < 0 ? days.length - 1 : at) - checkIn);
}

/** Paired stays always need room for a night between the two stops. */
export function stayDayBounds(trip: Trip, item: ItineraryItem) {
  const last = trip.days.length - 1;
  const other = item.stayId && trip.items.find((i) => i.stayId === item.stayId && i.stay !== item.stay);
  if (!other) return { first: 0, last };
  if (item.stay === "out") return { first: trip.days.findIndex((d) => d.id === other.dayId) + 1, last };
  return { first: 0, last: last - 1 };
}

/** A moved check-in carries its check-out along, up to the end of the trip. */
export function moveStay(before: Trip, next: Trip, id: string, nights?: number, outStart?: number): Trip {
  if (nights !== undefined) return withNights(next, id, nights, outStart);
  const was = before.items.find((i) => i.id === id);
  if (was?.stay !== "in") return next;
  const moved = next.items.find((i) => i.id === id);
  if (!moved || moved.dayId === was.dayId) return next;
  const out = checkOutOf(before, was);
  if (!out) return next;
  const start = next.days.findIndex((d) => d.id === moved.dayId);
  const end = Math.min(start + Math.max(1, nightsOf(before, was)), next.days.length - 1);
  if (start < 0 || start >= end) return before;
  return {
    ...next,
    items: next.items.map((i) => i.id === out.id ? { ...i, dayId: next.days[end].id } : i),
  };
}

const hotelName = (title: string) =>
  title
    .replace(/^check(?:ed)?[ -]?in(?: at| to|:)?\s+/i, "")
    .replace(/\s*[(\-–,:]*\s*check[ -]?in\s*\)?\s*$/i, "")
    .trim() || title;

/**
 * Makes a hotel stop a check-in, with its check-out that many nights later.
 * Without a time, a check-out keeps the one it has, and a new one fits around its day.
 */
export function withNights(trip: Trip, itemId: string, nights: number, outStart?: number): Trip {
  const item = trip.items.find((i) => i.id === itemId);
  const at = trip.days.findIndex((d) => d.id === item?.dayId);
  if (!item || at < 0) return trip;
  const day = trip.days[at];
  const name = hotelName(item.title);
  const stayId = item.stayId ?? item.id;
  const checkIn: ItineraryItem = {
    ...item,
    title: `Check in at ${name}`,
    stay: "in",
    stayId,
    ...(item.isAllDay || !item.stay
      ? {
          isAllDay: false,
          startMinutes:
            item.isAllDay ? checkInTime(busyOn(trip, day, item.id)) : item.startMinutes,
          durationMinutes: HALF_HOUR,
        }
      : {}),
  };
  const old = checkOutOf(trip, item);
  const outDay = nights > 0 ? trip.days[Math.min(at + nights, trip.days.length - 1)] : undefined;
  const items = trip.items.filter((i) => i.id !== old?.id).map((i) => (i.id === itemId ? checkIn : i));
  if (!outDay || outDay.id === day.id) return { ...trip, items };
  const checkOut: ItineraryItem = {
    ...(old ?? {
      ...checkIn,
      id: `${item.id}-out`,
      title: `Check out of ${name}`,
      stay: "out" as const,
      notes: "",
      checklist: [],
      savedLinks: [],
      // The room is paid for once, on the check-in
      budget: { auto: null, manual: null, isOverridden: false, source: "manual" as const },
      durationMinutes: HALF_HOUR,
    }),
    dayId: outDay.id,
    startMinutes: outStart ?? old?.startMinutes ?? checkOutTime(busyOn(trip, outDay)),
  };
  delete checkOut.klookUrl;
  delete checkOut.klookPackages;
  return { ...trip, items: [...items, checkOut] };
}

const isoDate = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10);

export const MAX_DAYS = 60;

/** Named by its date, so two people adding the same day add one. */
export function newDayId(days: Array<{ id: string }>, date: string): string {
  const id = `day-${date}`;
  return days.some((d) => d.id === id) ? `day-${Date.now()}-${days.length + 1}` : id;
}

/** The trip on new dates. Its days move with the start, and are added or dropped at the end. */
export function withDates(trip: Trip, startDate: string, count: number): Trip {
  const first = dayNumber(startDate);
  const days = trip.days.slice(0, count).map((d, i) => {
    const date = isoDate(first + i);
    return d.date === date ? d : { ...d, date };
  });
  while (days.length < count) {
    const last = days.at(-1);
    const date = isoDate(first + days.length);
    days.push({
      id: newDayId([...trip.days, ...days], date),
      dayNumber: days.length + 1,
      date,
      city: last?.transferToCity || last?.city || "Destination",
    });
  }
  const next = { ...trip, startDate, endDate: isoDate(first + count - 1), days };

  const kept = new Set(days.map((d) => d.id));
  if (trip.days.every((d) => kept.has(d.id))) return next;
  const last = days[days.length - 1];
  next.items = trip.items.filter((i) => kept.has(i.dayId));
  // A hotel booked past the new end checks out on the last day
  for (const out of trip.items) {
    if (out.stay !== "out" || kept.has(out.dayId)) continue;
    const checkIn = next.items.find((i) => i.stay === "in" && i.stayId === out.stayId);
    if (checkIn && checkIn.dayId !== last.id) {
      next.items.push({ ...out, dayId: last.id, startMinutes: checkOutTime(busyOn(next, last)) });
    }
  }
  return next;
}

/** Hotels used to be an all-day note reading "(Check-in)". They get their times. */
export function withTimedStays(trip: Trip): Trip {
  return (trip.items ?? [])
    .filter((i) => i.category === "stay" && i.isAllDay && !i.stay && /check[ -]?in/i.test(i.title))
    .reduce((t, i) => withNights(t, i.id, usualNights(t, i.dayId)), trip);
}
