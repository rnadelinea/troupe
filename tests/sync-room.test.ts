import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { SEED_TRIPS } from "@/data/seed";
import type { SavedRoom } from "@/lib/sync/store";
import type { Trip } from "@/types/trip";

// room.ts uses extensionless relative imports ("./cells", "./store") that Node needs mapped to ".ts".
registerHooks({
  resolve(specifier, context, next) {
    if ((specifier === "./cells" || specifier === "./store") && context.parentURL?.endsWith("/src/lib/sync/room.ts")) {
      return next(new URL(`${specifier}.ts`, context.parentURL).href, context);
    }
    return next(specifier, context);
  },
});

type StoreMap = Map<string, Map<string, unknown>>;

function installBrowserMocks() {
  const dbs: Record<string, StoreMap> = {};
  let loadGate: Promise<void> | null = null;
  let saveCount = 0;

  const getStore = (dbName: string, storeName: string) => {
    const db = (dbs[dbName] ??= new Map());
    let store = db.get(storeName);
    if (!store) db.set(storeName, (store = new Map()));
    return store;
  };

  const makeReq = <T>(run: () => Promise<T> | T, tx: Record<string, unknown>) => {
    const req: Record<string, unknown> = { result: undefined };
    void (async () => {
      try {
        req.result = await run();
        (req.onsuccess as (() => void) | undefined)?.();
        (tx.oncomplete as (() => void) | undefined)?.();
      } catch {
        (req.onerror as (() => void) | undefined)?.();
        (tx.onerror as (() => void) | undefined)?.();
      }
    })();
    return req;
  };

  const fakeIndexedDB = {
    open(dbName: string) {
      const req: Record<string, unknown> = {};
      queueMicrotask(() => {
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore(name: string) {
            getStore(dbName, name);
          },
          onclose: null,
          onversionchange: null,
          close() {},
          transaction(storeName: string) {
            const store = getStore(dbName, storeName);
            const tx: Record<string, unknown> = {
              objectStore() {
                return {
                  get(key: string) {
                    return makeReq(async () => {
                      if (dbName === "troupe_sync_v1" && loadGate) await loadGate;
                      return store.get(key);
                    }, tx);
                  },
                  getAll() {
                    return makeReq(() => [...store.values()], tx);
                  },
                  put(value: unknown, key?: string) {
                    if (dbName === "troupe_sync_v1") saveCount += 1;
                    const entryKey = key ?? (value as { key?: string }).key;
                    return makeReq(() => {
                      if (entryKey !== undefined) store.set(entryKey, structuredClone(value));
                      return entryKey;
                    }, tx);
                  },
                  delete(key: string) {
                    return makeReq(() => {
                      store.delete(key);
                      return undefined;
                    }, tx);
                  },
                };
              },
            };
            return tx;
          },
        };
        req.result = db;
        (req.onupgradeneeded as (() => void) | undefined)?.();
        (req.onsuccess as (() => void) | undefined)?.();
      });
      return req;
    },
  };

  const sources: FakeEventSource[] = [];
  class FakeEventSource {
    static CLOSED = 2;
    readyState = 1;
    url: string;
    onmessage: ((event: { data: string }) => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(url: string) {
      this.url = url;
      sources.push(this);
    }
    close() {
      this.readyState = FakeEventSource.CLOSED;
    }
  }

  const fakeDoc = {
    documentElement: { dataset: {} as Record<string, string> },
    activeElement: null,
    querySelector: () => null,
    addEventListener: () => {},
  };

  const storage = new Map<string, string>();
  const fakeLocalStorage = {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => { storage.set(k, v); },
  };

  Object.defineProperty(globalThis, "indexedDB", { configurable: true, writable: true, value: fakeIndexedDB });
  Object.defineProperty(globalThis, "EventSource", { configurable: true, writable: true, value: FakeEventSource });
  Object.defineProperty(globalThis, "document", { configurable: true, writable: true, value: fakeDoc });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: fakeLocalStorage });

  return {
    getStore,
    sources,
    setLoadGate: (gate: Promise<void> | null) => { loadGate = gate; },
    getSaveCount: () => saveCount,
    resetSaveCount: () => { saveCount = 0; },
  };
}

const env = installBrowserMocks();
const { Room } = await import("@/lib/sync/room");
const { apply, changesBetween, firstStamp } = await import("@/lib/sync/cells");

const tick = (ms = 25) => new Promise((done) => setTimeout(done, ms));

const makeTrip = (syncKey: string, extra: Partial<Trip> = {}): Trip => {
  const base = structuredClone(SEED_TRIPS[0]);
  return { ...base, id: `trip-${syncKey.slice(0, 6)}`, syncKey, ...extra };
};

