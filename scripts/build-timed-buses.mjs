// Buses with a published timetable, for public/transit/*-buses.json. Every bus of every day, so nothing here is averaged.
// Usage: node scripts/build-timed-buses.mjs [folder with the source files]. Without one it downloads them, as the monthly refresh does.
//
// SOURCES, all GTFS files under CC BY 4.0:
//   gtfs-data.jp   Nohi Bus's loops in Takayama, its local lines and its mountain lines, and Takayama City's own buses
//   data.bodik.jp  City of Nagoya's buses
//   catalog-data.city.kanazawa.ishikawa.jp  City of Kanazawa's Flat Bus
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "./build-transit.mjs";

const REPOSITORY = "https://api.gtfs-data.jp/v2/organizations";
const feed = (org, id) => ({ id, url: `${REPOSITORY}/${org}/feeds/${id}/files/feed.zip` });
const CITIES = {
  takayama: {
    city: "Takayama", source: "Nohi Bus and Takayama City", least: 80,
    feeds: [feed("nouhibus", "takayama_shuyu"), feed("nouhibus", "nouhibus"), feed("nouhibus", "nouhibus_kanko"), feed("takayamacity", "noramaicar")],
    // Its files go as far as Gifu. This is the city, Furukawa, Hirayu, Shinhotaka and Kamikochi
    box: [35.95, 137.1, 36.35, 137.7],
  },
  nagoya: {
    city: "Nagoya", source: "Transportation Bureau, City of Nagoya", least: 500,
    // Each timetable gets a new address, so the newest is looked up
    feeds: [{ id: "bus", dataset: "https://data.bodik.jp/api/3/action/package_show?id=c5794008-8053-42ab-99b9-ee7f6fdf9a9e" }],
  },
  kanazawa: {
    city: "Kanazawa", source: "City of Kanazawa", least: 4,
    feeds: [{ id: "flatbus", dataset: "https://catalog-data.city.kanazawa.ishikawa.jp/api/3/action/package_show?id=1196beb4-f9f9-463c-9723-5b38d8127425" }],
  },
};

/** One character a number, for minutes between stops. No two stops worth offering are further apart */
const DIGITS = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const DAY = 86_400_000;
/** Refreshed monthly. After this long without, something could have changed unseen */
const GOOD_FOR = 180;
const round = (n) => Math.round(n * 1e5) / 1e5;
export const minute = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const compact = (iso) => iso.replaceAll("-", "");
const narrow = (s) => s.normalize("NFKC");

/** The two buses whose sign is a name, not a number, and has no English */
const NAMES = { メーグル: "Me~guru", ゆとりーとライン: "Yutorito Line" };
const TYPOS = { "Takayma Nohi Bus Center": "Takayama Nohi Bus Center" };
/** "Kokubunji(Hida Kokubunji Temple)" → "Kokubunji" */
export const stopName = (en) => {
  const name = narrow(en).replace(/\s*\(.*$/, "").replace(/\s+/g, " ").trim();
  return TYPOS[name] ?? name;
};
/** "[Sa]Sarubobo Bus" → "Sa Sarubobo". The letters are on the bus */
const lineName = (en) =>
  narrow(en)
    .replace(/^\[(.+?)\]/, "$1 ")
    .replace(/\s*\(.*?\)/g, "")
    .replace(/^Kanazawa Flat Bus\s+/i, "Flat Bus ")
    .replace(/\s+Bus$/, "")
    .replace(/\s+/g, " ")
    .trim();

export function tables(zip) {
  return (name) => {
    let text;
    try {
      text = execFileSync("unzip", ["-p", zip, `${name}.txt`], { maxBuffer: 2 ** 28, stdio: ["ignore", "pipe", "ignore"] }).toString("utf8");
    } catch {
      return [];
    }
    const [head, ...rows] = parse(text);
    return rows.filter((r) => r.length >= head.length - 1).map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ""])));
  };
}

