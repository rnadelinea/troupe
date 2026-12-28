import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { SEED_TRIPS } from "@/data/seed";
import { apply, changesBetween, Clock, firstStamp, merge, toTrip, undoEdit, type Cells } from "@/lib/sync/cells";
import { withBackupIn } from "@/lib/stops";
import { groupRanks, placeKey, ranksOf, ranksOfOthers, withRank } from "@/lib/place-tiers";
import type { Trip } from "@/types/trip";
import { createSync } from "../scripts/sync-rooms.mjs";

const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const seed = plain(SEED_TRIPS[0]);

class Phone {
  cells: Cells = new Map();
  clock: Clock;
  trip: Trip;
  constructor(name: string, trip: Trip = seed) {
    this.trip = trip;
    this.clock = new Clock(name);
    apply(this.cells, changesBetween(null, trip, this.cells), firstStamp(name));
  }
  edit(change: (trip: Trip) => Trip) {
    const next = change(this.trip);
    apply(this.cells, changesBetween(this.trip, next, this.cells), this.clock.tick());
    this.trip = next;
  }
  hear(other: Phone) {
    for (const [, [, stamp]] of other.cells) this.clock.see(stamp);
    merge(this.cells, other.cells);
    this.trip = toTrip(this.cells, this.trip);
  }
}
const meet = (a: Phone, b: Phone) => { a.hear(b); b.hear(a); };
const editItem = (id: string, change: object) => (t: Trip): Trip =>
  ({ ...t, items: t.items.map((i) => (i.id === id ? { ...i, ...change } : i)) });

test("a trip survives being taken apart and put back", () => {
  for (const trip of SEED_TRIPS) {
    const cells: Cells = new Map();
    apply(cells, changesBetween(null, trip, cells), firstStamp("a"));
    const back = { ...toTrip(cells), id: trip.id };
    const sortLog = (t: Trip) => ({ ...t, activityLog: [...t.activityLog].sort((a, b) => a.id.localeCompare(b.id)) });
    assert.deepEqual(plain(sortLog(back)), plain(sortLog(trip)));
  }
});

test("nothing changed means the very same trip, so nothing redraws", () => {
  const phone = new Phone("a", { ...toTrip(new Phone("x").cells), id: seed.id });
  assert.equal(toTrip(phone.cells, phone.trip), phone.trip);
  const before = phone.trip;
  const moved = before.items[0].id;
  phone.cells.set(`items/${encodeURIComponent(moved)}/title`, ["New", phone.clock.tick()]);
  const after = toTrip(phone.cells, before);
  assert.equal(after.items.find((i) => i.id === moved)?.title, "New");
  assert.equal(after.items[1], before.items[1]);
  assert.equal(after.days, before.days);
});

test("two people editing the same stop offline both keep their edit", () => {
  const a = new Phone("a"), b = new Phone("b");
  const id = seed.items[0].id;
  a.edit(editItem(id, { startMinutes: 601 }));
  b.edit(editItem(id, { notes: "Bring cash" }));
  meet(a, b);
  assert.deepEqual(a.trip, b.trip);
  const stop = a.trip.items.find((i) => i.id === id)!;
  assert.equal(stop.startMinutes, 601);
  assert.equal(stop.notes, "Bring cash");
});

test("adding, removing and reordering at once ends the same on both", () => {
  const a = new Phone("a"), b = new Phone("b");
  const [first, second] = seed.savedPlaces;
  a.edit((t) => ({ ...t, savedPlaces: [{ ...first, id: "new-a", name: "A" }, ...t.savedPlaces] }));
  b.edit((t) => ({ ...t, savedPlaces: t.savedPlaces.filter((p) => p.id !== second.id) }));
  b.edit((t) => ({ ...t, savedPlaces: [...t.savedPlaces].reverse() }));
  meet(a, b);
  assert.deepEqual(a.trip, b.trip);
  assert.ok(a.trip.savedPlaces.some((p) => p.id === "new-a"));
  assert.ok(!a.trip.savedPlaces.some((p) => p.id === second.id));
});

test("a later edit wins even against a phone whose clock runs fast", () => {
  const a = new Phone("a"), b = new Phone("b");
  const id = seed.items[0].id;
  a.clock.see((Date.now() + 86_400_000).toString(36).padStart(9, "0") + "-a");
  a.edit(editItem(id, { title: "From the fast phone" }));
  meet(a, b);
  b.edit(editItem(id, { title: "Later" }));
  meet(a, b);
  assert.equal(a.trip.items.find((i) => i.id === id)?.title, "Later");
});

