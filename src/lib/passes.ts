import { stopName } from "@/lib/day-route";
import { zoneForAirport, zoneForCity, wallClock, zonedInstant } from "@/lib/timezones";
import { formatMinutesToTime } from "@/lib/travel";
import { formatDayShortDate, formatDayWeekday } from "@/lib/trip-helpers";
import {
  getEffectiveField,
  type FlightDetail,
  type ImageAttachment,
  type ItineraryItem,
  type LocationValue,
  type SavedPassCode,
  type SavedPlace,
  type Trip,
  type TripDay,
} from "@/types/trip";

export interface ActiveStay {
  item: ItineraryItem;
  title: string;
  location: LocationValue | null;
  place?: SavedPlace;
  checkInDate: string;
  checkOutDate: string;
}

export type PassTicket =
  | {
      kind: "photo";
      id: string;
      label: string;
      attachment: ImageAttachment;
      stop?: ItineraryItem;
      day?: TripDay;
      flight?: FlightDetail;
      bookingRef?: string;
    }
  | {
      kind: "code";
      id: string;
      label: string;
      code: SavedPassCode;
      stop?: ItineraryItem;
      day?: TripDay;
      flight?: FlightDetail;
      bookingRef?: string;
    };

export interface FlightPassGroup {
  flight: FlightDetail;
  passes: PassTicket[];
}

export interface PassDateGroup {
  date: string;
  label: string;
  isToday: boolean;
  flights: FlightPassGroup[];
  tickets: PassTicket[];
  hotel: ActiveStay | null;
}

