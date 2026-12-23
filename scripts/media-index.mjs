// Admin-managed resources only. Keep sizes and revisions current on each export.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const json = name => JSON.parse(readFileSync("data/" + name + ".json", "utf8"));
const countries = new Map(json("cities").map(city => [city.city, city.country]));
const files = new Map();
function add(path, country, quality = "photos") {
  if (!country || files.has(path) || !existsSync("public/" + path)) return;
  const data = readFileSync("public/" + path);
  const version = createHash("sha256").update(data).digest("hex").slice(0, 16);
  files.set(path, { path, country, quality, bytes: data.length, version });
}
function photo(path, country, cover) {
  add(path, country);
  if (cover) {
    add("thumbs/small/" + path, country);
    add("thumbs/card/" + path, country);
  }
}
for (const entry of json("guide")) {
  const country = countries.get(entry.city) ?? "Japan";
  entry.photos?.forEach((name, i) => photo("guide/" + name, country, i === 0));
  for (const code of entry.reels ?? []) {
    for (const quality of ["240", "480"]) {
      add("reels/" + quality + "/" + code + ".mp4", country, quality);
    }
  }
}
for (const [id, place] of Object.entries(json("place-photos"))) {
  if (place.page) photo("places/" + id + ".webp", countries.get(place.city), true);
}
writeFileSync("public/media-index.json", JSON.stringify([...files.values()]));
