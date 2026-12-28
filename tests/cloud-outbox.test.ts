import assert from "node:assert/strict";
import { test } from "node:test";
import { SEED_TRIPS } from "@/data/seed";
import { newDayId, withDates } from "@/lib/bookings";
import { Outbox, withUnanswered, type Unsent, type UnsentStore } from "@/lib/cloud-outbox";
import { openStore } from "@/lib/idb";
import { rebase } from "@/lib/sync/cells";
import type { Trip } from "@/types/trip";

type CloudTrip = Trip & { updatedAt: string; updatedByUid: string; ownerUid: string; memberUids: string[] };
const seed = {
  ...SEED_TRIPS[0], id: "trip-x", ownerUid: "me", memberUids: ["me", "them"], updatedAt: "1", updatedByUid: "me",
} as CloudTrip;
const [one, two, three] = seed.items.map((i) => i.id);
const retitle = (trip: Trip, id: string, title: string): CloudTrip =>
  ({ ...trip, items: trip.items.map((i) => (i.id === id ? { ...i, title } : i)) }) as CloudTrip;
const titleOf = (trip: Trip | undefined, id: string) => trip?.items.find((i) => i.id === id)?.title;
const settle = () => new Promise((done) => setTimeout(done, 5));

/** Stands in for the database, and for what's kept on the phone when the app closes */
class World {
  cloud = new Map<string, CloudTrip>();
  disk = new Map<string, Unsent>();
  online = true;
  refuse = false;
  sends = 0;
  hold: Promise<void> | null = null;
  store: UnsentStore = {
    all: async () => [...this.disk.values()],
    put: (unsent) => this.disk.set(unsent.id, unsent),
    drop: (id) => this.disk.delete(id),
  };
}
class Phone {
  trips: Trip[];
  failures: boolean[] = [];
  outbox: Outbox;
  private world: World;
  constructor(world: World, trips: Trip[]) {
    this.world = world;
    this.trips = trips;
    this.outbox = new Outbox({
      store: world.store,
      current: (id) => this.trips.find((t) => t.id === id),
      send: async (base, mine) => {
        world.sends++;
        await world.hold;
        if (!world.online) throw Object.assign(new Error("offline"), { code: "unavailable" });
        if (world.refuse) throw Object.assign(new Error("no"), { code: "permission-denied" });
        if (base) {
          world.cloud.set(mine.id, rebase(world.cloud.get(mine.id)!, base, mine));
          return;
        }
        const added = { ownerUid: "me", memberUids: ["me"], updatedAt: "1", updatedByUid: "me" };
        world.cloud.set(mine.id, { ...mine, ...added });
        return added;
      },
      onSent: (id, added) => {
        if (added) this.trips = this.trips.map((t) => (t.id === id ? { ...t, ...added } : t));
      },
      onFailed: (_, refused) => this.failures.push(refused),
    });
  }
  edit(change: (trip: Trip) => Trip, id = "trip-x") {
    const before = this.trips.find((t) => t.id === id)!;
    const after = change(before);
    this.trips = this.trips.map((t) => (t === before ? after : t));
    this.outbox.edited(after, before);
  }
  hear() {
    this.trips = this.outbox.over([...this.world.cloud.values()], new Set());
  }
  get trip() { return this.trips.find((t) => t.id === "trip-x"); }
}
async function start() {
  const world = new World();
  world.cloud.set(seed.id, seed);
  const phone = new Phone(world, [seed]);
  await phone.outbox.open("me");
  phone.outbox.serverAnswered();
  return { world, phone };
}

test("two people's edits to different stops both stay", async () => {
  const { world, phone } = await start();
  world.cloud.set(seed.id, { ...retitle(seed, two, "Theirs"), items: retitle(seed, two, "Theirs").items.filter((i) => i.id !== three) });
  phone.edit((t) => retitle(t, one, "Mine"));
  await settle();
  const cloud = world.cloud.get(seed.id);
  assert.equal(titleOf(cloud, one), "Mine");
  assert.equal(titleOf(cloud, two), "Theirs");
  assert.equal(titleOf(cloud, three), undefined, "what they removed stays removed");
  assert.equal(world.disk.size, 0);
});

