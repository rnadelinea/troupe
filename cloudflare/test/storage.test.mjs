// Runs the real Worker in Cloudflare's local runtime. Google and Firestore are stood in for.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { convertV4MiniflareOptions, Miniflare, Response } from "miniflare";

const ORIGIN = "https://rnadelinea.github.io";
const members = { "trip-a": ["ann", "ben"], "trip-b": ["ann"] };
let mf, keys, stranger, jwks, db, asked = 0;
const visited = [];

const token = (uid, { key = keys.privateKey, google = true, aud = "troupe-trip-planner", exp = "1h" } = {}) =>
  new SignJWT({ firebase: { identities: google ? { "google.com": ["1"] } : {} } })
    .setProtectedHeader({ alg: "RS256", kid: "k1" }).setSubject(uid).setIssuedAt()
    .setIssuer("https://securetoken.google.com/troupe-trip-planner").setAudience(aud)
    .setExpirationTime(exp).sign(key);

/** Instagram, TikTok and Facebook, as far as the lookup sees them */
function otherApp(url) {
  visited.push(url.hostname);
  const go = (to) => new Response(null, { status: 302, headers: { Location: to } });
  const page = (html) => new Response(html.startsWith("<body") ? html : "<p>filler</p>".repeat(20_000) + html);
  if (url.pathname === "/api/v1/oembed/") {
    if (url.searchParams.get("url").includes("SignInPage1")) return new Response("<html>Log in</html>");
    return Response.json({ title: "Snowy Kyoto ❄️\n#kyoto" });
  }
  if (url.hostname === "vt.tiktok.com") return go(url.pathname.includes("evil") ? "https://evil.test/x" : "https://www.tiktok.com/@ann.b/video/7498855915282615582?_r=1");
  if (url.pathname.startsWith("/@")) return page(url.pathname.endsWith("7000000000000000001") ? '"webapp.video-detail":{"statusCode":10204,"statusMsg":"no"}' : '"webapp.video-detail":{"itemInfo":{"itemStruct":{"id":"7498855915282615582","desc":"Say \\"hi\\" to \\u4eac\\u90fd","video":{"cover":"https:\\u002F\\u002Fp16-sign.tiktokcdn-eu.com\\u002Fa.image?x=1"}}');
  if (/tiktokcdn-eu|fbcdn/.test(url.hostname)) return new Response("JPEG", { headers: { "Content-Type": "image/jpeg" } });
  if (url.pathname === "/share/v/signin1/") return go("https://www.facebook.com/login/?next=" + encodeURIComponent("https://www.facebook.com/reel/3786848554824562/?x=1"));
  if (url.pathname === "/share/v/plain12/") return new Response('<html><head><meta property="og:url" content="https://www.facebook.com/a/videos/b-c/3786848554824562/" /></head></html>');
  if (url.pathname === "/share/r/1ABCdefGhi/") return go("/reel/3786848554824562/?rdid=x");
  if (url.pathname === "/share/r/loop123/") return go("/share/r/loop123/");
  if (url.pathname === "/plugins/video.php") return page('<body class="a"><img class="x" src="https://scontent.a.fna.fbcdn.net/v/t39.1/me.jpg"><img class="y" src="https://scontent.a.fna.fbcdn.net/v/t15.1/v.jpg?a=1&amp;b=2"><div data-testid="post_message" class="a" data-ft="&#123;"><div><p>Lights &amp; snow <span><span>\u{1F384}</span></span></p><p>Second</p></div></div><p>1.3K</p>');
  return new Response("", { status: 404 });
}

