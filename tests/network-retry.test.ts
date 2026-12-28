import assert from "node:assert/strict";
import test from "node:test";
import { loadCityDetails } from "@/lib/place-details";
import { load as loadTransit } from "@/lib/transit-net";

function makeFakeWindow() {
  const listeners = new Map<string, Array<() => void>>();
  const win = {
    addEventListener(type: string, cb: () => void, opts?: { once?: boolean }) {
      const list = listeners.get(type) ?? [];
      const wrapped = () => {
        if (opts?.once) {
          const cur = listeners.get(type) ?? [];
          const idx = cur.indexOf(wrapped);
          if (idx !== -1) cur.splice(idx, 1);
        }
        cb();
      };
      list.push(wrapped);
      listeners.set(type, list);
    },
    listenerCount(type: string) {
      return (listeners.get(type) ?? []).length;
    },
    dispatch(type: string) {
      const snapshot = [...(listeners.get(type) ?? [])];
      for (const fn of snapshot) fn();
    },
  };
  return win;
}

const flush = () => new Promise((r) => setTimeout(r, 15));

test("transit-net registers one shared online listener and deduplicates parallel fares.json fetches", async () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const originalFetch = globalThis.fetch;
  const fakeWindow = makeFakeWindow();
  const requested: string[] = [];

  (globalThis as { window?: unknown }).window = fakeWindow;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    requested.push(url);
    throw new TypeError("Offline");
  }) as typeof fetch;

  try {
    await Promise.all([loadTransit("seoul"), loadTransit("busan")]);
    assert.equal(fakeWindow.listenerCount("online"), 1);
    const faresRequests = requested.filter((u) => u.endsWith("/transit/fares.json"));
    assert.equal(faresRequests.length, 1);

    // Repeating a failed load while already waiting must not add a second listener
    await loadTransit("seoul");
    assert.equal(fakeWindow.listenerCount("online"), 1);

    // Coming back online retries both failed cities once and re-registers a single listener on repeat failure
    requested.length = 0;
    fakeWindow.dispatch("online");
    await flush();
    assert.ok(requested.some((u) => u.endsWith("/transit/seoul.json")));
    assert.ok(requested.some((u) => u.endsWith("/transit/busan.json")));
    assert.equal(fakeWindow.listenerCount("online"), 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = originalWindow;
  }
});

test("place-details registers one shared online listener across multiple failed cities", async () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const originalFetch = globalThis.fetch;
  const fakeWindow = makeFakeWindow();
  const requested: string[] = [];

  (globalThis as { window?: unknown }).window = fakeWindow;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    requested.push(url);
    throw new TypeError("Offline");
  }) as typeof fetch;

  try {
    await Promise.all([loadCityDetails("kyoto"), loadCityDetails("osaka"), loadCityDetails("tokyo")]);
    assert.equal(fakeWindow.listenerCount("online"), 1);

    await loadCityDetails("kyoto");
    assert.equal(fakeWindow.listenerCount("online"), 1);

    requested.length = 0;
    fakeWindow.dispatch("online");
    await flush();
    assert.deepEqual(
      requested.sort(),
      ["/details/kyoto.json", "/details/osaka.json", "/details/tokyo.json"]
    );
    assert.equal(fakeWindow.listenerCount("online"), 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = originalWindow;
  }
});
