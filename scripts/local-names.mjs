// Fetches native-script names from Wikidata (CC0) for curated places in Japan and South Korea,
// merges them into data/place-local-names.json, and prints misses for manual review.
// Run by hand: node scripts/local-names.mjs [Japan|South Korea]
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const dataPath = new URL("../data/place-local-names.json", import.meta.url);
const curated = JSON.parse(readFileSync(new URL("../data/curated-places.json", import.meta.url), "utf8"));
const existing = existsSync(dataPath) ? JSON.parse(readFileSync(dataPath, "utf8")) : [];
const byKey = new Map(existing.map((e) => [`${e.city.toLowerCase()}::${e.name.toLowerCase()}`, e]));

const LANG = { Japan: "ja", "South Korea": "ko" };
const wantedCountry = process.argv[2];
const targets = curated.filter((p) => {
  if (!LANG[p.country]) return false;
  if (wantedCountry && p.country !== wantedCountry) return false;
  return !byKey.has(`${p.city.toLowerCase()}::${p.name.toLowerCase()}`);
});

function haversineKm(aLat, aLng, bLat, bLng) {
  const R = 6371;
  const r = (d) => (d * Math.PI) / 180;
  const dLat = r(bLat - aLat);
  const dLng = r(bLng - aLng);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

async function wikidataNative(place, lang) {
  const searchUrl =
    `https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=en&limit=4` +
    `&search=${encodeURIComponent(place.name)}`;
  const res = await fetch(searchUrl, { headers: { "User-Agent": "TroupeTripPlanner/1.0" } });
  if (!res.ok) return null;
  const json = await res.json();
  const ids = (json.search ?? []).map((s) => s.id);
  if (!ids.length) return null;

  const entUrl =
    `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=labels|claims&languages=${lang}` +
    `&ids=${encodeURIComponent(ids.join("|"))}`;
  const entRes = await fetch(entUrl, { headers: { "User-Agent": "TroupeTripPlanner/1.0" } });
  if (!entRes.ok) return null;
  const entities = (await entRes.json()).entities ?? {};

  for (const id of ids) {
    const ent = entities[id];
    const label = ent?.labels?.[lang]?.value;
    const coord = ent?.claims?.P625?.[0]?.mainsnak?.datavalue?.value;
    if (!label || !coord) continue;
    if (haversineKm(place.lat, place.lng, coord.latitude, coord.longitude) <= 0.35) {
      return { localName: label, localAddress: "" };
    }
  }
  return null;
}

const misses = [];
let added = 0;

for (const place of targets) {
  const found = await wikidataNative(place, LANG[place.country]).catch(() => null);
  if (found) {
    byKey.set(`${place.city.toLowerCase()}::${place.name.toLowerCase()}`, {
      city: place.city,
      name: place.name,
      localName: found.localName,
      localAddress: found.localAddress,
    });
    added++;
  } else {
    misses.push(`${place.city} | ${place.name}`);
  }
  await new Promise((r) => setTimeout(r, 400));
}

const sorted = [...byKey.values()].sort((a, b) =>
  `${a.city}::${a.name}`.localeCompare(`${b.city}::${b.name}`)
);
writeFileSync(dataPath, `${JSON.stringify(sorted, null, 2)}\n`);
console.log(`Added ${added} local names (${sorted.length} total). Misses: ${misses.length}`);
if (misses.length) console.log(misses.slice(0, 40).join("\n"));