test("a legacy pending creation keeps unsent work and newer cloud stops without restoring old access", async () => {
  const world = new World();
  const mine = { ...retitle(seed, one, "My unsent stop"), inviteCode: "OLD-CODE" };
  const newer = retitle(seed, two, "Newer stop");
  world.cloud.set(seed.id, {
    ...newer,
    items: newer.items.map((item) => item.id === two ? { ...item, updatedAt: "2099-01-01T00:00:00Z" } : item),
    memberUids: ["me", "new-owner"], ownerUid: "new-owner", inviteCode: "NEW-CODE",
  });
  world.disk.set(seed.id, { id: seed.id, uid: "me", base: null });
  const phone = new Phone(world, [mine]);
  await phone.outbox.open("me");
  phone.hear();
  assert.equal(titleOf(phone.trip, one), "My unsent stop");
  assert.equal(titleOf(phone.trip, two), "Newer stop");
  assert.ok(world.disk.has(seed.id));
  phone.outbox.serverAnswered();
  await settle();
  const saved = world.cloud.get(seed.id)!;
  assert.equal(titleOf(saved, one), "My unsent stop");
  assert.equal(titleOf(saved, two), "Newer stop");
  assert.equal(saved.ownerUid, "new-owner");
  assert.deepEqual(saved.memberUids, ["me", "new-owner"]);
  assert.equal(saved.inviteCode, "NEW-CODE");
});

test("a creation snapshot cannot discard its pending invite before the write resolves", async () => {
  const { world, phone } = await start();
  let finish!: () => void;
  world.hold = new Promise<void>((resolve) => { finish = resolve; });
  const made = { ...SEED_TRIPS[0], id: "trip-invite" };
  phone.trips.push(made);
  phone.outbox.edited(made);
  world.cloud.set(made.id, { ...made, ownerUid: "me", memberUids: ["me"], updatedAt: "1", updatedByUid: "me" });
  phone.hear();
  assert.equal(world.disk.get(made.id)?.needsInvite, true);
  finish();
  await settle();
  assert.equal(world.disk.has(made.id), false);
});

test("an edit made offline outlasts closing the app, and companions' edits outlast it", async () => {
  const { world, phone } = await start();
  world.online = false;
  phone.edit((t) => retitle(t, one, "Mine"));
  await settle();
  assert.deepEqual(phone.failures, [false]);
  phone.outbox.flush();
  const saved = phone.trips;
  const disk = new Map(world.disk);
  phone.outbox.clear(); // Stops its timer. Closing the app wouldn't touch the disk.
  world.disk = disk;
  world.cloud.set(seed.id, retitle(seed, two, "Theirs"));

  const reopened = new Phone(world, saved);
  await reopened.outbox.open("me");
  world.online = true;
  reopened.hear();
  assert.equal(titleOf(reopened.trip, one), "Mine", "never disappears from the screen");
  assert.equal(titleOf(reopened.trip, two), "Theirs");
  reopened.outbox.flush();
  await settle();
  assert.equal(titleOf(world.cloud.get(seed.id), one), "Mine");
  assert.equal(titleOf(world.cloud.get(seed.id), two), "Theirs");
  assert.equal(world.disk.size, 0);
});

test("a trip made offline stays until the database has it", async () => {
  const { world, phone } = await start();
  world.online = false;
  const made = { ...SEED_TRIPS[0], id: "trip-new" };
  phone.trips = [made, ...phone.trips];
  phone.outbox.edited(made);
  await settle();
  phone.hear();
  assert.deepEqual(phone.trips.map((t) => t.id), ["trip-new", "trip-x"]);
  world.online = true;
  phone.outbox.flush();
  await settle();
  assert.ok(world.cloud.has("trip-new"));
  assert.ok((phone.trips[0] as CloudTrip).updatedAt);
  phone.outbox.clear();
});

test("edits made while another is being sent go too, without undoing what arrived", async () => {
  const { world, phone } = await start();
  let release = () => {};
  world.hold = new Promise((done) => { release = done; });
  phone.edit((t) => retitle(t, one, "First"));
  world.cloud.set(seed.id, retitle(seed, two, "Theirs"));
  phone.hear();
  phone.edit((t) => retitle(t, one, "Second"));
  world.hold = null;
  release();
  await settle();
  assert.equal(titleOf(world.cloud.get(seed.id), one), "Second");
  assert.equal(titleOf(world.cloud.get(seed.id), two), "Theirs");
  assert.equal(world.disk.size, 0);
  assert.equal(world.sends, 2);
});

test("a refused edit stays here and isn't sent over and over", async () => {
  const { world, phone } = await start();
  world.refuse = true;
  phone.edit((t) => retitle(t, one, "Mine"));
  await settle();
  phone.hear();
  assert.deepEqual(phone.failures, [true]);
  assert.equal(titleOf(phone.trip, one), "Mine");
  assert.equal(world.sends, 1);
});

