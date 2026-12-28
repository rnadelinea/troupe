import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const ROOT = "https://host.test/troupe/";
const source = readFileSync("public/sw.js", "utf8");
type Site = Map<string, string>;
type Stores = Map<string, Map<string, Response>>;
const at = (path: string) => new URL(path, ROOT).href;
const versionOf = (page: string) => createHash("sha256").update(page).digest("hex").slice(0, 16);

/** The worker of one version, on a phone that keeps `stores` between versions. Without a site there's no connection */
function worker(stores: Stores, site: Site | null, shell: { version: string; files: string[]; later: string[] }, assets: Record<string, string> = {}) {
  const asked: string[] = [];
  const on: Record<string, (event: unknown) => void> = {};
  const store = (name: string) => {
    const kept = stores.get(name) ?? new Map<string, Response>();
    stores.set(name, kept);
    return {
      put: async (url: string, response: Response) => void kept.set(url, response.clone()),
      match: async (url: string) => kept.get(url)?.clone(),
      keys: async () => [...kept.keys()].map((url) => ({ url })),
      delete: async (key: { url: string }) => kept.delete(key.url),
    };
  };
  const caches = {
    open: async (name: string) => store(name),
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
    match: async (url: string, options?: { cacheName: string }) => {
      const names = options ? [options.cacheName] : [...stores.keys()];
      return names.map((name) => stores.get(name)?.get(url)).find(Boolean)?.clone();
    },
  };
  const fetched = async (to: string | { url: string }) => {
    const url = typeof to === "string" ? to : to.url;
    asked.push(url);
    if (!site) throw new TypeError("No connection");
    const body = site.get(url);
    return new Response(body ?? "missing", { status: body === undefined ? 404 : 200 });
  };
  const self = {
    caches,
    registration: { scope: ROOT },
    troupeAssets: assets,
    troupeShell: shell,
    troupePhotosOrigin: "https://photos.test",
    addEventListener: (type: string, run: (event: unknown) => void) => { on[type] = run; },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  };
  runInNewContext(source, { self, caches, fetch: fetched, crypto, Response, Headers, URL, Uint8Array });
  const wait = async (type: string) => {
    let work: Promise<unknown> | undefined;
    on[type]({ waitUntil: (p: Promise<unknown>) => { work = p; } });
    await work;
  };
  const get = async (path: string, mode = "cors", destination = ""): Promise<string | undefined> => {
    let answer: Promise<Response> | undefined;
    let kept: Promise<unknown> | undefined;
    on.fetch({
      request: { url: at(path), method: "GET", mode, destination, headers: new Headers() },
      respondWith: (p: Promise<Response>) => { answer = p; },
      waitUntil: (p: Promise<unknown>) => { kept = p; },
    });
    if (!answer) return undefined;
    const text = await (await answer).text();
    await kept;
    return text;
  };
  return { asked, install: () => wait("install"), activate: () => wait("activate"), get };
}

const chunk = (name: string) => `_next/static/chunks/${name}.js`;
function version(page: string, files: string[], later: string[]) {
  const site: Site = new Map([[ROOT, page], ...[...files, ...later].map((f): [string, string] => [at(f), f])]);
  return { site, shell: { version: versionOf(page), files, later } };
}
const one = version("page one", [chunk("app-1"), chunk("same")], [chunk("map"), chunk("pdf")]);
const two = version("page two", [chunk("app-2"), chunk("same")], [chunk("map"), chunk("pdf")]);

async function phoneOnOne() {
  const stores: Stores = new Map();
  const first = worker(stores, one.site, one.shell);
  await first.install();
  await first.activate();
  await first.get(chunk("map"));
  return stores;
}

test("an update fetches only what changed and keeps large parts that were used", async () => {
  const stores = await phoneOnOne();
  const next = worker(stores, two.site, two.shell);
  await next.install();
  await next.activate();
  assert.deepEqual(next.asked, [at(chunk("app-2")), ROOT]);
  two.site.delete(at(chunk("map")));
  assert.equal(await next.get(chunk("map")), chunk("map"));
  two.site.set(at(chunk("map")), chunk("map"));
  assert.equal(await next.get("", "navigate"), "page two");
  // An app still open on the last version finds its files
  assert.equal(await next.get(chunk("app-1")), chunk("app-1"));
});

test("a missing file or a late page fails the update and leaves the version there whole", async () => {
  for (const site of [
    new Map([...two.site].filter(([url]) => !url.includes("app-2"))),
    new Map(two.site).set(ROOT, "page one"),
  ]) {
    const stores = await phoneOnOne();
    await assert.rejects(worker(stores, site, two.shell).install());
    const still = worker(stores, new Map(), one.shell);
    assert.equal(await still.get("", "navigate"), "page one");
    assert.equal(await still.get(chunk("app-1")), chunk("app-1"));
    // It succeeds once the host has caught up, and clears up after itself
    const again = worker(stores, two.site, two.shell);
    await again.install();
    await again.activate();
    assert.equal(await again.get("", "navigate"), "page two");
  }
});

