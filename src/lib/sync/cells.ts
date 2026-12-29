import { PLACE_FIELDS } from "@/lib/stops";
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
    items: {
      needs: ["title", "dayId", "startMinutes", "durationMinutes", "location", "budget"],
      lists: extras,
      parts: { alt: { lists: extras } },
    },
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
        savedCodes: { needs: ["label", "format", "data", "modules", "width", "height"] },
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

const PLACE_KEY_SET = new Set<string>(PLACE_FIELDS);
const isRecord = (v: unknown): v is Loose => Boolean(v && typeof v === "object" && !Array.isArray(v));
const hasPlace = (v: unknown): v is Loose =>
  isRecord(v) && v.title !== undefined && v.location !== undefined && v.budget !== undefined;

function pickPlace(source: Loose): Loose {
  const out: Loose = {};
  for (const key of PLACE_FIELDS) {
    if (source[key] !== undefined) out[key] = source[key];
  }
  return out;
}

function withoutPlace(source: Loose): Loose {
  const out: Loose = {};
  for (const key of Object.keys(source)) {
    if (!PLACE_KEY_SET.has(key) && source[key] !== undefined) out[key] = source[key];
  }
  return out;
}

/**
 * Normalizes a stop into slot-based cells so concurrent swap + edit merge without scrambling:
 * slot 0 (top-level StopPlace fields) is always the original plan, `alt` is always the backup,
 * and `swapped` flips which one is currently active.
 */
function canonicalizeItem(item: Loose): Loose {
  const { backup, alt: _alt, swapped: _swapped, ...rest } = item;
  const base = withoutPlace(rest);
  if (!isRecord(backup)) return { ...base, ...pickPlace(rest) };
  if (backup.original === true) {
    return { ...base, ...pickPlace(backup), alt: pickPlace(rest), swapped: true };
  }
  return { ...base, ...pickPlace(rest), alt: pickPlace(backup) };
}

/** Projects canonical slot-based cells (or a legacy `backup` blob) back into an ItineraryItem. */
function projectItem(raw: Loose): Loose {
  const { alt, swapped, backup: legacyBackup, ...rest } = raw;
  const slot0 = pickPlace(rest);
  const base = withoutPlace(rest);
  if (hasPlace(alt)) {
    const slot1 = pickPlace(alt);
    if (swapped === true) {
      return hasPlace(slot0)
        ? { ...base, ...slot1, backup: { ...slot0, original: true } }
        : { ...base, ...slot1 };
    }
    return { ...base, ...slot0, backup: slot1 };
  }
  if (hasPlace(legacyBackup)) {
    if (swapped === true && legacyBackup.original !== true) {
      return hasPlace(slot0)
        ? { ...base, ...pickPlace(legacyBackup), backup: { ...slot0, original: true } }
        : { ...base, ...pickPlace(legacyBackup) };
    }
    return { ...base, ...slot0, backup: legacyBackup };
  }
  return { ...base, ...slot0 };
}

