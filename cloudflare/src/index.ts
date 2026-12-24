// Keeps Troupe's reels and trip photos in a private R2 bucket, inside the free allowance.
// Reads need no counting: the free Workers plan stops at 100,000 requests a day, and each
// makes at most one R2 read, so a month can't reach R2's 10 million free reads.
import { createRemoteJWKSet, jwtVerify } from "jose";

interface Env {
  MEDIA: R2Bucket;
  LEDGER: D1Database;
  /** Set with `wrangler secret put ADMIN_TOKEN`. Without it nobody can upload reels. */
  ADMIN_TOKEN?: string;
  FIREBASE_PROJECT_ID: string;
  ALLOWED_ORIGINS: string;
  MAX_TOTAL_BYTES: string;
  MAX_USER_BYTES: string;
  MAX_WRITES_PER_MONTH: string;
  MAX_USER_WRITES_PER_DAY: string;
  /** Set with `wrangler secret put GOOGLE_PLACES_KEY`. Without it there are no Google photos. */
  GOOGLE_PLACES_KEY?: string;
  MAX_GOOGLE_PHOTOS_PER_MONTH: string;
  MAX_USER_GOOGLE_PHOTOS_PER_DAY: string;
}

const REEL = /^\/v1\/(reels\/(?:240|480)\/[\w-]{8,15}\.mp4)$/;
const PHOTO = /^\/v1\/trips\/([\w-]{1,128})\/images\/([\w-]{1,128})$/;
const TRIP = /^\/v1\/trips\/([\w-]{1,128})$/;
const PHOTO_TYPES = ["image/webp", "image/jpeg", "image/png"];
const MAX_PHOTO = 2_000_000;
const MAX_REEL = 50_000_000;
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
  const pair = `${uid} ${tripId}`;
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
async function reserve(env: Env, key: string, bytes: number, uid: string) {
  const now = new Date().toISOString();
  const used = (scope: string) => `COALESCE((SELECT amount FROM usage WHERE scope = ${scope}), 0)`;
  const booked = await env.LEDGER.prepare(
    `INSERT INTO objects (key, bytes, uid, created_at) SELECT ?1, ?2, ?3, ?4
     WHERE ${used("'all'")} + ?2 <= ?5
       AND (?3 = '${ADMIN}' OR ${used("'user:' || ?3")} + ?2 <= ?6)
       AND ${used("'writes:' || substr(?4, 1, 7)")} < ?7
       AND (?3 = '${ADMIN}' OR ${used("'day:' || ?3 || ':' || substr(?4, 1, 10)")} < ?8)
     ON CONFLICT (key) DO NOTHING RETURNING key`
  ).bind(key, bytes, uid, now, +env.MAX_TOTAL_BYTES, +env.MAX_USER_BYTES, +env.MAX_WRITES_PER_MONTH,
    +env.MAX_USER_WRITES_PER_DAY).first();
  if (booked) return;
  const taken = await env.LEDGER.prepare("SELECT 1 FROM objects WHERE key = ?").bind(key).first();
  throw taken ? new Refusal(409, "Already stored") : new Refusal(507, "Storage is full");
}

const release = (env: Env, key: string) =>
  env.LEDGER.prepare("DELETE FROM objects WHERE key = ?").bind(key).run();

async function store(request: Request, env: Env, key: string, uid: string, types: string[], limit: number) {
  const type = request.headers.get("Content-Type") ?? "";
  if (!types.includes(type)) throw new Refusal(415, "Wrong kind of file");
  const bytes = Number(request.headers.get("Content-Length"));
  if (!request.body || !Number.isSafeInteger(bytes) || bytes <= 0) throw new Refusal(411, "Size missing");
  if (bytes > limit) throw new Refusal(413, "Too large");
  await reserve(env, key, bytes, uid);
  try {
    // R2 refuses a body that isn't the length it was told
    await env.MEDIA.put(key, request.body, { httpMetadata: { contentType: type } });
  } catch (error) {
    // Space stays booked if the file can't be removed, so the count is never too low
    await env.MEDIA.delete(key);
    await release(env, key);
    throw error;
  }
  return Response.json({ key, bytes }, { status: 201 });
}

