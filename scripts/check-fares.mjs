// Keeps public/transit/fares.json right, by reading the official pages again. Runs weekly, on its own.
// Usage: node scripts/check-fares.mjs
//
// SOURCES
//   news.seoul.go.kr/traffic/archives/345   every subway and bus fare since 1974, with the day each began
//   news.seoul.go.kr/traffic/archives/1706  today's bus fares by kind of bus, with the day they began
//   data.go.kr 3057225                      Busan Transportation Corporation's fares. Late: 18 days after the rise in 2024
//   subway.osakametro.co.jp, kotsu.city.nagoya.jp, www2.city.kyoto.lg.jp
//                                           Japan's tiers of distance. No day is given, so someone has to put a new one in
//
// A new fare goes in by itself when it's believable and the sources agree. When they don't, that fare is held back from
// the day it began. When a page can't be read at all nothing changes, but the app stops showing a fare 30 days after it
// was last found right. Either way this ends with an error, which GitHub sends as an email.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { get, national, textOf } from "./fetch-transit.mjs";

const FILE = fileURLToPath(new URL("../public/transit/fares.json", import.meta.url));
/** Saying it was checked is a change that gets published, so not every week */
const SAY_AFTER = 13;

export const plainText = (html) => html.replace(/<(script|style)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;/g, " ").replace(/&#0?39;|&[lr]squo;/g, "'").replace(/&amp;/g, "&").replace(/[‘’`]/g, "'").replace(/\s+/g, " ");
const won = (text) => Number(text.replace(/,/g, ""));
const DATE = String.raw`'(\d\d)\. ?(\d{1,2})\. ?(\d{1,2})\.?`;
const dateOf = ([y, m, d]) => `20${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
const need = (found, what) => {
  if (!found) throw new Error(`can't find ${what}, so the page isn't laid out as it was`);
  return found;
};

/** The latest row of each table in Seoul's history of fares */
export function readHistory(html) {
  const text = plainText(html);
  const [buses, subway] = need(text.match(/시내버스 요금 ?조정(.*?)지하철 요금 ?조정(.*?)통합환승할인/), "the two tables").slice(1);
  // Date, blue and green, two ages, then the expresses
  const row = need([...buses.matchAll(new RegExp(`${DATE} ([\\d,]+) [\\d,]+ [\\d,]+ ([\\d,]+)`, "g"))].at(-1), "a row of bus fares");
  // Its dates run across, and so do the fares under them
  const dates = [...subway.matchAll(new RegExp(DATE, "g"))].filter(({ index }) => index < subway.indexOf("1구간"));
  const fares = need(subway.match(/1구간 ([\d,원 ]+?) 2구간/), "the subway fares")[1].split(" ");
  if (!dates.length || dates.length !== fares.length) throw new Error(`${dates.length} subway dates but ${fares.length} fares`);
  return {
    bus: { from: dateOf(row.slice(1, 4)), trunk: won(row[4]), express: won(row[5]) },
    subway: { from: dateOf(dates.at(-1).slice(1, 4)), base: won(fares.at(-1)) },
  };
}

/** Seoul's bus fares now: the third amount of five is an adult's with a card, after the two it used to be */
export function readBuses(html) {
  const text = plainText(html);
  const table = need(text.match(new RegExp(`버스 요금 ?\\(${DATE} ?~\\)(.*?)주1\\)`)), "the bus fares");
  need(table[4].match(/기 ?존 변 ?경 교통카드 현금 교통카드 현금/), "the columns");
  const card = (kind) => won(need(table[4].match(new RegExp(`${kind}.*?일 ?반 [\\d,]+원 [\\d,]+원 ([\\d,]+)원`)), kind)[1]);
  return { from: dateOf(table.slice(1, 4)), trunk: card("간지선버스"), loop: card("순환버스"), express: card("광역버스") };
}

/** Busan's, from its table. The day they began is only in what's said about it */
export function readBusan(csv) {
  const row = need(csv.match(/^교통카드\/모바일승차권,어른,(\d+),(\d+)/m), "an adult's fare with a card");
  return { base: Number(row[1]), far: Number(row[2]) };
}

/** An adult's fare in each tier a page lists, and the km each goes up to: "2区 3キロをこえ 7キロ以下 240円" */
export function readTiers(html) {
  const text = plainText(html).normalize("NFKC");
  const tiers = new Map();
  for (const [, tier, about, yen] of text.matchAll(/([1-5])区 ((?:(?!区 )[^円])*?)(\d{3}) ?円/g)) {
    const far = [...about.matchAll(/(\d+) ?(?:km|キロ)/g)].map((m) => Number(m[1]));
    // The first table is an adult's single ride. Passes and discounts come after it
    if (far.length && !tiers.has(tier)) tiers.set(tier, { yen: Number(yen), upTo: far.at(-1) });
  }
  need(tiers.size >= 4, "the tiers");
  return [...tiers].sort(([a], [b]) => a.localeCompare(b)).map(([tier, about]) => ({ tier: Number(tier), ...about }));
}

/** What the pages should say. `from`: where in our list this page's first tier is */
const JAPAN = {
  "osaka-subway": [
    { url: "https://subway.osakametro.co.jp/guide/fare/fare/price.php", from: 0, edges: [3, 7, 13, 19] },
    // Rides to Yumeshima. The first tier can't happen: the next station is already further
    { url: "https://subway.osakametro.co.jp/guide/fare/various_fares/kasan/kasan_unchin.php", from: 5, edges: [3, 7, 13, 19] },
  ],
  "nagoya-subway": [{ url: "https://www.kotsu.city.nagoya.jp/rp/subway/trp0000172.htm", from: 0, edges: [3, 7, 11, 15] }],
  "kyoto-subway": [{ url: "https://www2.city.kyoto.lg.jp/kotsu/webguide/ja/fare/fare_tika.html", from: 0, edges: [3, 7, 11, 15] }],
};

/** Whether a page still has the fares and distances we do */
export const sameTiers = (found, tiers, { from, edges }) => found.every(({ tier, yen, upTo }) =>
  tiers[from + tier - 1] === yen && (tier > edges.length || edges[tier - 1] === upTo));

/** Whether a new fare could be one. They go up by a tenth to a third, in fifties */
export function believable(old, now) {
  return Object.keys(now).filter((k) => k !== "from").every((k) =>
    now[k] % 50 === 0 && (old[k] === undefined || (now[k] >= old[k] && now[k] <= old[k] * 1.5)));
}

const same = (a, b) => Object.keys(b).every((k) => a[k] === b[k]);

/**
 * `list` with what was just read added. `agree`: the sources say the same.
 * A held one from the same day gives way, and nothing older is touched, so past trips keep what they cost.
 */
export function update(list, now, agree) {
  const settled = list.filter((f) => !f.hold);
  const last = settled.at(-1);
  if (agree && same(last, now)) return { list: settled, ok: true };
  if (now.from > last.from && agree && believable(last, now)) return { list: [...settled, now], ok: true };
  const from = now.from > last.from ? now.from : new Date().toISOString().slice(0, 10);
  return { list: [...settled, list.find((f) => f.hold) ?? { from, hold: true }], ok: false };
}

async function busanTable() {
  const { bytes, updated } = await national(3057225, { zip: true, timeoutMs: 30_000 });
  const dir = mkdtempSync(join(tmpdir(), "fares-"));
  try {
    const zip = join(dir, "f.zip");
    writeFileSync(zip, bytes);
    // Two tables in one go, as their Korean names trip unzip up
    const text = textOf(execFileSync("unzip", ["-p", zip]));
    return { now: readBusan(text), updated };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function main() {
  const fares = JSON.parse(readFileSync(FILE, "utf8"));
  const before = JSON.stringify(fares);
  const today = new Date().toISOString().slice(0, 10);
  const wrong = [];
  const settle = (name, group, slug, now, agree) => {
    const previous = fares[group][slug];
    const { list, ok } = update(previous, now, agree);
    fares[group][slug] = list;
    if (!ok) wrong.push(`${name}: held back. Read ${JSON.stringify(now)}, and the sources ${agree ? "agree but it's hard to believe" : "don't agree"}`);
    if (Date.parse(today) - Date.parse(fares.checked[name]) >= SAY_AFTER * 86_400_000 || JSON.stringify(list) !== JSON.stringify(previous)) {
      fares.checked[name] = today;
    }
    console.log(name, ok ? "ok" : "HELD", JSON.stringify(now));
  };
  const attempt = async (name, run) => {
    try { await run(); } catch (error) { wrong.push(`${name}: ${error.message}`); }
  };
  const seoul = attempt("Seoul", async () => {
    const page = async (id) => (await get(`https://news.seoul.go.kr/traffic/archives/${id}`)).toString("utf8");
    const history = readHistory(await page(345));
    settle("seoul-subway", "subway", "seoul", history.subway, true);
    const now = readBuses(await page(1706));
    const later = history.bus.from > now.from ? { ...now, from: history.bus.from } : now;
    settle("seoul-bus", "bus", "seoul", later, same(now, history.bus));
  });
  const busan = attempt("Busan", async () => {
    const { now, updated } = await busanTable();
    const last = fares.subway.busan.filter((f) => !f.hold).at(-1);
    settle("busan-subway", "subway", "busan", { from: same(last, now) ? last.from : updated, ...now }, true);
  });
  const japan = Object.entries(JAPAN).map(([name, pages]) => attempt(name, async () => {
    const slug = name.replace("-subway", "");
    const previous = fares.subway[slug];
    const { tiers } = previous.filter((f) => !f.hold).at(-1);
    const found = await Promise.all(pages.map(async (page) => ({ page, read: readTiers((await get(page.url)).toString("utf8")) })));
    if (found.every(({ page, read }) => sameTiers(read, tiers, page))) {
      if (previous.some((f) => f.hold)) fares.subway[slug] = previous.filter((f) => !f.hold);
      if (Date.parse(today) - Date.parse(fares.checked[name]) >= SAY_AFTER * 86_400_000) fares.checked[name] = today;
      console.log(name, "ok");
      return;
    }
    if (!previous.some((f) => f.hold)) fares.subway[slug] = [...previous, { from: today, hold: true }];
    wrong.push(`${name}: held back. Put the new fares and the day they begin in fares.json. Read ${JSON.stringify(found.map((f) => f.read))}`);
  }));
  await Promise.all([seoul, busan, ...japan]);
  if (JSON.stringify(fares) !== before) {
    writeFileSync(FILE + ".tmp", `${JSON.stringify(fares, null, 2)}\n`);
    renameSync(FILE + ".tmp", FILE);
  }
  if (wrong.length) {
    console.error(wrong.join("\n"));
    process.exitCode = 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
