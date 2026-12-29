// Subway times and fares for public/transit, from the operators' own timetables and fare tables.
// Usage: node scripts/build-transit.mjs <folder with the source files>. fetch-transit.mjs gets those, once a month on its own.
//
// SOURCES, all from data.go.kr with no limits on reuse, each as UTF-8 under the name on the left. The Korea National
// Railway ones and stations.csv hardly change, so they are kept in data/transit:
//   seoul-timetable.csv  15098251  Seoul Metro, every train of Lines 1 to 9
//   seoul-fares.csv      15044259  Seoul Metro, the fare between each two stations
//   seoul-transfers.csv  15044419  Seoul Metro, the walk between lines
//   line9.csv            15041298  Korea National Railway, km between Line 9's stations
//   busan-timetable.csv  15082980  Busan Transportation Corporation, every train
//   busan-distances.csv  3033564   Busan Transportation Corporation, km between stations
//   gyeongui.csv 15041327, suin.csv 15041284, ui.csv 15081853
//                        Korea National Railway, km between stations of lines that are only guessed
//   stations.csv         Wikidata (CC0): where each station is and its English name, as ko,en,c,lines
//
// TIMED below is the exception: three lines without an open timetable, read by hand from Seoul Metro's route planner.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { datesOf } from "./fetch-transit.mjs";

