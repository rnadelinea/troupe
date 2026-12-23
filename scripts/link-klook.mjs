/**
 * Brings the prices and ratings in data/place-klook.json up to date with the
 * gathered listings. Which listing belongs to which place is chosen by hand there.
 */
import { readFile, writeFile } from "node:fs/promises";

const read = async (name) => JSON.parse(await readFile(new URL(`../data/${name}`, import.meta.url), "utf8"));
const [linked, gathered, checked] = await Promise.all(
  ["place-klook.json", "klook-listings.json", "klook.json"].map(read)
);
const idOf = (url) => /activity\/(\d+)/.exec(url)?.[1];
const latest = new Map([
  ...gathered.listings.map((r) => [r.slug.split("-")[0], r]),
  ...checked.map((r) => [r.id, { ...r, usd: r.currency === "USD" ? r.price : undefined }]),
]);
for (const [place, options] of Object.entries(linked.places))
  for (const option of options) {
    const row = latest.get(idOf(option.url));
    if (!row) {
      console.warn(`${place}: ${option.label} is no longer in the listings`);
      continue;
    }
    for (const field of ["usd", "rating", "reviews"]) {
      if (row[field]) option[field] = row[field];
      else delete option[field];
    }
  }
linked.collected = gathered.collected;
await writeFile(new URL("../data/place-klook.json", import.meta.url), JSON.stringify(linked, null, 2) + "\n");
