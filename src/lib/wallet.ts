import type { PassDateGroup, PassesOverview, PassTicket, ActiveStay } from "@/lib/passes";
import { stopName } from "@/lib/day-route";
import { seasonAt, type Season } from "@/lib/season";
import { zonedInstant, zoneForAirport, zoneForCity } from "@/lib/timezones";
import { formatMinutesToTime } from "@/lib/travel";
import { formatDayShortDate, formatDayWeekday } from "@/lib/trip-helpers";
import type { FlightDetail, FlightPart, PlaceCategory } from "@/types/trip";

/** Which drawing stands for a card: the first name that has one, else the plain one for its kind */
export interface CardArt {
  names: string[];
  plain: PlaceCategory | FlightPart;
}

export interface WalletCard {
  id: string;
  title: string;
  /** Short, for the card's right side */
  when: string;
  art: CardArt;
  /** "in 45 min" or "Now", once it's close */
  soon?: string;
  /** Used, or missed */
  over?: boolean;
  /** What opening it shows. Several tickets for one stop share a card */
  passes: PassTicket[];
  flight?: FlightDetail;
  hotel?: ActiveStay;
}

export interface Wallet {
  /** What's needed next, shown open. Null when everything is over */
  front: { label: string; cards: WalletCard[] } | null;
  coming: WalletCard[];
  earlier: WalletCard[];
  /** Every ticket still to come, in the order of its cards, to swipe through */
  passes: PassTicket[];
  /** The past ones, which are swiped through apart from those */
  past: PassTicket[];
}

export const flightTitle = (f: FlightDetail) => `${f.fromCode} to ${f.toCode}`;

export function ticketTitle(ticket: PassTicket): string {
  return ticket.flight ? flightTitle(ticket.flight) : ticket.label;
}

export function ticketArt(ticket: PassTicket): CardArt {
  if (ticket.flight) return { names: [], plain: "fly" };
  if (ticket.stop) {
    const { category } = ticket.stop;
    return { names: category === "stay" ? [] : [stopName(ticket.stop), ticket.label], plain: category };
  }
  return { names: [ticket.label], plain: "other" };
}

export interface PassFact {
  label: string;
  value: string;
  /** Can be copied */
  code?: boolean;
  /** Opens the stop or flight it names */
  opens?: { stop: string } | { flight: string };
}

/** The plain facts under an open pass */
export function passFacts(ticket: PassTicket): PassFact[] {
  const { flight, stop, day } = ticket;
  const day_ = (date: string) => `${formatDayWeekday(date)}, ${formatDayShortDate(date)}`;
  const facts: PassFact[] = [];
  if (flight) {
    facts.push(
      { label: "Leaves", value: flight.departTime },
      { label: "Lands", value: flight.arriveTime },
      { label: "Day", value: day_(flight.date) },
      { label: "Flight", value: flight.flightNumber, opens: { flight: flight.id } },
      { label: "Terminal", value: flight.terminal ?? "" }
    );
  } else if (stop) {
    if (day) facts.push({ label: "Day", value: day_(day.date) });
    facts.push({ label: "Time", value: stop.isAllDay ? "All day" : formatMinutesToTime(stop.startMinutes) });
    facts.push({ label: "For", value: stopName(stop), opens: { stop: stop.id } });
  } else {
    facts.push({ label: "For", value: "Whole trip" });
  }
  const booking = ticket.kind === "photo" ? ticket.attachment.booking : undefined;
  if (booking) {
    facts.push(
      { label: "Guest", value: booking.guest ?? "" },
      { label: "Room", value: booking.room ?? "" },
      { label: "Phone", value: booking.phone ?? "" },
      { label: "Booking", value: booking.reference ?? "", code: true },
    );
  }
  if (ticket.bookingRef) facts.push({ label: "Booking", value: ticket.bookingRef, code: true });
  return facts.filter((f) => f.value);
}

/** The season where and when a pass is used, for what the friends wear. Whole-trip passes go by the trip's first day */
export function ticketSeason({ flight, day }: PassTicket, firstDay?: { date: string; city: string }): Season {
  if (flight) return seasonAt(flight.date, flight.toCode);
  const at = day ?? firstDay;
  return seasonAt(at?.date ?? "", at?.city);
}

const HOUR = 3_600_000;
/** How a time on a card stands against the clock where it happens */
export function timing(date: string, minutes: number, lasts: number, zone: string | null, now: Date) {
  try {
    const start = zonedInstant(date, minutes, zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone).getTime();
    const left = start - now.getTime();
    if (left <= -lasts * 60_000) return { over: true };
    if (left <= 0) return { soon: "Now" };
    if (left > 3 * HOUR) return {};
    const mins = Math.ceil(left / 60_000);
    return { soon: mins < 60 ? `in ${mins} min` : `in ${Math.floor(mins / 60)} h${mins % 60 ? ` ${mins % 60} min` : ""}` };
  } catch {
    return {};
  }
}

const daysBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;

/** "09:12" on its own day, "Sat, 09:12" within a week, then "Jan 14" */
function whenOf(date: string, time: string, shownOn: string | null, today: string): string {
  if (date === shownOn) return time;
  const ahead = daysBetween(today, date);
  if (ahead < 0 || ahead > 6) return formatDayShortDate(date);
  return [formatDayWeekday(date), time].filter(Boolean).join(", ");
}