test("another account's unsent edits are never sent", async () => {
  const world = new World();
  world.cloud.set(seed.id, seed);
  world.disk.set(seed.id, { id: seed.id, uid: "someone", base: seed });
  const phone = new Phone(world, [retitle(seed, one, "Theirs")]);
  await phone.outbox.open("me");
  phone.outbox.flush();
  await settle();
  assert.equal(world.sends, 0);
  assert.equal(world.disk.size, 0);
});

test("news about one stop leaves every other part as it was, so nothing else redraws", async () => {
  const { world, phone } = await start();
  world.cloud.set(seed.id, JSON.parse(JSON.stringify({ ...retitle(seed, two, "Theirs"), updatedAt: "2" })));
  const before = phone.trip!;
  phone.hear();
  assert.notEqual(phone.trip, before);
  assert.equal(phone.trip!.savedPlaces, before.savedPlaces);
  assert.equal(phone.trip!.items[0], before.items[0]);
});

test("access changes merge: one person removed while another joins", () => {
  const theirs = { ...seed, memberUids: ["me", "them", "new"] };
  const mine = { ...seed, memberUids: ["me"] };
  assert.deepEqual(rebase(theirs, seed, mine).memberUids, ["me", "new"]);
});

test("a trip made after opening offline doesn't hide the others or lose their edits", async () => {
  const { world, phone } = await start();
  world.online = false;
  phone.edit((t) => retitle(t, one, "Mine"));
  const made = { ...SEED_TRIPS[0], id: "trip-new", memberUids: ["me"] } as Trip;
  phone.trips = [made, ...phone.trips];
  phone.outbox.edited(made);
  await settle();
  // Offline, the database only reports the trip just written
  const heard = phone.outbox.over([made], new Set(["trip-new"]));
  phone.trips = withUnanswered(heard, phone.trips, "me", false);
  assert.deepEqual(phone.trips.map((t) => t.id).sort(), ["trip-new", "trip-x"]);
  world.online = true;
  phone.outbox.flush();
  await settle();
  assert.equal(titleOf(world.cloud.get(seed.id), one), "Mine");
  assert.equal(withUnanswered([made], [made, seed], "me", true).length, 1, "the server's answer is final");
  assert.equal(withUnanswered([made], [made, seed], "someone", false).length, 1, "never another account's");
});

test("signing out can tell whether everything was saved", async () => {
  const { world, phone } = await start();
  world.online = false;
  phone.edit((t) => retitle(t, one, "Mine"));
  assert.equal(await phone.outbox.sendAll(150), false);
  world.online = true;
  assert.equal(await phone.outbox.sendAll(1000), true);
  assert.equal(titleOf(world.cloud.get(seed.id), one), "Mine");
});

test("a stop added to a day someone else removed goes to the last day", () => {
  const lastDay = seed.days.at(-1)!;
  const theirs = withDates(seed, seed.startDate, seed.days.length - 1) as CloudTrip;
  const mine = { ...seed, items: [...seed.items, { ...seed.items[0], id: "new-stop", dayId: lastDay.id }] };
  const merged = rebase(theirs, seed, mine);
  assert.equal(merged.items.find((i) => i.id === "new-stop")?.dayId, theirs.days.at(-1)!.id);
});

test("two people adding the next day add it once", () => {
  const n = seed.days.length;
  const mine = withDates(seed, seed.startDate, n + 1);
  const theirs = withDates(seed, seed.startDate, n + 1) as CloudTrip;
  assert.equal(rebase(theirs, seed, mine).days.length, n + 1);
  assert.notEqual(newDayId([{ id: "day-2027-02-01" }], "2027-02-01"), "day-2027-02-01", "never two days with one name");
});

test("a new trip left unsent waits to hear whether it did arrive", async () => {
  const { world, phone } = await start();
  world.online = false;
  const made = { ...SEED_TRIPS[0], id: "trip-new" } as Trip;
  phone.trips = [made, ...phone.trips];
  phone.outbox.edited(made);
  await settle();
  const disk = new Map(world.disk);
  phone.outbox.clear();
  world.disk = disk;
  // It had arrived after all, and a companion has edited it
  world.cloud.set("trip-new", { ...retitle(made, one, "Theirs"), ownerUid: "me", memberUids: ["me"], updatedAt: "2", updatedByUid: "them" });
  world.online = true;
  const reopened = new Phone(world, [made]);
  await reopened.outbox.open("me");
  reopened.edit((t) => retitle(t, two, "Mine"), "trip-new");
  await settle();
  assert.equal(titleOf(world.cloud.get("trip-new"), one), "Theirs", "not written over before the server answers");
  assert.equal(reopened.outbox.waiting, true);
});