/** A value sent whole, such as a stop's backup, leaves what's private inside it behind too */
const shareable = (value: unknown): unknown =>
  value && typeof value === "object"
    ? JSON.parse(JSON.stringify(value, (key, inner) => (PRIVATE.has(key) ? undefined : inner)))
    : value;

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
      out.set(here, shareable(after[key]) ?? null);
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
      const isItem = Boolean(shape.parts?.alt);
      const oldCanon = old && isItem ? canonicalizeItem(old) : old;
      const nextCanon = isItem ? canonicalizeItem(thing) : thing;
      // Clear any legacy whole-object `backup` blob and populate `alt`/`swapped` once migrated.
      const legacyBackup = isItem ? cells.get(base + "backup")?.[0] : undefined;
      if (isItem && legacyBackup != null) {
        const altComplete =
          cells.get(base + "alt/title")?.[0] != null &&
          cells.get(base + "alt/location")?.[0] != null &&
          cells.get(base + "alt/budget")?.[0] != null;
        const fillMissingAlt = (oldAlt: Loose | undefined, nextAlt: Loose | undefined) => {
          if (!nextAlt || altComplete) return;
          const altChanges: Changes = new Map();
          compare({}, nextAlt, shape.parts!.alt, base + "alt/", altChanges, cells);
          // Always emit fields the user actually changed; preserve existing cells for unedited fields.
          const editedAlt: Changes = new Map();
          if (oldAlt) compare(oldAlt, nextAlt, shape.parts!.alt, base + "alt/", editedAlt, cells);
          for (const [k, v] of altChanges) {
            if (cells.get(k)?.[0] == null) out.set(k, v);
          }
          for (const [k, v] of editedAlt) out.set(k, v);
        };
        if (old && isRecord(legacyBackup) && legacyBackup.original === true && !altComplete) {
          // Raw cells still hold Place B in slot 0 without a complete alt/; move Place A into slot 0 and fill missing alt/ cells.
          const { alt: nextAlt, swapped: nextSwapped, ...nextSlot0 } = nextCanon;
          compare({ ...withoutPlace(old), ...pickPlace(old) }, nextSlot0, shape, base, out, cells);
          fillMissingAlt(oldCanon?.alt as Loose | undefined, nextAlt as Loose | undefined);
          if (nextSwapped) {
            if (cells.get(base + "swapped")?.[0] !== true) out.set(base + "swapped", true);
          } else if (cells.get(base + "swapped")?.[0] === true) {
            out.set(base + "swapped", null);
          }
          out.set(base + "backup", null);
        } else {
          compare(oldCanon ?? {}, nextCanon, shape, base, out, cells);
          out.set(base + "backup", null);
          fillMissingAlt(oldCanon?.alt as Loose | undefined, nextCanon.alt as Loose | undefined);
          if (nextCanon.swapped && cells.get(base + "swapped")?.[0] !== true) {
            out.set(base + "swapped", true);
          }
        }
      } else {
        compare(oldCanon ?? {}, nextCanon, shape, base, out, cells);
      }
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
      const raw = sub.whole ? (row.whole as Loose | undefined) : { id, ...build(row, sub) };
      const thing = raw && sub.parts?.alt ? projectItem(raw) : raw;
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

