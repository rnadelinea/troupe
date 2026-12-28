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
const members = {
  "trip-a": ["ann", "ben"],
  "trip-b": ["ann"],
  "trip-del": ["ann", "ben"],
  "trip-race-a": ["ann", "ben"],
  "trip-race-b": ["ann", "ben"],
};
let mf, keys, stranger, jwks, db, reelMod, asked = 0;
const visited = [];
let coverHits = 0;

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
  if (url.pathname.startsWith("/@")) {
    if (url.pathname.endsWith("7000000000000000001")) return page('"webapp.video-detail":{"statusCode":10204,"statusMsg":"no"}');
    if (url.pathname.endsWith("7000000000000000002")) return page('"webapp.video-detail":{"itemInfo":{"itemStruct":{"id":"7000000000000000002","desc":"Bad \\u12 escape","video":{"cover":"https:\\u002F\\u002Fp16-sign.tiktokcdn-eu.com\\u002Fa.image?x=1"}}');
    if (url.pathname.endsWith("7000000000000000003")) return page('"webapp.video-detail":{"itemInfo":{"itemStruct":{"id":"7000000000000000003","desc":"Port cover","video":{"cover":"https:\\u002F\\u002Fp16-sign.tiktokcdn-eu.com:8443\\u002Fblocked.image"}}');
    if (url.pathname.endsWith("7000000000000000004")) return page('"webapp.video-detail":{"itemInfo":{"itemStruct":{"id":"7000000000000000004","desc":"User cover","video":{"cover":"https:\\u002F\\u002Fuser@p16-sign.tiktokcdn-eu.com\\u002Fblocked.image"}}');
    if (url.pathname.endsWith("7000000000000000005")) return page('"webapp.video-detail":{"itemInfo":{"itemStruct":{"id":"7000000000000000005","desc":"Pass cover","video":{"cover":"https:\\u002F\\u002F:pass@p16-sign.tiktokcdn-eu.com\\u002Fblocked.image"}}');
    if (url.pathname.endsWith("7000000000000000006")) return page('"webapp.video-detail":{"itemInfo":{"itemStruct":{"id":"7000000000000000006","desc":"Huge cover","video":{"cover":"https:\\u002F\\u002Fp16-sign.tiktokcdn-eu.com\\u002Fhuge.image"}}');
    if (url.pathname.endsWith("7000000000000000007")) return page('"webapp.video-detail":{"itemInfo":{"itemStruct":{"id":"7000000000000000007","desc":"Empty cover","video":{"cover":"https:\\u002F\\u002Fp16-sign.tiktokcdn-eu.com\\u002Fempty.image"}}');
    if (url.pathname.endsWith("7000000000000000008")) return page('"webapp.video-detail":{"itemInfo":{"itemStruct":{"id":"7000000000000000008","desc":"Upper type","video":{"cover":"https:\\u002F\\u002Fp16-sign.tiktokcdn-eu.com\\u002Fupper.image"}}');
    if (url.pathname.endsWith("7000000000000000009")) return page('"webapp.video-detail":{"itemInfo":{"itemStruct":{"id":"7000000000000000009","desc":"Good caption","video":{"cover":"https:\\u002F\\u002Fp16-sign.tiktokcdn-eu.com\\u002F\\u12"}}');
    return page('"webapp.video-detail":{"itemInfo":{"itemStruct":{"id":"7498855915282615582","desc":"Say \\"hi\\" to \\u4eac\\u90fd","video":{"cover":"https:\\u002F\\u002Fp16-sign.tiktokcdn-eu.com\\u002Fa.image?x=1"}}');
  }
  if (/tiktokcdn-eu|fbcdn/.test(url.hostname)) {
    if (url.pathname === "/blocked.image") { coverHits += 1; return new Response("JPEG", { headers: { "Content-Type": "image/jpeg" } }); }
    if (url.pathname === "/empty.image") return new Response(new Uint8Array(0), { headers: { "Content-Type": "image/jpeg" } });
    if (url.pathname === "/upper.image") return new Response("JPEG", { headers: { "Content-Type": " IMAGE/JPEG ; charset=utf-8" } });
    if (url.pathname === "/huge.image") {
      const chunk = new Uint8Array(200_000).fill(1);
      const stream = new ReadableStream({
        start(controller) {
          for (let i = 0; i < 4; i++) controller.enqueue(chunk);
          controller.close();
        },
      });
      return new Response(stream, { headers: { "Content-Type": "image/jpeg" } });
    }
    return new Response("JPEG", { headers: { "Content-Type": "image/jpeg" } });
  }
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
  reelMod = await import("data:text/javascript;base64," + Buffer.from(await bundled("reel.ts")).toString("base64"));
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
    status("PUT", `trips/trip-del/images/${name}${i}`, who, { size: 100 })));
  const mine = await many(ann, "a");
  assert.equal(mine.filter((s) => s === 201).length, 5, "500 bytes each");
  assert.equal(mine.filter((s) => s === 507).length, 3);
  assert.equal((await many(ben, "b")).filter((s) => s === 201).length, 5);
  assert.equal(await amount("all"), 1000);
  assert.equal(await status("PUT", "photos/places/full.webp", "test-admin", { size: 1 }), 507);
  assert.equal(await status("DELETE", "trips/trip-del", ben), 403, "only the owner");
  assert.equal(await amount("all"), 1000);
  assert.equal(await status("DELETE", "trips/trip-del", ann), 204);
  assert.equal(await amount("all"), 0);
  assert.equal((await (await mf.getR2Bucket("MEDIA")).list()).objects.length, 0);
});

