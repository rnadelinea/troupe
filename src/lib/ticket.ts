import { AIRPORT_CITY, CARRIERS } from "@/lib/carriers";
import type { FlightDetail } from "@/types/trip";

/** What a ticket says about one flight. Anything it doesn't say clearly is left out. */
export type FoundFlight = Partial<
  Pick<
    FlightDetail,
    "flightNumber" | "airline" | "fromCode" | "toCode" | "date" | "departTime" | "arriveTime" | "bookingRef"
  >
> & {
  /** The booking code was there but can't be trusted */
  isRefUnclear?: boolean;
};

const iso = (y: number, m: number, d: number): string | null => {
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === d
    ? date.toISOString().slice(0, 10)
    : null;
};

const WEEKDAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

/**
 * Tickets often leave the year out. The weekday settles it when there is one;
 * after that, it is the year that lands closest to the trip.
 */
function nearest(
  near: string,
  inYear: (year: number) => string | null,
  weekday?: string
): string | null {
  const year = Number(near.slice(0, 4));
  const gap = (date: string) => Math.abs(Date.parse(date) - Date.parse(near));
  return (
    [year - 1, year, year + 1]
      .map(inYear)
      .filter((d): d is string => d !== null)
      .filter((d) => !weekday || WEEKDAYS[new Date(d).getUTCDay()] === weekday)
      .sort((a, b) => gap(a) - gap(b))[0] ?? null
  );
}

/**
 * The barcode on a boarding pass (IATA BCBP): route, flight, day and booking code,
 * exactly as the airline printed them. It never holds the times.
 */
