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

const token = (uid, { key = keys.privateKey, google = true, aud = "troupe-trip-planner", exp = "1h" } = {}) =>
  new SignJWT({ firebase: { identities: google ? { "google.com": ["1"] } : {} } })
    .setProtectedHeader({ alg: "RS256", kid: "k1" }).setSubject(uid).setIssuedAt()
    .setIssuer("https://securetoken.google.com/troupe-trip-planner").setAudience(aud)
    .setExpirationTime(exp).sign(key);

before(async () => {
  keys = await generateKeyPair("RS256");
  stranger = await generateKeyPair("RS256");
  jwks = { keys: [{ ...(await exportJWK(keys.publicKey)), kid: "k1", alg: "RS256" }] };
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL("../src/index.ts", import.meta.url))],
    bundle: true, write: false, format: "esm", target: "es2022", conditions: ["workerd"],
  });
  mf = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    script: outputFiles[0].text,
    compatibilityDate: "2026-01-01",
    r2Buckets: ["MEDIA"],
    d1Databases: ["LEDGER"],
    bindings: {
      ADMIN_TOKEN: "test-admin", FIREBASE_PROJECT_ID: "troupe-trip-planner",
      ALLOWED_ORIGINS: ORIGIN + ",http://localhost:3000",
      MAX_TOTAL_BYTES: "1000", MAX_USER_BYTES: "500", MAX_WRITES_PER_MONTH: "40", MAX_USER_WRITES_PER_DAY: "30",
    },
    outboundService(request) {
      const url = new URL(request.url);
      if (url.hostname === "www.googleapis.com") return Response.json(jwks);
      const trip = url.pathname.split("/").pop();
      const jwt = request.headers.get("Authorization").slice(7);
      const uid = JSON.parse(Buffer.from(jwt.split(".")[1], "base64url")).sub;
      asked += 1;
      if (!members[trip]?.includes(uid)) return new Response("{}", { status: 403 });
      return Response.json({ fields: { ownerUid: { stringValue: members[trip][0] } } });
    },
  }));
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
