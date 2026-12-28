// Keeps Troupe's trip photos, and the guide's own photos, in an R2 bucket inside the free allowance.
// Trip photos are private to the trip. The guide's are public, like the site they're shown on.
// Reads need no counting: the free Workers plan stops at 100,000 requests a day, and each
// makes at most one R2 read, so a month can't reach R2's 10 million free reads.
import { createRemoteJWKSet, jwtVerify } from "jose";
import { allowedLink, type FoundReel } from "./reel";

interface Env {
  MEDIA: R2Bucket;
  LEDGER: D1Database;
  /** src/reels.ts, which runs near Tokyo */
  REELS: Fetcher;
  /** Set with `wrangler secret put ADMIN_TOKEN`. Without it nobody can upload guide photos. */
  ADMIN_TOKEN?: string;
  FIREBASE_PROJECT_ID: string;
  ALLOWED_ORIGINS: string;
  MAX_TOTAL_BYTES: string;
  MAX_USER_BYTES: string;
  MAX_WRITES_PER_MONTH: string;
  MAX_USER_WRITES_PER_DAY: string;
  MAX_USER_REELS_PER_DAY: string;
}

const GUIDE = /^\/v1\/(photos\/(?:thumbs\/(?:small|card)\/)?(?:guide|places|non-commercial-photos)\/[\w-][\w.-]{0,120}\.webp)$/;
const PHOTO = /^\/v1\/trips\/([\w-]{1,128})\/images\/([\w-]{1,128})$/;
const TRIP = /^\/v1\/trips\/([\w-]{1,128})$/;
const PHOTO_TYPES = ["image/webp", "image/jpeg", "image/png"];
const MAX_PHOTO = 2_000_000;
const ADMIN = "admin";

class Refusal extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const googleKeys = createRemoteJWKSet(
  new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com")
);

const bearer = (request: Request) =>
  request.headers.get("Authorization")?.match(/^Bearer (.+)$/)?.[1] ?? "";

/** The account's id. Like firestore.rules, it has to be a Google one. */
async function signedIn(request: Request, env: Env): Promise<string> {
  const token = bearer(request);
  if (!token) throw new Refusal(401, "Sign in first");
  try {
    const { payload } = await jwtVerify(token, googleKeys, {
      algorithms: ["RS256"],
      audience: env.FIREBASE_PROJECT_ID,
      issuer: `https://securetoken.google.com/${env.FIREBASE_PROJECT_ID}`,
      requiredClaims: ["sub", "exp", "iat"],
    });
    const firebase = payload.firebase as { identities?: Record<string, unknown> } | undefined;
    if (payload.sub && firebase?.identities?.["google.com"]) return payload.sub;
  } catch (error) {
    // Couldn't get Google's keys, which says nothing about the token
    const code = (error as { code?: string }).code ?? "";
    if (!code.startsWith("ERR_J") || code === "ERR_JWKS_TIMEOUT") throw error;
  }
  throw new Refusal(401, "Sign in again");
}

async function isAdmin(request: Request, env: Env): Promise<boolean> {
  if (!env.ADMIN_TOKEN) return false;
  const digest = (text: string) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  // Same length whatever was sent, as timingSafeEqual needs
  const [sent, real] = await Promise.all([digest(bearer(request)), digest(env.ADMIN_TOKEN)]);
  return crypto.subtle.timingSafeEqual(sent, real);
}

/** Who was in which trip a moment ago. Opening a trip loads all its photos at once, and asking
 * Firestore about each one would use up its free reads. */
const lately = new Map<string, number>();
const LATELY_MS = 60_000;

/** Asks Firestore for the trip as this person, so firestore.rules alone decide who's in it.
 * Only looking at photos may rely on a recent answer. */
async function mustBeInTrip(request: Request, env: Env, tripId: string, uid: string) {
  const pair = `${tripId}:${uid}`;
  if (request.method === "GET" && (lately.get(pair) ?? 0) > Date.now()) return;
  const res = await fetch(
    `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents/trips/${tripId}?mask.fieldPaths=ownerUid`,
    { headers: { Authorization: `Bearer ${bearer(request)}` } }
  );
  if (res.ok) {
    if (request.method === "GET") {
      await res.body?.cancel();
      if (lately.size >= 1000) lately.clear();
      lately.set(pair, Date.now() + LATELY_MS);
      return;
    }
    return ((await res.json()) as { fields?: { ownerUid?: { stringValue?: string } } }).fields?.ownerUid?.stringValue;
  }
  await res.body?.cancel();
  lately.delete(pair);
  if ([401, 403, 404].includes(res.status)) throw new Refusal(403, "Not your trip");
  throw new Refusal(503, "Couldn’t check the trip");
}

