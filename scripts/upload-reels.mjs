// Sends the prepared reels to Cloudflare storage and lists them in data/cloud-reels.json,
// which goes in git so any build knows about them. Run after npm run reels:prepare.
// Needs STORAGE_URL, and ADMIN_TOKEN as set on the Worker.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

const base = (process.env.STORAGE_URL || process.env.NEXT_PUBLIC_STORAGE_URL || "").replace(/\/+$/, "");
const token = process.env.ADMIN_TOKEN;
if (!base || !token) throw new Error("Set STORAGE_URL and ADMIN_TOKEN first");
const headers = { Authorization: "Bearer " + token };
const list = "data/cloud-reels.json";
const stored = JSON.parse(readFileSync(list, "utf8"));

async function ask(method, path, options = {}) {
  const res = await fetch(base + "/v1/" + path, { method, ...options, headers: { ...headers, ...options.headers } });
  if (!res.ok) throw new Error(method + " " + path + ": " + res.status + " " + (await res.text()));
  return res;
}

for (const size of ["240", "480"]) {
  const dir = "public/reels/" + size;
  if (!existsSync(dir)) continue;
  for (const name of readdirSync(dir).sort()) {
    if (!/^[\w-]{8,15}\.mp4$/.test(name)) continue;
    const path = "reels/" + size + "/" + name;
    const data = readFileSync("public/" + path);
    const version = createHash("sha256").update(data).digest("hex").slice(0, 16);
    if (stored[path]?.version === version) continue;
    // Files are never overwritten. This also clears one left by an upload that was cut short.
    await ask("DELETE", path);
    await ask("PUT", path, { headers: { "Content-Type": "video/mp4" }, body: data });
    stored[path] = { bytes: data.length, version };
    writeFileSync(list, JSON.stringify(stored, null, 2) + "\n");
    console.log("Uploaded", path, (data.length / 1e6).toFixed(1) + " MB");
  }
}
const usage = await (await ask("GET", "usage")).json();
console.log("Storage: " + (usage.bytes / 1e9).toFixed(2) + " of " + usage.maxBytes / 1e9 + " GB");
