import { sameName, spotOf, stopName } from "@/lib/day-route";
import type { Word } from "@/lib/ticket";
import { formatDayShortDate } from "@/lib/trip-helpers";
import { getEffectiveField, type ItineraryItem, type LocationValue, type OverridableField, type StayBooking, type Trip } from "@/types/trip";

export type { StayBooking };

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?";
const DATES: Array<[RegExp, (m: RegExpMatchArray) => [number, number, number]]> = [
  [new RegExp(`${MONTH} (\\d{1,2}),? (20\\d\\d)`, "i"), (m) => [+m[3], month(m[1]), +m[2]]],
  [new RegExp(`(\\d{1,2})[ -]${MONTH},?[ -](20\\d\\d)`, "i"), (m) => [+m[3], month(m[2]), +m[1]]],
  [/(20\d\d)-(\d\d)-(\d\d)/, (m) => [+m[1], +m[2], +m[3]]],
];
const month = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;

function dateIn(text: string): string | null {
  for (const [pattern, parts] of DATES) {
    const found = text.match(pattern);
    if (!found) continue;
    const [y, m, d] = parts(found);
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCDate() === d ? date.toISOString().slice(0, 10) : null;
  }
  return null;
}

const sameRow = (a: Word, b: Word) => Math.abs(a.y + a.height / 2 - b.y - b.height / 2) < Math.max(a.height, b.height) * 0.6;

/** A label and what stands to the right of it, on its row */
function rowFrom(words: Word[], label: Word): Word[] {
  return words.filter((w) => w.x >= label.x && sameRow(w, label)).sort((a, b) => a.x - b.x);
}

function dateBeside(words: Word[], label: RegExp): string | null {
  for (const word of words) {
    if (!label.test(word.text)) continue;
    const date = dateIn(rowFrom(words, word).map((w) => w.text).join(" "));
    if (date) return date;
  }
  return null;
}

/** Words side by side. A wide gap is the next column. */
function run(words: Word[], first: Word): string {
  let text = first.text;
  let end = first.x + first.width;
  for (const w of rowFrom(words, first).slice(1)) {
    if (w.x - end > first.height * 2) break;
    text += (w.x - end > 0.5 ? " " : "") + w.text;
    end = w.x + w.width;
  }
  return text;
}

/**
 * The lines of the value beside a label, down to the next label under it. Confirmations often
 * repeat a name or address in the local script, in smaller print.
 */
function valueOf(words: Word[], label: RegExp): { main: string; small: string } {
  const at = words.find((w) => label.test(w.text));
  if (!at) return { main: "", small: "" };
  const inline = at.text.replace(label, "").replace(/^\s*:?\s*/, "");
  const column = inline
    ? at.x
    : rowFrom(words, at).find((w) => w !== at && w.text !== ":")?.x;
  if (column === undefined) return { main: "", small: "" };
  const next = Math.min(
    ...words.filter((w) => Math.abs(w.x - at.x) < 3 && w.y > at.y + at.height && /:\s*$|^[A-Z][\w /]+:/.test(w.text)).map((w) => w.y),
    at.y + at.height * 8
  );
  const starts = words
    .filter((w) => w !== at && Math.abs(w.x - column) < 3 && w.y >= at.y - at.height && w.y < next - at.height * 0.5)
    .sort((a, b) => a.y - b.y);
  const size = Math.max(0, ...starts.map((w) => w.height));
  const join = (lines: Word[]) => lines.map((w) => run(words, w)).join(" ").trim();
  return {
    main: inline || join(starts.filter((w) => w.height >= size - 0.5)),
    small: join(starts.filter((w) => w.height < size - 0.5)),
  };
}

/** Lines of text that carry on under this one, until a gap */
function paragraph(words: Word[], first: Word): string {
  let text = run(words, first);
  let last = first;
  for (;;) {
    const line = words.find((w) => Math.abs(w.x - first.x) < 3 && w.y > last.y + 1 && w.y - last.y < last.height * 1.8);
    if (!line) return text;
    // "No-" and "Show" are one word cut in two
    text += (text.endsWith("-") ? "" : " ") + run(words, line);
    last = line;
  }
}

/** The text after a label that starts a paragraph, or the line under a label on its own */
function textAfter(words: Word[], label: RegExp): string {
  const at = words.find((w) => label.test(w.text));
  if (!at) return "";
  const inline = paragraph(words, at).replace(label, "").trim();
  if (at.text.replace(label, "").trim()) return inline;
  const under = words.find((w) => w.x - at.x > -3 && w.x - at.x < at.height * 3 && w.y > at.y + 1 && w.y - at.y < at.height * 2.6);
  return under ? run(words, under) : "";
}

