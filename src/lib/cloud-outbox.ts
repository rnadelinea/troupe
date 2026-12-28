import { openStore } from "@/lib/idb";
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
  /** True while the database has not yet confirmed the initial copy of an offline-created trip */
  fresh?: boolean;
  /** True while inviteCodes/{code} still needs to be written even if the trip doc matches */
  needsInvite?: boolean;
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
  send: (base: Base, mine: Trip, uid: string, baseIfExists?: Trip, forceInvite?: boolean) => Promise<object | null | void>;
  onSent: (id: string, added: object | null) => void;
  /** `refused` when trying again wouldn't help */
  onFailed: (err: unknown, refused: boolean) => void;
}

const REFUSED = new Set(["permission-denied", "invalid-argument", "not-found"]);
const codeOf = (err: unknown) => String((err as { code?: unknown } | null)?.code ?? "").replace("firestore/", "");
const inDatabase = (trip: Trip) => Boolean((trip as { updatedAt?: string }).updatedAt);

/** Older installs saved no baseline for new trips. Keep unsent edits without restoring stale access
 * or replacing a stop that someone else has since edited. */
function recoverLegacyTrip<T extends Trip>(theirs: T, mine: Trip): T {
  const cloud = theirs as Trip & { ownerUid?: string; memberUids?: string[] };
  const latest = new Map(theirs.items.map((item) => [item.id, item]));
  const local = {
    ...mine,
    ownerUid: cloud.ownerUid,
    memberUids: cloud.memberUids,
    members: theirs.members,
    inviteCode: theirs.inviteCode,
    items: mine.items.map((item) => {
      const other = latest.get(item.id);
      return other && other.updatedAt > item.updatedAt ? other : item;
    }),
  };
  return rebase(theirs, null, local);
}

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
  /** Trips created offline whose initial write has not yet been confirmed by the database */
  private fresh = new Set<string>();
  /** Trips whose server write is still pending confirmation in the latest snapshot */
  private unconfirmed = new Set<string>();
  /** Trips whose invite code still needs to be written even if the trip doc matches */
  private needsInvite = new Set<string>();
  /** Monotonic generation per trip so an older in-flight send can't clear a newer markInvitePending */
  private inviteGen = new Map<string, number>();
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
    for (const { id, uid: whose, base, fresh, needsInvite } of left) {
      // Older than anything typed since, so it holds those edits too
      if (whose === uid) {
        this.bases.set(id, base);
        if (fresh) this.fresh.add(id);
        else this.fresh.delete(id);
        if (needsInvite) this.needsInvite.add(id);
        else this.needsInvite.delete(id);
      } else {
        void this.options.store.drop(id);
      }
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
    if (!this.uid) return;
    const entry: Unsent = { id, uid: this.uid, base: this.bases.get(id) ?? null };
    if (this.fresh.has(id)) entry.fresh = true;
    if (this.needsInvite.has(id)) entry.needsInvite = true;
    void this.options.store.put(entry);
  }

  /** Notes an edit and sends it. Without `before`, the trip is checked but counts as unchanged. */
  edited(trip: Trip, before: Trip = trip) {
    if (this.sending.has(trip.id)) this.again.add(trip.id);
    if (!this.bases.has(trip.id)) {
      const existing = before.id === trip.id && inDatabase(before);
      this.bases.set(trip.id, before.id === trip.id ? before : trip);
      if (!existing) {
        this.fresh.add(trip.id);
        // A confirmed trip snapshot can arrive before the separate invite write has finished.
        if (trip.inviteCode) this.needsInvite.add(trip.id);
      }
      this.store(trip.id);
    }
    void this.send(trip.id);
  }

  /** Keeps a trip in the outbox until its invite code is saved. */
  markInvitePending(id: string) {
    this.needsInvite.add(id);
    this.inviteGen.set(id, (this.inviteGen.get(id) ?? 0) + 1);
    if (this.bases.has(id)) this.store(id);
  }

  /** Puts a dropped entry back in the outbox and on disk without sending immediately. */
  restore(trip: Trip, base: Base) {
    this.bases.set(trip.id, base);
    if (base === null || !inDatabase(base)) this.fresh.add(trip.id);
    else this.fresh.delete(trip.id);
    this.store(trip.id);
  }

  /** The database's trips with the unsent edits on top, and the ones it doesn't have yet. */
  over<T extends Trip>(cloud: T[], unconfirmed: Set<string>): T[] {
    this.unconfirmed = new Set(unconfirmed);
    const waiting = [...this.bases.keys()].filter(
      (id) => !cloud.some((t) => t.id === id) && (this.fresh.has(id) || this.bases.get(id) === null)
    );
    const fresh = waiting.map((id) => this.options.current(id) as T | undefined).filter((t) => t !== undefined);
    return [...fresh, ...cloud.map((theirs) => {
      const mine = this.options.current(theirs.id);
      if (!mine) return theirs;
      let next = theirs;
      if (this.bases.has(theirs.id)) {
        const base = this.bases.get(theirs.id)!;
        next = base === null ? recoverLegacyTrip(theirs, mine) : rebase(theirs, base, mine);
        if (!unconfirmed.has(theirs.id)) {
          this.fresh.delete(theirs.id);
          if (!edited(theirs, next) && !this.needsInvite.has(theirs.id)) {
            this.drop(theirs.id);
          } else {
            this.bases.set(theirs.id, theirs);
            this.store(theirs.id);
          }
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
    this.fresh.delete(id);
    this.needsInvite.delete(id);
    this.inviteGen.delete(id);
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
    this.unconfirmed.clear();
    this.needsInvite.clear();
    this.inviteGen.clear();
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
    const isFresh = this.fresh.has(id) || base === null;
    // Sending a new trip replaces the whole of it. One that did arrive last time may have been edited since
    if (isFresh && (!this.answered || this.unconfirmed.has(id))) return;
    const sentInviteGen = this.inviteGen.get(id) ?? 0;
    const forceInvite = this.needsInvite.has(id);
    this.sending.add(id);
    this.again.delete(id);
    try {
      const baseIfExists = isFresh && base !== null ? base : undefined;
      const added = await this.options.send(isFresh ? null : base, mine, uid, baseIfExists, forceInvite);
      if (this.uid !== uid || !this.bases.has(id)) return;
      this.fails = 0;
      if (forceInvite && (this.inviteGen.get(id) ?? 0) === sentInviteGen) {
        this.needsInvite.delete(id);
      }
      // Edits made meanwhile were made on what was just sent, or on a newer copy that has arrived
      if (this.bases.get(id) === base) {
        this.bases.set(id, mine);
        this.fresh.delete(id);
      }
      const now = this.options.current(id);
      const more = (this.again.has(id) && now && edited(this.bases.get(id) ?? mine, now)) || this.needsInvite.has(id);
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

const unsentStore = openStore("troupe_unsent_v1", "trips", { keyPath: "id" });

export const unsentOnDevice: UnsentStore = {
  all: async () => (await unsentStore.run<Unsent[]>("readonly", (trips) => trips.getAll())) ?? [],
  put: (unsent) => unsentStore.write((trips) => trips.put(unsent) as IDBRequest<unknown>),
  drop: (id) => unsentStore.write((trips) => trips.delete(id) as IDBRequest<unknown>),
};