export function parse(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (const c of text.replace(/^\uFEFF/, "")) {
    if (quoted) { if (c === '"') quoted = false; else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

/** One name for a station, however a file writes it */
const ALIASES = { 총신대입구: "이수", 당고개: "불암산", 신내역: "신내", 뚝섬유원지: "자양", 건국대: "건대입구",
  "국제금융센터부산은행": "국제금융부산은행" };
export const plain = (name) => {
  const n = name.replace(/\(.*?\)/g, "").replace(/[\s.·•∙‧ㆍ]/g, "");
  return ALIASES[n] ?? n;
};
const seconds = (t) => { const [h, m, s = 0] = t.split(":").map(Number); return (h < 4 ? h + 24 : h) * 3600 + m * 60 + s; };
const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
/** Line 2's loop gets a new train number at Seongsu, but it's the same train and everyone stays on */
const THROUGH = new Set(["2|뚝섬|성수|건대입구", "2|건대입구|성수|뚝섬"]);
/** The hours people are out */
const DAY = [9 * 3600, 20 * 3600];

/**
 * trains: [{ line, day, stops: [[station, arrive, leave]] }] on weekdays.
 * Gives each line's sections with the usual wait for one, and the turns no train makes.
 */
export function readTrains(trains) {
  const legs = new Map(), turns = new Map(), next = new Map(), leaves = new Map(), stands = new Map();
  const add = (map, key, value) => { if (!map.has(key)) map.set(key, []); map.get(key).push(value); };
  for (const { line, stops } of trains) {
    stops.forEach(([name, arrive, leave], i) => {
      const after = stops[i + 1], before = stops[i - 1];
      if (after) {
        const time = after[1] - leave;
        if (time > 0 && time < 1500 && leave >= DAY[0] && leave <= DAY[1]) {
          add(legs, `${line}|${name}|${after[0]}`, time);
          add(leaves, `${line}|${name}|${after[0]}`, leave);
          if (before && leave >= arrive) add(stands, line, leave - arrive);
        }
        if (!next.has(`${line}|${name}`)) next.set(`${line}|${name}`, new Set());
        next.get(`${line}|${name}`).add(after[0]);
        if (before) add(turns, `${line}|${before[0]}|${name}|${after[0]}`, 1);
      }
    });
  }
  // A few trains skip stations on their way in or out of service, and some far ends see one an hour. Neither can be counted on
  const often = [...legs].filter(([, times]) => times.length >= 20);
  const lines = [...new Set(often.map(([key]) => key.split("|")[0]))].sort();
  // Half the time between trains, which is shorter in the middle of a line than on its branches
  const out = often.map(([key, times]) => [...key.split("|"), Math.round(mean(times)), Math.round((DAY[1] - DAY[0]) / times.length / 2)]);
  // Where a line splits, going from one branch to the other means changing trains
  const kept = new Set(out.map(([l, a, b]) => `${l}|${a}|${b}`));
  const splits = [];
  for (const [l, a, b] of out) {
    for (const c of next.get(`${l}|${b}`) ?? []) {
      if (c !== a && kept.has(`${l}|${b}|${c}`) && !(turns.get(`${l}|${a}|${b}|${c}`)?.length >= 20) && !THROUGH.has(`${l}|${a}|${b}|${c}`)) splits.push([l, a, b, c]);
    }
  }
  return { lines, legs: out, splits, stands: new Map([...stands].map(([l, s]) => [l, Math.round(mean(s))])) };
}

/**
 * When a train that leaves the first station gets to each of the others, in seconds: seoulmetro.co.kr's route planner,
 * weekdays at 10:30 and 15:00 both ways, read on 28 December 2026. `wait` is half the time between trains, and a
 * list of [station, wait] says from where on they're further apart. `extra`: it costs more than the fare table says.
 * Nothing updates these. Read them again before READ_UNTIL, or the app stops offering these lines.
 */
export const READ_UNTIL = "2027-12-31";
const TIMED = [
  { name: "AREX", operator: "AREX", label: "All-stop", waits: [["서울역", 190], ["검암", 270]], stops: { 서울역: 0, 공덕: 240,
    홍대입구: 450, 디지털미디어시티: 690, 마곡나루: 1140, 김포공항: 1320, 계양: 1710, 검암: 2070, 청라국제도시: 2370,
    운서: 3120, 공항화물청사: 3390, 인천공항1터미널: 3600, 인천공항2터미널: 3960 } },
  { name: "Shinbundang Line", operator: "Shinbundang Line", label: "", extra: 1, waits: [["신사", 240]], stops: { 신사: 0,
    논현: 69, 신논현: 172, 강남: 279, 양재: 420, 양재시민의숲: 562, 청계산입구: 752, 판교: 1178, 정자: 1391, 미금: 1546,
    동천: 1704, 수지구청: 1877, 성복: 2028, 상현: 2209, 광교중앙: 2399, 광교: 2616 } },
  { name: "Gyeongui–Jungang Line", waits: [["곡산", 400]], stops: { 곡산: 0, 능곡: 330, 행신: 540, 강매: 660, 한국항공대: 840,
    수색: 1050, 디지털미디어시티: 1170, 가좌: 1320, 홍대입구: 1470, 서강대: 1590, 공덕: 1770, 효창공원앞: 1920, 용산: 2130,
    이촌: 2370, 서빙고: 2520, 한남: 2700, 옥수: 2850, 응봉: 3000, 왕십리: 3150, 청량리: 3390, 회기: 3630 } },
];
/** How long those trains stand at a stop, which the times above include */
const STAND = 30;

function pack({ info, places, trains, changes, labels, timed = [], rough = [], fares }) {
  const read = readTrains(trains);
  const { splits, stands } = read;
  const lines = [...read.lines, ...timed.map((t) => t.name)];
  const legs = [...read.legs, ...timed.flatMap(({ name, stops, waits }) => {
    const list = Object.entries(stops);
    let wait;
    return list.slice(1).flatMap(([b, end], i) => {
      const [a, start] = list[i];
      wait = waits.find(([from]) => from === a)?.[1] ?? wait;
      return [[name, a, b, end - start - STAND, wait], [name, b, a, end - start - STAND, wait]];
    });
  })];
  const names = [...new Set([...legs.flatMap(([, a, b]) => [a, b]), ...rough.flatMap((r) => r.legs.flatMap(([a, b]) => [a, b]))])]
    .filter((name) => {
      if (places.has(name)) return true;
      console.warn(`${info.city}: no location for ${name}`);
      return false;
    });
  const at = new Map(names.map((name, i) => [name, i]));
  const all = [...read.lines.map((l) => ({ name: labels(l), stand: stands.get(l) ?? 25 })),
    ...timed.map(({ name, operator, label, extra }) => ({ name, stand: STAND, until: READ_UNTIL, ...(operator && { operator, label }), ...(extra && { extra }) })),
    ...rough.map((r) => ({ name: r.name, stand: 30, rough: 1 }))];
  const lineAt = new Map([...lines, ...rough.map((r) => r.name)].map((l, i) => [l, i]));
  const known = new Set(legs.flatMap(([, a, b]) => [a, b]));
  const row = ([l, a, b, s, wait]) => [lineAt.get(l), at.get(a), at.get(b), s, wait];
  const complete = (r) => r.every((n) => n !== undefined);
  return {
    ...info,
    lines: all,
    stations: names.map((name) => {
      const { en, lat, lng } = places.get(name);
      return [en, name.replace(/~.*/, ""), lat, lng, ...(known.has(name) ? [] : [1])];
    }),
    legs: [...legs, ...rough.flatMap((r) => r.legs.flatMap(([a, b, s]) => [[r.name, a, b, s, r.wait], [r.name, b, a, s, r.wait]]))].map(row).filter(complete),
    splits: splits.map(([l, ...way]) => [lineAt.get(l), ...way.map((n) => at.get(n))]).filter(complete),
    changes: changes.map(([name, a, b, s]) => [at.get(name), lineAt.get(a), lineAt.get(b), s]).filter(complete),
    fares: fares(names.filter((n) => known.has(n)), names),
  };
}

/** One character for each fare. The app reads them the same way */
const STEPS = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const PRETTY = { 국제금융부산은행: "BIFC–Busan Bank", 서울역: "Seoul Station", 부산역: "Busan Station", 고속터미널: "Express Bus Terminal" };
function placesOf(rows, inside, prefer) {
  const [head, ...rest] = rows;
  const col = Object.fromEntries(head.map((h, i) => [h, i]));
  const places = new Map();
  for (const r of rest) {
    const point = r[col.c]?.match(/^Point\(([\d.]+) ([\d.]+)\)$/);
    if (!point || !r[col.ko]) continue;
    const [lng, lat] = [Number(point[1]), Number(point[2])];
    if (!inside(lat, lng)) continue;
    const bare = r[col.ko].replace(/\s*\(.*?\)/g, "").replace(/역$/, "");
    // Only these two are written with the "station" on the end
    const key = ["서울", "부산"].includes(bare) ? `${bare}역` : plain(bare);
    const score = prefer.test(r[col.lines]) ? 1 : 0;
    const en = PRETTY[key] ?? r[col.en].replace(/\s*\(.*?\)/g, "").replace(/ (railway |metro |subway )?station$/i, "").trim();
    if (!en) continue;
    if (!places.has(key) || score > places.get(key).score) {
      places.set(key, { en, lat: Number(lat.toFixed(5)), lng: Number(lng.toFixed(5)), score, lines: r[col.lines] });
    }
  }
  return places;
}

export function buildSeoul(read, dates) {
  const rows = read("seoul-timetable.csv").slice(1).filter((r) => r.length === 12 && r[4] === "DAY");
  const byTrain = new Map();
  for (const [, line, , name, , way, express, code, arrive, leave] of rows) {
    // Line 9's express is a service of its own. Line 1's stops everywhere downtown, so there it's one more train
    const own = line === "9" && express === "1";
    const key = [line, way, express, code].join("|");
    if (!byTrain.has(key)) byTrain.set(key, { line: line + (own ? "x" : ""), stops: [] });
    byTrain.get(key).stops.push([plain(name), seconds(arrive || leave), seconds(leave || arrive)]);
  }
  const trains = [...byTrain.values()];
  for (const t of trains) t.stops.sort((a, b) => a[2] - b[2]);

  const lineOf = (text) => text.match(/^(\d)호선/)?.[1] ??
    { 공항철도: "AREX", 경의중앙선: "Gyeongui–Jungang Line", 수인분당선: "Suin–Bundang Line", 신분당선: "Shinbundang Line", 우이신설선: "Ui–Sinseol Line" }[text];
  const changes = [];
  for (const [, line, name, to, , time] of read("seoul-transfers.csv").slice(1)) {
    const other = lineOf(to), [m, s] = time.split(":").map(Number);
    if (!other || other === line) continue;
    // Seoul Metro's planner allows more for changes to these lines than the table does. A missed train is worse than a wait
    const slack = TIMED.some((t) => t.name === other) ? 150 : 0;
    // The table has 3 to 4 minutes for the airport train at Seoul Station, seven floors down. The ministry that built the
    // passage says 5, and Seoul Metro's planner won't send anyone that way
    changes.push([plain(name), line, other, name === "서울역" && other === "AREX" ? 420 + slack : m * 60 + s + slack]);
  }
  const listed = new Set(changes.map(([n, a, b]) => [n, a, b].join("|")));
  for (const [n, a, b, s] of [...changes]) {
    if (!listed.has([n, b, a].join("|"))) changes.push([n, b, a, s]);
    if (b === "9") changes.push([n, a, "9x", s], [n, "9x", a, s]);
  }

  // Not timed, only guessed from distance, and on the fast side: the app stays quiet where one of these might be quicker
  const guess = (file, name, kmh, wait, { cut = [], rename = {} } = {}) => {
    const list = read(file).slice(1).filter((r) => r.length >= 4).map((r) => [rename[plain(r[2])] ?? plain(r[2]), Number(r[3])]);
    const legs = [];
    list.forEach(([a, km], i) => {
      const b = list[i + 1]?.[0];
      if (b && km > 0 && !cut.includes(a)) legs.push([a, b, Math.round((km / kmh) * 3600)]);
    });
    return { name, wait, legs };
  };
  const rough = [
    guess("gyeongui.csv", "Gyeongui–Jungang Line~", 48, 360, { cut: ["지평"], rename: { 신촌: "신촌~", 양평: "양평~" } }),
    guess("suin.csv", "Suin–Bundang Line", 42, 240),
    guess("ui.csv", "Ui–Sinseol Line", 32, 120),
    { name: "GTX-A", wait: 300, legs: [["서울역", "연신내", 330]] },
  ];
  // Only its far ends and the branch to Seoul Station are still guesses
  const middle = TIMED[2].stops;
  rough[0].legs = rough[0].legs.filter(([a, b]) => !(a in middle && b in middle));
  rough[0].legs.push(["가좌", "신촌~", 215]);

  const places = placesOf(read("stations.csv"), (lat, lng) => lat > 37.2 && lat < 37.95 && lng > 126.3 && lng < 127.4, /수도권|서울 지하철|서울 도시철도/);
  const table = new Map();
  // The Gyeongui–Jungang Line's own Seoul Station, Sinchon and Yangpyeong are other places than the subway's
  const elsewhere = new Set(["1251", "1252", "1217"]);
  for (const [from, a, to, b, , , , , , fare] of read("seoul-fares.csv").slice(1)) if (!elsewhere.has(from) && !elsewhere.has(to)) table.set(`${plain(a)}|${plain(b)}`, Number(fare));
  // The table starts from Seoul Metro's own stations. Within Line 9, a ride under 10 km is always the lowest fare
  let along = 0;
  const line9 = new Map(read("line9.csv").slice(1).filter((r) => r.length >= 4).map((r) => {
    const here = along;
    along += Number(r[3]) || 0;
    return [plain(r[2]), here];
  }));
  const short = (a, b) => line9.has(a) && line9.has(b) && Math.abs(line9.get(a) - line9.get(b)) < 9.5;
  return pack({
    info: { city: "Seoul", operator: "Seoul Subway", source: "Seoul Metro", currency: "KRW", ...dates },
    places, trains, changes, rough, timed: TIMED,
    labels: (l) => (l === "9x" ? "Line 9 Express" : `Line ${l}`),
    // Each fare is one character: how many steps of 100 above the lowest, or "." when the table doesn't have it
    fares: (known) => {
      const base = [...table.values()].reduce((a, b) => Math.min(a, b)), step = 100;
      const rows = known.map((a, i) => known.slice(0, i + 1).map((b) => {
        const fare = table.get(`${a}|${b}`) ?? table.get(`${b}|${a}`) ?? (short(a, b) ? base : undefined);
        return fare === undefined ? "." : STEPS[(fare - base) / step] ?? ".";
      }).join(""));
      return { base, step, rows };
    },
  });
}

export function buildBusan(read, dates) {
  const part = (text) => text.split("+").map((p) => p.slice(p.indexOf("-") + 1));
  const trains = read("busan-timetable.csv").slice(1).filter((r) => r[6] === "평일").map((r) => {
    const names = part(r[7]), arrive = part(r[8]), leave = part(r[9]);
    const time = (t) => (/^\d/.test(t) ? t : "");
    return {
      line: r[2].match(/(\d)호선/)[1],
      stops: names.map((n, i) => [plain(n), seconds(time(arrive[i]) || leave[i]), seconds(time(leave[i]) || arrive[i])]),
    };
  });
  // Its timetable has whole minutes, which come out right over a day of trains, but not the time spent at a stop
  const places = placesOf(read("stations.csv"), (lat, lng) => lat > 34.9 && lat < 35.5 && lng > 128.7 && lng < 129.4, /부산/);
  const on = new Map();
  for (const t of trains) for (const [n] of t.stops) on.set(n, (on.get(n) ?? new Set()).add(t.line));
  const changes = [...on].flatMap(([n, lines]) => [...lines].flatMap((a) => [...lines].filter((b) => b !== a).map((b) => [n, a, b, 180])));

  const far = new Map();
  const list = read("busan-distances.csv").slice(1).filter((r) => r.length >= 6);
  list.forEach((r, i) => {
    const before = list[i - 1];
    if (!before || before[1] !== r[1] || !(Number(r[5]) > 0)) return;
    const [a, b] = [plain(before[3]), plain(r[3])];
    for (const [x, y] of [[a, b], [b, a]]) far.set(x, [...(far.get(x) ?? []), [y, Number(r[5])]]);
  });
  const kmFrom = (start) => {
    const best = new Map([[start, 0]]), queue = [start];
    while (queue.length) {
      const here = queue.shift();
      for (const [to, km] of far.get(here) ?? []) {
        const total = best.get(here) + km;
        if (total < (best.get(to) ?? Infinity) - 1e-9) { best.set(to, total); queue.push(to); }
      }
    }
    return best;
  };
  return pack({
    info: { city: "Busan", operator: "Busan Metro", source: "Busan Transportation Corporation", currency: "KRW", ...dates },
    places, trains, changes,
    labels: (l) => `Line ${l}`,
    // Up to 10 km is one price and beyond it another
    fares: (known) => {
      const rows = known.map((a, i) => {
        const km = kmFrom(a);
        return known.slice(0, i + 1).map((b) => {
          const d = km.get(b);
          // Distances are rounded, so right at the edge it could be either
          return d === undefined || Math.abs(d - 10) < 0.25 ? "." : d <= 10 ? "0" : "1";
        }).join("");
      });
      return { base: 1600, step: 200, rows };
    },
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const folder = process.argv[2];
  if (!folder) throw new Error("Usage: node scripts/build-transit.mjs <folder with the source files>");
  const kept = fileURLToPath(new URL("../data/transit/", import.meta.url));
  const read = (file) => parse(readFileSync(join(existsSync(join(folder, file)) ? folder : kept, file), "utf8"));
  const dir = new URL("../public/transit/", import.meta.url);
  for (const [slug, build] of [["seoul", buildSeoul], ["busan", buildBusan]]) {
    const file = build(read, datesOf(folder, slug));
    writeFileSync(new URL(`${slug}.json`, dir), JSON.stringify(file));
    const missing = file.fares.rows.join("").split(".").length - 1;
    console.log(slug, file.stations.length, "stations,", file.legs.length, "sections,", file.splits.length, "splits,", missing, "fares missing of", file.fares.rows.join("").length);
  }
}