test("Room.sendPhotos retries photos with missing local data later and aborts cleanly after close", async () => {
  const key = "AAAAAAAAAAAAAAAAAAAAAAAAAA";
  const photo = {
    id: "img-retry",
    label: "Pass",
    mimeType: "image/webp" as const,
    width: 10,
    height: 10,
    sizeBytes: 4,
    uploadedBy: "u1",
    uploadedAt: "2026-01-01T00:00:00.000Z",
  };
  const trip = makeTrip(key, {
    details: { ...SEED_TRIPS[0].details, bookingScreenshots: [photo] },
  });

  const uploaded: string[] = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === "PUT" && url.includes("/photos/")) {
      uploaded.push(url);
      return new Response("{}", { status: 200 });
    }
    return new Response(JSON.stringify({ epoch: "e1", rev: 1, cells: [] }), { status: 200 });
  }) as typeof fetch;

  try {
    const room = new Room({
      trip,
      current: () => trip,
      onTrip: () => {},
      onStatus: () => {},
      onGone: () => {},
      isOut: () => false,
      onOut: () => {},
    });
    await tick();
    // Photo data wasn't in local storage yet, so nothing uploaded and not marked sent
    assert.equal(uploaded.length, 0);
    const savedBefore = env.getStore("troupe_sync_v1", "rooms").get(key) as SavedRoom;
    assert.equal(savedBefore.photos.includes("img-retry"), false);

    // Now the image finishes saving locally; next sync must retry and upload it
    env.getStore("troupe_images_v1", "images").set(`${trip.id}::img-retry`, "data:image/webp;base64,AAAA");
    await room.sync();
    await tick();
    assert.equal(uploaded.length, 1);
    const savedAfter = env.getStore("troupe_sync_v1", "rooms").get(key) as SavedRoom;
    assert.equal(savedAfter.photos.includes("img-retry"), true);
    room.close();

    // Closing while sendPhotos is awaiting fetch must not mark the photo or save
    const key2 = "BBBBBBBBBBBBBBBBBBBBBBBBBB";
    const trip2 = makeTrip(key2, {
      details: { ...SEED_TRIPS[0].details, bookingScreenshots: [{ ...photo, id: "img-close", localDataUrl: "data:image/webp;base64,CCCC" }] },
    });
    let releasePut = () => {};
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "PUT" && url.includes("/photos/")) {
        await new Promise<void>((r) => { releasePut = r; });
        return new Response("{}", { status: 200 });
      }
      return new Response(JSON.stringify({ epoch: "e2", rev: 1, cells: [] }), { status: 200 });
    }) as typeof fetch;

    const room2 = new Room({
      trip: trip2,
      current: () => trip2,
      onTrip: () => {},
      onStatus: () => {},
      onGone: () => {},
      isOut: () => false,
      onOut: () => {},
    });
    await tick();
    const savesBeforeClose = env.getSaveCount();
    room2.close();
    releasePut();
    await tick();
    assert.equal(env.getSaveCount(), savesBeforeClose, "no save after close");
    const saved2 = env.getStore("troupe_sync_v1", "rooms").get(key2) as SavedRoom;
    assert.equal(saved2.photos.includes("img-close"), false, "closed room must not record photo as sent");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("SSE onerror preserves exponential backoff when already offline", async () => {
  const key = "CCCCCCCCCCCCCCCCCCCCCCCCCC";
  const trip = makeTrip(key);
  let online = true;
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    if (!online) throw new Error("network down");
    return new Response(JSON.stringify({ epoch: "e1", rev: 1, cells: [] }), { status: 200 });
  }) as typeof fetch;

  const origSetTimeout = globalThis.setTimeout;
  const delays: number[] = [];
  globalThis.setTimeout = ((fn: TimerHandler, ms?: number, ...args: unknown[]) => {
    if (typeof ms === "number") delays.push(ms);
    return origSetTimeout(fn, ms, ...args);
  }) as typeof setTimeout;

  try {
    const room = new Room({
      trip,
      current: () => trip,
      onTrip: () => {},
      onStatus: () => {},
      onGone: () => {},
      isOut: () => false,
      onOut: () => {},
    });
    await tick();
    room.listen("m1");
    const stream = env.sources.at(-1)!;
    assert.ok(stream);

    // Go offline via a failed sync so backoff starts (fails = 1)
    online = false;
    await room.sync();
    delays.length = 0;

    // Repeated SSE errors while offline must NOT schedule the 1500ms shortcut timer
    stream.onerror?.();
    stream.onerror?.();
    assert.equal(delays.includes(1500), false, `expected no 1500ms timer, got ${JSON.stringify(delays)}`);
    room.close();
  } finally {
    globalThis.setTimeout = origSetTimeout;
    globalThis.fetch = origFetch;
  }
});