test("Race B: uploading to a deleted trip is rejected with 410 and leaves no residue", async () => {
  const ann = await token("ann");
  assert.equal(await status("DELETE", "trips/trip-race-b", ann), 204);
  assert.equal(await status("PUT", "trips/trip-race-b/images/late", ann, { size: 10 }), 410);
  assert.equal(await db.prepare("SELECT 1 FROM objects WHERE key = 'trips/trip-race-b/late'").first(), null);
  assert.equal((await (await mf.getR2Bucket("MEDIA")).list({ prefix: "trips/trip-race-b/" })).objects.length, 0);
  assert.equal(await amount("all"), 0);
  assert.equal(await amount("user:ann"), 0);
});

test("a live trip can store photos again after an interrupted deletion", async () => {
  const ann = await token("ann");
  const key = "trips/trip-race-b/images/recovered";
  await db.prepare("UPDATE usage SET amount = ? WHERE scope = 'deleted:trip-race-b'").bind(Date.now() - 120_000).run();
  assert.equal(await status("PUT", key, ann, { size: 20 }), 201);
  assert.equal(await status("GET", key, ann), 200);
  assert.equal(await status("DELETE", key, ann), 204);
});

test("photos stored before versioned R2 keys can still be read and deleted", async () => {
  const ann = await token("ann");
  const bucket = await mf.getR2Bucket("MEDIA");
  const key = "trips/trip-a/legacy";
  await bucket.put(key, "old");
  await db.prepare("INSERT INTO objects VALUES (?, 3, 'ann', ?)").bind(key, "2026-01-01T00:00:00Z#deadbeef").run();
  const path = "trips/trip-a/images/legacy";
  assert.equal(await (await call("GET", path, ann)).text(), "old");
  assert.equal(await status("DELETE", path, ann), 204);
  assert.equal(await bucket.get(key), null);
});

