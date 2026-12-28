// Real walks between the places in Explore and the stations near them, for public/transit/*-walks.json.
// Usage: node scripts/build-walks.mjs [--all]. Only new places are looked up, unless --all.
//
// Station exits and streets are OpenStreetMap's (ODbL, credited in the terms). The exits come from the Overpass API and
// the walks from FOSSGIS's Valhalla, both free and shared, so it asks for one place a second and never from the app.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const AGENT = "troupe-transit-build/1.0";
const NEAR_KM = 1;
/** An exit belongs to the nearest station, when it's this close */
const EXIT_KM = 0.4;
/** From the exit down to the platform */
const INSIDE = 120;
const CITIES = { seoul: "37.42,126.76,37.70,127.19", busan: "34.95,128.85,35.40,129.30" };

const pub = (path) => fileURLToPath(new URL(`../public/${path}`, import.meta.url));
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const km = (a, b) => {
  const rad = Math.PI / 180;
  return 6371 * Math.hypot((b[1] - a[1]) * rad * Math.cos(((a[0] + b[0]) / 2) * rad), (b[0] - a[0]) * rad);
};

async function ask(url, body, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { method: "POST", body, headers: { "User-Agent": AGENT }, signal: AbortSignal.timeout(40_000) });
      if (res.ok) return await res.json();
      throw new Error(`${res.status} from ${new URL(url).host}`);
    } catch (error) {
      if (i === tries) throw error;
      await wait(i * 5000);
    }
  }
}

/** The quickest exit of each station, from Valhalla's answer. exits: [station, ref, lat, lng] */
export function quickest(times, exits) {
  const best = new Map();
  times.forEach((time, i) => {
    const [station, ref] = exits[i];
    if (time === null || time === undefined) return;
    if (!best.has(station) || time < best.get(station)[1]) best.set(station, [station, time + INSIDE, ...(ref ? [ref] : [])]);
  });
  return [...best.values()].sort((a, b) => a[1] - b[1]);
}

async function build(city, box, all) {
  const out = pub(`transit/${city}-walks.json`);
  const old = !all && existsSync(out) ? json(out).places : [];
  const known = new Map(old.map((p) => [`${p[0]},${p[1]}`, p]));
  const stations = json(pub(`transit/${city}.json`)).stations.filter((s) => !s[4]).map(([, ko, lat, lng]) => ({ ko, at: [lat, lng] }));
  const spots = new Map();
  for (const { lat, lng } of json(pub(`catalog/${city}.json`)).places ?? json(pub(`catalog/${city}.json`))) {
    if (!lat || !lng) continue;
    const at = [Number(lat.toFixed(5)), Number(lng.toFixed(5))];
    const near = stations.filter((s) => km(at, s.at) <= NEAR_KM);
    if (near.length) spots.set(at.join(), { at, near });
  }
  const fresh = [...spots].filter(([key]) => !known.has(key));
  const exits = [];
  if (fresh.length) {
    const found = await ask("https://overpass-api.de/api/interpreter",
      new URLSearchParams({ data: `[out:json][timeout:30];node["railway"="subway_entrance"](${box});out;` }));
    for (const { lat, lon, tags } of found.elements) {
      const [station] = stations.map((s) => [s.ko, km([lat, lon], s.at)]).sort((a, b) => a[1] - b[1]);
      const ref = /^\d+(-\d+)?$/.test(tags?.ref ?? "") ? tags.ref : "";
      if (station[1] <= EXIT_KM) exits.push([station[0], ref, lat, lon]);
    }
    if (exits.length < 300) throw new Error(`${city}: only ${exits.length} station exits, so something's wrong`);
  }
  for (const [key, { at, near }] of fresh) {
    const to = near.flatMap((s) => {
      const own = exits.filter(([ko]) => ko === s.ko);
      return own.length ? own : [[s.ko, "", ...s.at]];
    });
    const answer = await ask("https://valhalla1.openstreetmap.de/sources_to_targets", JSON.stringify({
      sources: [{ lat: at[0], lon: at[1] }], targets: to.map(([, , lat, lon]) => ({ lat, lon })), costing: "pedestrian",
    }));
    known.set(key, [...at, quickest(answer.sources_to_targets[0].map((t) => t.time), to)]);
    await wait(1000);
  }
  // Places that left Explore stay: they can still be in someone's trip
  const places = [...known.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (fresh.length) writeFileSync(out, JSON.stringify({ source: "OpenStreetMap", updated: new Date().toISOString().slice(0, 10), places }));
  console.log(`${city}: ${fresh.length} new, ${places.length} places, ${places.reduce((n, p) => n + p[2].length, 0)} walks`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [city, box] of Object.entries(CITIES)) await build(city, box, process.argv.includes("--all"));
}