before(async () => {
  keys = await generateKeyPair("RS256");
  stranger = await generateKeyPair("RS256");
  jwks = { keys: [{ ...(await exportJWK(keys.publicKey)), kid: "k1", alg: "RS256" }] };
  const bundled = async (file) => (await build({
    entryPoints: [fileURLToPath(new URL("../src/" + file, import.meta.url))],
    bundle: true, write: false, format: "esm", target: "es2022", conditions: ["workerd"],
  })).outputFiles[0].text;
  mf = new Miniflare(convertV4MiniflareOptions({ workers: [{
    name: "storage",
    modules: true,
    script: await bundled("index.ts"),
    compatibilityDate: "2026-01-01",
    r2Buckets: ["MEDIA"],
    d1Databases: ["LEDGER"],
    serviceBindings: { REELS: "reels" },
    bindings: {
      ADMIN_TOKEN: "test-admin", FIREBASE_PROJECT_ID: "troupe-trip-planner",
      ALLOWED_ORIGINS: ORIGIN + ",http://localhost:3000",
      MAX_TOTAL_BYTES: "1000", MAX_USER_BYTES: "500", MAX_WRITES_PER_MONTH: "40", MAX_USER_WRITES_PER_DAY: "30", MAX_USER_REELS_PER_DAY: "12",
    },
    outboundService(request) {
      const url = new URL(request.url);
      if (url.hostname === "www.googleapis.com") return Response.json(jwks);
      assert.equal(url.hostname, "firestore.googleapis.com", "the other apps are only asked from near Tokyo");
      const trip = url.pathname.split("/").pop();
      const jwt = request.headers.get("Authorization").slice(7);
      const uid = JSON.parse(Buffer.from(jwt.split(".")[1], "base64url")).sub;
      asked += 1;
      if (!members[trip]?.includes(uid)) return new Response("{}", { status: 403 });
      return Response.json({ fields: { ownerUid: { stringValue: members[trip][0] } } });
    },
  }, {
    name: "reels",
    modules: true,
    script: await bundled("reels.ts"),
    compatibilityDate: "2026-01-01",
    outboundService: (request) => otherApp(new URL(request.url)),
  }] }));
  db = await mf.getD1Database("LEDGER");
  const folder = new URL("../migrations/", import.meta.url);
  const sql = readdirSync(folder).sort().map((name) => readFileSync(new URL(name, folder), "utf8")).join("\n")
    .replace(/^--.*$/gm, "").replaceAll("\r", "");
  for (const part of sql.split(/;\s*\n\s*\n/)) if (part.trim()) await db.prepare(part).run();
});
after(() => mf?.dispose());

const call = (method, path, auth, { size, type = "image/webp", origin = ORIGIN, headers } = {}) =>
  mf.dispatchFetch("https://storage.test/v1/" + path, {
    method,
    headers: { ...(auth && { Authorization: "Bearer " + auth }), Origin: origin, ...headers, ...(size && { "Content-Type": type }) },
    ...(size && { body: new Uint8Array(size).fill(7) }),
  });
const status = async (...args) => { const r = await call(...args); await r.arrayBuffer(); return r.status; };
const amount = async (scope) => (await db.prepare("SELECT amount FROM usage WHERE scope = ?").bind(scope).first())?.amount ?? 0;

test("someone in the trip can store, read and delete a photo", async () => {
  const [ann, ben] = [await token("ann"), await token("ben")];
  assert.equal(await status("PUT", "trips/trip-a/images/p1", ann, { size: 100 }), 201);
  const got = await call("GET", "trips/trip-a/images/p1", ben);
  assert.equal(got.status, 200);
  assert.equal(got.headers.get("content-type"), "image/webp");
  assert.equal(got.headers.get("access-control-allow-origin"), ORIGIN);
  assert.equal((await got.arrayBuffer()).byteLength, 100);
  assert.equal(await status("PUT", "trips/trip-a/images/p1", ben, { size: 50 }), 409, "never overwritten");
  assert.equal(await amount("all"), 100);
  assert.equal(await status("DELETE", "trips/trip-a/images/p1", ben), 204);
  assert.equal(await amount("all"), 0);
  assert.equal(await amount("user:ann"), 0);
  assert.equal(await status("GET", "trips/trip-a/images/p1", ann), 404);
});

test("everyone else is refused", async () => {
  const path = "trips/trip-b/images/p1";
  assert.equal(await status("GET", path), 401);
  assert.equal(await status("GET", path, await token("ben")), 403);
  assert.equal(await status("DELETE", "trips/trip-b", await token("ben")), 403);
  assert.equal(await status("GET", path, await token("ann", { google: false })), 401);
  assert.equal(await status("GET", path, await token("ann", { key: stranger.privateKey })), 401);
  assert.equal(await status("GET", path, await token("ann", { aud: "another-app" })), 401);
  assert.equal(await status("GET", path, await token("ann", { exp: 1000 })), 401);
  assert.equal((await call("GET", path, "", { origin: "https://evil.test" })).headers.get("access-control-allow-origin"), null);
  assert.equal((await call("GET", path, await token("ann"), { origin: "https://evil.test" })).status, 403);
});