/** Books the space. Files are never overwritten, so replacing one means deleting it first. Done
 * before the upload, in one statement so uploads at once can't pass a cap together. */
async function reserve(env: Env, key: string, bytes: number, uid: string, tripId: string, checkedAfter: number): Promise<string> {
  const createdAt = `${new Date().toISOString()}#v2-${crypto.randomUUID()}`;
  const used = (scope: string) => `COALESCE((SELECT amount FROM usage WHERE scope = ${scope}), 0)`;
  const booked = await env.LEDGER.prepare(
    `INSERT INTO objects (key, bytes, uid, created_at) SELECT ?1, ?2, ?3, ?4
     WHERE ${used("'all'")} + ?2 <= ?5
       AND (?3 = '${ADMIN}' OR ${used("'user:' || ?3")} + ?2 <= ?6)
       AND ${used("'writes:' || substr(?4, 1, 7)")} < ?7
       AND (?3 = '${ADMIN}' OR ${used("'day:' || ?3 || ':' || substr(?4, 1, 10)")} < ?8)
       AND (?9 = '' OR NOT EXISTS (SELECT 1 FROM usage WHERE scope = 'deleted:' || ?9 AND amount >= ?10))
     ON CONFLICT (key) DO NOTHING RETURNING key`
  ).bind(key, bytes, uid, createdAt, +env.MAX_TOTAL_BYTES, +env.MAX_USER_BYTES, +env.MAX_WRITES_PER_MONTH,
    +env.MAX_USER_WRITES_PER_DAY, tripId, checkedAfter).first();
  if (booked) return createdAt;
  if (tripId) {
    const deleted = await env.LEDGER.prepare("SELECT 1 FROM usage WHERE scope = ?1 AND amount >= ?2")
      .bind(`deleted:${tripId}`, checkedAfter).first();
    if (deleted) throw new Refusal(410, "Trip was deleted");
  }
  const taken = await env.LEDGER.prepare("SELECT 1 FROM objects WHERE key = ?").bind(key).first();
  throw taken ? new Refusal(409, "Already stored") : new Refusal(507, "Storage is full");
}

const release = (env: Env, key: string, createdAt?: string) =>
  createdAt
    ? env.LEDGER.prepare("DELETE FROM objects WHERE key = ?1 AND created_at = ?2").bind(key, createdAt).run()
    : env.LEDGER.prepare("DELETE FROM objects WHERE key = ?").bind(key).run();

// A cancelled stream can finish after a replacement has started. Give each upload its own R2 key.
// Older reservations and public guide URLs still point to the original key.
function mediaKey(key: string, stamp: string) {
  const generation = stamp.split("#v2-")[1];
  return generation && key.startsWith("trips/") ? `${key}.${generation}` : key;
}

async function store(request: Request, env: Env, key: string, uid: string, types: string[], limit: number, tripId = "", checkedAfter = 0) {
  const type = request.headers.get("Content-Type") ?? "";
  if (!types.includes(type)) throw new Refusal(415, "Wrong kind of file");
  const bytes = Number(request.headers.get("Content-Length"));
  if (!request.body || !Number.isSafeInteger(bytes) || bytes <= 0) throw new Refusal(411, "Size missing");
  if (bytes > limit) throw new Refusal(413, "Too large");
  const stamp = await reserve(env, key, bytes, uid, tripId, checkedAfter);
  const target = mediaKey(key, stamp);
  let written: R2Object | null;
  try {
    // R2 refuses a body that isn't the length it was told; never overwrite an existing object
    written = await env.MEDIA.put(target, request.body, {
      httpMetadata: { contentType: type },
      onlyIf: { etagDoesNotMatch: "*" },
    });
  } catch (error) {
    // Space stays booked if the file can't be removed, so the count is never too low
    if (tripId) await env.MEDIA.delete(target);
    else if (await env.LEDGER.prepare("SELECT 1 FROM objects WHERE key = ?1 AND created_at = ?2").bind(key, stamp).first()) {
      await env.MEDIA.delete(target);
    }
    await release(env, key, stamp);
    throw error;
  }
  // A delete may have finished while the body was streaming
  const stillBooked = await env.LEDGER.prepare(
    `SELECT 1 FROM objects WHERE key = ?1 AND created_at = ?2
     AND (?3 = '' OR NOT EXISTS (SELECT 1 FROM usage WHERE scope = 'deleted:' || ?3 AND amount >= ?4))`
  ).bind(key, stamp, tripId, checkedAfter).first();
  if (!stillBooked) {
    if (written && tripId) await env.MEDIA.delete(target);
    else if (written) {
      const other = await env.LEDGER.prepare("SELECT 1 FROM objects WHERE key = ?1 AND created_at != ?2")
        .bind(key, stamp)
        .first();
      if (!other) await env.MEDIA.delete(key);
    }
    await release(env, key, stamp);
    throw new Refusal(409, "Removed while uploading");
  }
  if (!written) {
    await release(env, key, stamp);
    throw new Refusal(409, "Already stored");
  }
  return Response.json({ key, bytes }, { status: 201 });
}