/** For each service, "0110…": whether it runs on each day from `from` on */
export function daysOf(calendar, exceptions, from, until) {
  const week = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const start = Date.parse(from);
  const count = Math.round((Date.parse(until) - start) / DAY) + 1;
  const days = new Map();
  const of = (id) => days.get(id) ?? days.set(id, Array(count).fill("0")).get(id);
  const dates = Array.from({ length: count }, (_, i) => new Date(start + i * DAY));
  const names = dates.map((d) => compact(d.toISOString().slice(0, 10)));
  for (const c of calendar) {
    const list = of(c.service_id);
    dates.forEach((d, i) => { if (c[week[d.getUTCDay()]] === "1" && names[i] >= c.start_date && names[i] <= c.end_date) list[i] = "1"; });
  }
  const at = new Map(names.map((n, i) => [n, i]));
  for (const { service_id, date, exception_type } of exceptions) {
    const i = at.get(date);
    if (i !== undefined) of(service_id)[i] = exception_type === "1" ? "1" : "0";
  }
  return new Map([...days].map(([id, list]) => [id, list.join("")]));
}

/** What a ride costs, from the most exact rule there is. Undefined when none fits, or two disagree */
export function fareFinder(attributes, rules) {
  const price = new Map(attributes.map((f) => [f.fare_id, Number(f.price)]));
  const by = new Map();
  for (const r of rules) {
    const key = `${r.route_id}|${r.origin_id}|${r.destination_id}`;
    by.set(key, (by.get(key) ?? new Set()).add(price.get(r.fare_id)));
  }
  return (route, a, b) => {
    for (const key of [`${route}|${a}|${b}`, `|${a}|${b}`, `${route}||`]) {
      const found = by.get(key);
      if (found) return found.size === 1 ? [...found][0] : undefined;
    }
    return undefined;
  };
}

export function timedBuses(zips, { city, source, box }, today) {
  const from = `${today.slice(0, 8)}01`;
  const stops = [], seen = new Map(), days = [], dayAt = new Map(), routes = [], paces = [], paceAt = new Map();
  const once = (list, at, value) => at.get(value) ?? (at.set(value, list.push(value) - 1), list.length - 1);
  let last = from;
  for (const zip of zips) {
    const read = tables(zip);
    const [info] = read("feed_info");
    const until = info.feed_end_date.replace(/(....)(..)(..)/, "$1-$2-$3");
    if (until < today) continue;
    if (until > last) last = until;
    const english = new Map();
    for (const t of read("translations")) {
      if (t.language === "en") english.set(`${t.table_name}|${t.record_id || t.field_value}`, t.translation);
      else if (t.lang === "en" && t.trans_id) english.set(t.trans_id, t.translation);
    }
    const running = daysOf(read("calendar"), read("calendar_dates"), from, until);
    const place = new Map(read("stops").map((s) => {
      const en = english.get(`stops|${s.stop_id}`) ?? english.get(`stops|${s.stop_name}`) ?? english.get(s.stop_name);
      return [s.stop_id, { en: en ? stopName(en) : "", ja: s.stop_name, zone: s.zone_id, lat: round(+s.stop_lat), lng: round(+s.stop_lon) }];
    }));
    const lines = new Map(read("routes").map((r) => {
      const own = r.route_short_name || r.route_long_name;
      // A number is what's on the front of the bus. A name is easier to say in English
      return [r.route_id, r.route_short_name ? NAMES[own] ?? narrow(own) : lineName(english.get(`routes|${r.route_id}`) ?? english.get(own) ?? own)];
    }));
    const fare = fareFinder(read("fare_attributes"), read("fare_rules"));
    const calls = new Map();
    for (const c of read("stop_times")) {
      if (!calls.has(c.trip_id)) calls.set(c.trip_id, []);
      calls.get(c.trip_id).push(c);
    }
    const found = new Map();
    for (const trip of read("trips")) {
      const runs = running.get(trip.service_id);
      const list = calls.get(trip.trip_id);
      if (!runs?.includes("1") || !(list?.length > 1)) continue;
      list.sort((a, b) => a.stop_sequence - b.stop_sequence);
      if (box && !list.every((c) => { const p = place.get(c.stop_id); return p.lat > box[0] && p.lng > box[1] && p.lat < box[2] && p.lng < box[3]; })) continue;
      const times = list.map((c) => minute(c.departure_time || c.arrival_time));
      const pace = times.slice(1).map((t, i) => DIGITS[t - times[i]]);
      if (pace.includes(undefined)) continue;
      // Where nobody can get on or off without a call ahead isn't a stop to send anyone to
      const use = list.map((c) => (/^[1-3]$/.test(c.pickup_type) ? 0 : 1) + (/^[1-3]$/.test(c.drop_off_type) ? 0 : 2)).join("");
      const key = `${lines.get(trip.route_id)}|${use}|${list.map((c) => c.stop_id).join()}`;
      if (!found.has(key)) found.set(key, { id: trip.route_id, list, use, runs: new Map() });
      const run = `${once(days, dayAt, runs)}|${once(paces, paceAt, pace.join(""))}`;
      const { runs: all } = found.get(key);
      if (!all.has(run)) all.set(run, []);
      all.get(run).push(times[0]);
    }
    for (const { id, list, use, runs } of found.values()) {
      const at = list.map((c) => place.get(c.stop_id));
      const prices = new Set();
      // Two characters a fare, in tens of yen
      const rows = at.map((b, j) => at.slice(0, j).map((a) => {
        const yen = fare(id, a.zone, b.zone);
        prices.add(yen);
        return yen === undefined || yen % 10 ? ".." : DIGITS[Math.floor(yen / 620)] + DIGITS[(yen / 10) % 62];
      }).join("")).slice(1);
      const [only] = prices;
      routes.push({
        name: lines.get(id), use,
        stops: at.map((p) => {
          const key = `${p.ja}|${p.lat}|${p.lng}`;
          if (!seen.has(key)) seen.set(key, stops.push([p.en || p.ja, p.lat, p.lng]) - 1);
          return seen.get(key);
        }),
        ...(prices.size > 1 ? { fares: rows } : only !== undefined && { fares: only }),
        runs: [...runs].map(([key, starts]) => [...key.split("|").map(Number), starts.sort((a, b) => a - b)]),
      });
    }
  }
  const old = new Date(Date.parse(today) + GOOD_FOR * DAY).toISOString().slice(0, 10);
  return { city, source, updated: today, from, until: last < old ? last : old, days, paces, stops, routes };
}