test("offline-created trip edited by a companion preserves companion edits across hear, serverAnswered, and settle", async () => {
  const { world, phone } = await start();
  world.online = false;
  const made = { ...SEED_TRIPS[0], id: "trip-fresh" } as Trip;
  phone.trips = [made, ...phone.trips];
  phone.outbox.edited(made);
  await settle();
  // Local post-creation edit while still offline
  phone.edit((t) => retitle(t, two, "Mine After Create"), "trip-fresh");
  await settle();
  assert.equal(world.disk.get("trip-fresh")?.fresh, true);
  assert.ok(world.disk.get("trip-fresh")?.base, "base stores initial local snapshot");

  // Reopen app; meanwhile the initial write did reach Firestore and a companion edited stop `one`
  const disk = new Map(world.disk);
  const localSaved = phone.trips;
  phone.outbox.clear();
  world.disk = disk;
  world.cloud.set("trip-fresh", {
    ...retitle(made, one, "Companion Edit"),
    ownerUid: "me",
    memberUids: ["me", "them"],
    updatedAt: "2",
    updatedByUid: "them",
  });
  world.online = true;

  const reopened = new Phone(world, localSaved);
  await reopened.outbox.open("me");
  reopened.hear();
  const merged = reopened.trips.find((t) => t.id === "trip-fresh");
  assert.equal(titleOf(merged, one), "Companion Edit");
  assert.equal(titleOf(merged, two), "Mine After Create");

  reopened.outbox.serverAnswered();
  await settle();
  assert.equal(titleOf(world.cloud.get("trip-fresh"), one), "Companion Edit");
  assert.equal(titleOf(world.cloud.get("trip-fresh"), two), "Mine After Create");
  assert.equal(reopened.outbox.waiting, false);
  assert.equal(world.disk.size, 0);
});

test("openStore recovers after an IndexedDB open timeout instead of caching null forever", async () => {
  const originalIdb = globalThis.indexedDB;
  let attempts = 0;
  try {
    Object.defineProperty(globalThis, "indexedDB", {
      configurable: true,
      writable: true,
      value: {
        open() {
          attempts += 1;
          const req: Record<string, unknown> = {};
          if (attempts === 1) {
            // Simulate a hung open that fires onsuccess AFTER the timeout
            setTimeout(() => {
              let closed = false;
              req.result = {
                objectStoreNames: { contains: () => true },
                close() { closed = true; },
              };
              (req.onsuccess as (() => void) | undefined)?.();
              assert.equal(closed, true, "late DB should be closed after timeout");
            }, 60);
            return req;
          }
          setTimeout(() => {
            const values = new Map<string, unknown>([["k1", "ok"]]);
            req.result = {
              objectStoreNames: { contains: () => true },
              onclose: null,
              onversionchange: null,
              close() {},
              transaction() {
                const tx: Record<string, unknown> = {
                  objectStore() {
                    return {
                      get(key: string) {
                        const r: Record<string, unknown> = {};
                        queueMicrotask(() => {
                          r.result = values.get(key);
                          (r.onsuccess as (() => void) | undefined)?.();
                          (tx.oncomplete as (() => void) | undefined)?.();
                        });
                        return r;
                      },
                    };
                  },
                };
                return tx;
              },
            };
            (req.onsuccess as (() => void) | undefined)?.();
          }, 5);
          return req;
        },
      },
    });
    const store = openStore("troupe_timeout_test", "items", { timeoutMs: 25 });
    const first = await store.run<string>("readonly", (s) => s.get("k1"));
    assert.equal(first, null);
    await new Promise((r) => setTimeout(r, 80));
    const second = await store.run<string>("readonly", (s) => s.get("k1"));
    assert.equal(second, "ok");
    assert.equal(attempts, 2);
  } finally {
    Object.defineProperty(globalThis, "indexedDB", {
      configurable: true,
      writable: true,
      value: originalIdb,
    });
  }
});

test("openStore tolerates synchronous access denial and retries on the next request", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "indexedDB");
  let calls = 0;
  try {
    Object.defineProperty(globalThis, "indexedDB", {
      configurable: true,
      get() { calls++; throw new DOMException("Storage denied", "SecurityError"); },
    });
    const store = openStore("troupe_denied_test", "items");
    assert.equal(await store.run("readonly", (s) => s.get("k")), null);
    assert.equal(await store.write((s) => s.put("value", "k")), false);
    assert.equal(calls, 2);
  } finally {
    if (previous) Object.defineProperty(globalThis, "indexedDB", previous);
    else Reflect.deleteProperty(globalThis, "indexedDB");
  }
});