async function removeTrip(env: Env, tripId: string) {
  // Tombstone first so concurrent uploads fail in reserve() or roll back after MEDIA.put()
  await env.LEDGER.prepare("INSERT OR REPLACE INTO usage (scope, amount) VALUES (?1, ?2)")
    .bind(`deleted:${tripId}`, Date.now()).run();
  for (const key of lately.keys()) {
    if (key.startsWith(`${tripId}:`)) lately.delete(key);
  }
  // "0" comes right after "/", so this is every key that starts with the trip's folder
  const page = env.LEDGER.prepare("SELECT key, created_at FROM objects WHERE key > ? AND key < ? LIMIT 200")
    .bind(`trips/${tripId}/`, `trips/${tripId}0`);
  for (;;) {
    const rows = (await page.all<{ key: string; created_at: string }>()).results;
    if (!rows.length) return;
    await env.MEDIA.delete(rows.map((row) => mediaKey(row.key, row.created_at)));
    await env.LEDGER.prepare(`DELETE FROM objects WHERE (key, created_at) IN
      (SELECT json_extract(value, '$.key'), json_extract(value, '$.created_at') FROM json_each(?))`)
      .bind(JSON.stringify(rows)).run();
  }
}

async function send(request: Request, env: Env, key: string, scope: "private" | "public") {
  const known = request.headers.get("If-None-Match");
  const object = await env.MEDIA.get(key, known ? { onlyIf: new Headers({ "If-None-Match": known }) } : {});
  if (!object) throw new Refusal(404, "Not found");
  const headers = new Headers({
    "Content-Length": String(object.size),
    ETag: object.httpEtag,
    "Cache-Control": `${scope}, max-age=604800`,
    "X-Content-Type-Options": "nosniff",
  });
  if (!("body" in object)) {
    headers.delete("Content-Length");
    return new Response(null, { status: 304, headers });
  }
  object.writeHttpMetadata(headers);
  return new Response(object.body, { headers });
}

/** Counts each person's lookups per day, as "reels:<uid>:<YYYY-MM-DD>", so one account can't use up the
 * free requests or get the Worker blocked by the other apps */
async function countReel(env: Env, uid: string) {
  const mine = `reels:${uid}:`;
  const today = mine + new Date().toISOString().slice(0, 10);
  const [, counted] = await env.LEDGER.batch([
    env.LEDGER.prepare("DELETE FROM usage WHERE scope >= ? AND scope < ?").bind(mine, today),
    env.LEDGER.prepare(
      `INSERT INTO usage VALUES (?1, 1) ON CONFLICT (scope) DO UPDATE SET amount = amount + 1
       WHERE amount < ?2 RETURNING amount`
    ).bind(today, +env.MAX_USER_REELS_PER_DAY),
  ]);
  if (!counted.results.length) throw new Refusal(429, "Enough for today");
}

