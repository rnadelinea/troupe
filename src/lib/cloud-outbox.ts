import { edited, keep, rebase } from "@/lib/sync/cells";
import type { Trip } from "@/types/trip";

/*
 * Edits to trips in the database, until it has them. For each trip with some, this holds the last copy
 * the edits were made on, here and on the device, so they outlast closing the app without a connection.
 * What was edited is the difference between that and the trip on screen.
 */

/** The copy the edits were made on, or null for a trip the database has never had */
type Base = Trip | null;
export interface Unsent {
  id: string;
  uid: string;
  base: Base;
}
export interface UnsentStore {
  all: () => Promise<Unsent[]>;
  put: (unsent: Unsent) => unknown;
  drop: (id: string) => unknown;
}

interface OutboxOptions {
  store: UnsentStore;
  /** The trip as it is right now */
  current: (id: string) => Trip | undefined;
  /** Resolves once the database has it. A new trip's answer is what the database added to it. */
  send: (base: Base, mine: Trip, uid: string) => Promise<object | null | void>;
  onSent: (id: string, added: object | null) => void;
  /** `refused` when trying again wouldn't help */
  onFailed: (err: unknown, refused: boolean) => void;
}

const REFUSED = new Set(["permission-denied", "invalid-argument", "not-found"]);
const codeOf = (err: unknown) => String((err as { code?: unknown } | null)?.code ?? "").replace("firestore/", "");
const inDatabase = (trip: Trip) => Boolean((trip as { updatedAt?: string }).updatedAt);

/**
 * Until the server has answered, the database only knows the trips written since the app opened. The
 * account's others on this device stay, or their unsent edits would go with them.
 */
export function withUnanswered<T extends { id: string }>(cloud: T[], onDevice: T[], uid: string, settled: boolean): T[] {
  if (settled) return cloud;
  const known = new Set(cloud.map((t) => t.id));
  return [
    ...cloud,
    ...onDevice.filter((t) => !known.has(t.id) && (t as { memberUids?: string[] }).memberUids?.includes(uid)),
  ];
}