function cardsOf(group: PassDateGroup, today: string, front: boolean, now?: Date): WalletCard[] {
  const shownOn = front ? group.date : null;
  const timed: Array<{ at: string; card: WalletCard }> = group.flights.map(({ flight, passes }) => ({
    at: `${flight.date} ${flight.departTime}`,
    card: {
      id: flight.id,
      title: flightTitle(flight),
      when: whenOf(flight.date, flight.departTime, shownOn, today),
      art: { names: [], plain: "fly" },
      passes,
      flight,
      ...(now && /^\d\d:\d\d$/.test(flight.departTime)
        ? timing(flight.date, Number(flight.departTime.slice(0, 2)) * 60 + Number(flight.departTime.slice(3)), 30, zoneForAirport(flight.fromCode), now)
        : {}),
    },
  }));

  // In the stack, tickets for one stop are one card. In front, each is open to scan
  const byStop = new Map<string, PassTicket[]>();
  for (const ticket of group.tickets) {
    const key = front ? ticket.id : (ticket.stop?.id ?? ticket.id);
    byStop.set(key, [...(byStop.get(key) ?? []), ticket]);
  }
  for (const [key, passes] of byStop) {
    const [first] = passes;
    const stop = first.stop;
    const time = !stop ? "" : stop.isAllDay ? "All day" : formatMinutesToTime(stop.startMinutes);
    timed.push({
      at: `${group.date} ${stop?.isAllDay ? "00:00" : time}`,
      card: {
        id: key,
        title: passes.length > 1 && stop ? stopName(stop) : first.label,
        when: whenOf(group.date, time, shownOn, today),
        art: ticketArt(first),
        passes,
        ...(now && stop && !stop.isAllDay
          ? timing(group.date, stop.startMinutes, stop.durationMinutes, zoneForCity(first.day?.city), now)
          : {}),
      },
    });
  }
  const cards = timed.sort((a, b) => a.at.localeCompare(b.at)).map((t) => t.card);

  if (group.hotel) {
    cards.push({
      id: `hotel-${group.hotel.item.id}`,
      title: group.hotel.title,
      when: group.isToday ? "Tonight" : "Hotel",
      art: { names: [], plain: "stay" },
      passes: [],
      hotel: group.hotel,
    });
  }
  return cards;
}

/** Lays the trip's passes out as cards: today's in front, the rest in a stack, past ones put away */
export function walletFor({ todayDate, focus, wholeTrip, later, earlier }: PassesOverview, now?: Date): Wallet {
  const kept = wholeTrip.map((ticket): WalletCard => ({
    id: ticket.id,
    title: ticket.label,
    when: "Whole trip",
    art: ticketArt(ticket),
    passes: [ticket],
  }));
  const front = focus
    ? { label: focus.label, cards: cardsOf(focus, todayDate, true, now) }
    : kept.length
      ? { label: "Whole trip", cards: kept.map((c) => ({ ...c, when: "" })) }
      : null;
  const coming = [...later.flatMap((g) => cardsOf(g, todayDate, false)), ...(focus ? kept : [])];
  const past = earlier.flatMap((g) => cardsOf(g, todayDate, false));
  return {
    front,
    coming,
    earlier: past,
    passes: [...(front?.cards ?? []), ...coming].flatMap((c) => c.passes),
    past: past.flatMap((c) => c.passes),
  };
}

export interface CardTint {
  bg: string;
  ink: string;
}

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export function contrast(a: string, b: string): number {
  const light = (hex: string) => {
    const [r, g, bl] = channels(hex).map((c) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const DARK = "#1b2230";
/** The drawing's own background, darkened if white words wouldn't be easy to read on it */
export function cardTint(ground: string): CardTint {
  if (contrast(ground, DARK) >= 7) return { bg: ground, ink: DARK };
  let bg = ground;
  while (contrast(bg, "#ffffff") < 5) {
    bg = `#${channels(bg).map((c) => Math.round(c * 0.94).toString(16).padStart(2, "0")).join("")}`;
  }
  return { bg, ink: "#ffffff" };
}

/** The code in its card's colour, deep enough for any scanner. Red light can't see red, so that stays low */
export function codeInk(bg: string): string {
  const [r, g, b] = channels(bg);
  let k = Math.min(1, 0x40 / Math.max(r, 1));
  let ink: string;
  do {
    ink = `#${[r, g, b].map((c) => Math.round(c * k).toString(16).padStart(2, "0")).join("")}`;
    k *= 0.94;
  } while (contrast(ink, "#ffffff") < 11);
  return ink;
}

const HIDDEN_STAYS_KEY = "troupe_hidden_wallet_stays_v1";

function readHiddenStaysMap(): Record<string, string[]> {
  try {
    const raw = localStorage.getItem(HIDDEN_STAYS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as Record<string, string[]>;
  } catch {
    return {};
  }
}

export function loadHiddenWalletStays(tripId: string): string[] {
  const list = readHiddenStaysMap()[tripId];
  return Array.isArray(list) ? list.filter((s): s is string => typeof s === "string") : [];
}

export function saveHiddenWalletStays(tripId: string, keys: string[]): void {
  try {
    const map = readHiddenStaysMap();
    if (keys.length > 0) map[tripId] = [...new Set(keys)];
    else delete map[tripId];
    localStorage.setItem(HIDDEN_STAYS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota or SSR access errors
  }
}
