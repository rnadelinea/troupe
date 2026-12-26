// Other apps share this host. Never cache arbitrary URLs or personal trip data.
const root = new URL(self.registration.scope);
const cacheName = "troupe-assets-v1:" + root.pathname;
const revisions = new Map(Object.entries(self.troupeAssets || {}).map(([path, revision]) => {
  const url = new URL(path, root).href;
  return [url, url + "?rev=" + revision];
}));
const pathOf = key => key.split("?rev=")[0];


// The app itself, kept whole: a page is only ever served with the files it was built with.
const shell = self.troupeShell || { version: "dev", files: [], later: [] };
const shellPrefix = "troupe-shell-v1:" + root.pathname + ":";
const shellName = shellPrefix + shell.version;
const isStatic = url => url.startsWith(root.href + "_next/static/");
/** From this version's files, or else from any other copy on the device */
const kept = async url =>
  (await caches.match(url, { cacheName: shellName })) || caches.match(url);

/** Cities this phone has used are brought up to date with the app, so its trips stay whole without a connection */
async function refreshCities() {
  const cache = await caches.open(cacheName);
  const have = new Set((await cache.keys()).map(key => key.url));
  const used = new Set([...have].map(pathOf));
  const isDetails = url => url.startsWith(root.href + "details/");
  // Photos and closing days used to be inside the app. A phone coming from then gets every city's once
  const before = ![...used].some(isDetails) &&
    (await caches.keys()).some(name => name.startsWith(shellPrefix) && name !== shellName);
  await Promise.all([...revisions].map(async ([url, key]) => {
    if (have.has(key) || !(used.has(url) || (before && isDetails(url)))) return;
    const response = await fetch(url, { cache: "no-cache" });
    if (response.ok) await cache.put(key, response);
  }));
}

async function pageOf(version) {
  const page = await fetch(root.href, { cache: "no-cache" });
  if (!page.ok || page.redirected) throw new Error("No page");
  if (version === "dev") return page;
  // Just after a deploy the host may still hand out the last page, whose files are gone
  const hash = await crypto.subtle.digest("SHA-256", await page.clone().arrayBuffer());
  const hex = [...new Uint8Array(hash)].map(n => n.toString(16).padStart(2, "0")).join("");
  if (!hex.startsWith(version)) throw new Error("Not this version's page");
  return page;
}

// If any part fails the install fails: the version already here carries on, and the browser
// tries again the next time the app opens, with what did arrive.
self.addEventListener("install", event => event.waitUntil((async () => {
  const cache = await caches.open(shellName);
  // Unchanged files come from the copy already here
  await Promise.all(shell.files.map(async path => {
    const url = new URL(path, root).href;
    const response = (isStatic(url) && await kept(url)) || await fetch(url);
    if (!response.ok) throw new Error("Missing " + path);
    await cache.put(url, response);
  }));
  // Large parts, such as the map, are only fetched when used. Ones used before come along
  await Promise.all(shell.later.map(async path => {
    const url = new URL(path, root).href;
    const used = await caches.match(url);
    if (used) await cache.put(url, used);
  })).catch(() => {});
  await refreshCities().catch(() => {});
  // Last, so a page is never there without its files
  await cache.put(root.href, await pageOf(shell.version));
  await self.skipWaiting();
})()));
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    await self.clients.claim();
    await caches.delete("troupe-reels-v1:" + root.pathname);
    // The version before this one stays: an app still open on it has parts left to load
    let before;
    const old = (await caches.keys()).filter(name => name.startsWith(shellPrefix) && name !== shellName);
    for (const name of old.reverse()) {
      if (!before && await caches.match(root.href, { cacheName: name })) before = name;
      else await caches.delete(name);
    }
    const cache = await caches.open(cacheName);
    const live = new Set(revisions.values());
    const keys = await cache.keys();
    const have = new Set(keys.map(key => key.url));
    // An old copy goes once the new one is here
    const stale = keys.filter(({ url }) => {
      const now = revisions.get(pathOf(url));
      return !live.has(url) && (!now || have.has(now));
    });
    await Promise.all(stale.map(key => cache.delete(key)));
  })().catch(() => {}));
});

function serveAsset(event, key) {
  const request = event.request;
  const result = (async () => {
    const cache = await caches.open(cacheName).catch(() => null);
    if (cache && request.cache !== "reload" && request.cache !== "no-cache") {
      const hit = await cache.match(key).catch(() => null);
      if (hit) return { response: hit };
    }
    // Revalidate older HTTP-cache entries before storing a new revision.
    let response;
    try {
      response = await fetch(request, { cache: "no-cache" });
    } catch (error) {
      // No connection: the copy from the last version is better than none
      const older = cache && (await cache.keys()).find(({ url }) => pathOf(url) === request.url);
      const copy = older && await cache.match(older.url);
      if (!copy) throw error;
      return { response: copy };
    }
    if (!cache || response.status !== 200 || response.redirected ||
        /no-store/i.test(response.headers.get("Cache-Control") || "")) return { response };
    return { response, write: cache.put(key, response.clone()).catch(() => {}) };
  })();
  event.respondWith(result.then(({ response }) => response));
  event.waitUntil(result.then(({ write }) => write).catch(() => {}));
}

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const key = revisions.get(request.url);
  if (key && "caches" in self && request.cache !== "no-store" && !request.headers.has("range") &&
      !request.headers.has("authorization")) return serveAsset(event, key);
  if (isStatic(request.url) && !request.headers.has("range")) {
    // Named by their contents, so a kept copy is always right
    event.respondWith(kept(request.url).catch(() => null).then(hit => hit || fetch(request).then(response => {
      if (response.status === 200) {
        const copy = response.clone();
        event.waitUntil(caches.open(shellName).then(cache => cache.put(request.url, copy)).catch(() => {}));
      }
      return response;
    })));
    return;
  }
  if (request.mode !== "navigate") return;
  const url = new URL(request.url);
  if (url.origin !== root.origin ||
      (url.pathname !== root.pathname && url.pathname !== root.pathname + "index.html")) return;

  // Opens at once from the kept copy. A newer version is fetched behind it.
  event.respondWith(kept(root.href).catch(() => null).then(page => page || fetch(request)).catch(() => new Response(`<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Troupe</title>
<style>
body{margin:0;background:#192e4b;color:#fff;font:16px/1.45 system-ui;display:grid;place-items:center;min-height:100dvh;text-align:center}
main{padding:24px}h1{font-size:24px}p{color:#d6e1f0}button{border:0;border-radius:24px;padding:12px 24px;font:inherit;color:#192e4b;background:#fff}
</style>
<main><h1>Can’t reach Troupe</h1><p>Check your internet and Tailscale connections.</p>
<button onclick="location.reload()">Try again</button></main>
</html>`, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } })));
});