async function route(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const { pathname, searchParams } = new URL(request.url);
  const { method } = request;

  const guide = pathname.match(GUIDE)?.[1];
  if (guide) {
    if (method === "GET") return send(request, env, guide, "public");
    if (method !== "PUT" && method !== "DELETE") throw new Refusal(405, "Not allowed");
    if (!(await isAdmin(request, env))) throw new Refusal(403, "Admins only");
    if (method === "PUT") return store(request, env, guide, ADMIN, ["image/webp"], MAX_PHOTO);
    await env.MEDIA.delete(guide);
    await release(env, guide);
    return new Response(null, { status: 204 });
  }

  // What's stored, with each file's MD5, so the upload script can tell what is missing or damaged
  if (pathname === "/v1/photos" && method === "GET") {
    if (!(await isAdmin(request, env))) throw new Refusal(403, "Admins only");
    const page = await env.MEDIA.list({ prefix: "photos/", cursor: searchParams.get("cursor") ?? undefined });
    return Response.json({
      photos: page.objects.map(({ key, size, etag }) => ({ key, bytes: size, md5: etag })),
      cursor: page.truncated ? page.cursor : null,
    }, { headers: { "Cache-Control": "no-store" } });
  }

  const photo = pathname.match(PHOTO);
  if (photo) {
    if (!["GET", "PUT", "DELETE"].includes(method)) throw new Refusal(405, "Not allowed");
    const uid = await signedIn(request, env);
    // A failed Firestore deletion leaves a live trip. Only a fresh membership check after the
    // deletion window can reopen uploads. An old in-flight request can never outwait the fence.
    const checkedAfter = Date.now() - LATELY_MS;
    await mustBeInTrip(request, env, photo[1], uid);
    const key = `trips/${photo[1]}/${photo[2]}`;
    if (method === "PUT") {
      const stored = store(request, env, key, uid, PHOTO_TYPES, MAX_PHOTO, photo[1], checkedAfter);
      // A phone that hangs up halfway would otherwise stop the clean-up and leave its space booked
      ctx.waitUntil(stored.catch(() => {}));
      return stored;
    }
    const row = await env.LEDGER.prepare("SELECT created_at FROM objects WHERE key = ?").bind(key).first<{ created_at: string }>();
    if (!row) {
      if (method === "GET") throw new Refusal(404, "Not found");
      return new Response(null, { status: 204 });
    }
    const target = mediaKey(key, row.created_at);
    if (method === "GET") return send(request, env, target, "private");
    await env.MEDIA.delete(target);
    await release(env, key, row.created_at);
    return new Response(null, { status: 204 });
  }

  const trip = pathname.match(TRIP)?.[1];
  if (trip) {
    if (method !== "DELETE") throw new Refusal(405, "Not allowed");
    const uid = await signedIn(request, env);
    // As in firestore.rules, only the owner deletes a trip
    if ((await mustBeInTrip(request, env, trip, uid)) !== uid) throw new Refusal(403, "Only the owner can do this");
    await removeTrip(env, trip);
    return new Response(null, { status: 204 });
  }

  if (pathname === "/v1/reel" && method === "GET") {
    const uid = await signedIn(request, env);
    const link = allowedLink(searchParams.get("url") ?? "");
    if (!link) throw new Refusal(400, "Not a link it can look up");
    await countReel(env, uid);
    const found = await env.REELS.fetch(`https://reels/?url=${encodeURIComponent(link.href)}`)
      .then((res) => res.json<FoundReel | null>())
      .catch((error) => console.error(JSON.stringify({ message: "Lookup failed", error: String(error) })));
    if (!found) throw new Refusal(404, "No video there");
    return Response.json(found, { headers: { "Cache-Control": found.caption ? "private, max-age=86400" : "no-store" } });
  }

  if (pathname === "/v1/usage" && method === "GET") {
    if (!(await isAdmin(request, env))) throw new Refusal(403, "Admins only");
    const { results } = await env.LEDGER.prepare(
      "SELECT scope, amount FROM usage WHERE scope = 'all' OR scope = ?"
    ).bind(`writes:${new Date().toISOString().slice(0, 7)}`).all<{ scope: string; amount: number }>();
    const amount = (scope: string) => results.find((row) => row.scope.startsWith(scope))?.amount ?? 0;
    return Response.json({
      bytes: amount("all"),
      maxBytes: +env.MAX_TOTAL_BYTES,
      writesThisMonth: amount("writes:"),
      maxWritesPerMonth: +env.MAX_WRITES_PER_MONTH,
    });
  }
  throw new Refusal(404, "Not found");
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const origin = request.headers.get("Origin") ?? "";
    const allowed = env.ALLOWED_ORIGINS.split(",").includes(origin);
    // Another site can't read the answer anyway, so no work is done for it
    if (origin && !allowed) return new Response(null, { status: 403, headers: { Vary: "Origin" } });
    let response: Response;
    if (request.method === "OPTIONS") {
      response = new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Methods": "GET, PUT, DELETE",
          "Access-Control-Allow-Headers": "Authorization, Content-Type",
          "Access-Control-Max-Age": "86400",
        },
      });
    } else {
      try {
        response = await route(request, env, ctx);
      } catch (error) {
        const known = error instanceof Refusal;
        if (!known) console.error(JSON.stringify({ message: "Request failed", error: String(error) }));
        response = Response.json(
          { error: known ? error.message : "Something went wrong" },
          { status: known ? error.status : 500, headers: { "Cache-Control": "no-store" } }
        );
      }
    }
    if (allowed) response.headers.set("Access-Control-Allow-Origin", origin);
    response.headers.append("Vary", "Origin");
    return response;
  },
} satisfies ExportedHandler<Env>;