test("undo takes back one edit and keeps what others did since", () => {
  const id = seed.items[0].id;
  const after = editItem(id, { startMinutes: 700 })(seed);
  const now = editItem(seed.items[1].id, { title: "Theirs" })(after);
  const undone = undoEdit(now, seed, after);
  assert.equal(undone.items.find((i) => i.id === id)?.startMinutes, seed.items[0].startMinutes);
  assert.equal(undone.items.find((i) => i.id === seed.items[1].id)?.title, "Theirs");

  const removed = { ...seed, items: seed.items.slice(1) };
  assert.deepEqual(plain(undoEdit(removed, seed, removed).items), seed.items);
});

test("many random edits in any order always agree", () => {
  let n = 7;
  const random = (max: number) => (n = (n * 48271) % 2147483647) % max;
  const phones = ["a", "b", "c"].map((name) => new Phone(name));
  for (let i = 0; i < 250; i++) {
    const phone = phones[random(3)];
    const { items } = phone.trip;
    const pick = items[random(items.length)]?.id;
    phone.edit([
      editItem(pick, { startMinutes: random(1400) }),
      editItem(pick, { dayId: phone.trip.days[random(phone.trip.days.length)].id }),
      (t: Trip) => ({ ...t, items: t.items.length > 4 ? t.items.filter((x) => x.id !== pick) : t.items }),
      (t: Trip) => ({ ...t, items: [...t.items, { ...seed.items[0], id: "n" + i }] }),
      (t: Trip) => ({ ...t, details: { ...t.details, checklist: [{ id: "c" + i, text: "x", done: false, addedBy: "u" }, ...t.details.checklist] } }),
      (t: Trip) => ({ ...t, title: "T" + i }),
    ][random(6)]);
    if (random(4) === 0) phones[random(3)].hear(phones[random(3)]);
  }
  for (let round = 0; round < 2; round++) for (const x of phones) for (const y of phones) if (x !== y) x.hear(y);
  assert.deepEqual(plain(phones[0].trip), plain(phones[1].trip));
  assert.deepEqual(plain(phones[1].trip), plain(phones[2].trip));
});

test("broken or hostile cells can't break the trip", () => {
  const phone = new Phone("a");
  const stamp = phone.clock.tick();
  merge(phone.cells, [
    ["items/ghost/$", [3, stamp]],
    ["items/ghost/title", ["No day", stamp]],
    ["__proto__/polluted", [true, stamp]],
    ["items/__proto__/$", [1, stamp]],
    ["%E0%A4%A", [1, stamp]],
    ["items", [null, stamp]],
  ]);
  const trip = toTrip(phone.cells);
  assert.ok(!trip.items.some((i) => i.id === "ghost"));
  assert.equal(({} as { polluted?: boolean }).polluted, undefined);
  assert.equal(trip.items.length, seed.items.length);
});

