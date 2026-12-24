import type { Trip } from "@/types/trip";

/*
 * A shared trip as small cells, one for each field of each stop, place, day and so on.
 * Every cell remembers when it last changed, and the newest change wins. Two people can
 * edit offline, even the same stop, and end up with the same trip once they connect.
 */

/** The value, or null once it's gone, and when it was set */
export type Cell = [value: unknown, stamp: string];
export type Cells = Map<string, Cell>;
type Changes = Map<string, unknown>;

interface Shape {
  /** Arrays of things with an id, merged one by one */
  lists?: Record<string, Shape>;
  /** Objects merged field by field */
  parts?: Record<string, Shape>;
  /** Without these it can't be shown */
  needs?: string[];
  /** Never edited after it's made */
  whole?: boolean;
  sort?: (a: Loose, b: Loose) => number;
}
type Loose = Record<string, unknown>;

const extras: Record<string, Shape> = { checklist: {}, savedLinks: {}, attachments: {} };
const TRIP: Shape = {
  lists: {
    members: { needs: ["name", "role"] },
    days: { needs: ["date", "city"], sort: (a, b) => String(a.date).localeCompare(String(b.date)) },
    placeLists: { needs: ["name"] },
    savedPlaces: { needs: ["name", "location", "budget"], lists: extras },
    items: { needs: ["title", "dayId", "startMinutes", "durationMinutes", "location", "budget"], lists: extras },
    activityLog: {
      whole: true,
      sort: (a, b) => String(b.createdAt).localeCompare(String(a.createdAt)),
    },
  },
  parts: {
    details: {
      lists: {
        flights: { needs: ["date", "departTime", "arriveTime"], lists: { attachments: {} } },
        links: { needs: ["url"] },
        checklist: { needs: ["text"] },
        bookingScreenshots: {},
      },
    },
    travelSegments: {},
    tiers: {},
  },
};
/** Kept on this device: which room it's in, and photos, which travel on their own */
const PRIVATE = new Set(["syncKey", "localDataUrl"]);
const UNSAFE = new Set(["__proto__", "constructor", "prototype"]);

/** Its place in the list, or null once removed */
const PLACE = "$";
const WHOLE = "=";
const enc = encodeURIComponent;

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
const asList = (value: unknown) => (Array.isArray(value) ? (value as Array<Loose & { id: string }>) : []);

/** What turns `before` into `after`. `cells` says where things already sit in their lists. */
export function changesBetween(before: Trip | null, after: Trip, cells: Cells): Changes {
  const out: Changes = new Map();
  compare((before ?? {}) as unknown as Loose, after as unknown as Loose, TRIP, "", out, cells);
  return out;
}

function compare(before: Loose, after: Loose, shape: Shape, path: string, out: Changes, cells: Cells) {
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (PRIVATE.has(key) || UNSAFE.has(key) || before[key] === after[key]) continue;
    // A thing's id is already in its path. A trip's own id is each device's to choose,
    // so photos and downloads stored under it stay put.
    if (key === "id") continue;
    const here = path + enc(key);
    const list = shape.lists?.[key];
    const part = shape.parts?.[key];
    if (list) {
      if (after[key] !== undefined && before[key] === undefined) out.set(here, 1);
      compareList(asList(before[key]), asList(after[key]), list, here + "/", out, cells);
    } else if (part) {
      compare((before[key] ?? {}) as Loose, (after[key] ?? {}) as Loose, part, here + "/", out, cells);
    } else if (!same(before[key], after[key])) {
      out.set(here, after[key] ?? null);
    }
  }
}

function compareList(
  before: Array<Loose & { id: string }>,
  after: Array<Loose & { id: string }>,
  shape: Shape,
  path: string,
  out: Changes,
  cells: Cells
) {
  const was = new Map(before.map((thing) => [thing.id, thing]));
  const stays = new Set(after.map((thing) => thing.id));
  for (const id of was.keys()) if (!stays.has(id)) out.set(path + enc(id) + "/" + PLACE, null);

  const placeOf = (id: string) => {
    const place = was.has(id) ? cells.get(path + enc(id) + "/" + PLACE)?.[0] : null;
    return typeof place === "number" ? place : null;
  };
  let last = -Infinity;
  after.forEach((thing, index) => {
    const base = path + enc(thing.id) + "/";
    const old = was.get(thing.id);
    let place = placeOf(thing.id);
    if (place === null || (!shape.sort && place <= last)) {
      let next = Infinity;
      for (let i = index + 1; i < after.length; i++) {
        const later = placeOf(after[i].id);
        if (later !== null && later > last) {
          next = later;
          break;
        }
      }
      place = last === -Infinity
        ? next === Infinity ? 0 : next - 1
        : next === Infinity ? last + 1 : (last + next) / 2;
      out.set(base + PLACE, place);
    }
    last = Math.max(last, place);
    if (old === thing) return;
    if (shape.whole) {
      if (!same(old, thing)) out.set(base + WHOLE, thing);
    } else {
      compare(old ?? {}, thing, shape, base, out, cells);
    }
  });
}