test("Race A: deleting a trip during a delayed upload rolls back R2 and D1", async () => {
  const ann = await token("ann");
  let controller;
  const body = new ReadableStream({
    start(c) {
      controller = c;
      c.enqueue(new Uint8Array(20).fill(5));
    },
  });
  const putPromise = mf.dispatchFetch("https://storage.test/v1/trips/trip-race-a/images/inflight", {
    method: "PUT",
    headers: {
      Authorization: "Bearer " + ann,
      Origin: ORIGIN,
      "Content-Type": "image/webp",
      "Content-Length": "100",
    },
    body,
    duplex: "half",
  });
  // Wait until reserve() commits before deleting the trip
  let booked = null;
  for (let i = 0; i < 200 && !booked; i++) {
    booked = await db.prepare("SELECT 1 FROM objects WHERE key = 'trips/trip-race-a/inflight'").first();
    if (!booked) await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.ok(booked, "upload should have reserved space");
  assert.equal(await status("DELETE", "trips/trip-race-a", ann), 204);
  controller.enqueue(new Uint8Array(80).fill(5));
  controller.close();
  const res = await putPromise;
  await res.arrayBuffer();
  assert.equal(res.status, 409);
  assert.equal(await db.prepare("SELECT 1 FROM objects WHERE key = 'trips/trip-race-a/inflight'").first(), null);
  assert.equal((await (await mf.getR2Bucket("MEDIA")).list({ prefix: "trips/trip-race-a/" })).objects.length, 0);
  assert.equal(await amount("all"), 0);
  assert.equal(await amount("user:ann"), 0);
});

test("stale PUT rollback does not delete a newer replacement at the same key", async () => {
  const [ann, ben] = [await token("ann"), await token("ben")];
  let controller;
  const body = new ReadableStream({
    start(c) {
      controller = c;
      c.enqueue(new Uint8Array(20).fill(1));
    },
  });
  const put1Promise = mf.dispatchFetch("https://storage.test/v1/trips/trip-a/images/replace-race", {
    method: "PUT",
    headers: {
      Authorization: "Bearer " + ann,
      Origin: ORIGIN,
      "Content-Type": "image/webp",
      "Content-Length": "100",
    },
    body,
    duplex: "half",
  });
  let booked = null;
  for (let i = 0; i < 200 && !booked; i++) {
    booked = await db.prepare("SELECT created_at FROM objects WHERE key = 'trips/trip-a/replace-race'").first();
    if (!booked) await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.ok(booked?.created_at, "PUT1 should have reserved space");
  assert.equal(await status("DELETE", "trips/trip-a/images/replace-race", ann), 204);
  const put2Res = await mf.dispatchFetch("https://storage.test/v1/trips/trip-a/images/replace-race", {
    method: "PUT",
    headers: {
      Authorization: "Bearer " + ben,
      Origin: ORIGIN,
      "Content-Type": "image/webp",
      "Content-Length": "60",
    },
    body: new Uint8Array(60).fill(2),
  });
  await put2Res.arrayBuffer();
  assert.equal(put2Res.status, 201);
  const row2 = await db.prepare("SELECT created_at, bytes, uid FROM objects WHERE key = 'trips/trip-a/replace-race'").first();
  assert.ok(row2 && row2.created_at !== booked.created_at);

  controller.enqueue(new Uint8Array(80).fill(1));
  controller.close();
  const put1Res = await put1Promise;
  await put1Res.arrayBuffer();
  assert.equal(put1Res.status, 409);

  const got = await call("GET", "trips/trip-a/images/replace-race", ann);
  assert.equal(got.status, 200);
  const bytes = new Uint8Array(await got.arrayBuffer());
  assert.equal(bytes.byteLength, 60);
  assert.ok(bytes.every((b) => b === 2), "GET should return PUT2 bytes");
  assert.deepEqual(
    await db.prepare("SELECT created_at, bytes, uid FROM objects WHERE key = 'trips/trip-a/replace-race'").first(),
    { created_at: row2.created_at, bytes: 60, uid: "ben" }
  );
  assert.equal(await amount("all"), 60);
  assert.equal(await amount("user:ann"), 0);
  assert.equal(await amount("user:ben"), 60);
  assert.equal(await status("DELETE", "trips/trip-a/images/replace-race", ben), 204);
});

test("a cancelled stream finishing before its replacement leaves only the replacement billed and stored", async () => {
  const ann = await token("ann"), ben = await token("ben");
  const path = "trips/trip-a/images/overlap";
  const key = "trips/trip-a/overlap";
  const bucket = await mf.getR2Bucket("MEDIA");
  async function startUpload(auth, uid, byte) {
    let controller;
    const body = new ReadableStream({ start(c) { controller = c; c.enqueue(Uint8Array.of(byte)); } });
    const response = mf.dispatchFetch("https://storage.test/v1/" + path, {
      method: "PUT", body, duplex: "half",
      headers: { Authorization: "Bearer " + auth, Origin: ORIGIN, "Content-Type": "image/webp", "Content-Length": "2" },
    });
    for (let i = 0; i < 200; i++) {
      if (await db.prepare("SELECT 1 FROM objects WHERE key = ? AND uid = ?").bind(key, uid).first()) {
        return async () => {
          controller.enqueue(Uint8Array.of(byte));
          controller.close();
          const result = await response;
          await result.arrayBuffer();
          return result.status;
        };
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    controller.close();
    assert.fail("upload did not reserve space");
  }
  const finishOld = await startUpload(ann, "ann", 1);
  assert.equal(await status("DELETE", path, ann), 204);
  const finishNew = await startUpload(ben, "ben", 2);
  assert.equal(await finishOld(), 409);
  assert.equal(await finishNew(), 201);
  assert.deepEqual(new Uint8Array(await (await call("GET", path, ann)).arrayBuffer()), Uint8Array.of(2, 2));
  assert.equal((await bucket.list({ prefix: key })).objects.length, 1);
  assert.equal(await amount("all"), 2);
  assert.equal(await amount("user:ben"), 2);
  assert.equal(await status("DELETE", path, ann), 204);
  assert.equal((await bucket.list({ prefix: key })).objects.length, 0);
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
  for (const bad of ["https://evil.test/", "https://facebook.com.evil.test/reel/3786848554824562", "https://x@www.facebook.com/reel/1", "https://:pass@www.facebook.com/reel/12345678/", "https://www.facebook.com:8443/", "ftp://www.facebook.com/", ""])
    assert.equal(await look(bad), 400, bad);
  assert.ok(!visited.includes("evil.test"), "never leaves those sites");
  const asked = visited.length;
  assert.equal(await status("GET", "reel?url=" + encodeURIComponent(instagram)), 401);
  assert.equal(visited.length, asked);
});

test("coverImage checks URL parts, normalizes content type, rejects empty bodies and aborts oversized streams", async () => {
  const eve = await token("eve");
  const lookOk = async (url) => {
    const res = await call("GET", "reel?url=" + encodeURIComponent(url), eve);
    assert.equal(res.status, 200, url);
    return res.json();
  };
  coverHits = 0;
  for (const id of ["7000000000000000003", "7000000000000000004", "7000000000000000005"]) {
    const result = await lookOk(`https://www.tiktok.com/@a/video/${id}`);
    assert.equal(result.cover, undefined, id);
  }
  assert.equal(coverHits, 0, "cover URLs with port, username, or password are never fetched");

  const huge = await lookOk("https://www.tiktok.com/@a/video/7000000000000000006");
  assert.equal(huge.cover, undefined);

  const empty = await lookOk("https://www.tiktok.com/@a/video/7000000000000000007");
  assert.equal(empty.cover, undefined);

  const upper = await lookOk("https://www.tiktok.com/@a/video/7000000000000000008");
  assert.equal(upper.cover, "data:image/jpeg;base64," + btoa("JPEG"));

  // Direct check proves the reader is canceled right after crossing MAX_COVER (600_000)
  // without buffering the rest of a chunked stream (Miniflare's HTTP bridge buffers outbound bodies)
  const originalFetch = globalThis.fetch;
  try {
    let fetchCalls = 0;
    globalThis.fetch = async () => { fetchCalls += 1; throw new Error("should not fetch"); };
    const signal = new AbortController().signal;
    for (const bad of [
      "https://p16-sign.tiktokcdn-eu.com:8443/a.image",
      "https://user@p16-sign.tiktokcdn-eu.com/a.image",
      "https://:pass@p16-sign.tiktokcdn-eu.com/a.image",
    ]) assert.equal(await reelMod.coverImage(bad, signal), undefined, bad);
    assert.equal(fetchCalls, 0);

    let chunks = 0;
    let canceled = false;
    globalThis.fetch = async () => new Response(new ReadableStream({
      pull(controller) {
        if (chunks >= 10) { controller.close(); return; }
        chunks += 1;
        controller.enqueue(new Uint8Array(200_000).fill(1));
      },
      cancel() { canceled = true; },
    }, { highWaterMark: 0 }), { headers: { "Content-Type": "image/jpeg" } });
    assert.equal(await reelMod.coverImage("https://p16-sign.tiktokcdn-eu.com/huge.image", signal), undefined);
    assert.equal(canceled, true, "oversized stream must be canceled");
    assert.equal(chunks, 4, "must stop on the first chunk that pushes total over MAX_COVER");

    globalThis.fetch = async () => ({ ok: true, headers: new Headers({ "Content-Type": "image/jpeg" }), body: null });
    assert.equal(await reelMod.coverImage("https://p16-sign.tiktokcdn-eu.com/nobody.image", signal), undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("TikTok malformed escape returns partial metadata instead of dropping the lookup", async () => {
  const fay = await token("fay");
  const lookOk = async (url) => {
    const res = await call("GET", "reel?url=" + encodeURIComponent(url), fay);
    assert.equal(res.status, 200, url);
    return res.json();
  };
  const cover = "data:image/jpeg;base64," + btoa("JPEG");
  assert.deepEqual(await lookOk("https://www.tiktok.com/@a/video/7000000000000000002"), {
    url: "https://www.tiktok.com/@a/video/7000000000000000002",
    caption: "",
    cover,
  });
  assert.deepEqual(await lookOk("https://www.tiktok.com/@a/video/7000000000000000009"), {
    url: "https://www.tiktok.com/@a/video/7000000000000000009",
    caption: "Good caption",
  });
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