test("the server passes changes on, remembers them, and refuses nonsense", async () => {
  const dir = mkdtempSync(join(tmpdir(), "troupe-sync-"));
  const start = async () => {
    const sync = createSync(dir);
    const server = createServer(async (req, res) => { if (!(await sync.handle(req, res))) res.writeHead(404).end(); });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/sync`;
    return { url, stop: async () => { sync.close(); server.closeAllConnections(); await new Promise((done) => server.close(done)); } };
  };
  const key = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const send = async (url: string, body: unknown, type = "application/json") => {
    const res = await fetch(`${url}/${key}`, { method: "POST", headers: { "Content-Type": type }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  let live = await start();
  try {
    // Asking about a room that isn't there doesn't make one
    assert.equal((await send(live.url, { since: 0 })).body.epoch, null);
    assert.equal(readdirSync(dir).length, 1);

    const first = await send(live.url, { cells: [["title", ["Hi", "000000001-a"]]] });
    assert.deepEqual(first.body.cells, []);
    const other = await send(live.url, { since: 0, cells: [["title", ["Older", "000000000-b"]]] });
    assert.deepEqual(other.body.cells, [["title", ["Hi", "000000001-a"]]]);

    assert.equal((await send(live.url, { cells: [["title", ["x", "bad"]]] })).status, 400);
    assert.equal((await send(live.url, { cells: [] }, "text/plain")).status, 415);
    assert.equal((await fetch(`${live.url}/..%2f..%2fetc`, { method: "POST" })).status, 404);
    // An address that can’t be read is refused without stopping the server
    assert.equal((await fetch(live.url.replace("/api/sync", "//"))).status, 400);

    const photo = "data:image/webp;base64,AAAA";
    const put = (data: string) => fetch(`${live.url}/${key}/photos/img-1`, { method: "PUT", body: JSON.stringify({ data }) });
    assert.equal((await put(photo)).status, 200);
    assert.equal((await put("data:text/html;base64,AAAA")).status, 400);

    await live.stop();
    live = await start();
    const again = await send(live.url, { since: first.body.rev, epoch: first.body.epoch });
    assert.equal(again.body.epoch, first.body.epoch);
    assert.deepEqual(again.body.cells, []);
    assert.equal((await (await fetch(`${live.url}/${key}/photos/img-1`)).json()).data, photo);

    // A damaged file is kept aside and the phones refill the room
    await live.stop();
    const file = readdirSync(dir).find((name) => name.endsWith(".json"))!;
    writeFileSync(join(dir, file), "{oops");
    live = await start();
    const refill = await send(live.url, { since: 1, epoch: first.body.epoch, cells: [["title", ["Hi", "000000001-a"]]] });
    assert.notEqual(refill.body.epoch, first.body.epoch);
    assert.ok(readdirSync(dir).some((name) => name.includes("damaged")));

    // Deleting for everyone leaves nothing but the mark, and late phones can't bring it back
    assert.equal(readdirSync(join(dir, "photos")).length, 1);
    await send(live.url, { cells: [["gone", [1, "000000005-a"]]] });
    assert.equal(readdirSync(join(dir, "photos")).length, 0);
    assert.equal((await put(photo)).status, 404);
    const late = await send(live.url, { since: 1, epoch: refill.body.epoch, cells: [["title", ["Back", "000000009-c"]]] });
    assert.deepEqual(late.body.cells, [["gone", [1, "000000005-a"]]]);
    await live.stop();
    live = await start();
    assert.deepEqual((await send(live.url, { since: 0 })).body.cells, [["gone", [1, "000000005-a"]]]);
  } finally {
    await live.stop();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("two people rank the same places, each their own, and see the other's", () => {
  const [a, b] = [new Phone("a"), new Phone("b")];
  const [me, you] = seed.members;
  const place = placeKey({ city: "Tokyo", name: "Sensō-ji / Asakusa" });
  meet(a, b);
  a.edit((t) => withRank(t, me.id, place, "S"));
  b.edit((t) => withRank(t, you.id, place, "D"));
  meet(a, b);
  for (const { trip } of [a, b]) {
    assert.deepEqual(ranksOf(trip, me.id), { [place]: "S" });
    assert.deepEqual(ranksOfOthers(trip, me.id).get(place)?.map((o) => [o.member.id, o.rank]), [[you.id, "D"]]);
  }
  a.edit((t) => withRank(t, me.id, place));
  meet(a, b);
  assert.deepEqual(ranksOf(b.trip, me.id), {});
  assert.deepEqual(ranksOf(b.trip, you.id), { [place]: "D" });
});

test("the group's tier is the average of those who ranked a place", () => {
  const [me, you, third] = seed.members;
  const place = placeKey({ city: "Kyoto", name: "Nijo Castle" });
  const of = (...given: Array<[string, "S" | "A" | "B" | "C" | "D"]>) =>
    groupRanks(given.reduce((t, [id, rank]) => withRank(t, id, place, rank), { ...seed, tiers: {} } as Trip)).get(place);
  assert.equal(of(), undefined);
  assert.equal(of([you.id, "A"])?.rank, "A");
  assert.equal(of([me.id, "S"], [you.id, "D"])?.rank, "B");
  assert.equal(of([me.id, "S"], [you.id, "S"], [third.id, "C"])?.rank, "A");
  assert.deepEqual(of([me.id, "S"], [you.id, "D"])?.given.map((g) => g.rank), ["S", "D"]);
  // A rank left by someone no longer in the trip doesn't count
  assert.equal(of(["gone", "D"]), undefined);
});

test("A place keeps its ranks when the catalog renames it", () => {
  const before = placeKey({ city: "Da Nang", name: "My Khe Beach & Son Tra Peninsula (Lady Buddha)" });
  assert.equal(placeKey({ city: "Da Nang", name: "Lady Buddha & Linh Ung Pagoda" }), before);
  assert.notEqual(placeKey({ city: "Da Nang", name: "My Khe Beach" }), before);
});

test("a swap reaches the others whole, keeps their edits, and undoes in one step", () => {
  const id = seed.items[1].id;
  const { title, category, notes, location, budget } = seed.items[2];
  const photo = { id: "p1", label: "", mimeType: "image/png" as const, width: 1, height: 1, sizeBytes: 1, uploadedBy: "", uploadedAt: "" };
  const start = plain(editItem(id, { attachments: [photo], backup: { title, category, notes, location, budget } })(seed));
  const [a, b] = [new Phone("a", start), new Phone("b", start)];
  a.edit(editItem(id, { attachments: [{ ...photo, localDataUrl: "data:image/png;base64,AA" }] }));
  const before = a.trip;
  a.edit((t) => ({ ...t, items: t.items.map((i) => (i.id === id ? withBackupIn(i) : i)) }));
  const after = a.trip;
  b.edit(editItem(id, { startMinutes: 1000 }));
  meet(a, b);
  const [mine, theirs] = [a, b].map((phone) => phone.trip.items.find((i) => i.id === id)!);
  for (const item of [mine, theirs]) {
    assert.deepEqual([item.title, item.startMinutes, item.backup?.title], [title, 1000, seed.items[1].title]);
  }
  // The photo's own copy stays on the phone it's on
  assert.ok(![...a.cells.values()].some(([value]) => JSON.stringify(value)?.includes("localDataUrl")));
  assert.ok(mine.backup?.attachments?.[0].localDataUrl);
  const undone = undoEdit(a.trip, before, after).items.find((i) => i.id === id)!;
  assert.deepEqual([undone.title, undone.startMinutes, undone.backup?.title], [seed.items[1].title, 1000, title]);
  assert.equal(undone.attachments?.[0].id, "p1");
});

test("server deduplicates same-batch stamps, handles MAX_CELLS/MAX_PHOTOS overwrites, bad photo JSON, and broken SSE listeners", async () => {
  const dir = mkdtempSync(join(tmpdir(), "troupe-sync-edge-"));
  const sync = createSync(dir);
  const server = createServer(async (req, res) => { if (!(await sync.handle(req, res))) res.writeHead(404).end(); });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/sync`;
  const key = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 40);
  const post = async (body: unknown) => {
    const res = await fetch(`${url}/${key}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  try {
    // Same-batch older stamp second must keep the newer stamp and not echo it back
    const batch = await post({
      cells: [
        ["title", ["New", "000000002-a"]],
        ["title", ["Old", "000000001-a"]],
      ],
    });
    assert.equal(batch.status, 200);
    assert.deepEqual(batch.body.cells, []);
    const reader = await post({ since: 0 });
    assert.deepEqual(reader.body.cells, [["title", ["New", "000000002-a"]]]);

    // Bad JSON and non-object JSON on PUT /photos/:id return 400 without crashing
    const putRaw = (body: string) => fetch(`${url}/${key}/photos/img-1`, { method: "PUT", body });
    assert.equal((await putRaw("{not json")).status, 400);
    assert.equal((await putRaw("null")).status, 400);
    assert.equal((await putRaw("123")).status, 400);

    // Overwriting an existing photo at MAX_PHOTOS succeeds; adding a new photo fails with 507
    const photo = "data:image/webp;base64,AAAA";
    const prefix = hash(key) + "-";
    const existingName = prefix + hash("img-keep");
    writeFileSync(join(dir, "photos", existingName), photo);
    for (let i = 1; i < 1000; i++) {
      writeFileSync(join(dir, "photos", prefix + hash(`fill-${i}`)), photo);
    }
    assert.equal((await fetch(`${url}/${key}/photos/img-keep`, { method: "PUT", body: JSON.stringify({ data: "data:image/webp;base64,BBBB" }) })).status, 200);
    assert.equal((await fetch(`${url}/${key}/photos/img-extra`, { method: "PUT", body: JSON.stringify({ data: photo }) })).status, 507);

    // Broken SSE listener is cleaned up without crashing or blocking broadcasts to healthy listeners
    const controller = new AbortController();
    const sse = await fetch(`${url}/${key}/events?as=live`, { signal: controller.signal });
    const streamReader = sse.body!.getReader();
    const firstChunk = new TextDecoder().decode((await streamReader.read()).value);
    assert.match(firstChunk, /"online":\["live"\]/);

    // Simulate a broken response object directly via handle()
    const { EventEmitter } = await import("node:events");
    const fakeReq = new EventEmitter();
    Object.assign(fakeReq, { method: "GET", url: `/api/sync/${key}/events?as=dead`, headers: {} });
    const fakeRes = new EventEmitter();
    Object.assign(fakeRes, {
      destroyed: false,
      writableEnded: false,
      headersSent: false,
      writeHead() { this.headersSent = true; },
      write() { throw new Error("EPIPE"); },
      end() { this.writableEnded = true; },
      destroy() { this.destroyed = true; },
    });
    await sync.handle(fakeReq as never, fakeRes as never);

    // Broadcast should succeed for the live listener despite the dead one throwing
    const update = await post({ cells: [["title", ["AfterDead", "000000003-a"]]] });
    assert.equal(update.status, 200);
    let sawUpdate = false;
    const decoder = new TextDecoder();
    for (let i = 0; i < 5 && !sawUpdate; i++) {
      const chunk = decoder.decode((await streamReader.read()).value);
      if (chunk.includes(`"rev":${update.body.rev}`)) sawUpdate = true;
    }
    assert.equal(sawUpdate, true);
    controller.abort();
  } finally {
    sync.close();
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
    rmSync(dir, { recursive: true, force: true });
  }

  // Overwrites and GONE are allowed at MAX_CELLS; genuinely new keys return 413
  const fullDir = mkdtempSync(join(tmpdir(), "troupe-sync-full-"));
  const fullSync = createSync(fullDir);
  const fullServer = createServer(async (req, res) => { if (!(await fullSync.handle(req, res))) res.writeHead(404).end(); });
  await new Promise<void>((done) => fullServer.listen(0, "127.0.0.1", done));
  const fullUrl = `http://127.0.0.1:${(fullServer.address() as AddressInfo).port}/api/sync/${key}`;
  const sendFull = async (cells: unknown[]) => {
    const res = await fetch(fullUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cells }),
    });
    return { status: res.status };
  };
  try {
    const fill = Array.from({ length: 60_000 }, (_, i) => [`k${i}`, [1, "000000001-a"]]);
    assert.equal((await sendFull(fill)).status, 200);
    assert.equal((await sendFull([["k0", [2, "000000002-a"]]])).status, 200, "overwrite at MAX_CELLS allowed");
    assert.equal((await sendFull([["k60000", [1, "000000002-a"]]])).status, 413, "new key at MAX_CELLS rejected");
    assert.equal((await sendFull([["gone", [1, "000000003-a"]]])).status, 200, "GONE allowed at MAX_CELLS");
  } finally {
    fullSync.close();
    fullServer.closeAllConnections();
    await new Promise((done) => fullServer.close(done));
    rmSync(fullDir, { recursive: true, force: true });
  }
});