/** Undo is atomic. If someone changed the same field, none of this action goes back. */
export function undoEdit(now: Trip, before: Trip, after: Trip): Trip {
  if (now.id !== after.id || before.id !== after.id) return now;
  if (now === after) return before;

  let conflict = false;
  // A sync round trip drops undefined keys, can rearrange the others, and
  // doesn't carry the local copy of a photo.
  function equal(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
    if (Array.isArray(a) || Array.isArray(b)) {
      return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => equal(v, b[i]));
    }
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!PRIVATE.has(key) && !UNSAFE.has(key) && !equal((a as Loose)[key], (b as Loose)[key])) return false;
    }
    return true;
  }

  function restore(current: Loose, was: Loose, mine: Loose, shape: Shape): Loose {
    const next = { ...current };
    for (const key of new Set([...Object.keys(was), ...Object.keys(mine)])) {
      if (key === "id" || PRIVATE.has(key) || UNSAFE.has(key) || equal(was[key], mine[key])) continue;
      const list = shape.lists?.[key];
      const part = shape.parts?.[key];
      if (list) {
        next[key] = restoreRows(asList(current[key]), asList(was[key]), asList(mine[key]), list);
      } else if (part) {
        next[key] = restore((current[key] ?? {}) as Loose, (was[key] ?? {}) as Loose, (mine[key] ?? {}) as Loose, part);
      } else if ((key === "updatedAt" || key === "updatedBy") && current.updatedAt !== mine.updatedAt) {
        // Keep the author and time of a later edit to a different field.
        continue;
      } else if (!equal(current[key], mine[key])) {
        conflict = true;
      } else if (was[key] === undefined) {
        delete next[key];
      } else {
        next[key] = was[key];
      }
    }
    return next;
  }

  type Row = Loose & { id: string };
  function restoreRows(current: Row[], was: Row[], mine: Row[], shape: Shape) {
    const old = new Map(was.map((row) => [row.id, row]));
    const edited = new Map(mine.map((row) => [row.id, row]));
    const live = new Map(current.map((row) => [row.id, row]));
    const next: Row[] = [];
    for (const row of current) {
      const original = old.get(row.id);
      const change = edited.get(row.id);
      if (!change) {
        if (original && !equal(row, original)) conflict = true;
        next.push(row);
      } else if (!original) {
        if (!equal(row, change)) conflict = true;
      } else {
        next.push(equal(original, change) ? row : restore(row, original, change, shape) as Row);
      }
    }
    for (const row of mine) {
      if (!live.has(row.id) && !equal(old.get(row.id), row)) conflict = true;
    }
    // Only undo a reorder if the same rows are still in the order we left them.
    const shared = (row: Row) => old.has(row.id) && edited.has(row.id) && live.has(row.id);
    const order = (rows: Row[]) => rows.filter(shared).map((row) => row.id);
    const originalOrder = order(was);
    const myOrder = order(mine);
    if (!equal(originalOrder, myOrder)) {
      if (!equal(order(current), myOrder)) conflict = true;
      const byId = new Map(next.map((row) => [row.id, row]));
      let at = 0;
      next.forEach((row, i) => {
        if (shared(row)) next[i] = byId.get(originalOrder[at++])!;
      });
    }
    // Put deleted rows beside their surviving neighbors, including local-only photos.
    const indices = new Map(next.map((row, i) => [row.id, i]));
    let anchor = next.length;
    for (let i = was.length - 1; i >= 0; i--) {
      const row = was[i];
      if (live.has(row.id)) anchor = indices.get(row.id)!;
      else if (!edited.has(row.id)) next.splice(anchor, 0, row);
    }
    return next;
  }

  const canonTrip = (trip: Trip): Loose => ({
    ...(trip as unknown as Loose),
    items: trip.items.map((item) => canonicalizeItem(item as unknown as Loose)),
  });
  const restored = restore(canonTrip(now), canonTrip(before), canonTrip(after), TRIP);
  const next = {
    ...restored,
    items: asList(restored.items).map(projectItem),
  } as unknown as Trip;
  if (conflict) return now;
  // A companion may have started using a day, place or list that this edit added.
  const removed = (from: { id: string }[], to: { id: string }[]) => {
    const kept = new Set(to.map((r) => r.id));
    return new Set(from.filter((r) => !kept.has(r.id)).map((r) => r.id));
  };
  const places = removed(now.savedPlaces, next.savedPlaces);
  const lists = removed(now.placeLists ?? [], next.placeLists ?? []);
  if (next.items.some((i) => i.savedPlaceId && places.has(i.savedPlaceId))) return now;
  if (next.savedPlaces.some((p) => p.listIds?.some((id) => lists.has(id)))) return now;
  // A problem already present in an older trip must not block unrelated edits.
  function invalidStops(trip: Trip) {
    const days = new Map(trip.days.map((day, i) => [day.id, i]));
    const starts = new Map(trip.items.filter((i) => i.stayId && i.stay === "in").map((i) => [i.stayId, days.get(i.dayId)]));
    const issues = new Set<string>();
    for (const i of trip.items) {
      const day = days.get(i.dayId);
      const start = starts.get(i.stayId);
      if (day === undefined) issues.add(`day/${i.id}/${i.dayId}`);
      else if (i.stay === "out" && start !== undefined && start >= day) issues.add(`stay/${i.id}/${i.stayId}`);
    }
    return issues;
  }
  const problems = invalidStops(next);
  if (problems.size) {
    const existing = invalidStops(now);
    for (const issue of problems) if (!existing.has(issue)) return now;
  }
  return keep(now, next) as Trip;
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