async function removeTrip(env: Env, tripId: string) {
  // "0" comes right after "/", so this is every key that starts with the trip's folder
  const page = env.LEDGER.prepare("SELECT key FROM objects WHERE key > ? AND key < ? LIMIT 1000")
    .bind(`trips/${tripId}/`, `trips/${tripId}0`);
  for (;;) {
    const keys = (await page.all<{ key: string }>()).results.map((row) => row.key);
    if (!keys.length) return;
    await env.MEDIA.delete(keys);
    await env.LEDGER.prepare("DELETE FROM objects WHERE key IN (SELECT value FROM json_each(?))")
      .bind(JSON.stringify(keys)).run();
  }
}

async function send(request: Request, env: Env, key: string) {
  const known = request.headers.get("If-None-Match");
  const object = await env.MEDIA.get(key, known ? { onlyIf: new Headers({ "If-None-Match": known }) } : {});
  if (!object) throw new Refusal(404, "Not found");
  const headers = new Headers({
    "Content-Length": String(object.size),
    ETag: object.httpEtag,
    "Cache-Control": "private, max-age=604800",
    "X-Content-Type-Options": "nosniff",
  });
  if (!("body" in object)) {
    headers.delete("Content-Length");
    return new Response(null, { status: 304, headers });
  }
  object.writeHttpMetadata(headers);
  return new Response(object.body, { headers });
}

/** Adds one, unless that would pass the cap. One statement, so requests at once can't pass it together. */
const countUpTo = async (env: Env, scope: string, cap: number) =>
  cap > 0 && !!(await env.LEDGER.prepare(
    "INSERT INTO usage VALUES (?1, 1) ON CONFLICT (scope) DO UPDATE SET amount = amount + 1 WHERE amount < ?2 RETURNING amount"
  ).bind(scope, cap).first());

/** Google's free allowance starts again at midnight on the 1st in California. */
const googleDay = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });

interface GooglePhoto {
  name: string;
  googleMapsUri?: string;
  authorAttributions?: Array<{ displayName?: string }>;
}

/** One Google photo of a place. Finding the place and its photos is free without limit; getting the
 * photo is what Google counts. Nothing is kept, because Google's terms don't allow it. */
