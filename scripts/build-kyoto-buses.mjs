// Kyoto's buses for public/transit/kyoto-buses.json: usual ride times and waits, worked out from their timetables.
// Usage: ODPT_TOKEN=… node scripts/build-kyoto-buses.mjs, or with a folder of the zips to read those instead.
//
// SOURCE: Kyoto City Bus and Kyoto Bus, from the Public Transportation Open Data Center (ODPT).
// Its Basic License doesn't allow publishing the data, or anything it can be put back together from. So no departure times go
// in the file, only averages, and the token and the zips are never saved here. It also wants a contact address, the
// day the data is from, and an update within a week, which is why refresh-transit.yml runs this every week.
import { mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { daysOf, fareFinder, minute, stopName, tables } from "./build-timed-buses.mjs";

const FEEDS = [
  { id: "city", dataset: "kyoto_municipal_transportation_kyoto_city_bus_gtfs", file: "KyotoMunicipalTransportation/Kyoto_City_Bus_GTFS.zip" },
  { id: "kyotobus", dataset: "kyoto_bus_all_lines", file: "KyotoBus/AllLines.zip" },
];
/** The hours buses are offered in, as trains are */
const HOURS = Array.from({ length: 17 }, (_, i) => i + 6);
/** With fewer an hour, a usual wait says too little */
const LEAST_AN_HOUR = 3;
/** A kind of day has to come round this often to have a pace of its own */
const LEAST_DAYS = 3;
const DAY = 86_400_000;
const round = (n) => Math.round(n * 1e5) / 1e5;
const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;

/** Each date's timetable as a digit, the commonest first, or "-" for one that's hardly used, such as New Year's */
export function kindsOf(running, count) {
  const keys = Array.from({ length: count }, (_, i) => [...running].filter(([, days]) => days[i] === "1").map(([id]) => id).sort().join());
  const times = new Map();
  for (const key of keys) if (key) times.set(key, (times.get(key) ?? 0) + 1);
  const kinds = [...times].filter(([, n]) => n >= LEAST_DAYS).sort((a, b) => b[1] - a[1]).slice(0, 9).map(([key]) => key);
  return { days: keys.map((key) => (kinds.includes(key) ? kinds.indexOf(key) : "-")).join(""), kinds: kinds.map((key) => new Set(key.split(","))) };
}

/** `zips`: one for each company. No departure time leaves this function */
export function usualBuses(zips, today) {
  const from = today;
  const stops = [], seen = new Map(), routes = [], days = [];
  let until = today;
  for (const zip of zips) {
    const read = tables(zip);
    const [info] = read("feed_info");
    const end = info.feed_end_date.replace(/(....)(..)(..)/, "$1-$2-$3");
    if (end < today) continue;
    if (end > until) until = end;
    const english = new Map();
    for (const t of read("translations")) if (t.language === "en") english.set(`${t.table_name}|${t.record_id || t.field_value}`, t.translation);
    const running = daysOf(read("calendar"), read("calendar_dates"), from, end);
    const { days: which, kinds } = kindsOf(running, Math.round((Date.parse(end) - Date.parse(from)) / DAY) + 1);
    const cal = days.push(which) - 1;
    const place = new Map(read("stops").map((s) => {
      const en = english.get(`stops|${s.stop_id}`) ?? english.get(`stops|${s.stop_name}`);
      return [s.stop_id, { name: en ? stopName(en) : s.stop_name, zone: s.zone_id, lat: round(+s.stop_lat), lng: round(+s.stop_lon) }];
    }));
    const names = new Map(read("routes").map((r) => [r.route_id, (r.route_short_name || r.route_long_name).normalize("NFKC").replace(/(号系統|系統|号)$/, "").trim()]));
    const fare = fareFinder(read("fare_attributes"), read("fare_rules"));
    const calls = new Map();
    for (const c of read("stop_times")) calls.set(c.trip_id, [...(calls.get(c.trip_id) ?? []), c]);
    const ways = new Map();
    for (const trip of read("trips")) {
      const list = calls.get(trip.trip_id)?.sort((a, b) => a.stop_sequence - b.stop_sequence);
      const on = kinds.flatMap((ids, i) => (ids.has(trip.service_id) ? [i] : []));
      if (!on.length || !(list?.length > 1)) continue;
      // Every stop has to be one where anybody can get on and off, but for the ends
      if (list.some((c, i) => (i < list.length - 1 && /^[1-3]$/.test(c.pickup_type)) || (i > 0 && /^[1-3]$/.test(c.drop_off_type)))) continue;
      const key = `${names.get(trip.route_id)}|${list.map((c) => c.stop_id).join()}`;
      if (!ways.has(key)) ways.set(key, { route: trip.route_id, list, trips: [] });
      ways.get(key).trips.push({ on, times: list.map((c) => minute(c.departure_time || c.arrival_time)) });
    }
    for (const { route, list, trips } of ways.values()) {
      const hourOf = (t) => Math.floor(t.times[0] / 60) - HOURS[0];
      const midday = trips.filter((t) => t.times[0] >= 540 && t.times[0] < 1200);
      if (!midday.length) continue;
      const usual = list.slice(1).map((_, i) => Math.max(15, Math.round(mean(midday.map((t) => t.times[i + 1] - t.times[i])) * 60)));
      const base = usual.reduce((a, b) => a + b, 0) / 60;
      const pace = kinds.map((_, k) => HOURS.map((_, h) => {
        const now = trips.filter((t) => t.on.includes(k) && hourOf(t) === h);
        return now.length < LEAST_AN_HOUR ? 0 : Math.round((mean(now.map((t) => t.times.at(-1) - t.times[0])) / base) * 100);
      }));
      const frequent = pace.flatMap((hours, k) => hours.flatMap((p, h) => (p ? [trips.filter((t) => t.on.includes(k) && hourOf(t) === h).length] : [])));
      if (!frequent.length) continue;
      const at = list.map((c) => place.get(c.stop_id));
      const prices = new Set(at.flatMap((b, j) => at.slice(0, j).map((a) => fare(route, a.zone, b.zone))));
      const [yen] = prices;
      routes.push({
        name: names.get(route), cal, ...(prices.size === 1 && yen && { yen }),
        // Half the usual gap in the hours it's offered
        wait: Math.round(30 / mean(frequent)),
        first: HOURS[0] * 60, last: HOURS.at(-1) * 60 + 59,
        stops: at.map((p) => {
          const key = `${p.name}|${p.lat}|${p.lng}`;
          if (!seen.has(key)) seen.set(key, stops.push(["", p.name, p.lat, p.lng]) - 1);
          return seen.get(key);
        }),
        seconds: usual, pace,
      });
    }
  }
  return { source: "Kyoto City Bus and Kyoto Bus, Public Transportation Open Data Center", updated: today, from, until, hours: [HOURS[0], HOURS.at(-1)], days, stops, routes };
}

/** The newest timetable that has begun, from the dates in the catalogue's list */
export function newestDate(html, today) {
  const dates = [...html.matchAll(/(?:Kyoto City Bus|Kyotobus)-(\d{8})/g)].map((m) => m[1]).filter((d) => d <= today.replaceAll("-", "")).sort();
  if (!dates.length) throw new Error("no timetable in the catalogue");
  return dates.at(-1);
}

/** Never says the address when it fails: the token is in it */
async function get(url, what) {
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(90_000) });
  } catch {
    throw new Error(`${what}: no answer`);
  }
  if (!res.ok) throw new Error(`${what}: ${res.status}${res.status === 401 || res.status === 403 ? ", so check ODPT_TOKEN" : ""}`);
  return Buffer.from(await res.arrayBuffer());
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const today = new Date().toISOString().slice(0, 10);
  const given = process.argv[2];
  const token = process.env.ODPT_TOKEN;
  if (!given && !token) throw new Error("Set ODPT_TOKEN, from developer.odpt.org");
  const dir = given ?? mkdtempSync(join(tmpdir(), "kyoto-"));
  try {
    if (!given) {
      await Promise.all(FEEDS.map(async ({ id, dataset, file }) => {
        const date = newestDate((await get(`https://ckan.odpt.org/dataset/${dataset}`, dataset)).toString("utf8"), today);
        writeFileSync(join(dir, `${id}.zip`), await get(`https://api.odpt.org/api/v4/files/odpt/${file}?date=${date}&acl:consumerKey=${encodeURIComponent(token)}`, file));
      }));
    }
    const net = usualBuses(FEEDS.map(({ id }) => join(dir, `${id}.zip`)), today);
    if (net.routes.length < 60) throw new Error(`only ${net.routes.length} routes, so something's wrong`);
    const out = fileURLToPath(new URL("../public/transit/kyoto-buses.json", import.meta.url));
    writeFileSync(`${out}.tmp`, JSON.stringify(net));
    renameSync(`${out}.tmp`, out);
    console.log("kyoto", net.routes.length, "routes,", net.stops.length, "stops, until", net.until);
  } finally {
    if (!given) rmSync(dir, { recursive: true, force: true });
  }
}