export class Outbox {
  private options: OutboxOptions;
  private uid: string | null = null;
  private bases = new Map<string, Base>();
  private sending = new Set<string>();
  /** Edited again while being sent */
  private again = new Set<string>();
  /** Whether the server has said which trips it has */
  private answered = false;
  private fails = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: OutboxOptions) {
    this.options = options;
  }

  /** Picks up what this account left unsent last time. */
  async open(uid: string) {
    const left = await this.options.store.all().catch(() => []);
    for (const { id, uid: whose, base } of left) {
      // Older than anything typed since, so it holds those edits too
      if (whose === uid) this.bases.set(id, base);
      else void this.options.store.drop(id);
    }
    this.uid = uid;
    this.answered = false;
    for (const id of this.bases.keys()) this.store(id);
  }

  /** The server has answered, so what waited for that can go */
  serverAnswered() {
    if (this.answered) return;
    this.answered = true;
    this.flush();
  }

  get waiting() {
    return this.bases.size > 0;
  }

  private store(id: string) {
    if (this.uid) void this.options.store.put({ id, uid: this.uid, base: this.bases.get(id) ?? null });
  }

  /** Notes an edit and sends it. Without `before`, the trip is checked but counts as unchanged. */
  edited(trip: Trip, before: Trip = trip) {
    if (this.sending.has(trip.id)) this.again.add(trip.id);
    if (!this.bases.has(trip.id)) {
      this.bases.set(trip.id, before.id === trip.id && inDatabase(before) ? before : null);
      this.store(trip.id);
    }
    void this.send(trip.id);
  }

  /** The database's trips with the unsent edits on top, and the ones it doesn't have yet. */
  over<T extends Trip>(cloud: T[], unconfirmed: Set<string>): T[] {
    const waiting = [...this.bases.keys()].filter((id) => !cloud.some((t) => t.id === id) && this.bases.get(id) === null);
    const fresh = waiting.map((id) => this.options.current(id) as T | undefined).filter((t) => t !== undefined);
    return [...fresh, ...cloud.map((theirs) => {
      const mine = this.options.current(theirs.id);
      if (!mine) return theirs;
      let next = theirs;
      if (this.bases.has(theirs.id)) {
        next = rebase(theirs, this.bases.get(theirs.id)!, mine);
        if (!unconfirmed.has(theirs.id)) {
          this.bases.set(theirs.id, theirs);
          this.store(theirs.id);
        }
      }
      // Unchanged parts stay the same objects, so nothing redraws for them
      return keep(mine, next) as T;
    })];
  }

  /** Forgets a trip that was deleted or left, and says what its edits were made on. */
  drop(id: string): Base | undefined {
    const base = this.bases.get(id);
    this.bases.delete(id);
    this.again.delete(id);
    void this.options.store.drop(id);
    return base;
  }

  /** Sends what waits, for up to `ms`. False when some edits are still only on this device. */
  async sendAll(ms = 5000): Promise<boolean> {
    this.flush();
    const end = Date.now() + ms;
    while (this.bases.size && Date.now() < end) await new Promise((next) => setTimeout(next, 100));
    return this.bases.size === 0;
  }

  /** For signing out */
  clear() {
    clearTimeout(this.timer);
    for (const id of [...this.bases.keys()]) this.drop(id);
    this.uid = null;
  }

  flush() {
    clearTimeout(this.timer);
    for (const id of [...this.bases.keys()]) void this.send(id);
  }

  private async send(id: string) {
    const uid = this.uid;
    const mine = this.options.current(id);
    if (!uid || !this.bases.has(id) || this.sending.has(id)) return;
    if (!mine) {
      this.drop(id);
      return;
    }
    const base = this.bases.get(id)!;
    // Sending a new trip replaces the whole of it. One that did arrive last time may have been edited since
    if (base === null && !this.answered) return;
    this.sending.add(id);
    this.again.delete(id);
    try {
      const added = await this.options.send(base, mine, uid);
      if (this.uid !== uid || !this.bases.has(id)) return;
      this.fails = 0;
      // Edits made meanwhile were made on what was just sent, or on a newer copy that has arrived
      if (this.bases.get(id) === base) this.bases.set(id, mine);
      const now = this.options.current(id);
      const more = this.again.has(id) && now && edited(this.bases.get(id) ?? mine, now);
      if (more) this.store(id);
      else this.drop(id);
      this.options.onSent(id, added ?? null);
    } catch (err) {
      if (this.uid !== uid || !this.bases.has(id)) return;
      const refused = REFUSED.has(codeOf(err));
      if (!refused) this.later();
      this.options.onFailed(err, refused);
      // Kept either way. If refused, the next edit or the next start tries again.
      if (!refused) this.again.delete(id);
    } finally {
      this.sending.delete(id);
      if (this.again.has(id) && this.bases.has(id)) void this.send(id);
    }
  }

  private later() {
    this.fails += 1;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), Math.min(60_000, 2000 * 2 ** this.fails));
  }
}

let opening: Promise<IDBDatabase | null> | null = null;
function database() {
  opening ??= new Promise((resolve) => {
    // Opening the app never waits for a stuck database
    setTimeout(() => resolve(null), 3000);
    try {
      const request = indexedDB.open("troupe_unsent_v1", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("trips", { keyPath: "id" });
      request.onsuccess = () => {
        // iOS drops open databases in the background, so the next use opens it again
        request.result.onclose = () => { opening = null; };
        request.result.onversionchange = () => { request.result.close(); opening = null; };
        resolve(request.result);
      };
      request.onerror = () => { opening = null; resolve(null); };
    } catch {
      opening = null;
      resolve(null);
    }
  });
  return opening;
}

async function run<T>(mode: IDBTransactionMode, work: (trips: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  const db = await database();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const change = db.transaction("trips", mode);
      const request = work(change.objectStore("trips"));
      change.oncomplete = () => resolve(request.result);
      change.onabort = change.onerror = () => resolve(null);
    } catch {
      opening = null;
      resolve(null);
    }
  });
}

export const unsentOnDevice: UnsentStore = {
  all: async () => (await run<Unsent[]>("readonly", (trips) => trips.getAll())) ?? [],
  put: (unsent) => run("readwrite", (trips) => trips.put(unsent)),
  drop: (id) => run("readwrite", (trips) => trips.delete(id)),
};
