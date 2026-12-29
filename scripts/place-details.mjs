// Photo credits, confirmed facts and bookings, one file a city, so a phone only fetches the cities of its trips.
// Runs before dev and build. The app reads them in src/lib/place-details.ts
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const data = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), "utf8"));
const optionalData = (name, fallback) => {
  const url = new URL(`../data/${name}.json`, import.meta.url);
  return existsSync(url) ? JSON.parse(readFileSync(url, "utf8")) : fallback;
};

export function placeDetails() {
  const cities = new Map(
    data("cities").map(({ city, slug }) => [city, { slug, city, photos: [], facts: [], klook: {}, localNames: [] }])
  );
  const of = (city, what) => {
    const file = cities.get(city);
    if (!file) throw new Error(`${what} is in "${city}", which isn't in data/cities.json`);
    return file;
  };
  const cityOf = new Map();
  for (const [id, { name, city, ...credit }] of Object.entries(data("place-photos"))) {
    of(city, id).photos.push({ name, path: `places/${id}.webp`, ...credit });
    cityOf.set(name, city);
  }
  for (const [id, p] of Object.entries(data("non-commercial-photos"))) {
    // Saved trips still have the name from before it changed
    for (const name of [p.name, p.formerly]) {
      if (name) of(p.city, id).photos.push({ name, path: `non-commercial-photos/${p.file}`, author: p.source, page: p.page });
    }
  }
  for (const { name, city, facts } of data("place-facts.app").facts) of(city, name).facts.push({ name, facts });
  for (const p of [...data("guide"), ...data("curated-places")]) cityOf.set(p.name, p.city);
  for (const [name, options] of Object.entries(data("place-klook").places)) of(cityOf.get(name), name).klook[name] = options;
  for (const entry of optionalData("place-local-names", [])) {
    if (entry.city && cities.has(entry.city)) {
      cities.get(entry.city).localNames.push({
        name: entry.name,
        localName: entry.localName ?? "",
        localAddress: entry.localAddress ?? "",
      });
    }
  }
  return [...cities.values()];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = new URL("../public/details/", import.meta.url);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const { slug, ...file } of placeDetails()) writeFileSync(new URL(`${slug}.json`, dir), JSON.stringify(file));
}
