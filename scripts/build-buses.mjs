// Seoul's buses for public/transit, from the city's own measurements.
// Usage: node scripts/build-buses.mjs <folder with the source files>. fetch-transit.mjs gets those, once a month on its own.
//
// SOURCES, all with no limits on reuse. Save each under the name on the left:
//   bus-times-*.csv    data.seoul.go.kr OA-21217  how long each bus took between each two stops, by the hour. A few weeks
//   bus-stops.xlsx     data.seoul.go.kr OA-1095   each route's stops in order, and where they are
//   bus-routes.xlsx    data.seoul.go.kr OA-15066  how often each route runs, and its first and last bus
//   bus-names.xlsx     data.seoul.go.kr OA-12830  the stops' names in English
import { execFileSync } from "node:child_process";
import { createReadStream, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { datesOf } from "./fetch-transit.mjs";

/** What a route costs goes by its kind. The amounts are in fares.json */
const KINDS = { 간선: "trunk", 지선: "trunk", 순환: "loop", 광역: "express" };
/** The hours buses are offered in, as trains are */
const HOURS = Array.from({ length: 17 }, (_, i) => i + 6);

const unescape = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** Rows of a workbook's first sheet, each a list of its cells */
function* sheet(file) {
  const read = (part) => execFileSync("unzip", ["-p", file, part], { maxBuffer: 2 ** 29 }).toString("latin1");
  const utf8 = (s) => unescape(Buffer.from(s, "latin1").toString("utf8"));
  const shared = [...read("xl/sharedStrings.xml").matchAll(/<si>(.*?)<\/si>/gs)]
    .map(([, s]) => utf8([...s.matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((t) => t[1]).join("")));
  const text = read("xl/worksheets/sheet1.xml");
  const cells = /<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>(?:<f>[^<]*<\/f>)?(?:<v>([^<]*)<\/v>)?.*?<\/c>)/g;
  for (let at = text.indexOf("<row"); at >= 0;) {
    const end = text.indexOf("</row>", at);
    if (end < 0) return;
    const row = [];
    for (const [, col, attrs, v] of text.slice(at, end).matchAll(cells)) {
      const i = [...col].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
      row[i] = v === undefined ? "" : attrs.includes('t="s"') ? shared[+v] : v;
    }
    yield row;
    at = text.indexOf("<row", end);
  }
}

const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
const weekend = (date) => [0, 6].includes(new Date(`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T00:00Z`).getUTCDay());
const round = (n) => Math.round(n * 1e5) / 1e5;

/** route|from order → what each hour took, on weekdays and at weekends: [sum, count] */
async function busTimes(files) {
  const times = new Map();
  await Promise.all(files.map(async (file) => {
    // Only the header isn't plain digits
    for await (const line of createInterface({ input: createReadStream(file, "latin1") })) {
      const r = line.slice(1, -1).split('","');
      if (!/^\d{8}$/.test(r[0]) || +r[30] !== +r[29] + 1) continue;
      const key = `${r[1]}|${r[29]}|${r[2]}|${r[3]}`;
      let cell = times.get(key);
      if (!cell) times.set(key, cell = new Float64Array(HOURS.length * 4));
      const late = weekend(r[0]) ? HOURS.length * 2 : 0;
      HOURS.forEach((h, i) => {
        const took = +r[5 + h];
        if (took > 0) { cell[late + i * 2] += took; cell[late + i * 2 + 1]++; }
      });
    }
  }));
  return times;
}

export async function buses(dir, files = readdirSync(dir).filter((f) => /^bus-times-.*\.csv$/.test(f)).map((f) => join(dir, f))) {
  const times = await busTimes(files);
  const info = new Map([...sheet(join(dir, "bus-routes.xlsx"))].slice(1).map((r) => [r[1], r]));
  const english = new Map([...sheet(join(dir, "bus-names.xlsx"))].slice(1)
    .map((r) => [String(r[2] ?? "").replace("-", ""), String(r[4] ?? "").replace(/[\u200b-\u200d\ufeff]/g, "").trim().replace(/\s+/g, " ")]));
  const lines = new Map();
  for (const [id, name, order, node, ars, ko, lng, lat] of [...sheet(join(dir, "bus-stops.xlsx"))].slice(1)) {
    if (!lines.has(id)) lines.set(id, { id, name, stops: [] });
    lines.get(id).stops.push({ order: +order, node, ars: String(ars).padStart(5, "0"), ko, lat: +lat, lng: +lng });
  }
  const stops = [], seen = new Map(), routes = [];
  for (const { id, name, stops: list } of [...lines.values()].sort((a, b) => a.name.localeCompare(b.name))) {
    const r = info.get(name);
    const kind = KINDS[r?.[2]];
    const wait = Math.round(+r?.[6] / 2);
    // Rush-hour extras and routes that hardly run can't be counted on
    if (!kind || !(wait > 0 && wait <= 10) || /[^\dA-Z-]/.test(name)) continue;
    list.sort((a, b) => a.order - b.order);
    const cells = list.slice(1).map((s, i) => times.get(`${id}|${list[i].order}|${list[i].node}|${s.node}`));
    const at = (cell, late, i) => cell && cell[late + i * 2 + 1] ? cell[late + i * 2] / cell[late + i * 2 + 1] : 0;
    const usual = cells.map((cell) => {
      const day = HOURS.map((h, i) => (h >= 9 && h < 20 ? at(cell, 0, i) : 0)).filter(Boolean);
      return day.length >= 6 ? mean(day) : 0;
    });
    // How much slower or faster than usual the whole route is in each hour
    const pace = [0, HOURS.length * 2].map((late) => HOURS.map((_, i) => {
      let took = 0, base = 0;
      cells.forEach((cell, k) => { const t = at(cell, late, i); if (t && usual[k]) { took += t; base += usual[k]; } });
      return base ? Math.round((took / base) * 100) : 0;
    }));
    // A few routes were rerouted since, and have stops nobody has timed
    if (usual.filter(Boolean).length < usual.length * 0.8) continue;
    const spots = list.map((s) => {
      if (!seen.has(s.node)) {
        seen.set(s.node, stops.length);
        stops.push([s.ars, english.get(s.ars) ?? "", round(s.lat), round(s.lng)]);
      }
      return seen.get(s.node);
    });
    const minute = (t) => { const [h, m] = String(t).split(":").map(Number); return (h < 4 ? h + 24 : h) * 60 + m; };
    routes.push({ name, kind, wait, first: minute(r[11]), last: minute(r[12]), stops: spots, seconds: usual.map(Math.round), pace });
  }
  return { stops, routes };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2];
  if (!dir) throw new Error("Usage: node scripts/build-buses.mjs <folder with the source files>");
  const bus = await buses(dir);
  writeFileSync(new URL("../public/transit/seoul-buses.json", import.meta.url), JSON.stringify({
    source: "Seoul Metropolitan Government", ...datesOf(dir, "buses"), hours: [HOURS[0], HOURS.at(-1)], ...bus,
  }));
  console.log(`${bus.routes.length} bus routes, ${bus.stops.length} stops (${bus.stops.filter((s) => s[1]).length} in English)`);
}