/** Builds the trip back, reusing every unchanged part of `last` so nothing redraws for it. */
export function toTrip(cells: Cells, last?: Trip | null): Trip {
  const root: Node = { fields: {}, lists: new Map(), parts: new Map() };
  for (const [path, [value]] of cells) {
    let segments: string[];
    try {
      segments = path.split("/").map(decodeURIComponent);
    } catch {
      continue;
    }
    if (!segments.some((s) => UNSAFE.has(s))) place(root, TRIP, segments, value);
  }
  const trip = build(root, TRIP) as unknown as Trip;
  trip.days = (trip.days ?? []).map((day, i) => ({ ...day, dayNumber: i + 1 }));
  trip.id = last?.id ?? "";
  trip.travelSegments ??= {};
  for (const key of ["members", "placeLists", "savedPlaces", "items", "activityLog"] as const) {
    (trip as unknown as Loose)[key] ??= [];
  }
  const details = (trip.details ??= {} as Trip["details"]);
  details.flights ??= [];
  details.links ??= [];
  details.checklist ??= [];
  details.generalNotes ??= "";
  return last ? (keep(last, trip) as Trip) : trip;
}

interface Node {
  fields: Loose;
  lists: Map<string, Map<string, Node & { place?: number | null; whole?: unknown }>>;
  parts: Map<string, Node>;
}

function place(node: Node, shape: Shape, [key, ...rest]: string[], value: unknown): void {
  const list = shape.lists?.[key];
  const part = shape.parts?.[key];
  if (list) {
    let things = node.lists.get(key);
    if (!things) node.lists.set(key, (things = new Map()));
    if (rest.length < 2) return;
    const [id, ...inner] = rest;
    let thing = things.get(id);
    if (!thing) things.set(id, (thing = { fields: {}, lists: new Map(), parts: new Map() }));
    if (inner[0] === PLACE) thing.place = typeof value === "number" ? value : null;
    else if (inner[0] === WHOLE) thing.whole = value;
    else place(thing, list, inner, value);
  } else if (part) {
    let inner = node.parts.get(key);
    if (!inner) node.parts.set(key, (inner = { fields: {}, lists: new Map(), parts: new Map() }));
    if (rest.length) place(inner, part, rest, value);
  } else if (rest.length === 0 && value !== null) {
    node.fields[key] = value;
  }
}

function build(node: Node, shape: Shape): Loose {
  const out: Loose = { ...node.fields };
  for (const [key, inner] of node.parts) out[key] = build(inner, shape.parts![key]);
  for (const [key, things] of node.lists) {
    const sub = shape.lists![key];
    const rows: Array<{ thing: Loose; place: number; id: string }> = [];
    for (const [id, row] of things) {
      if (typeof row.place !== "number") continue;
      const thing = sub.whole ? (row.whole as Loose | undefined) : { id, ...build(row, sub) };
      if (!thing || typeof thing !== "object" || sub.needs?.some((need) => thing[need] === undefined)) continue;
      rows.push({ thing, place: row.place, id });
    }
    rows.sort((a, b) => sub.sort?.(a.thing, b.thing) || a.place - b.place || (a.id < b.id ? -1 : 1));
    out[key] = rows.map((row) => row.thing);
  }
  return out;
}

