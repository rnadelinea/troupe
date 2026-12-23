// Embed revisions in the exported worker. Only files actually requested are cached.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const assets = {};
let remaining = 24 * 1024 * 1024;
for (const dir of ["catalog", "thumbs/rail", "thumbs/brands"]) {
  for (const name of readdirSync("out/" + dir, { recursive: true }).sort()) {
    if (!name.endsWith(dir === "catalog" ? ".json" : ".webp")) continue;
    const path = dir + "/" + name.replaceAll("\\", "/");
    const data = readFileSync("out/" + path);
    if (data.length > remaining || data.length > 1024 * 1024) continue;
    remaining -= data.length;
    assets[path] = createHash("sha256").update(data).digest("hex").slice(0, 16);
  }
}
// What the app needs to open without a connection
const page = readFileSync("out/index.html", "utf8");
const shell = [...new Set([
  ...(page.match(/_next\/static\/[^"\\]+/g) ?? []),
  ...readdirSync("out/_next/static/media").map((name) => "_next/static/media/" + name),
  "manifest.webmanifest",
])].filter((path) => !path.endsWith(".gz") && !path.includes("polyfills"));
const version = createHash("sha256").update(page).digest("hex").slice(0, 16);
const worker = readFileSync("public/sw.js", "utf8");
writeFileSync("out/sw.js", "self.troupeAssets = " + JSON.stringify(assets) +
  ";\nself.troupeShell = " + JSON.stringify({ version, files: shell }) + ";\n" + worker);