test("openStore closes late DB opened after onblocked", async () => {
  const originalIdb = globalThis.indexedDB;
  let closed = false;
  try {
    Object.defineProperty(globalThis, "indexedDB", {
      configurable: true,
      writable: true,
      value: {
        open() {
          const req: Record<string, unknown> = {};
          queueMicrotask(() => {
            (req.onblocked as (() => void) | undefined)?.();
          });
          setTimeout(() => {
            req.result = {
              objectStoreNames: { contains: () => true },
              close() { closed = true; },
            };
            (req.onsuccess as (() => void) | undefined)?.();
          }, 20);
          return req;
        },
      },
    });
    const store = openStore("troupe_blocked_test", "items", { timeoutMs: 200 });
    const res = await store.run<string>("readonly", (s) => s.get("k1"));
    assert.equal(res, null);
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(closed, true, "late DB should be closed after onblocked");
  } finally {
    Object.defineProperty(globalThis, "indexedDB", {
      configurable: true,
      writable: true,
      value: originalIdb,
    });
  }
});

test("unconfirmed fresh trip does not send, needsInvite is retained on !edited, and restore skips immediate send", async () => {
  const { world, phone } = await start();
  const made = { ...SEED_TRIPS[0], id: "trip-unconfirmed" } as Trip;
  phone.trips = [made, ...phone.trips];
  // Report trip-unconfirmed as pending write before local creation triggers send
  phone.outbox.over([made], new Set(["trip-unconfirmed"]));
  phone.outbox.edited(made);
  phone.outbox.flush();
  await settle();
  assert.equal(world.sends, 0, "must not send unconfirmed fresh trip");

  // Once confirmed with no edits, needsInvite keeps the entry alive until sent
  phone.outbox.markInvitePending("trip-unconfirmed");
  phone.outbox.over([{ ...made, ownerUid: "me", memberUids: ["me"], updatedAt: "1", updatedByUid: "me" }], new Set());
  assert.equal(phone.outbox.waiting, true, "needsInvite must not be dropped on !edited");
  assert.ok(world.disk.has("trip-unconfirmed"));

  // restore() puts a dropped entry back in bases and disk without triggering an immediate send
  const droppedBase = phone.outbox.drop("trip-unconfirmed")!;
  assert.equal(world.disk.has("trip-unconfirmed"), false);
  const sendsBeforeRestore = world.sends;
  phone.outbox.restore(made, droppedBase);
  await settle();
  assert.equal(world.sends, sendsBeforeRestore, "restore must not trigger immediate send");
  assert.equal(phone.outbox.waiting, true);
  assert.ok(world.disk.has("trip-unconfirmed"));
  phone.outbox.clear();
});

test("markInvitePending persists in store, passes forceInvite, and isn't cleared by an older in-flight send", async () => {
  const { Outbox: LocalOutbox } = await import("@/lib/cloud-outbox");
  const savedEntries = new Map<string, { id: string; uid: string; base: Trip | null; fresh?: boolean; needsInvite?: boolean }>();
  const forceFlags: boolean[] = [];
  let releaseFirstSend!: () => void;
  let sendCount = 0;
  const currentTrip = { ...SEED_TRIPS[0], id: "trip-invite-race", updatedAt: "2026-01-01T00:00:00.000Z" } as Trip;
  const inviteOutbox = new LocalOutbox({
    store: {
      all: async () => [...savedEntries.values()],
      put: (entry) => { savedEntries.set(entry.id, entry); },
      drop: (id) => { savedEntries.delete(id); },
    },
    current: (id) => (id === currentTrip.id ? currentTrip : undefined),
    send: async (_base, _mine, _uid, _baseIfExists, forceInvite) => {
      sendCount += 1;
      forceFlags.push(Boolean(forceInvite));
      if (sendCount === 1) await new Promise<void>((r) => { releaseFirstSend = r; });
      return null;
    },
    onSent: () => {},
    onFailed: () => {},
  });
  await inviteOutbox.open("uid-1");
  inviteOutbox.serverAnswered();
  const baseTrip = { ...currentTrip, title: "Old" };
  inviteOutbox.edited(currentTrip, baseTrip);
  // markInvitePending fires while send #1 (with forceInvite=false) is in flight
  inviteOutbox.markInvitePending(currentTrip.id);
  assert.equal(savedEntries.get(currentTrip.id)?.needsInvite, true);
  inviteOutbox.edited(currentTrip, currentTrip);
  releaseFirstSend();
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(forceFlags, [false, true], "second send must run with forceInvite=true");
  assert.equal(inviteOutbox.waiting, false);
  assert.equal(savedEntries.has(currentTrip.id), false);
});