export function readPass(code: string, near: string): FoundFlight[] {
  const legs = Number(code[1]);
  if (code[0] !== "M" || !(legs >= 1 && legs <= 4) || code.length < 58) return [];
  const flights: FoundFlight[] = [];
  let at = 23;
  for (let leg = 0; leg < legs; leg++) {
    const part = (from: number, length: number) => code.slice(at + from, at + from + length).trim();
    const fromCode = part(7, 3);
    const toCode = part(10, 3);
    const carrier = part(13, 3);
    const number = part(16, 5).match(/^0*(\d{1,4}[A-Z]?)$/)?.[1];
    const day = Number(part(21, 3));
    const more = parseInt(part(35, 2), 16);
    if (!/^[A-Z]{3}$/.test(fromCode) || !/^[A-Z]{3}$/.test(toCode) || !number) break;
    const date = day >= 1 && day <= 366 ? nearest(near, (y) => {
      const d = iso(y, 1, 1)!;
      const found = new Date(Date.parse(d) + (day - 1) * 86_400_000).toISOString().slice(0, 10);
      return found.startsWith(String(y)) ? found : null;
    }) : null;
    flights.push({
      flightNumber: `${carrier} ${number}`,
      fromCode,
      toCode,
      ...(CARRIERS[carrier] ? { airline: CARRIERS[carrier] } : {}),
      ...(date ? { date } : {}),
      ...(/^[A-Z\d]{5,7}$/.test(part(0, 7)) ? { bookingRef: part(0, 7) } : {}),
    });
    at += 37 + (Number.isNaN(more) ? 0 : more);
  }
  return flights;
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const MONTH = `(${MONTHS.join("|")})[A-Z]*\\.?`;
const DATE = new RegExp(
  [
    `\\b(\\d{4})-(\\d{2})-(\\d{2})\\b`,
    `\\b(\\d{1,2})(?:ST|ND|RD|TH)?[\\s-]*${MONTH}(?:[\\s,'-]*(\\d{4}|\\d{2})(?![\\d:]))?`,
    `\\b${MONTH}[\\s-]*(\\d{1,2})(?:ST|ND|RD|TH)?\\b(?!:)(?:[\\s,]+(\\d{4})\\b)?`,
    `\\b(\\d{1,2})/(\\d{1,2})/(\\d{4})\\b`,
  ].join("|"),
  "g"
);
/**
 * Matches `rest` where none of `chars` comes just before it. An iPhone before iOS 16.4 can't read
 * that kind of pattern, and one written out in full would keep the whole app from opening there,
 * so those go without the check.
 */
const notAfter = (chars: string, rest: string) => {
  try {
    return new RegExp(`(?<!${chars})${rest}`, "g");
  } catch {
    return new RegExp(rest, "g");
  }
};
const TIME = notAfter(
  "[\\d:.,]",
  /(?:([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?(?:\s*([AP])(?:\.?M\b\.?|\b))?|([01]\d|2[0-3])([0-5]\d)\s?H(?:RS?)?\b)(?![\d:])/.source
);
const FLIGHT = notAfter("[A-Z\\d]", `(${Object.keys(CARRIERS).join("|")})\\s?-?\\s?0*([1-9]\\d{0,3})(?![\\dA-Z:/.,]\\d|[\\dA-Z:])`);
const AIRPORT = notAfter("[A-Z]", `(${Object.keys(AIRPORT_CITY).join("|")})(?![A-Z])`);
const LABELS: Array<[RegExp, "depart" | "arrive" | "other"]> = [
  [/\b(?:BOARD(?:S|ING)?|CHECK-?\s?IN|COUNTER|CLOS(?:E[SD]?|ING)|OPENS?|ISSUED?|BOOKED|BOOKING DATE|PRINTED|DURATION|LAYOVER)\b/g, "other"],
  [/\b(?:DEPARTURE|DEPARTS?|DEPARTING|DEP|ETD|STD|TAKE-?\s?OFF)\b/g, "depart"],
  [/\b(?:ARRIVAL|ARRIVES?|ARRIVING|ARR|ETA|STA|LANDS?|LANDING)\b/g, "arrive"],
];

/** A word and where it sits on the ticket, y counting downwards. */
export interface Word {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

const labelOf = (word: string) =>
  LABELS.find(([pattern]) => word.toUpperCase().match(pattern))?.[1];

/**
 * Tickets print a label with its value underneath, several side by side. Reading straight
 * across mixes them up, so each time is written out next to the label right above it.
 */
export function layoutText(words: Word[]): string {
  const middle = (w: Word) => w.y + w.height / 2;
  const lines: Word[][] = [];
  for (const word of [...words].sort((a, b) => middle(a) - middle(b))) {
    const line = lines.at(-1);
    if (line && Math.abs(middle(line[0]) - middle(word)) < Math.min(line[0].height, word.height) * 0.6) {
      line.push(word);
    } else lines.push([word]);
  }
  const labels = words.filter((w) => labelOf(w.text));
  const write = (word: Word, before?: Word): string => {
    const time = word.text.match(/^([01]?\d|2[0-3])([:.]?)([0-5]\d)(H|HRS?|[AP]\.?M\.?)?$/i);
    if (!time || (!time[2] && time[1].length < 2)) return word.text;
    const above = labels
      .filter((l) => {
        const drop = middle(word) - middle(l);
        const reach = 3.2 * Math.max(word.height, l.height);
        const overlaps = l.x < word.x + word.width && word.x < l.x + l.width;
        return drop > word.height * 0.6 && drop < reach && (overlaps || Math.abs(l.x - word.x) < word.height);
      })
      .sort((a, b) => b.y - a.y)[0];
    // Digits alone only count as a time when a label says so
    const beside = before && labelOf(before.text);
    if (!above && !beside) return word.text;
    const clock = `${time[1]}:${time[3]}${/[AP]/i.test(time[4] ?? "") ? ` ${time[4]}` : ""}`;
    return above && !beside ? `${above.text} ${clock}` : clock;
  };
  return lines
    .map((line) => {
      const across = line.sort((a, b) => a.x - b.x);
      return across.map((word, i) => write(word, across[i - 1])).join(" ");
    })
    .join("\n");
}

interface Mark<T> {
  at: number;
  end: number;
  value: T;
}

const marks = <T>(text: string, pattern: RegExp, read: (m: RegExpMatchArray) => T | null): Mark<T>[] =>
  [...text.matchAll(pattern)].flatMap((m) => {
    const value = read(m);
    return value === null ? [] : [{ at: m.index!, end: m.index! + m[0].length, value }];
  });

function readDate(m: RegExpMatchArray, near: string): string | null {
  const [, y, mo, d, d2, mon2, y2, mon3, d3, y3, a, b, y4] = m;
  if (y) return iso(+y, +mo, +d);
  if (a) {
    // 05/11 could be either way round, so only take what can't be misread
    if (+a > 12) return iso(+y4, +b, +a);
    if (+b > 12) return iso(+y4, +a, +b);
    return a === b ? iso(+y4, +a, +b) : null;
  }
  const month = MONTHS.indexOf(mon2 ?? mon3) + 1;
  const day = +(d2 ?? d3);
  const year = y2 ?? y3;
  if (year) return iso(year.length === 2 ? 2000 + +year : +year, month, day);
  const weekday = (m.input ?? "").slice(0, m.index).match(/\b(SUN|MON|TUE|WED|THU|FRI|SAT)[A-Z]*[.,]?\s*$/)?.[1];
  return nearest(near, (guess) => iso(guess, month, day), weekday);
}

function readTime(m: RegExpMatchArray): string | null {
  let hour = +(m[1] ?? m[4]);
  if (m[3]) {
    if (hour > 12 || hour === 0) return null;
    hour = (hour % 12) + (m[3] === "P" ? 12 : 0);
  }
  return `${String(hour).padStart(2, "0")}:${m[2] ?? m[5]}`;
}

/** Departure and landing from a stretch of text, by their labels or because only two times are there. */
function readTimes(text: string): { departTime?: string; arriveTime?: string } {
  // "7:35 AM - 12:35 PM" says it outright
  const ranges = new Set<string>();
  for (const line of text.split("\n")) {
    const times = marks(line, TIME, readTime);
    times.slice(1).forEach((to, i) => {
      const from = times[i];
      const isCounter = LABELS[0][0].test(line.slice(0, from.at));
      LABELS[0][0].lastIndex = 0;
      if (!isCounter && /^\s*(?:-|TO|>)\s*$/.test(line.slice(from.end, to.at))) ranges.add(`${from.value} ${to.value}`);
    });
  }
  if (ranges.size === 1) {
    const [departTime, arriveTime] = [...ranges][0].split(" ");
    return { departTime, arriveTime };
  }

  type Label = "depart" | "arrive" | "other" | "none";
  const found: Array<{ value: string; label: Label }> = [];
  let above: Label[] = [];
  for (const line of text.split("\n")) {
    const times = marks(line, TIME, readTime);
    const labels = LABELS.flatMap(([pattern, name]) => marks(line, pattern, () => name)).sort((a, b) => a.at - b.at);
    times.forEach((time, i) => {
      const before = labels.filter((l) => l.end <= time.at && l.at >= (times[i - 1]?.end ?? 0)).at(-1);
      // A row of times under a row of labels goes column by column
      const label: Label =
        before?.value ?? (labels.length === 0 && above.length === times.length ? above[i] : "none");
      found.push({ value: time.value, label });
    });
    if (labels.length > 0 && times.length === 0) above = labels.map((l) => l.value);
    else if (times.length > 0 || line.trim().length > 40) above = [];
  }
  const only = (label: Label) => {
    const values = [...new Set(found.filter((t) => t.label === label).map((t) => t.value))];
    return values.length === 1 ? values[0] : undefined;
  };
  const departTime = only("depart");
  const arriveTime = only("arrive");
  if (departTime || arriveTime) {
    return { ...(departTime ? { departTime } : {}), ...(arriveTime ? { arriveTime } : {}) };
  }
  const plain = [...new Set(found.filter((t) => t.label === "none").map((t) => t.value))];
  return plain.length === 2 ? { departTime: plain[0], arriveTime: plain[1] } : {};
}

const CITY_CODES = new Map<string, string[]>();
for (const [code, city] of Object.entries(AIRPORT_CITY)) {
  const name = city.toUpperCase();
  CITY_CODES.set(name, [...(CITY_CODES.get(name) ?? []), code]);
}
const PLACE = `(${[...CITY_CODES.keys(), ...Object.keys(AIRPORT_CITY)].join("|")})`;
const ROUTE = new RegExp(`\\b${PLACE}(?: \\([A-Z]{3}\\))? (?:TO|-|>) ${PLACE}\\b`, "g");

/** Flights by their "Nagoya to Manila" headings. Email apps show these and may hide the number. */
function readRoutes(text: string, near: string, numbers: Mark<string>[]): FoundFlight[] {
  const routes = marks(text, ROUTE, (m) => [m[1], m[2]] as const);
  if (routes.length === 0) return [];
  const shown = new Set(marks(text, AIRPORT, (m) => m[1]).map((m) => m.value));
  // A city with several airports is only certain when the ticket shows which one
  const codeOf = (place: string) => {
    const codes = CITY_CODES.get(place) ?? [place];
    const certain = codes.length > 1 ? codes.filter((c) => shown.has(c)) : codes;
    return certain.length === 1 ? certain[0] : undefined;
  };
  const isAbove = numbers.length > 0 && numbers[0].at < routes[0].at;
  const seen = new Set<string>();
  return routes.flatMap((route, i) => {
    const from = isAbove ? (routes[i - 1]?.end ?? 0) : route.end;
    const to = isAbove ? route.at : (routes[i + 1]?.at ?? text.length);
    const own = numbers.filter((n) => n.at >= from && n.end <= to);
    const flightNumber = (isAbove ? own.at(-1) : own[0])?.value;
    const part = text.slice(route.end, routes[i + 1]?.at ?? text.length);
    const date = marks(part, DATE, (m) => readDate(m, near))[0]?.value;
    const times = readTimes(part);
    const [fromCode, toCode] = route.value.map(codeOf);
    // The same words in a subject line have neither
    if (!date || !times.departTime) return [];
    const key = `${route.value.join()} ${date}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{
      ...(flightNumber ? { flightNumber, airline: CARRIERS[flightNumber.slice(0, 2)] } : {}),
      ...(fromCode ? { fromCode } : {}),
      ...(toCode ? { toCode } : {}),
      date,
      ...times,
    }];
  });
}

const clean = (raw: string) =>
  raw.toUpperCase().replace(/[ \t\u00a0]+/g, " ").replace(/[\u2010-\u2015\u2212]/g, "-").replace(/[\u2192\u279c\u2794]/g, ">").replace(/\r/g, "");

/** The flights in a booking email, an e-ticket or the text on a boarding pass. */
export function readTicket(raw: string, near: string): FoundFlight[] {
  const text = clean(raw);
  const numbers = marks(text, FLIGHT, (m) => `${m[1]} ${m[2]}`)
    // The same number again is the same flight, unless another came between
    .filter((m, i, all) => all[i - 1]?.value !== m.value);
  const bookingRef = text.match(
    /(?:BOOKING|RESERVATION|CONFIRMATION|PNR|RECORD LOCATOR|AIRLINE)\s*(?:REF(?:ERENCE)?|CODE|NUMBER|NO\.?|LOCATOR)?\s*(?:\(PNR\))?\s*[:#]?\s*\n?\s*(?=[A-Z\d]{6}\b)(?!NUMBER|STATUS|DETAIL)([A-Z\d]{6})\b/
  )?.[1];

  const ref = bookingRef && /[A-Z]/.test(bookingRef) ? { bookingRef } : {};
  const routes = readRoutes(text, near, numbers).map((f) => ({ ...f, ...ref }));
  if (numbers.length === 0) return routes;

  const read = (part: string): FoundFlight => {
    const codes = marks(part, AIRPORT, (m) => m[1]).map((m) => m.value);
    const fromCode = codes[0];
    const toCode = codes.find((c) => c !== fromCode);
    const date = marks(part, DATE, (m) => readDate(m, near))[0]?.value;
    return { ...(toCode ? { fromCode, toCode } : {}), ...(date ? { date } : {}), ...readTimes(part) };
  };
  const windows = (after: boolean) =>
    numbers.map((n, i) =>
      read(
        after
          ? text.slice(n.end, numbers[i + 1]?.at ?? text.length)
          : text.slice(numbers[i - 1]?.end ?? 0, n.at)
      )
    );
  // Some tickets print the number above the route and some below, the same way for every flight
  const size = (list: FoundFlight[]) => list.reduce((n, f) => n + Object.keys(f).length, 0);
  const below = windows(true);
  const above = windows(false);
  const whole = numbers.length === 1 ? [read(text)] : null;
  const best = whole ?? (size(above) > size(below) ? above : below);

  const seen = new Set<string>();
  const byNumber = numbers.flatMap((n, i) => {
    const flight: FoundFlight = {
      flightNumber: n.value,
      airline: CARRIERS[n.value.slice(0, 2)],
      ...best[i],
      ...ref,
    };
    // Mentions in the small print have no route
    if (numbers.length > 1 && !flight.fromCode && !flight.date) return [];
    const key = `${n.value} ${flight.date ?? ""}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [flight];
  });
  const known = (list: FoundFlight[]) => list.filter((f) => f.date && f.departTime && f.arriveTime).length;
  return known(routes) > known(byNumber) ? routes : byNumber;
}

/** One boarding pass holds one flight, so its times count even if its number didn't read. */
export function readPrint(raw: string, near: string, passes: FoundFlight[]): FoundFlight[] {
  const printed = readTicket(raw, near);
  const [pass] = passes;
  const isOne = passes.length > 0 && passes.every((p) => p.flightNumber === pass.flightNumber);
  return isOne && printed.length === 0
    ? [{ ...pass, ...readTimes(clean(raw)) }]
    : printed;
}

/**
 * A misread booking code looks as good as a real one, so a code read from a picture
 * only counts when it was seen at least twice and came out the same every time.
 */
export function isSureRef(ref: string, readings: string[]): boolean {
  const alike = readings
    .flatMap((r) => r.toUpperCase().match(/\b[A-Z\d]{5,7}\b/g) ?? [])
    .filter((code) => {
      const [short, long] = code.length < ref.length ? [code, ref] : [ref, code];
      const same = [...short].filter((c, i) => long[i] === c || long.at(i - short.length) === c).length;
      return same >= ref.length - 2;
    });
  return alike.length >= 2 && alike.every((code) => code === ref);
}

/** What the barcodes say comes first; the text only fills in what they leave out. */
export function mergeFlights(passes: FoundFlight[], printed: FoundFlight[]): FoundFlight[] {
  const same = (a: FoundFlight, b: FoundFlight) =>
    (a.flightNumber && b.flightNumber
      ? a.flightNumber === b.flightNumber
      : a.fromCode === b.fromCode && a.toCode === b.toCode) &&
    (!a.date || !b.date || a.date === b.date);
  const unique = passes.filter((p, i) => passes.findIndex((o) => same(o, p)) === i);
  const merged = unique.map((p) => ({ ...printed.find((t) => same(t, p)), ...p }));
  return [...merged, ...printed.filter((t) => !unique.some((p) => p.flightNumber === t.flightNumber || same(p, t)))].sort(
    (a, b) => `${a.date ?? "9"}${a.departTime ?? ""}`.localeCompare(`${b.date ?? "9"}${b.departTime ?? ""}`)
  );
}

/** The flight already in the trip that a ticket is about. */
export function savedFlight(found: FoundFlight, flights: FlightDetail[]): FlightDetail | undefined {
  const plain = (number?: string) => (number ?? "").toUpperCase().replace(/[\s-]/g, "");
  return flights.find(
    (f) =>
      (!found.date || f.date === found.date) &&
      (plain(found.flightNumber) && plain(f.flightNumber)
        ? plain(found.flightNumber) === plain(f.flightNumber)
        : Boolean(found.fromCode) && f.fromCode === found.fromCode && f.toCode === found.toCode)
  );
}

/** One scan fills one flight: the first that isn't in the trip yet. `next` is left for another scan. */
export function pickFlight(
  found: FoundFlight[],
  flights: FlightDetail[]
): { flight: FoundFlight; next?: FoundFlight } {
  const fresh = found.filter((f) => !savedFlight(f, flights));
  return { flight: fresh[0] ?? found[0], next: fresh[1] };
}

/** What still has to come from a ticket. */
export function missingFrom(flight: FoundFlight): string[] {
  return [
    !flight.flightNumber ? "flight number" : "",
    !flight.fromCode || !flight.toCode ? "airports" : "",
    !flight.date ? "date" : "",
    !flight.departTime || !flight.arriveTime ? "times" : "",
    flight.isRefUnclear && !flight.bookingRef ? "booking code" : "",
  ].filter(Boolean);
}

/** Fills only the blanks in a flight from another ticket, or null when that ticket is for a different one. */
export function fillBlanks<T extends FoundFlight>(flight: T, found: FoundFlight[]): (T & FoundFlight) | null {
  const match = found.find((f) => savedFlight(f, [flight as unknown as FlightDetail]));
  if (!match) return null;
  const known = Object.fromEntries(Object.entries(flight).filter(([, value]) => value));
  return { ...match, ...known, isRefUnclear: flight.isRefUnclear } as unknown as T & FoundFlight;
}

export interface PassUpdate {
  flight: FlightDetail;
  /** What the pass changed, in words. Empty when it only agrees */
  changed: string[];
}

/**
 * A saved flight brought up to date with a boarding pass added to it. A new number, day or
 * time on the same route counts. Null when the pass is for another flight.
 */
export function updateFromPass(
  flight: FlightDetail,
  found: FoundFlight[],
  flights: FlightDetail[]
): PassUpdate | null {
  const others = flights.filter((f) => f.id !== flight.id);
  const plain = (number?: string) => (number ?? "").toUpperCase().replace(/[\s-]/g, "");
  const pass =
    found.find((f) => savedFlight(f, [flight])) ??
    found
      .filter((f) => !savedFlight(f, others))
      .find(
        (f) =>
          (Boolean(f.fromCode) && f.fromCode === flight.fromCode && f.toCode === flight.toCode) ||
          (Boolean(plain(f.flightNumber)) && plain(f.flightNumber) === plain(flight.flightNumber))
      );
  if (!pass) return null;

  const next = { ...flight };
  const changed: string[] = [];
  const isNewNumber = Boolean(pass.flightNumber) && plain(pass.flightNumber) !== plain(flight.flightNumber);
  if (isNewNumber) {
    next.flightNumber = pass.flightNumber!;
    if (pass.airline) next.airline = pass.airline;
    changed.push(`flight ${pass.flightNumber}`);
  }
  if (pass.fromCode && pass.toCode && (pass.fromCode !== flight.fromCode || pass.toCode !== flight.toCode)) {
    next.fromCode = pass.fromCode;
    next.toCode = pass.toCode;
    changed.push(`${pass.fromCode} to ${pass.toCode}`);
  }
  if (pass.date && pass.date !== flight.date) {
    next.date = pass.date;
    const day = new Date(`${pass.date}T12:00:00Z`);
    changed.push(day.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }));
  }
  if (pass.departTime && pass.departTime !== flight.departTime) {
    next.departTime = pass.departTime;
    changed.push(`departs ${pass.departTime}`);
  }
  if (pass.arriveTime && pass.arriveTime !== flight.arriveTime) {
    next.arriveTime = pass.arriveTime;
    changed.push(`arrives ${pass.arriveTime}`);
  }
  if (pass.bookingRef && pass.bookingRef !== flight.bookingRef) {
    next.bookingRef = pass.bookingRef;
    changed.push(`booking code ${pass.bookingRef}`);
  }
  return { flight: next, changed };
}