test("concurrent swap with scalar edit, checklist/attachment add, and concurrent swap converge in any order", () => {
  const id = seed.items[1].id;
  const origTitle = seed.items[1].title;
  const { title: backupTitle, category, notes, location, budget } = seed.items[2];
  const photo = { id: "p2", label: "Ticket", mimeType: "image/png" as const, width: 10, height: 10, sizeBytes: 12, uploadedBy: "u1", uploadedAt: "2026-01-01T00:00:00.000Z" };
  const start = plain(editItem(id, {
    savedPlaceId: "sp-orig",
    checklist: [{ id: "c1", text: "Existing", done: false }],
    backup: { title: backupTitle, category, notes, location, budget },
  })(seed));

  // Concurrent swap + scalar edit (both merge orders)
  const runOrder = (aFirst: boolean) => {
    const a = new Phone("a", start);
    const b = new Phone("b", start);
    a.edit((t) => ({ ...t, items: t.items.map((i) => (i.id === id ? withBackupIn(i) : i)) }));
    b.edit(editItem(id, { title: `${origTitle} (edited)`, notes: "Bring umbrella" }));
    if (aFirst) { a.hear(b); b.hear(a); } else { b.hear(a); a.hear(b); }
    assert.deepEqual(plain(a.trip), plain(b.trip));
    const item = a.trip.items.find((i) => i.id === id)!;
    assert.equal(item.title, backupTitle);
    assert.equal(item.backup?.original, true);
    assert.equal(item.backup?.title, `${origTitle} (edited)`);
    assert.equal(item.backup?.notes, "Bring umbrella");
    assert.equal(item.savedPlaceId, undefined);
    assert.equal(item.backup?.savedPlaceId, "sp-orig");
  };
  runOrder(true);
  runOrder(false);

  // Concurrent swap + checklist/attachment add on the original slot
  const s = new Phone("a", start);
  const e = new Phone("b", start);
  s.edit((t) => ({ ...t, items: t.items.map((i) => (i.id === id ? withBackupIn(i) : i)) }));
  e.edit((t) => ({
    ...t,
    items: t.items.map((i) =>
      i.id === id
        ? { ...i, checklist: [...(i.checklist ?? []), { id: "c2", text: "Pack raincoat", done: false }], attachments: [photo] }
        : i
    ),
  }));
  meet(s, e);
  assert.deepEqual(plain(s.trip), plain(e.trip));
  const merged = s.trip.items.find((i) => i.id === id)!;
  assert.equal(merged.title, backupTitle);
  assert.deepEqual(merged.checklist, undefined);
  assert.deepEqual(merged.attachments, undefined);
  assert.deepEqual(merged.backup?.checklist?.map((c) => c.id), ["c1", "c2"]);
  assert.deepEqual(merged.backup?.attachments?.map((p) => p.id), ["p2"]);

  // Concurrent swap + swap stays cleanly swapped instead of scrambling back and forth
  const x = new Phone("a", start);
  const y = new Phone("b", start);
  x.edit((t) => ({ ...t, items: t.items.map((i) => (i.id === id ? withBackupIn(i) : i)) }));
  y.edit((t) => ({ ...t, items: t.items.map((i) => (i.id === id ? withBackupIn(i) : i)) }));
  meet(x, y);
  assert.deepEqual(plain(x.trip), plain(y.trip));
  const doubleSwapped = x.trip.items.find((i) => i.id === id)!;
  assert.equal(doubleSwapped.title, backupTitle);
  assert.equal(doubleSwapped.backup?.title, origTitle);
  assert.equal(doubleSwapped.backup?.original, true);
});

