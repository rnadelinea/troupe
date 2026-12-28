// Keeps dated copies of every trip in Firestore, with its photos, in a private folder on this computer.
// It only reads. Setup is in README.md.
//   npm run trips:backup
//   npm run trips:restore                       lists what there is
//   npm run trips:restore -- 2027-01-15 trip-x  makes a file for "Import a trip file" in the app
import { execFile } from "node:child_process";
import { createSign } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

const KEEP_DAYS = 14;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Ids become file names, so nothing that could lead to another folder */
const SAFE = /^[\w-]{1,128}$/;
const two = (n) => String(n).padStart(2, "0");
const dayOf = (now) => `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
const EXTENSIONS = { "image/webp": "webp", "image/jpeg": "jpg", "image/png": "png" };

/** A Firestore value, as its REST API sends it, as plain JSON */
export function plain(value) {
  const [kind, held] = Object.entries(value)[0];
  if (kind === "mapValue") return plainFields(held.fields);
  if (kind === "arrayValue") return (held.values ?? []).map(plain);
  if (kind === "integerValue" || kind === "doubleValue") return Number(held);
  return kind === "nullValue" ? null : held;
}
export const plainFields = (fields = {}) =>
  Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, plain(value)]));

/** Every photo a trip mentions, once each */
export function photosIn(trip) {
  const found = new Map();
  JSON.stringify(trip, (_, value) => {
    if (typeof value?.mimeType === "string" && value.mimeType.startsWith("image/") && value.id) found.set(value.id, value);
    return value;
  });
  return [...found.values()];
}

function looksRight(bytes, mimeType) {
  const start = bytes.subarray(0, 12).toString("latin1");
  if (mimeType === "image/webp") return start.startsWith("RIFF") && start.endsWith("WEBP");
  if (mimeType === "image/png") return start.startsWith("\x89PNG");
  return mimeType === "image/jpeg" && start.startsWith("\xff\xd8\xff");
}

const photoPath = (into, tripId, photo) => join(into, "photos", tripId, `${photo.id}.${EXTENSIONS[photo.mimeType]}`);

/** Beside the old one first, so a copy cut short never replaces a good one. Only this account can read it. */
function save(path, data) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path + ".new", data, { mode: 0o600 });
  renameSync(path + ".new", path);
}

/**
 * `trips` is what the database holds and `photoOf` gets one photo's bytes. Old days are only dropped after
 * a complete backup, so a run of bad ones never uses up the good ones.
 */
export async function saveBackup({ trips, photoOf, into, now = new Date() }) {
  if (!trips.length) throw new Error("The database gave no trips, so nothing was saved");
  const problems = [];
  let added = 0;
  const today = join(into, dayOf(now));
  for (const trip of trips) {
    if (!SAFE.test(trip.id)) {
      problems.push("A trip has an id that can’t be a file name");
      continue;
    }
    save(join(today, `${trip.id}.json`), JSON.stringify(trip, null, 1));
    for (const photo of photosIn(trip)) {
      const name = `photo ${photo.id} in trip ${trip.id}`;
      if (!SAFE.test(photo.id) || !EXTENSIONS[photo.mimeType]) {
        problems.push(`Skipped ${name}`);
        continue;
      }
      // Photos never change once stored, so all days share one set, and none is removed
      const path = photoPath(into, trip.id, photo);
      if (existsSync(path)) continue;
      try {
        const bytes = await photoOf(trip.id, photo);
        if (!bytes || !looksRight(bytes, photo.mimeType)) throw new Error("not a picture");
        save(path, bytes);
        added += 1;
      } catch (error) {
        problems.push(`Couldn’t get ${name}: ${error.message}`);
      }
    }
  }
  if (!problems.length) {
    const days = readdirSync(into).filter((name) => DAY.test(name)).sort();
    for (const old of days.slice(0, -KEEP_DAYS)) rmSync(join(into, old), { recursive: true, force: true });
  }
  return { day: dayOf(now), trips: trips.length, added, problems };
}

/** A saved trip as a file the app opens as a new trip, so it never touches the original */
export function tripFile(into, day, tripId) {
  if (!DAY.test(day) || !SAFE.test(tripId)) throw new Error("Give a day such as 2027-01-15 and a trip’s id");
  const trip = JSON.parse(readFileSync(join(into, day, `${tripId}.json`), "utf8"));
  let missing = 0;
  const text = JSON.stringify(trip, (key, value) => {
    if (["uid", "ownerUid", "memberUids", "updatedByUid", "inviteCode", "cloud"].includes(key)) return undefined;
    if (typeof value?.mimeType !== "string" || !EXTENSIONS[value.mimeType] || !SAFE.test(value.id)) return value;
    const path = photoPath(into, tripId, value);
    if (existsSync(path)) return { ...value, localDataUrl: `data:${value.mimeType};base64,${readFileSync(path).toString("base64")}` };
    missing += 1;
    return value;
  });
  return { title: String(trip.title), text, missing };
}

/** Expand a leading "~/" or "~\" to the user's home folder. */
export function expandHome(path) {
  return path.replace(/^~(?=[/\\])/, homedir());
}

/** Trips are private, and everything in this repository can end up on GitHub */
export function outsideGit(path) {
  for (let at = resolve(path); ; at = dirname(at)) {
    if (existsSync(join(at, ".git"))) return false;
    if (at === dirname(at)) return true;
  }
}

async function signIn(key) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const address = "https://oauth2.googleapis.com/token";
  const claim = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({
    iss: key.client_email, scope: "https://www.googleapis.com/auth/datastore", aud: address, iat: now, exp: now + 3600,
  })}`;
  const assertion = `${claim}.${createSign("RSA-SHA256").update(claim).sign(key.private_key, "base64url")}`;
  const res = await fetch(address, {
    method: "POST",
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Google refused the key (${res.status})`);
  return (await res.json()).access_token;
}

function firestore(project, token) {
  const base = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/`;
  const ask = async (path) => {
    const res = await fetch(base + path, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`Firestore answered ${res.status}${res.status === 403 ? ". The key needs the Cloud Datastore Viewer role" : ""}`);
    return res.json();
  };
  return {
    async trips() {
      const all = [];
      let page = "";
      do {
        const { documents = [], nextPageToken } = await ask(`trips?pageSize=50${page && `&pageToken=${encodeURIComponent(page)}`}`);
        for (const doc of documents) all.push({ ...plainFields(doc.fields), id: doc.name.split("/").pop() });
        page = nextPageToken ?? "";
      } while (page);
      return all;
    },
    async photo(tripId, photoId) {
      const { dataUrl } = plainFields((await ask(`trips/${tripId}/images/${photoId}`)).fields);
      return Buffer.from(String(dataUrl).split(",")[1] ?? "", "base64");
    },
  };
}

/** Straight from the bucket, with this computer's own `wrangler login` */
async function bucketPhoto(tripId, photoId) {
  const folder = fileURLToPath(new URL("../cloudflare/", import.meta.url));
  const wrangler = fileURLToPath(new URL("../cloudflare/node_modules/wrangler/bin/wrangler.js", import.meta.url));
  const file = join(tmpdir(), `troupe-${process.pid}-${photoId}`);
  try {
    await promisify(execFile)(process.execPath,
      [wrangler, "r2", "object", "get", `troupe-media/trips/${tripId}/${photoId}`, "--remote", "--file", file],
      { cwd: folder, timeout: 60_000, env: { ...process.env, WRANGLER_HIDE_BANNER: "true" } }
    ).catch(() => { throw new Error("Cloudflare didn’t give it. Try npx wrangler login in the cloudflare folder"); });
    return readFileSync(file);
  } finally {
    rmSync(file, { force: true });
  }
}

async function main([command, day, tripId]) {
  const into = process.env.TROUPE_BACKUP_DIR && expandHome(process.env.TROUPE_BACKUP_DIR);
  if (!into) throw new Error("Set TROUPE_BACKUP_DIR in .env.local to the folder for the backups");
  if (!outsideGit(into)) throw new Error("The backup folder is inside a git repository. Pick one that isn’t");

  if (command === "restore") {
    if (!day) {
      for (const name of readdirSync(into).filter((n) => DAY.test(n)).sort())
        for (const file of readdirSync(join(into, name)).filter((n) => n.endsWith(".json")))
          console.log(name, file.slice(0, -5), JSON.parse(readFileSync(join(into, name, file), "utf8")).title);
      return;
    }
    const { title, text, missing } = tripFile(into, day, tripId ?? "");
    const out = join(into, "restored", `${title.replace(/[^\p{L}\p{N} -]/gu, "").trim().slice(0, 60) || "Trip"} ${day}.json`);
    save(out, text);
    console.log(`Made ${out}${missing ? `, without ${missing} photos that weren’t backed up` : ""}`);
    console.log("In the app, open it with Import a trip file. It comes in as a new trip.");
    return;
  }

  const keyPath = expandHome(process.env.TROUPE_BACKUP_KEY ?? "~/.config/troupe/firebase-backup-key.json");
  if (!existsSync(keyPath)) throw new Error(`No key at ${keyPath}`);
  if (!outsideGit(keyPath)) throw new Error("The key is inside a git repository. Move it out");
  // Windows file modes always report group/other bits; rely on NTFS ACLs there instead.
  if (process.platform !== "win32" && (statSync(keyPath).mode & 0o077)) throw new Error(`Other accounts can read the key. Run: chmod 600 "${keyPath}"`);
  const key = JSON.parse(readFileSync(keyPath, "utf8"));
  const store = firestore(key.project_id, await signIn(key));
  const done = await saveBackup({
    trips: await store.trips(),
    photoOf: (id, photo) => (photo.cloud ? bucketPhoto(id, photo.id) : store.photo(id, photo.id)),
    into,
  });
  console.log(`Backed up ${done.trips} trips and ${done.added} new photos for ${done.day}`);
  for (const problem of done.problems) console.error(problem);
  if (done.problems.length) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