export interface PassesOverview {
  todayDate: string;
  focus: PassDateGroup | null;
  wholeTrip: PassTicket[];
  later: PassDateGroup[];
  earlier: PassDateGroup[];
  isEmpty: boolean;
}

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function parseTimeMinutes(time?: string): number | null {
  if (!time) return null;
  const m = TIME_RE.exec(time.trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function nextCalendarDate(date: string): string {
  const ms = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(ms)) return date;
  return new Date(ms + 86_400_000).toISOString().slice(0, 10);
}

function isDayToday(day: TripDay, now: Date): boolean {
  const zone = zoneForCity(day.city) ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  try {
    return wallClock(now, zone).date === day.date;
  } catch {
    return now.toISOString().slice(0, 10) === day.date;
  }
}

/** Today's YYYY-MM-DD using the day whose own city clock matches today, falling back to the first city. */
export function tripTodayDate(trip: Trip, now = new Date()): string {
  const matched = trip.days.find((d) => isDayToday(d, now));
  if (matched) return matched.date;
  const zone =
    zoneForCity(trip.days[0]?.city) ??
    zoneForAirport(trip.details?.flights?.[0]?.fromCode ?? "") ??
    Intl.DateTimeFormat().resolvedOptions().timeZone;
  try {
    return wallClock(now, zone).date;
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/** Departure instant in ms using the departure airport's local clock (falling back to the trip's zone). */
export function flightDepartureMs(flight: FlightDetail, fallbackZone?: string | null): number | null {
  const mins = parseTimeMinutes(flight.departTime);
  if (mins === null || !/^\d{4}-\d{2}-\d{2}$/.test(flight.date)) return null;
  const zone =
    zoneForAirport(flight.fromCode) ??
    fallbackZone ??
    Intl.DateTimeFormat().resolvedOptions().timeZone;
  try {
    return zonedInstant(flight.date, mins, zone).getTime();
  } catch {
    return null;
  }
}

/** Active hotel stay covering `date` (check-in inclusive, check-out exclusive; falls back to check-in night). */
export function stayOn(trip: Trip, date: string): ActiveStay | null {
  const dayDate = new Map(trip.days.map((d) => [d.id, d.date]));
  const checkOuts = new Map<string, string>();
  for (const item of trip.items) {
    if (item.stay === "out" && item.stayId) {
      const d = dayDate.get(item.dayId);
      if (d) checkOuts.set(item.stayId, d);
    }
  }
  const stays: ActiveStay[] = [];
  for (const item of trip.items) {
    if (item.category !== "stay" || item.stay === "out") continue;
    const checkInDate = dayDate.get(item.dayId);
    if (!checkInDate) continue;
    const pairedOut = item.stayId ? checkOuts.get(item.stayId) : undefined;
    const checkOutDate = pairedOut && pairedOut > checkInDate ? pairedOut : nextCalendarDate(checkInDate);
    if (date >= checkInDate && date < checkOutDate) {
      const place = item.savedPlaceId
        ? trip.savedPlaces.find((p) => p.id === item.savedPlaceId)
        : undefined;
      const loc =
        getEffectiveField(item.location) ??
        (place ? getEffectiveField(place.location) : null);
      stays.push({
        item,
        title: stopName(item),
        location: loc,
        place,
        checkInDate,
        checkOutDate,
      });
    }
  }
  if (!stays.length) return null;
  stays.sort((a, b) => b.checkInDate.localeCompare(a.checkInDate));
  return stays[0];
}

function dateHeading(date: string, isToday: boolean): string {
  if (isToday) return "Today";
  return `${formatDayWeekday(date)}, ${formatDayShortDate(date)}`;
}

export const stayKey = (stay: Pick<ActiveStay, "item">): string =>
  stay.item.stayId ?? stay.item.id;

export const isValidFlightPassPhoto = (att: ImageAttachment): boolean =>
  !att.notBoardingPass;

/** Groups flights with valid boarding passes, stop tickets, codes and today's hotel stay for the Passes page. */
export function passesFor(
  trip: Trip,
  now = new Date(),
  options?: { hiddenStayIds?: ReadonlySet<string> }
): PassesOverview {
  const details = trip.details ?? { flights: [], links: [], generalNotes: "", checklist: [] };
  const todayDate = tripTodayDate(trip, now);
  const nowMs = now.getTime();
  const in24hMs = nowMs + 24 * 60 * 60 * 1000;

  const dayById = new Map(trip.days.map((d) => [d.id, d]));
  const itemById = new Map(trip.items.map((i) => [i.id, i]));
  const flightById = new Map(details.flights.map((f) => [f.id, f]));

  const codesByFlight = new Map<string, SavedPassCode[]>();
  const ticketsByDate = new Map<string, PassTicket[]>();
  const wholeTrip: PassTicket[] = [];

  for (const photo of details.bookingScreenshots ?? []) {
    const stop = photo.stopId ? itemById.get(photo.stopId) : undefined;
    const day = stop ? dayById.get(stop.dayId) : undefined;
    const ticket: PassTicket = {
      kind: "photo",
      id: photo.id,
      label: photo.label,
      attachment: photo,
      ...(stop && day ? { stop, day } : {}),
    };
    if (stop && day) {
      const list = ticketsByDate.get(day.date) ?? [];
      list.push(ticket);
      ticketsByDate.set(day.date, list);
    } else {
      wholeTrip.push(ticket);
    }
  }

  for (const code of details.savedCodes ?? []) {
    if (code.flightId && flightById.has(code.flightId)) {
      const list = codesByFlight.get(code.flightId) ?? [];
      list.push(code);
      codesByFlight.set(code.flightId, list);
      continue;
    }
    const stop = code.stopId ? itemById.get(code.stopId) : undefined;
    const day = stop ? dayById.get(stop.dayId) : undefined;
    const ticket: PassTicket = {
      kind: "code",
      id: code.id,
      label: code.label,
      code,
      ...(stop && day ? { stop, day } : {}),
    };
    if (stop && day) {
      const list = ticketsByDate.get(day.date) ?? [];
      list.push(ticket);
      ticketsByDate.set(day.date, list);
    } else {
      wholeTrip.push(ticket);
    }
  }

  const flightGroupOf = (flight: FlightDetail): FlightPassGroup => {
    const passes: PassTicket[] = [];
    for (const code of codesByFlight.get(flight.id) ?? []) {
      passes.push({
        kind: "code",
        id: code.id,
        label: code.label,
        code,
        flight,
        bookingRef: flight.bookingRef,
      });
    }
    for (const att of (flight.attachments ?? []).filter(isValidFlightPassPhoto)) {
      passes.push({
        kind: "photo",
        id: att.id,
        label: att.label,
        attachment: att,
        flight,
        bookingRef: flight.bookingRef,
      });
    }
    return { flight, passes };
  };

  const flightsByDate = new Map<string, FlightPassGroup[]>();
  const soonFlights: FlightPassGroup[] = [];
  const soonFlightIds = new Set<string>();

  const sortedFlights = [...details.flights].sort((a, b) =>
    `${a.date} ${a.departTime}`.localeCompare(`${b.date} ${b.departTime}`)
  );

  const fallbackZone = zoneForCity(trip.days[0]?.city);
  for (const flight of sortedFlights) {
    const group = flightGroupOf(flight);
    if (!group.passes.length) continue;
    const depMs = flightDepartureMs(flight, fallbackZone);
    const isWithin24h = depMs !== null && depMs >= nowMs - 2 * 60 * 60 * 1000 && depMs <= in24hMs;
    if (isWithin24h && flight.date !== todayDate && flight.date > todayDate) {
      soonFlights.push(group);
      soonFlightIds.add(flight.id);
      continue;
    }
    const list = flightsByDate.get(flight.date) ?? [];
    list.push(group);
    flightsByDate.set(flight.date, list);
  }

  for (const list of ticketsByDate.values()) {
    list.sort((a, b) => (a.stop?.startMinutes ?? 0) - (b.stop?.startMinutes ?? 0));
  }

  const allDates = new Set<string>([...flightsByDate.keys(), ...ticketsByDate.keys()]);
  const rawTodayHotel = stayOn(trip, todayDate);
  const todayHotel =
    rawTodayHotel &&
    rawTodayHotel.location &&
    !options?.hiddenStayIds?.has(stayKey(rawTodayHotel))
      ? rawTodayHotel
      : null;
  const todayFlights = [...(flightsByDate.get(todayDate) ?? []), ...soonFlights];
  const todayTickets = ticketsByDate.get(todayDate) ?? [];
  const hasTodayContent = todayFlights.length > 0 || todayTickets.length > 0 || Boolean(todayHotel);

  let focus: PassDateGroup | null = null;
  const focusDateUsed = new Set<string>();

  if (hasTodayContent) {
    focus = {
      date: todayDate,
      label: "Today",
      isToday: true,
      flights: todayFlights,
      tickets: todayTickets,
      hotel: todayHotel,
    };
    focusDateUsed.add(todayDate);
  } else {
    const upcomingDates = [...allDates].filter((d) => d >= todayDate).sort();
    const nextDate = upcomingDates[0];
    if (nextDate) {
      focus = {
        date: nextDate,
        label: dateHeading(nextDate, false),
        isToday: false,
        flights: flightsByDate.get(nextDate) ?? [],
        tickets: ticketsByDate.get(nextDate) ?? [],
        hotel: null,
      };
      focusDateUsed.add(nextDate);
    }
  }

  const later: PassDateGroup[] = [];
  const earlier: PassDateGroup[] = [];

  for (const date of [...allDates].sort()) {
    if (focusDateUsed.has(date)) continue;
    const flights = (flightsByDate.get(date) ?? []).filter((fg) => !soonFlightIds.has(fg.flight.id));
    const tickets = ticketsByDate.get(date) ?? [];
    if (!flights.length && !tickets.length) continue;
    const group: PassDateGroup = {
      date,
      label: dateHeading(date, false),
      isToday: false,
      flights,
      tickets,
      hotel: null,
    };
    if (date >= todayDate) later.push(group);
    else earlier.push(group);
  }
  earlier.reverse();

  const isEmpty =
    !focus && wholeTrip.length === 0 && later.length === 0 && earlier.length === 0;

  return { todayDate, focus, wholeTrip, later, earlier, isEmpty };
}

export interface DayPassLine {
  text: string;
  /** Set when there is exactly one pass/code to open directly */
  single?: PassTicket;
  /** Set when only Tonight's hotel is on the line */
  hotelOnly?: ActiveStay;
}

/** Concise one-line summary for the top of Day view, or null when nothing applies to that day. */
export function dayLine(trip: Trip, day: TripDay, now = new Date()): DayPassLine | null {
  const details = trip.details ?? { flights: [], links: [], generalNotes: "", checklist: [] };
  const dayFlights = details.flights.filter((f) => f.date === day.date);
  const dayFlightIds = new Set(dayFlights.map((f) => f.id));
  const dayItemIds = new Set(trip.items.filter((i) => i.dayId === day.id).map((i) => i.id));
  const itemById = new Map(trip.items.map((i) => [i.id, i]));

  const flightPasses: PassTicket[] = [];
  let bookingCodeOnly = 0;
  for (const f of dayFlights) {
    const codes = (details.savedCodes ?? []).filter((c) => c.flightId === f.id);
    const photos = (f.attachments ?? []).filter(isValidFlightPassPhoto);
    for (const c of codes) {
      flightPasses.push({ kind: "code", id: c.id, label: c.label, code: c, flight: f, bookingRef: f.bookingRef });
    }
    for (const a of photos) {
      flightPasses.push({ kind: "photo", id: a.id, label: a.label, attachment: a, flight: f, bookingRef: f.bookingRef });
    }
    if (!codes.length && !photos.length && f.bookingRef) bookingCodeOnly++;
  }

  const stopTickets: PassTicket[] = [];
  for (const c of details.savedCodes ?? []) {
    if (c.flightId && dayFlightIds.has(c.flightId)) continue;
    if (c.stopId && dayItemIds.has(c.stopId)) {
      stopTickets.push({ kind: "code", id: c.id, label: c.label, code: c, stop: itemById.get(c.stopId), day });
    }
  }
  for (const a of details.bookingScreenshots ?? []) {
    if (a.stopId && dayItemIds.has(a.stopId)) {
      stopTickets.push({ kind: "photo", id: a.id, label: a.label, attachment: a, stop: itemById.get(a.stopId), day });
    }
  }

  // Hotel appears on the day line only when that day is today in its own city's clock
  const hotel = isDayToday(day, now) ? stayOn(trip, day.date) : null;

  const parts: string[] = [];
  if (flightPasses.length === 1) parts.push("Boarding pass");
  else if (flightPasses.length > 1) parts.push(`${flightPasses.length} boarding passes`);
  else if (bookingCodeOnly === 1) parts.push("Booking code");
  else if (bookingCodeOnly > 1) parts.push(`${bookingCodeOnly} booking codes`);

  if (stopTickets.length === 1) parts.push(parts.length ? "1 ticket" : "Ticket");
  else if (stopTickets.length > 1) parts.push(`${stopTickets.length} tickets`);

  if (hotel) parts.push(parts.length ? "hotel" : "Hotel");

  if (!parts.length) return null;

  const allPasses = [...flightPasses, ...stopTickets];
  const single = allPasses.length === 1 && !hotel && bookingCodeOnly === 0 ? allPasses[0] : undefined;
  const hotelOnly = allPasses.length === 0 && bookingCodeOnly === 0 && hotel ? hotel : undefined;
  return {
    text: parts.join(", "),
    ...(single ? { single } : {}),
    ...(hotelOnly ? { hotelOnly } : {}),
  };
}

/** Subtitle shown next to a stop-linked ticket on the Passes page. */
export function ticketStopMeta(ticket: PassTicket): string {
  if (ticket.stop) {
    const time = ticket.stop.isAllDay ? "All day" : formatMinutesToTime(ticket.stop.startMinutes);
    return `${stopName(ticket.stop)} · ${time}`;
  }
  if (ticket.flight) {
    return `${ticket.flight.fromCode} → ${ticket.flight.toCode} · ${ticket.flight.departTime}`;
  }
  return "";
}

/** All pass photos on a trip, for automatic offline caching when online. */
export function allPassPhotos(trip: Trip): ImageAttachment[] {
  const seen = new Set<string>();
  const out: ImageAttachment[] = [];
  const add = (list?: ImageAttachment[]) => {
    for (const att of list ?? []) {
      if (seen.has(att.id)) continue;
      seen.add(att.id);
      out.push(att);
    }
  };
  for (const flight of trip.details?.flights ?? []) add(flight.attachments);
  add(trip.details?.bookingScreenshots);
  return out;
}