async function get(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(90_000) });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** The newest timetable that has begun, by the date in its address */
export function newest(resources, today) {
  const dated = resources.map(({ url }) => ({ url, from: url.match(/\/[^/]*?(\d{8})[^/]*\.zip$/i)?.[1] })).filter((r) => r.from && r.from <= compact(today));
  dated.sort((a, b) => a.from.localeCompare(b.from));
  if (!dated.length) throw new Error("no timetable in the dataset");
  return dated.at(-1).url;
}

async function download(dir, today) {
  await Promise.all(Object.values(CITIES).flatMap(({ feeds }) => feeds).map(async ({ id, url, dataset }) => {
    const from = url ?? newest(JSON.parse((await get(dataset)).toString("utf8")).result.resources, today);
    writeFileSync(join(dir, `${id}.zip`), await get(from));
  }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const today = new Date().toISOString().slice(0, 10);
  const given = process.argv[2];
  const dir = given ?? mkdtempSync(join(tmpdir(), "buses-"));
  try {
    if (!given) await download(dir, today);
    for (const [slug, { feeds, least, ...info }] of Object.entries(CITIES)) {
      const net = timedBuses(feeds.map(({ id }) => join(dir, `${id}.zip`)), info, today);
      if (net.routes.length < least) throw new Error(`${slug}: only ${net.routes.length} routes, so something's wrong`);
      const out = fileURLToPath(new URL(`../public/transit/${slug}-buses.json`, import.meta.url));
      writeFileSync(`${out}.tmp`, JSON.stringify(net));
      renameSync(`${out}.tmp`, out);
      console.log(slug, net.routes.length, "routes,", net.stops.length, "stops, until", net.until);
    }
  } finally {
    if (!given) rmSync(dir, { recursive: true, force: true });
  }
}