const isLatin = (text: string) => !/[^\u0000-\u024f\u2000-\u206f]/.test(text);

/** Null unless the hotel and both dates are clear */
export function readStay(page: Word[]): StayBooking | null {
  // Some PDFs print a word twice to make it bold
  const words = [...new Map(page.map((w) => [`${Math.round(w.x)},${Math.round(w.y)},${w.text}`, w])).values()];
  const checkIn = dateBeside(words, /^(arrival|check[ -]?in)( date)?\s*(:|$)/i);
  const checkOut = dateBeside(words, /^(departure|check[ -]?out)( date)?\s*(:|$)/i);
  if (!checkIn || !checkOut) return null;
  const nights = (Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000;
  if (nights < 1 || nights > 60) return null;

  const property = valueOf(words, /^(property|hotel)( name)?\s*(:|$)/i);
  // "ホテル京都 (Hotel Kyoto)" is a name in each script
  const both = property.main.match(/^(.*?)\s*\((.+)\)\s*$/);
  const isPair = both && !isLatin(both[1]) && isLatin(both[2]);
  const name = (isPair ? both[2] : property.main).trim().slice(0, 120);
  if (!name) return null;
  const localName = isPair ? both[1].trim() : "";
  const address = valueOf(words, /^(hotel |property )?address\s*(:|$)/i);
  const value = (label: RegExp, max = 120) => valueOf(words, label).main.slice(0, max);
  const count = (label: RegExp) => value(label).match(/^\d{1,2}$/)?.[0];
  const all = words.map((w) => w.text).join(" ");
  const phone = value(/^((property|hotel) )?(contact|phone|telephone)( number)?\s*(:|$)/i);
  const more: Partial<StayBooking> = {
    reference: value(/^(booking (id|number|reference)|confirmation (number|code|no\.?))\s*(:|$)/i).match(/^[A-Z\d][A-Z\d.-]{3,29}$/i)?.[0],
    bookedWith: textAfter(words, /^booked (and payable )?(through|with|via)\s*:?/i)
      .replace(/,?\s*\b(company|pte|ltd|inc|llc|b\.?v|co)\b.*$/i, "").trim().slice(0, 60),
    phone: /^\+?[\d ()-]{7,24}$/.test(phone) ? phone : undefined,
    guest: value(/^(client|(lead |main )?guest( name)?)\s*(:|$)/i),
    room: value(/^room( type)?\s*(:|$)/i),
    cancellation: textAfter(words, /^cancell?ation( policy)?\s*:/i).slice(0, 600),
    included: textAfter(words, /^(benefits included|benefits|included|inclusions)\s*:?/i).slice(0, 300),
    requests: textAfter(words, /^(remarks|special requests?)\s*:/i)
      .replace(/additional ?notes:\s*/i, "").replace(/([a-z])([A-Z])/g, (_, a, b) => `${a} ${b.toLowerCase()}`).replace(/\.$/, "").slice(0, 300),
    bring: /photo id/i.test(all)
      ? `Photo ID${/photo id with your address/i.test(all) ? " showing your address" : ""}${/same name as the lead guest/i.test(all) ? ", in the lead guest’s name" : ""}`
      : undefined,
    cityTax: /(city|accommodation|tourist) tax/i.test(all) ? true : undefined,
  };
  const counts = {
    rooms: count(/^(number of )?rooms\s*(:|$)/i),
    adults: count(/^(number of )?adults\s*(:|$)/i),
    children: count(/^(number of )?children\s*(:|$)/i),
    extraBeds: count(/^(number of )?extra beds\s*(:|$)/i),
  };
  return {
    name,
    checkIn,
    checkOut,
    ...(localName ? { localName } : {}),
    ...(address.main ? { address: address.main.slice(0, 240) } : {}),
    ...(address.small && !isLatin(address.small) ? { localAddress: address.small.slice(0, 240) } : {}),
    ...Object.fromEntries(Object.entries(more).filter(([, v]) => v)),
    ...Object.fromEntries(Object.entries(counts).filter(([, v]) => Number(v) > 0).map(([k, v]) => [k, Number(v)])),
  };
}

const some = (n: number | undefined, one: string, many = `${one}s`) => (n ? `${n} ${n === 1 ? one : many}` : "");
const list = (...parts: Array<string | undefined>) => parts.filter(Boolean).join(", ");

export const stayGuests = (stay: StayBooking) => list(some(stay.adults, "adult"), some(stay.children, "child", "children"));
export const stayRoom = (stay: StayBooking) => list(stay.room, some(stay.rooms, "room"), some(stay.extraBeds, "extra bed"));
export const stayNights = (stay: StayBooking) => some(Math.round((Date.parse(stay.checkOut) - Date.parse(stay.checkIn)) / 86_400_000), "night");
export const stayDates = (stay: StayBooking) => `${formatDayShortDate(stay.checkIn)} – ${formatDayShortDate(stay.checkOut)}`;
export const isNonRefundable = (stay: StayBooking) => /non-?\s?refundable/i.test(stay.cancellation ?? "");

/** What the check-in stop says, for whoever is at the desk */
export function stayNotes(stay: StayBooking): string {
  const line = (label: string, value?: string) => (value ? `${label}: ${value}` : "");
  return [
    line("Booking ID", stay.reference && stay.reference + (stay.bookedWith ? ` (${stay.bookedWith})` : "")),
    line("Name", stay.guest),
    line("Phone", stay.phone),
    line("Room", list(stayRoom(stay), stayGuests(stay))),
    line("Included", stay.included),
    line("Requested", stay.requests),
    line("Bring", stay.bring),
    stay.cityTax ? "City tax may be charged at check-in" : "",
    isNonRefundable(stay) ? "Non-refundable" : "",
  ].filter(Boolean).join("\n");
}

const setLocation = (field: OverridableField<LocationValue>, value: LocationValue): OverridableField<LocationValue> =>
  ({ ...field, manual: value, isOverridden: true });

/** Both ends of the stay this check-in starts */
const isOf = (item: ItineraryItem, id: string) => item.id === id || item.stayId === id;

/** Links a booking to its check-in, and fills in what the stop doesn't say yet. Nothing typed is replaced. */
export function withStayDetails(trip: Trip, itemId: string, stay: StayBooking, photoIds: string[]): Trip {
  const checkIn = trip.items.find((i) => i.id === itemId);
  if (!checkIn) return trip;
  return {
    ...trip,
    items: trip.items.map((i) => {
      if (!isOf(i, checkIn.stayId ?? checkIn.id)) return i;
      const at = getEffectiveField(i.location);
      const blank = at && stay.address && (!at.address || at.address === at.city);
      return {
        ...i,
        ...(i === checkIn && !i.notes.trim() ? { notes: stayNotes(stay) } : {}),
        ...(at && (blank || at.address === stay.address) ? {
          location: setLocation(i.location, {
            ...at,
            address: stay.address!,
            localName: at.localName ?? stay.localName,
            localAddress: at.localAddress ?? stay.localAddress,
          }),
        } : {}),
      };
    }),
    details: trip.details && {
      ...trip.details,
      bookingScreenshots: trip.details.bookingScreenshots?.map((p) => photoIds.includes(p.id) ? { ...p, stopId: itemId } : p),
    },
  };
}

/** Puts a stay on the map where only its city was known */
export function withStaySpot(trip: Trip, itemId: string, spot: { lat: number; lng: number }): Trip {
  const checkIn = trip.items.find((i) => i.id === itemId);
  if (!checkIn) return trip;
  const pinned = <T extends { location: OverridableField<LocationValue> }>(it: T): T => {
    const at = getEffectiveField(it.location);
    return !at || spotOf(at) ? it : { ...it, location: setLocation(it.location, { ...at, lat: spot.lat, lng: spot.lng }) };
  };
  return {
    ...trip,
    items: trip.items.map((i) => isOf(i, checkIn.stayId ?? checkIn.id) ? pinned(i) : i),
    savedPlaces: trip.savedPlaces.map((p) => p.id === checkIn.savedPlaceId ? pinned(p) : p),
  };
}

/** A stay ready to be checked before it is added, with the booking pictures it came from */
export type StayDraft = StayBooking & { dayId: string; nights: number; city: string; photoIds: string[] };

export type StayPlan =
  | { kind: "outside" }
  | { kind: "there"; itemId: string }
  | { kind: "new"; dayId: string; nights: number; city: string };

/** Where a booked stay goes in this trip */
export function placeStay(trip: Trip, stay: StayBooking): StayPlan {
  const at = trip.days.findIndex((d) => d.date === stay.checkIn);
  // A check-in needs a day after it to check out on
  if (at < 0 || at >= trip.days.length - 1) return { kind: "outside" };
  const day = trip.days[at];
  const there = trip.items.find((i) => i.dayId === day.id && i.stay === "in" && sameName(stopName(i), stay.name));
  if (there) return { kind: "there", itemId: there.id };
  const out = trip.days.findIndex((d) => d.date >= stay.checkOut);
  const cities = trip.days.flatMap((d) => [d.city, d.transferToCity ?? ""]).filter(Boolean);
  return {
    kind: "new",
    dayId: day.id,
    nights: (out < 0 ? trip.days.length - 1 : out) - at,
    city: cities.find((c) => stay.address?.toLowerCase().includes(c.toLowerCase())) ?? (day.transferToCity || day.city),
  };
}