test("Room.leave before start() finishes preserves hydrated pending cells and leave edit", async () => {
  const key = "DDDDDDDDDDDDDDDDDDDDDDDDDD";
  const trip = makeTrip(key);
  const existingCells = new Map<string, [unknown, string]>();
  apply(existingCells, changesBetween(null, trip, existingCells), firstStamp("a"));
  existingCells.set("title", ["Pending Hydrated Title", "000000009-a"]);

  env.getStore("troupe_sync_v1", "rooms").set(key, {
    key,
    epoch: "e-hydrated",
    rev: 4,
    cells: [...existingCells],
    unsent: ["title"],
    photos: [],
  } satisfies SavedRoom);

  const postedBodies: Array<{ epoch: string | null; since: number; cells: Array<[string, [unknown, string]]> }> = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    if (String(input).endsWith(`/api/sync/${key}`) && init?.method === "POST") {
      postedBodies.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ epoch: "e-hydrated", rev: 5, cells: [] }), { status: 200 });
    }
    return new Response("{}", { status: 200 });
  }) as typeof fetch;

  let releaseLoad = () => {};
  env.setLoadGate(new Promise<void>((r) => { releaseLoad = r; }));

  try {
    const room = new Room({
      trip,
      current: () => trip,
      onTrip: () => {},
      onStatus: () => {},
      onGone: () => {},
      isOut: () => false,
      onOut: () => {},
    });

    // Leave immediately before start() finishes reading IndexedDB
    const last = {
      ...trip,
      details: { ...trip.details, generalNotes: "Left note" },
    };
    room.leave(last, true);
    releaseLoad();
    env.setLoadGate(null);
    await tick(60);

    assert.equal(postedBodies.length, 1);
    const body = postedBodies[0];
    assert.equal(body.epoch, "e-hydrated");
    assert.equal(body.since, 4);
    const sentPaths = new Set(body.cells.map(([p]) => p));
    assert.ok(sentPaths.has("title"), "preserved hydrated unsent cell");
    assert.ok(sentPaths.has("details/generalNotes"), "included leave edit");
    assert.ok(sentPaths.has("gone"), "included GONE tombstone");
    const sentMap = new Map(body.cells);
    assert.equal(sentMap.get("title")?.[0], "Pending Hydrated Title");
    assert.equal(sentMap.get("details/generalNotes")?.[0], "Left note");
  } finally {
    env.setLoadGate(null);
    globalThis.fetch = origFetch;
  }
});

test("Room.sync discards exchange responses after close/leave without clearing unsent or saving", async () => {
  const key = "EEEEEEEEEEEEEEEEEEEEEEEEEE";
  const trip = makeTrip(key);
  let releaseExchange = () => {};
  const origFetch = globalThis.fetch;
  let postCount = 0;
  globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
    if (init?.method === "POST") {
      postCount += 1;
      if (postCount === 2) {
        await new Promise<void>((r) => { releaseExchange = r; });
        return new Response(JSON.stringify({ epoch: "e1", rev: 2, cells: [] }), { status: 200 });
      }
    }
    return new Response(JSON.stringify({ epoch: "e1", rev: 1, cells: [] }), { status: 200 });
  }) as typeof fetch;

  try {
    const room = new Room({
      trip,
      current: () => trip,
      onTrip: () => {},
      onStatus: () => {},
      onGone: () => {},
      isOut: () => false,
      onOut: () => {},
    });
    await tick();
    // Queue a local edit so unsent is non-empty when the second sync flies
    const editedTrip = { ...trip, title: "Unsent Edit" };
    room.edited(editedTrip);
    const syncing = room.sync();
    await tick(10);
    const savedBeforeClose = env.getSaveCount();
    const unsentBeforeClose = (env.getStore("troupe_sync_v1", "rooms").get(key) as SavedRoom).unsent;
    assert.ok(unsentBeforeClose.includes("title"));

    room.close();
    releaseExchange();
    await syncing;
    await tick(10);
    assert.equal(env.getSaveCount(), savedBeforeClose, "sync must not save after close");
    const unsentAfterClose = (env.getStore("troupe_sync_v1", "rooms").get(key) as SavedRoom).unsent;
    assert.ok(unsentAfterClose.includes("title"), "sync must not clear unsent after close");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("SSE onmessage hides online list until room status is live", async () => {
  const key = "FFFFFFFFFFFFFFFFFFFFFFFFFF";
  const trip = makeTrip(key);
  const statuses: Array<[string, string[]]> = [];
  let releaseSync = () => {};
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    await new Promise<void>((r) => { releaseSync = r; });
    return new Response(JSON.stringify({ epoch: "e1", rev: 1, cells: [] }), { status: 200 });
  }) as typeof fetch;

  try {
    const room = new Room({
      trip,
      current: () => trip,
      onTrip: () => {},
      onStatus: (status, online) => statuses.push([status, [...online]]),
      onGone: () => {},
      isOut: () => false,
      onOut: () => {},
    });
    await tick();
    room.listen("m1");
    const stream = env.sources.at(-1)!;
    assert.ok(stream);

    // Status is still "connecting" while initial sync is in flight
    stream.onmessage?.({ data: JSON.stringify({ epoch: "e1", rev: 1, online: ["m1", "m2"] }) });
    assert.deepEqual(statuses.at(-1), ["connecting", []]);

    // Once sync finishes and status becomes "live", online members are emitted
    releaseSync();
    await tick(30);
    assert.deepEqual(statuses.at(-1), ["live", ["m1", "m2"]]);
    stream.onmessage?.({ data: JSON.stringify({ epoch: "e1", rev: 1, online: ["m1"] }) });
    assert.deepEqual(statuses.at(-1), ["live", ["m1"]]);
    room.close();
  } finally {
    globalThis.fetch = origFetch;
  }
});
