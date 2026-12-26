// Admin-managed resources only. Keep sizes and revisions current on each export.
import { readFileSync, writeFileSync } from "node:fs";

const json = name => JSON.parse(readFileSync("data/" + name + ".json", "utf8"));
const countries = new Map(json("cities").map(city => [city.city, city.country]));
const stored = json("photos");
const files = new Map();
function add(path, country, city) {
  if (!country || files.has(path)) return;
  if (!stored[path]) return;
  const [bytes, version] = stored[path];
  files.set(path, { path, country, ...(city && { city }), bytes, version });
}
function photo(path, country, cover, city) {
  add(path, country, city);
  if (cover) {
    add("thumbs/small/" + path, country, city);
    add("thumbs/card/" + path, country, city);
  }
}
for (const entry of json("guide")) {
  const country = countries.get(entry.city) ?? "Japan";
  entry.photos?.forEach((name, i) => photo("guide/" + name, country, i === 0));
}
for (const [id, place] of Object.entries(json("place-photos"))) {
  if (place.page) photo("places/" + id + ".webp", countries.get(place.city), true, place.city);
}
for (const place of Object.values(json("non-commercial-photos"))) {
  photo("non-commercial-photos/" + place.file, countries.get(place.city), true, place.city);
}
writeFileSync("public/media-index.json", JSON.stringify([...files.values()]));