/** `next`, with every part that's equal swapped for the one already in use. */
export function keep(last: unknown, next: unknown): unknown {
  if (last === next || !last || !next || typeof last !== "object" || typeof next !== "object") return next;
  if (Array.isArray(last) !== Array.isArray(next)) return next;
  if (Array.isArray(next) && Array.isArray(last)) {
    const byId = new Map(last.map((x) => [(x as { id?: string })?.id, x]));
    const out = next.map((x, i) => {
      const id = (x as { id?: string } | null)?.id;
      return keep(id === undefined ? last[i] : byId.get(id), x);
    });
    return out.length === last.length && out.every((x, i) => x === last[i]) ? last : out;
  }
  const a = last as Loose;
  const b = next as Loose;
  const out: Loose = {};
  for (const key of Object.keys(b)) out[key] = keep(a[key], b[key]);
  for (const key of PRIVATE) if (a[key] !== undefined && b[key] === undefined) out[key] = a[key];
  const keys = Object.keys(out);
  const live = Object.keys(a).filter((key) => a[key] !== undefined);
  return keys.length === live.length && keys.every((key) => out[key] === a[key]) ? last : out;
}

/** Times that always move forward, even past a companion whose clock runs fast. */
export class Clock {
  private last = 0;
  private device: string;
  constructor(device: string) {
    this.device = device;
  }
  tick() {
    this.last = Math.max(Date.now(), this.last + 1);
    return stampAt(this.last, this.device);
  }
  /** After every change seen so far */
  see(stamp: string) {
    const time = parseInt(stamp.slice(0, 9), 36);
    if (time > this.last) this.last = time;
  }
}
const stampAt = (time: number, device: string) => time.toString(36).padStart(9, "0") + "-" + device;
/** Older than any edit: a first copy never overrides what's already shared */
export const firstStamp = (device: string) => stampAt(0, device);

export function apply(cells: Cells, changes: Changes, stamp: string) {
  for (const [path, value] of changes) cells.set(path, [value, stamp]);
}

/** Takes in newer cells and says which ones were. */
export function merge(cells: Cells, incoming: Iterable<[string, Cell]>): string[] {
  const taken: string[] = [];
  for (const [path, cell] of incoming) {
    const mine = cells.get(path);
    if (mine && mine[1] >= cell[1]) continue;
    cells.set(path, cell);
    taken.push(path);
  }
  return taken;
}

/** Takes back one edit and leaves everything that came after it, by anyone. */
export function undoEdit(now: Trip, before: Trip, after: Trip): Trip {
  const cells: Cells = new Map();
  apply(cells, changesBetween(null, now, cells), "");
  apply(cells, changesBetween(after, before, cells), "");
  return toTrip(cells, now);
}

/** A stop added to a day somebody else just removed goes to the last day, so it isn't lost from view. */
function withDaysKept<T extends Trip>(trip: T): T {
  const last = trip.days?.at(-1);
  if (!last || !trip.items) return trip;
  const days = new Set(trip.days.map((d) => d.id));
  return trip.items.every((i) => days.has(i.dayId))
    ? trip
    : { ...trip, items: trip.items.map((i) => (days.has(i.dayId) ? i : { ...i, dayId: last.id })) };
}

interface Access {
  memberUids?: string[];
}
/** Whether two copies differ in anything a person edits */
export const edited = (base: Trip, mine: Trip) => base !== mine && rebase(base, base, mine) !== base;

/**
 * Lays what changed here, from `base` to `mine`, over a newer copy of the trip. Everything companions
 * changed since stays, except where both changed the very same thing: there, this edit wins.
 * Without a base, nothing in `theirs` counts as removed.
 */
export function rebase<T extends Trip>(theirs: T, base: Trip | null, mine: Trip): T {
  if (base === mine) return theirs;
  const cells: Cells = new Map();
  apply(cells, changesBetween(null, theirs, cells), "");
  const changes = changesBetween(base, mine, cells);
  // Written fresh with every save, and who has access is worked out below
  for (const key of ["updatedAt", "updatedByUid", "memberUids"]) changes.delete(key);
  const had = (base as Access | null)?.memberUids ?? [];
  const has = (mine as Access).memberUids ?? had;
  const now = (theirs as Access).memberUids;
  const uids = now && [
    ...now.filter((uid) => has.includes(uid) || !had.includes(uid)),
    ...has.filter((uid) => !had.includes(uid) && !now.includes(uid)),
  ];
  const access = Boolean(now && uids && now.join() !== uids.join());
  if (!changes.size && !access) return theirs;
  apply(cells, changes, "");
  const next = withDaysKept(toTrip(cells, theirs) as T);
  return access ? { ...next, memberUids: uids } : next;
}