const city = (slug: string) => `details/${slug}.json`;
const withCities = (site: Site, say: string) =>
  new Map([...site, ...["kyoto", "paris"].map((slug): [string, string] => [at(city(slug)), `${slug} ${say}`])]);
const revs = (rev: string) => ({ [city("kyoto")]: rev, [city("paris")]: rev });

test("an update brings the cities a phone has used along, and only those", async () => {
  const stores: Stores = new Map();
  const first = worker(stores, withCities(one.site, "old"), one.shell, revs("1"));
  await first.install();
  await first.activate();
  assert.equal(await first.get(city("kyoto")), "kyoto old");
  const next = worker(stores, withCities(two.site, "new"), two.shell, revs("2"));
  await next.install();
  await next.activate();
  assert.ok(!next.asked.includes(at(city("paris"))));
  const offline = worker(stores, new Map(), two.shell, revs("2"));
  assert.equal(await offline.get(city("kyoto")), "kyoto new");
  assert.deepEqual(offline.asked, []);
});

test("a city that couldn't be updated keeps its last copy for when there's no connection", async () => {
  const stores: Stores = new Map();
  const first = worker(stores, withCities(one.site, "old"), one.shell, revs("1"));
  await first.install();
  await first.activate();
  await first.get(city("kyoto"));
  const next = worker(stores, two.site, two.shell, revs("2"));
  await next.install();
  await next.activate();
  assert.equal(await worker(stores, null, two.shell, revs("2")).get(city("kyoto")), "kyoto old");
  // The old copy isn't mistaken for the new one
  assert.equal(await worker(stores, withCities(two.site, "new"), two.shell, revs("2")).get(city("kyoto")), "kyoto new");
});

test("a phone from before cities had their own files gets them all with the update", async () => {
  const stores = await phoneOnOne();
  const next = worker(stores, withCities(two.site, "new"), two.shell, revs("2"));
  await next.install();
  await next.activate();
  assert.equal(await worker(stores, null, two.shell, revs("2")).get(city("paris")), "paris new");
});

const photo = "https://photos.test/v1/photos/places/kyoto-gion.webp";
const see = (from: ReturnType<typeof worker>) => from.get(photo, "no-cors", "image");

test("a photo seen before is there at once, with or without a connection", async () => {
  const stores: Stores = new Map();
  const first = worker(stores, new Map([[photo, "gion"]]), one.shell);
  assert.equal(await see(first), "gion");
  assert.equal(await see(first), "gion");
  assert.deepEqual(first.asked, [photo]);
  assert.equal(await see(worker(stores, null, two.shell)), "gion");
});

test("a downloaded trip's photos are used without asking for them again", async () => {
  const stores: Stores = new Map();
  const phone = worker(stores, null, one.shell);
  await assert.rejects(see(phone));
  // Downloaded while the worker is running
  stores.set("troupe-pack-v1:/troupe:trip-x", new Map([
    ["/troupe/__trip_media__", Response.json({ files: [{ path: "places/kyoto-gion.webp", version: "abc" }] })],
    [at("places/kyoto-gion.webp?v=abc"), new Response("saved gion")],
  ]));
  assert.equal(await see(phone), "saved gion");
  const online = worker(stores, new Map([[photo, "gion"]]), one.shell);
  assert.equal(await see(online), "saved gion");
  assert.deepEqual(online.asked, []);
  // Kept with the others seen, which Safari opens far sooner than a whole trip
  stores.delete("troupe-pack-v1:/troupe:trip-x");
  assert.equal(await see(worker(stores, null, one.shell)), "saved gion");
});

test("a photo that couldn't be loaded isn't kept", async () => {
  const stores: Stores = new Map();
  assert.equal(await see(worker(stores, new Map(), one.shell)), "missing");
  assert.equal(await see(worker(stores, new Map([[photo, "gion"]]), one.shell)), "gion");
});

test("photos from another origin are ignored", async () => {
  const stores: Stores = new Map();
  const other = "https://other.test/v1/photos/places/kyoto-gion.webp";
  const sw = worker(stores, new Map([[other, "other"], [photo, "gion"]]), one.shell);
  assert.equal(await sw.get(other, "no-cors", "image"), undefined);
  assert.equal(await sw.get(photo, "no-cors", "image"), "gion");
  assert.deepEqual(sw.asked, [photo]);
});

test("offline fallback page does not mention Tailscale", async () => {
  const stores: Stores = new Map();
  const html = await worker(stores, null, one.shell).get("", "navigate");
  assert.ok(html && html.includes("Check your internet connection."));
  assert.ok(!html.includes("Tailscale"));
});