test("anyone sees the guide's photos, and only the admin changes them", async () => {
  const path = "photos/thumbs/small/places/kyoto-gion.webp", ann = await token("ann");
  assert.equal(await status("PUT", path, "", { size: 80 }), 403);
  assert.equal(await status("PUT", path, ann, { size: 80 }), 403);
  assert.equal(await status("PUT", path, "test-admin", { size: 80, type: "text/html" }), 415);
  assert.equal(await status("PUT", path, "test-admin", { size: 80 }), 201);
  const got = await call("GET", path + "?v=1");
  assert.equal(got.status, 200);
  assert.equal(got.headers.get("content-type"), "image/webp");
  assert.match(got.headers.get("cache-control"), /^public/);
  assert.equal(got.headers.get("access-control-allow-origin"), ORIGIN);
  assert.equal((await got.arrayBuffer()).byteLength, 80);
  assert.equal(await status("GET", path, "", { origin: "https://evil.test" }), 403);

  assert.equal(await status("PUT", "trips/trip-a/images/secret", ann, { size: 10 }), 201);
  assert.equal(await status("GET", "photos", ann), 403);
  const list = await (await call("GET", "photos", "test-admin")).json();
  assert.deepEqual(list, { cursor: null, photos: [{
    key: path, bytes: 80, md5: createHash("md5").update(new Uint8Array(80).fill(7)).digest("hex"),
  }] });
  for (const odd of ["photos/trips/trip-a/secret.webp", "photos/places/..%2F..%2Ftrips.webp", "photos/places/../../trips/trip-a/images/secret"])
    assert.notEqual(await status("GET", odd), 200, odd);
  assert.equal(await status("DELETE", "trips/trip-a/images/secret", ann), 204);

  assert.equal((await (await call("GET", "usage", "test-admin")).json()).bytes, 80);
  assert.equal(await status("GET", "usage", ann), 403);
  assert.equal(await status("DELETE", path, ann), 403);
  assert.equal(await status("DELETE", path, "test-admin"), 204);
  assert.equal(await status("GET", path), 404);
});

test("wrong files are refused before anything is stored", async () => {
  const ann = await token("ann");
  assert.equal(await status("PUT", "trips/trip-a/images/x", ann, { size: 10, type: "text/html" }), 415);
  assert.equal(await status("PUT", "trips/trip-a/images/x", ann), 415);
  // Only the status: it answers without taking the file, and Windows then drops the connection
  assert.equal((await call("PUT", "trips/trip-a/images/x", ann, { size: 2_000_001 })).status, 413);
  assert.equal(await status("GET", "trips/trip-a/images/..%2Fx", ann), 404);
  assert.equal(await amount("all"), 0);
});

test("the caps hold when uploads arrive together, and deleting a trip frees its space", async () => {
  const [ann, ben] = [await token("ann"), await token("ben")];
  const many = (who, name) => Promise.all(Array.from({ length: 8 }, (_, i) =>
    status("PUT", `trips/trip-a/images/${name}${i}`, who, { size: 100 })));
  const mine = await many(ann, "a");
  assert.equal(mine.filter((s) => s === 201).length, 5, "500 bytes each");
  assert.equal(mine.filter((s) => s === 507).length, 3);
  assert.equal((await many(ben, "b")).filter((s) => s === 201).length, 5);
  assert.equal(await amount("all"), 1000);
  assert.equal(await status("PUT", "photos/places/full.webp", "test-admin", { size: 1 }), 507);
  assert.equal(await status("DELETE", "trips/trip-a", ben), 403, "only the owner");
  assert.equal(await amount("all"), 1000);
  assert.equal(await status("DELETE", "trips/trip-a", ann), 204);
  assert.equal(await amount("all"), 0);
  assert.equal((await (await mf.getR2Bucket("MEDIA")).list()).objects.length, 0);
});

test("the monthly write cap holds, and deleting doesn't win writes back", async () => {
  const ann = await token("ann");
  await db.prepare("DELETE FROM usage WHERE scope LIKE 'day:%'").run();
  const month = "writes:" + new Date().toISOString().slice(0, 7);
  let last;
  for (let i = 0; i < 45 && last !== 507; i++) {
    last = await status("PUT", "trips/trip-b/images/w" + i, ann, { size: 1 });
  }
  assert.equal(last, 507);
  assert.equal(await amount(month), 40);
});

