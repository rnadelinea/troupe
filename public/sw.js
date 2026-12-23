// Other apps share this host. Never cache arbitrary URLs or personal trip data.
const root = new URL(self.registration.scope);
const cacheName = "troupe-assets-v1:" + root.pathname;
const revisions = new Map(Object.entries(self.troupeAssets || {}).map(([path, revision]) => {
  const url = new URL(path, root).href;
  return [url, url + "?rev=" + revision];
}));


// The app itself, kept whole: a page is only ever served with the files it was built with.
const shell = self.troupeShell || { version: "dev", files: [] };
const shellPrefix = "troupe-shell-v1:" + root.pathname + ":";
const shellName = shellPrefix + shell.version;
const isStatic = url => url.startsWith(root.href + "_next/static/");

self.addEventListener("install", event => event.waitUntil((async () => {
  await self.skipWaiting();
  const cache = await caches.open(shellName);
  // Unchanged files come from the copy already here
  await Promise.all(shell.files.map(async path => {
    const url = new URL(path, root).href;
    const response = (isStatic(url) && await caches.match(url)) || await fetch(url);
    if (response.ok) await cache.put(url, response);
  }));
  const page = await fetch(root.href, { cache: "no-cache" });
  // Last, so a page is never there without its files
  if (page.ok && !page.redirected) await cache.put(root.href, page);
})().catch(() => {})));
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    await self.clients.claim();
    await caches.delete("troupe-reels-v1:" + root.pathname);
    if (await (await caches.open(shellName)).match(root.href)) {
      const old = (await caches.keys()).filter(name => name.startsWith(shellPrefix) && name !== shellName);
      await Promise.all(old.map(name => caches.delete(name)));
    }
    const cache = await caches.open(cacheName);
    const live = new Set(revisions.values());
    const stale = (await cache.keys()).filter(key => !live.has(key.url));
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
    const response = await fetch(request, { cache: "no-cache" });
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
    event.respondWith(caches.match(request.url).then(hit => hit || fetch(request).then(response => {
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
  event.respondWith(caches.match(root.href).catch(() => null).then(kept => kept || fetch(request)).catch(() => new Response(`<!doctype html>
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