test("legacy swapped backup edit keeps alt child lists and clears Place B-only fields from slot 0", () => {
  const id = seed.items[1].id;
  const origTitle = seed.items[1].title;
  const { title: backupTitle, category, location, budget } = seed.items[2];
  const baseTrip = plain(seed);
  const cells: Cells = new Map();
  apply(cells, changesBetween(null, {
    ...baseTrip,
    items: baseTrip.items.map((i) =>
      i.id === id
        ? {
            ...i,
            title: backupTitle,
            category,
            notes: "B before",
            location,
            budget,
            savedPlaceId: "sp-b",
            checklist: [{ id: "cb1", text: "B task", done: false }],
          }
        : i
    ),
  }, cells), firstStamp("a"));
  cells.set(`items/${id}/backup`, [{
    title: origTitle,
    category: seed.items[1].category,
    notes: "A stays",
    location: seed.items[1].location,
    budget: seed.items[1].budget,
    original: true,
  }, firstStamp("a")]);

  const loaded = toTrip(cells);
  const edited = editItem(id, { notes: "B after" })(loaded);
  const delta = changesBetween(loaded, edited, cells);
  apply(cells, delta, "000000002-a");

  const next = toTrip(cells).items.find((i) => i.id === id)!;
  assert.equal(next.title, backupTitle);
  assert.equal(next.notes, "B after");
  assert.equal(next.savedPlaceId, "sp-b");
  assert.deepEqual(next.checklist?.map((c) => c.id), ["cb1"]);
  assert.equal(next.backup?.original, true);
  assert.equal(next.backup?.title, origTitle);
  assert.equal(next.backup?.notes, "A stays");
  assert.equal(next.backup?.savedPlaceId, undefined);
  assert.deepEqual(next.backup?.checklist, []);
});