test("one person's daily uploads stop at their own cap", async () => {
  await db.prepare("DELETE FROM usage WHERE scope LIKE 'writes:%'").run();
  await db.prepare("INSERT OR REPLACE INTO usage VALUES ('day:ann:2020-01-01', 9)").run();
  const day = "day:ann:" + new Date().toISOString().slice(0, 10);
  await db.prepare("INSERT OR REPLACE INTO usage VALUES (?, 29)").bind(day).run();
  const [ann, ben] = [await token("ann"), await token("ben")];
  assert.equal(await status("PUT", "trips/trip-a/images/d1", ann, { size: 1 }), 201);
  assert.equal(await status("PUT", "trips/trip-a/images/d2", ann, { size: 1 }), 507);
  assert.equal(await status("PUT", "trips/trip-a/images/d2", ben, { size: 1 }), 201);
  assert.equal(await amount("day:ann:2020-01-01"), 0, "earlier days are dropped");
});

test("a phone that has the photo isn't sent it again, and Firestore is asked once", async () => {
  const ben = await token("ben");
  const first = await call("GET", "trips/trip-a/images/d1", ben);
  await first.arrayBuffer();
  const before = asked;
  const again = await call("GET", "trips/trip-a/images/d1", ben, { headers: { "If-None-Match": first.headers.get("etag") } });
  assert.equal(again.status, 304);
  assert.equal((await again.arrayBuffer()).byteLength, 0);
  assert.equal(asked, before);
  assert.equal(await status("DELETE", "trips/trip-a/images/d1", ben), 204);
  assert.equal(asked, before + 1, "changes always ask");
});

test("a reel's caption and full link are found for someone signed in", async () => {
  const ann = await token("ann");
  const look = async (url) => {
    const res = await call("GET", "reel?url=" + encodeURIComponent(url), ann);
    return res.ok ? res.json() : (await res.arrayBuffer(), res.status);
  };
  const instagram = "https://www.instagram.com/reel/DgutbPQh4d3/";
  const cover = "data:image/jpeg;base64," + btoa("JPEG");
  assert.deepEqual(await look(instagram + "?igsh=x"), { url: instagram, caption: "Snowy Kyoto ❄️\n#kyoto" });
  assert.deepEqual(await look("https://vt.tiktok.com/ZSe4FqkKd/"), {
    url: "https://www.tiktok.com/@ann.b/video/7498855915282615582", caption: 'Say "hi" to 京都', cover,
  });
  assert.deepEqual(await look("https://www.facebook.com/share/r/1ABCdefGhi/"), {
    url: "https://www.facebook.com/reel/3786848554824562", caption: "Lights & snow \u{1F384}\nSecond", cover,
  });
  assert.equal((await look("https://www.facebook.com/share/v/signin1/")).url, "https://www.facebook.com/reel/3786848554824562", "asked to sign in first");
  assert.equal((await look("https://www.facebook.com/share/v/plain12/")).url, "https://www.facebook.com/watch/?v=3786848554824562", "no redirect");
  assert.deepEqual(await look("https://www.tiktok.com/@a/video/7000000000000000001"), { url: "https://www.tiktok.com/@a/video/7000000000000000001", caption: "" }, "held back");
  assert.equal((await look("https://www.instagram.com/reel/SignInPage1/")).caption, "", "the link still works");
  assert.equal(await look("https://www.facebook.com/share/r/loop123/"), 404);

  assert.equal(await look("https://vt.tiktok.com/evil123/"), 404);
  for (const bad of ["https://evil.test/", "https://facebook.com.evil.test/reel/3786848554824562", "https://x@www.facebook.com/reel/1", "https://www.facebook.com:8443/", "ftp://www.facebook.com/", ""])
    assert.equal(await look(bad), 400, bad);
  assert.ok(!visited.includes("evil.test"), "never leaves those sites");
  const asked = visited.length;
  assert.equal(await status("GET", "reel?url=" + encodeURIComponent(instagram)), 401);
  assert.equal(visited.length, asked);
});

test("one person's daily lookups stop at their own cap", async () => {
  const path = "reel?url=" + encodeURIComponent("https://www.instagram.com/reel/DgutbPQh4d3/");
  await db.prepare("INSERT INTO usage VALUES ('reels:cat:2020-01-01', 12)").run();
  const cat = await token("cat");
  const all = await Promise.all(Array.from({ length: 14 }, () => status("GET", path, cat)));
  assert.equal(all.filter((s) => s === 200).length, 12);
  assert.equal(all.filter((s) => s === 429).length, 2);
  assert.equal(await amount("reels:cat:2020-01-01"), 0, "earlier days are dropped");
  assert.equal(await status("GET", path, await token("dan")), 200);
});
