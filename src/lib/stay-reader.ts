import { sameName, stopName } from "@/lib/day-route";
import type { Word } from "@/lib/ticket";
import type { Trip } from "@/types/trip";

/** A hotel stay as a booking confirmation words it */
export interface StayBooking {
  name: string;
  /** The hotel's own script, for the driver card */
  localName?: string;
  address?: string;
  localAddress?: string;
  checkIn: string;
  checkOut: string;
}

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
  return {
    name,
    checkIn,
    checkOut,
    ...(localName ? { localName } : {}),
    ...(address.main ? { address: address.main.slice(0, 240) } : {}),
    ...(address.small && !isLatin(address.small) ? { localAddress: address.small.slice(0, 240) } : {}),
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
