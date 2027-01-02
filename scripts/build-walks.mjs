// Real walks between the places in Explore and the stations near them, for public/transit/*-walks.json.
// Usage: node scripts/build-walks.mjs [city] [--all]. Only new places are looked up after a cache upgrade, unless --all.
//
// Station exits and streets are OpenStreetMap's (ODbL, credited in the terms). The exits come from the Overpass API and
// the walks from FOSSGIS's Valhalla, both free and shared, so it asks for one place a second and never from the app.
import { overpass, requestJson } from "./refresh-http.mjs";
import { setTimeout as wait } from "node:timers/promises";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Older results compared street time with platform time and could pick a slower exit.
const WALK_VERSION = 2;
const NEAR_KM = 1;
/** An exit belongs to the nearest station, when it's this close */
const EXIT_KM = 0.4;
/** From the exit down to the platform */
const INSIDE = 120;
/** Valhalla takes 100 points at once, and Umeda has more exits than that */
const AT_ONCE = 90;
/** Where to look for exits, and how few there can be before something's wrong */
const CITIES = {
  seoul: ["37.42,126.76,37.70,127.19", 300], busan: ["34.95,128.85,35.40,129.30", 300], osaka: ["34.53,135.36,34.80,135.62", 300],
  kyoto: ["34.92,135.69,35.07,135.83", 60], nagoya: ["35.07,136.83,35.24,137.05", 200],
  nara: ["34.47,135.68,34.75,135.88", 0],
  kanazawa: ["36.44,136.55,36.65,136.72", 0],
  takayama: ["36.04,137.15,36.27,137.32", 0],
  taipei: ["24.95,121.40,25.20,121.65", 0],
  kaohsiung: ["22.55,120.25,22.75,120.40", 0],
  taichung: ["24.08,120.58,24.22,120.75", 0],
};

const pub = (path) => fileURLToPath(new URL(`../public/${path}`, import.meta.url));
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const km = (a, b) => {
  const rad = Math.PI / 180;
  return 6371 * Math.hypot((b[1] - a[1]) * rad * Math.cos(((a[0] + b[0]) / 2) * rad), (b[0] - a[0]) * rad);
};

/** The quickest exit of each station, from Valhalla's answer. exits: [station, ref, lat, lng] */
export function quickest(times, exits) {
  const best = new Map();
  times.forEach((time, i) => {
    const [station, ref] = exits[i];
    if (!Number.isFinite(time) || time < 0) return;
    const total = time + INSIDE;
    if (!best.has(station) || total < best.get(station)[1]) best.set(station, [station, total, ...(ref ? [ref] : [])]);
  });
  return [...best.values()].sort((a, b) => a[1] - b[1]);
}

/** Seconds on foot to each exit, one request a second */
async function walkTimes(at, to) {
  const answer = await requestJson(["https://valhalla1.openstreetmap.de/sources_to_targets"], {
    timeoutMs: 40_000,
    body: JSON.stringify({
      sources: [{ lat: at[0], lon: at[1] }],
      targets: to.map(([, , lat, lon]) => ({ lat, lon })),
      costing: "pedestrian",
    }),
    validate(data) {
      const row = data?.sources_to_targets?.[0];
      const valid = (t) => t?.time === null || (Number.isFinite(t?.time) && t.time >= 0);
      if (!Array.isArray(row) || row.length !== to.length || !row.every(valid)) {
        throw new Error("Incomplete walking times");
      }
    },
  });
  await wait(1000);
  return answer.sources_to_targets[0].map((t) => t.time);
}

async function build(city, [box, fewest], all) {
  const out = pub(`transit/${city}-walks.json`);
  const cached = existsSync(out) ? json(out) : null;
  const old = cached?.places ?? [];
  const known = new Map(old.map((p) => [`${p[0]},${p[1]}`, p]));
  const stations = json(pub(`transit/${city}.json`)).stations.filter((s) => !s[4]).map(([, ko, lat, lng]) => ({ ko, at: [lat, lng] }));
  const spots = new Map();
  const catalog = json(pub(`catalog/${city}.json`));
  for (const { lat, lng } of catalog.places ?? catalog) {
    if (!lat || !lng) continue;
    const at = [Number(lat.toFixed(5)), Number(lng.toFixed(5))];
    const near = stations.filter((s) => km(at, s.at) <= NEAR_KM);
    if (near.length) spots.set(at.join(), { at, near });
  }
  const rebuild = all || cached?.version !== WALK_VERSION;
  const fresh = [...spots].filter(([key]) => rebuild || !known.has(key));
  const exits = [];
  if (fresh.length) {
    const found = await overpass(`node["railway"="subway_entrance"](${box});out;`, 30, fewest);
    for (const { lat, lon, tags } of found) {
      let nearest;
      let distance = EXIT_KM;
      for (const station of stations) {
        const away = km([lat, lon], station.at);
        if (away <= distance) [nearest, distance] = [station.ko, away];
      }
      const ref = /^([A-Z]{1,2}-?)?\d+(-?[A-Z\d]+)?$/.test(tags?.ref ?? "") ? tags.ref : "";
      if (nearest) exits.push([nearest, ref, lat, lon]);
    }
    if (exits.length < fewest) throw new Error(`${city}: only ${exits.length} station exits, so something's wrong`);
  }
  for (const [key, { at, near }] of fresh) {
    const to = near.flatMap((s) => {
      const own = exits.filter(([ko]) => ko === s.ko);
      return own.length ? own : [[s.ko, "", ...s.at]];
    });
    const times = [];
    for (let i = 0; i < to.length; i += AT_ONCE) times.push(...await walkTimes(at, to.slice(i, i + AT_ONCE)));
    const walks = quickest(times, to);
    if (walks.length || !known.has(key)) known.set(key, [...at, walks]);
  }
  // Places that left Explore stay: they can still be in someone's trip
  const places = [...known.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (fresh.length && (cached?.version !== WALK_VERSION || JSON.stringify(old) !== JSON.stringify(places))) {
    const updated = new Date().toISOString().slice(0, 10);
    writeFileSync(out + ".tmp", JSON.stringify({ source: "OpenStreetMap", version: WALK_VERSION, updated, places }));
    renameSync(out + ".tmp", out);
  }
  console.log(`${city}: ${fresh.length} checked, ${places.length} places, ${places.reduce((n, p) => n + p[2].length, 0)} walks`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const only = process.argv.slice(2).find((arg) => arg in CITIES);
  for (const [city, where] of Object.entries(CITIES)) {
    if (only && city !== only) continue;
    try {
      await build(city, where, process.argv.includes("--all"));
    } catch (error) {
      console.error(`${city}: keeping previous walks. ${error.message}`);
      process.exitCode = 1;
    }
  }
}
