// Run after npm run build. Tailscale terminates HTTPS and proxies to loopback.
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { createReadStream, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { homedir } from "node:os";
import { backupHourly } from "./backup-trips.mjs";
import { createSync } from "./sync-rooms.mjs";
import send from "next/dist/compiled/send/index.js";

const root = resolve("out");
const compressed = new Set();
const tags = new Map();
const tag = data => '"' + createHash("sha256").update(data).digest("base64url") + '"';
send.mime.define({
  "text/javascript": ["mjs"],
  "application/wasm": ["wasm"],
  "application/manifest+json": ["webmanifest"],
}, true);
for (const name of readdirSync(root, { recursive: true })) {
  const path = "/" + name.replaceAll("\\", "/");
  const file = resolve(root, name);
  // A strong validator lets browsers reuse byte ranges of the same reel across builds.
  if (path.startsWith("/reels/") && path.endsWith(".mp4")) {
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    tags.set(path, '"' + hash.digest("base64url") + '"');
    continue;
  }
  if (!/\.(js|mjs|html|css|json|geojson|txt|svg|wasm|webp|png|webmanifest|gz)$/.test(name)) continue;
  const data = readFileSync(file);
  tags.set(path, tag(data));
  if (data.length < 1024 || /\.(webp|png|gz)$/.test(name)) continue;
  const gzip = gzipSync(data);
  writeFileSync(file + ".gz", gzip);
  tags.set(path + ".gz", tag(gzip));
  compressed.add(path);
}

const missing = readFileSync(resolve(root, "404.html"));

// Shared trips live outside the build, so a new version keeps them
const syncDir = process.env.TROUPE_SYNC_DIR ||
  resolve(process.env.LOCALAPPDATA || homedir(), "Troupe", "sync-data");
const sync = createSync(syncDir);
// A test server has its own folder, and its trips aren't worth keeping
const backupDir = process.env.TROUPE_BACKUP_DIR ||
  (!process.env.TROUPE_SYNC_DIR && resolve(homedir(), "Documents", "Troupe backups"));
if (backupDir) backupHourly(syncDir, backupDir);
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { sync.close(); process.exit(0); });

createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  if (await sync.handle(req, res)) return;
  if (!["GET", "HEAD"].includes(req.method)) return res.writeHead(405).end();
  let path = req.url.split("?")[0];
  if (path.endsWith("/")) path += "index.html";
  const hashed = path.startsWith("/_next/static/");
  const reel = path.startsWith("/reels/") && path.endsWith(".mp4");
  const media = /\.(mp4|webp|woff2|jpg|png)$/i.test(path);
  res.setHeader("Cache-Control", hashed ? "public, max-age=31536000, immutable" :
    reel ? "private, max-age=604800" :
    media ? "private, max-age=86400" : "no-cache");
  if (compressed.has(path)) {
    res.setHeader("Vary", "Accept-Encoding");
    if (!req.headers.range && /\bgzip\b(?!\s*;)/i.test(req.headers["accept-encoding"] ?? "")) {
      res.setHeader("Content-Type", send.mime.lookup(path));
      res.setHeader("Content-Encoding", "gzip");
      path += ".gz";
    }
  }
  if (tags.has(path)) res.setHeader("ETag", tags.get(path));
  send(req, path, { root, index: false, dotfiles: "deny" })
    .on("directory", () => res.writeHead(404).end())
    .on("error", error => {
      if (res.headersSent) return res.destroy();
      res.setHeader("Cache-Control", "no-store");
      res.removeHeader("ETag");
      res.removeHeader("Content-Encoding");
      const page = error.statusCode === 404 && req.headers.accept?.includes("text/html");
      if (page) res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.writeHead(error.statusCode ?? 500, error.headers ?? {}).end(page ? missing : undefined);
    })
    .pipe(res);
}).listen(Number(process.env.PORT || 18166), "127.0.0.1");
