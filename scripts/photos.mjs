// The guide's photos and their thumbnails, which are kept in Cloudflare (see cloudflare/README.md).
//   npm run photos:download  fills photos/ on a new computer, or replaces what differs from the list
//   npm run photos:index   lists the files in photos/ in data/photos.json, with sizes and versions
//   npm run photos:upload  stores what is missing or changed there, then checks every file. Safe to run again
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, utimesSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const LIST = "data/photos.json";
const DIR = "photos/";
const site = (process.env.TROUPE_STORAGE_URL ?? "https://troupe-storage.troupe-07d.workers.dev").replace(/\/+$/, "");
const FOLDERS = ["guide", "places", "non-commercial-photos"];
const hash = (kind, data) => createHash(kind).update(data).digest("hex");
const versionOf = (data) => hash("sha256", data).slice(0, 16);

export function index({ dir = DIR, list = LIST, guide = "data/guide.json" } = {}) {
  if (!existsSync(dir)) throw new Error("No photos folder here. Run npm run photos:download first");
  const covers = new Set(JSON.parse(readFileSync(guide, "utf8")).map((entry) => entry.photos?.[0]));
  const found = {};
  for (const folder of [...FOLDERS, ...["small", "card"].flatMap((size) => FOLDERS.map((name) => `thumbs/${size}/${name}`))]) {
    const folderPath = join(dir, folder);
    if (!existsSync(folderPath)) continue;
    for (const name of readdirSync(folderPath).filter((n) => n.endsWith(".webp")).sort()) {
      // Thumbnails left from a photo that is gone, or that is never shown small
      if (folder.startsWith("thumbs/") && (!found[`${folder.split("/")[2]}/${name}`] || (folder.endsWith("/guide") && !covers.has(name)))) continue;
      const data = readFileSync(join(folderPath, name));
      found[`${folder}/${name}`] = [data.length, versionOf(data)];
    }
  }
  writeFileSync(list, JSON.stringify(found).replaceAll("],", "],\n") + "\n");
  console.log(`${Object.keys(found).length} files listed`);
  return found;
}

async function download() {
  const list = Object.entries(JSON.parse(readFileSync(LIST, "utf8")));
  const queue = list.filter(([path, [, version]]) => !existsSync(DIR + path) || versionOf(readFileSync(DIR + path)) !== version);
  // One time for all, or a thumbnail that arrives before its photo looks out of date and is made again
  const now = new Date();
  console.log(`${list.length} photos, ${queue.length} to download`);
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let next; (next = queue.shift()); ) {
      const [path, [, version]] = next;
      const res = await fetch(`${site}/v1/photos/${path}`, { signal: AbortSignal.timeout(60_000) });
      const data = Buffer.from(await res.arrayBuffer());
      if (!res.ok || versionOf(data) !== version) throw new Error(`${path}: ${res.ok ? "not the listed version" : res.status}. Run this again`);
      mkdirSync(dirname(DIR + path), { recursive: true });
      writeFileSync(DIR + path, data);
      utimesSync(DIR + path, now, now);
    }
  }));
  console.log(`All ${list.length} are in ${DIR}`);
}

async function upload() {
  const tokenFile = join(homedir(), ".config", "troupe", "admin-token");
  const token = process.env.TROUPE_ADMIN_TOKEN ?? (existsSync(tokenFile) ? readFileSync(tokenFile, "utf8").trim() : "");
  if (!token) throw new Error(`No admin token at ${tokenFile}. cloudflare/README.md says how to make it`);

  const call = async (method, path, body) => {
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(`${site}/v1/${path}`, {
        method, body, signal: AbortSignal.timeout(60_000),
        headers: { Authorization: `Bearer ${token}`, ...(body && { "Content-Type": "image/webp" }) },
      }).catch((error) => ({ ok: false, status: 0, text: async () => error.message }));
      if (res.ok) return res;
      const why = (await res.text()).slice(0, 200);
      // A try whose answer got lost did store the file. The check at the end compares it
      if (res.status === 409 && method === "PUT" && attempt > 1) return res;
      if ((res.status && res.status < 500) || res.status === 507 || attempt === 4) throw new Error(`${method} ${path}: ${res.status} ${why}`);
      await new Promise((done) => setTimeout(done, 1000 * 2 ** attempt));
    }
  };
  const stored = async () => {
    const all = new Map();
    let cursor = "";
    do {
      const page = await (await call("GET", "photos" + (cursor && `?cursor=${encodeURIComponent(cursor)}`))).json();
      for (const { key, md5 } of page.photos) all.set(key.slice("photos/".length), md5);
      cursor = page.cursor ?? "";
    } while (cursor);
    return all;
  };

  const wanted = new Map();
  for (const [path, [, version]] of Object.entries(JSON.parse(readFileSync(LIST, "utf8")))) {
    const data = existsSync(DIR + path) ? readFileSync(DIR + path) : null;
    if (!data || versionOf(data) !== version) throw new Error(`${path} isn't the file in ${LIST}. Run npm run photos:index`);
    wanted.set(path, hash("md5", data));
  }
  const before = await stored();
  const queue = [...wanted].filter(([path, md5]) => before.get(path) !== md5).map(([path]) => path);
  console.log(`${wanted.size} photos, ${queue.length} to store`);
  let done = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let path; (path = queue.shift()); ) {
      // Files are never overwritten, so a changed one goes first
      if (before.has(path)) await call("DELETE", "photos/" + path);
      await call("PUT", "photos/" + path, readFileSync(DIR + path));
      if (++done % 500 === 0) console.log(`${done} stored`);
    }
  }));

  const after = await stored();
  const wrong = [...wanted].filter(([path, md5]) => after.get(path) !== md5).map(([path]) => path);
  const extra = [...after.keys()].filter((path) => !wanted.has(path));
  if (extra.length) console.log(`${extra.length} stored photos aren't in the list and were left alone, such as ${extra[0]}`);
  if (wrong.length) throw new Error(`${wrong.length} photos are missing or damaged, such as ${wrong[0]}. Run this again`);
  console.log(`All ${wanted.size} are stored and match`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const run = { download, index, upload }[process.argv[2]];
  if (!run) throw new Error("Use download, index or upload");
  await Promise.resolve().then(run).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