async function googlePhoto(url: URL, env: Env, uid: string): Promise<Response> {
  const key = env.GOOGLE_PLACES_KEY;
  if (!key) throw new Refusal(404, "Google photos are off");
  const name = url.searchParams.get("name")?.trim() ?? "";
  const lat = Number(url.searchParams.get("lat") ?? NaN);
  const lng = Number(url.searchParams.get("lng") ?? NaN);
  if (!name || name.length > 160 || !(Math.abs(lat) < 85) || !(Math.abs(lng) < 179.8)) throw new Refusal(400, "Which place?");

  const google = async <T>(path: string, fields: string, body?: object): Promise<T> => {
    const res = await fetch(`https://places.googleapis.com/v1/${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        "X-Goog-Api-Key": key,
        ...(fields && { "X-Goog-FieldMask": fields }),
        ...(body && { "Content-Type": "application/json" }),
      },
      body: body && JSON.stringify(body),
    });
    if (res.ok) return res.json();
    console.error(JSON.stringify({ message: "Google refused", status: res.status, step: path.split("/")[0].split(":")[1] ?? "place" }));
    await res.body?.cancel();
    throw new Refusal(503, "Google didn’t answer");
  };

  // About 10 km around it, so a branch in another city is never shown
  const box = { lat: 0.09, lng: 0.09 / Math.cos((lat * Math.PI) / 180) };
  const found = await google<{ places?: Array<{ id: string }> }>("places:searchText", "places.id", {
    textQuery: name,
    pageSize: 1,
    locationRestriction: {
      rectangle: {
        low: { latitude: lat - box.lat, longitude: lng - box.lng },
        high: { latitude: lat + box.lat, longitude: lng + box.lng },
      },
    },
  });
  const id = found.places?.[0]?.id;
  const photo = id && (await google<{ photos?: GooglePhoto[] }>(`places/${encodeURIComponent(id)}`, "photos")).photos?.[0];
  if (!photo) throw new Refusal(404, "No photo");

  // Counted before asking, and not given back if it fails, so the count is never too low
  const day = googleDay();
  const mine = `googleday:${uid}:`;
  await env.LEDGER.prepare("DELETE FROM usage WHERE scope >= ? AND scope < ?").bind(mine, mine + day).run();
  if (
    !(await countUpTo(env, mine + day, +env.MAX_USER_GOOGLE_PHOTOS_PER_DAY)) ||
    !(await countUpTo(env, `google:${day.slice(0, 7)}`, +env.MAX_GOOGLE_PHOTOS_PER_MONTH))
  ) throw new Refusal(429, "No more Google photos for now");
  const { photoUri } = await google<{ photoUri: string }>(`${photo.name}/media?maxWidthPx=800&skipHttpRedirect=true`, "");
  return Response.json(
    { url: photoUri, author: photo.authorAttributions?.[0]?.displayName ?? "", page: photo.googleMapsUri ?? "" },
    { headers: { "Cache-Control": "no-store" } }
  );
}

async function route(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;
  const { method } = request;

  const reel = pathname.match(REEL)?.[1];
  if (reel) {
    if (method === "GET") {
      await signedIn(request, env);
      return send(request, env, reel);
    }
    if (method !== "PUT" && method !== "DELETE") throw new Refusal(405, "Not allowed");
    if (!(await isAdmin(request, env))) throw new Refusal(403, "Admins only");
    if (method === "PUT") return store(request, env, reel, ADMIN, ["video/mp4"], MAX_REEL);
    await env.MEDIA.delete(reel);
    await release(env, reel);
    return new Response(null, { status: 204 });
  }

  const photo = pathname.match(PHOTO);
  if (photo) {
    if (!["GET", "PUT", "DELETE"].includes(method)) throw new Refusal(405, "Not allowed");
    const uid = await signedIn(request, env);
    await mustBeInTrip(request, env, photo[1], uid);
    const key = `trips/${photo[1]}/${photo[2]}`;
    if (method === "GET") return send(request, env, key);
    if (method === "PUT") {
      const stored = store(request, env, key, uid, PHOTO_TYPES, MAX_PHOTO);
      // A phone that hangs up halfway would otherwise stop the clean-up and leave its space booked
      ctx.waitUntil(stored.catch(() => {}));
      return stored;
    }
    await env.MEDIA.delete(key);
    await release(env, key);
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

  if (pathname === "/v1/google-photo") {
    if (method !== "GET") throw new Refusal(405, "Not allowed");
    return googlePhoto(url, env, await signedIn(request, env));
  }

  if (pathname === "/v1/usage" && method === "GET") {
    if (!(await isAdmin(request, env))) throw new Refusal(403, "Admins only");
    const { results } = await env.LEDGER.prepare(
      "SELECT scope, amount FROM usage WHERE scope IN ('all', ?, ?)"
    ).bind(`writes:${new Date().toISOString().slice(0, 7)}`, `google:${googleDay().slice(0, 7)}`).all<{ scope: string; amount: number }>();
    const amount = (scope: string) => results.find((row) => row.scope.startsWith(scope))?.amount ?? 0;
    return Response.json({
      bytes: amount("all"),
      maxBytes: +env.MAX_TOTAL_BYTES,
      writesThisMonth: amount("writes:"),
      maxWritesPerMonth: +env.MAX_WRITES_PER_MONTH,
      googlePhotosThisMonth: amount("google:"),
      maxGooglePhotosPerMonth: +env.MAX_GOOGLE_PHOTOS_PER_MONTH,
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
