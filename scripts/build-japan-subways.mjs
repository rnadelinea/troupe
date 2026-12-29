// Osaka's, Kyoto's and Nagoya's subways, and the railways around them, for public/transit. Kyoto's times come from its timetable, and three of Nagoya's
// lines' do. The rest have none that's open to reuse, so theirs are worked out from the distance.
// Usage: node scripts/build-japan-subways.mjs <folder with the source files>. Run it by hand when a line opens or changes.
//
// SOURCES, saved under the name on the left:
//   kukan.txt, eki.txt      gtfs-gis.jp/railway_honsu (CC BY 4.0): every railway's stations, sections in km and trains a day
//   names.csv               Wikidata (CC0): stations with their name in English, as ja,en,c
//   higashiyama.zip, meijo.zip, meiko.zip, distance.xlsx
//                           City of Nagoya open data (CC BY 4.0), odcs.bodik.jp/231002: timetables, and km between stations
//   kyoto/*.csv             City of Kyoto open data (CC BY 4.0), data.city.kyoto.lg.jp/dataset/00692: every train, in eight files.
//                           A new timetable gets a new dataset
//
// Fares are tiers of distance. The amounts are in fares.json, which check-fares.mjs reads from the operators' own pages.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "./build-transit.mjs";

/**
 * Seconds a stop and a km add to a ride. Whole lines come to within 5% of the official times of Kyoto's two and Nagoya's
 * Higashiyama: 27 minutes for 26, 33 for 34 and 41 for 41
 */
export const HOP = 58;
export const PER_KM = 60;
/** Its trains stand longer. Shin-Osaka to Namba and Umeda to Tennoji are officially 16 and 17 minutes, not 13 and 14.
 * JR's Loop Line takes 10 minutes from Osaka to Osakajokoen, not 8 */
const SLOWER = { 御堂筋線: 24, 大阪環状線: 24 };
/** How much of the first is spent standing. The app counts that on its own when staying on */
const STAND = 25;
/** An underground change, on the slow side: a missed train is worse than a wait */
const CHANGE = 240;
/** 9:00 to 20:00 has about 0.6 of a day's trains, so half the usual gap between two is this over a day's */
const WAIT = 33_000;
/** Another railway's station this close is the same place to change at */
const SAME_KM = 0.35;
/** Lines whose trains all stop everywhere, near enough. The rest have expresses */
const LOCAL = /環状線|京福|阪堺|叡山|モノレール|あおなみ|桜島|東部丘陵|嵐山線|伊丹線|箕面線|宇治線|京津線|小牧線|瀬戸線/;
/** Trams on the street. Shijo-Omiya to Arashiyama is officially 24 minutes, for 7 km */
const TRAM = /京福/;
/** A stopping train is every 15 minutes at worst on lines that also have expresses */
const QUARTER = 450;
/** How much quicker an express can be before a stopping train isn't worth suggesting */
const EXPRESS = 600;

/** The other railways, by the operator and line in the source. One that isn't here is only ever a guess, and never offered */
const OTHERS = {
  "JR西日本 東海道線": ["JR West", "JR Kyoto Line"], "JR西日本 湖西線": ["JR West", "JR Kosei Line"], "JR西日本 奈良線": ["JR West", "JR Nara Line"],
  "JR西日本 山陰線": ["JR West", "JR Sagano Line"], "JR西日本 おおさか東線": ["JR West", "JR Osaka Higashi Line"],
  "JR西日本 福知山線": ["JR West", "JR Takarazuka Line"], "JR西日本 大阪環状線": ["JR West", "Osaka Loop Line"], "JR西日本 JR東西線": ["JR West", "JR Tozai Line"],
  "JR西日本 阪和線": ["JR West", "JR Hanwa Line"], "JR西日本 関西線": ["JR West", "JR Yamatoji Line"], "JR西日本 片町線": ["JR West", "JR Gakkentoshi Line"],
  "JR西日本 桜島線": ["JR West", "JR Yumesaki Line"],
  "JR東海 東海道線": ["JR Central", "JR Tokaido Line"], "JR東海 中央線": ["JR Central", "JR Chuo Line"], "JR東海 関西線": ["JR Central", "JR Kansai Line"],
  "近畿日本鉄道 京都線": ["Kintetsu", "Kintetsu Kyoto Line"], "近畿日本鉄道 大阪線": ["Kintetsu", "Kintetsu Osaka Line"],
  "近畿日本鉄道 難波線・奈良線": ["Kintetsu", "Kintetsu Nara Line"], "近畿日本鉄道 南大阪線・吉野線": ["Kintetsu", "Kintetsu Minami-Osaka Line"],
  "近畿日本鉄道 名古屋線": ["Kintetsu", "Kintetsu Nagoya Line"],
  "京阪電気鉄道 京阪本線": ["Keihan", "Keihan Main Line"], "京阪電気鉄道 鴨東線": ["Keihan", "Keihan Main Line"], "京阪電気鉄道 宇治線": ["Keihan", "Keihan Uji Line"],
  "京阪電気鉄道 石山坂本線": ["Keihan", "Keihan Ishiyama Sakamoto Line"], "京阪電気鉄道 中之島線": ["Keihan", "Keihan Nakanoshima Line"],
  "阪急電鉄 京都線": ["Hankyu", "Hankyu Kyoto Line"], "阪急電鉄 嵐山線": ["Hankyu", "Hankyu Arashiyama Line"], "阪急電鉄 神戸線": ["Hankyu", "Hankyu Kobe Line"],
  "阪急電鉄 宝塚線": ["Hankyu", "Hankyu Takarazuka Line"], "阪急電鉄 千里線": ["Hankyu", "Hankyu Senri Line"], "阪急電鉄 箕面線": ["Hankyu", "Hankyu Minoh Line"],
  "阪急電鉄 伊丹線": ["Hankyu", "Hankyu Itami Line"], "阪急電鉄 今津線": ["Hankyu", "Hankyu Imazu Line"],
  "叡山電鉄 叡山本線": ["Eizan", "Eizan Main Line"], "叡山電鉄 鞍馬線": ["Eizan", "Eizan Kurama Line"],
  "京福電気鉄道 嵐山本線": ["Randen", "Randen Arashiyama Line"], "京福電気鉄道 北野線": ["Randen", "Randen Kitano Line"],
  "阪神電気鉄道 本線": ["Hanshin", "Hanshin Main Line"], "阪神電気鉄道 阪神なんば線": ["Hanshin", "Hanshin Namba Line"],
  "南海電気鉄道 南海本線": ["Nankai", "Nankai Main Line"], "南海電気鉄道 高野線": ["Nankai", "Nankai Koya Line"],
  "大阪モノレール 本線": ["Osaka Monorail", "Osaka Monorail"], "大阪モノレール 彩都線": ["Osaka Monorail", "Osaka Monorail Saito Line"],
  "名古屋鉄道 名古屋本線": ["Meitetsu", "Meitetsu Nagoya Line"], "名古屋鉄道 常滑線・空港線": ["Meitetsu", "Meitetsu Tokoname Line"],
  "名古屋鉄道 犬山線": ["Meitetsu", "Meitetsu Inuyama Line"], "名古屋鉄道 瀬戸線": ["Meitetsu", "Meitetsu Seto Line"],
  "名古屋鉄道 津島線": ["Meitetsu", "Meitetsu Tsushima Line"], "名古屋鉄道 小牧線": ["Meitetsu", "Meitetsu Komaki Line"],
  "名古屋臨海高速鉄道 あおなみ線": ["Aonami Line", "Aonami Line"], "愛知高速交通 東部丘陵線": ["Linimo", "Linimo"],
};
/** Subway trains that run on along another railway, which is then the same line */
const RUNS_ON = { "北大阪急行電鉄 南北線": "御堂筋線", "近畿日本鉄道 けいはんな線": "中央線", "名古屋鉄道 豊田線": "鶴舞線" };
/** Not in Wikidata as stations */
const ENGLISH = {
  四条大宮: "Shijo-Omiya", 西大路三条: "Nishioji-Sanjo", 山ノ内: "Yamanouchi", 太秦広隆寺: "Uzumasa-Koryuji", 帷子ノ辻: "Katabiranotsuji", 有栖川: "Arisugawa",
  車折神社: "Kurumazaki-Jinja", 鹿王院: "Rokuoin", 嵐電嵯峨: "Randen-Saga", 撮影所前: "Satsueisho-mae", 常盤: "Tokiwa", 鳴滝: "Narutaki", 宇多野: "Utano",
  御室仁和寺: "Omuro-Ninnaji", 妙心寺: "Myoshinji", 龍安寺: "Ryoanji", "等持院・立命館大学衣笠キャンパス前": "Tojiin-Ritsumeikan University", 北野白梅町: "Kitano-Hakubaicho",
  鶴ヶ丘: "Tsurugaoka", 三国ケ丘: "Mikunigaoka", 忍ヶ丘: "Shinobugaoka", 西院: "Saiin", "茶山・京都芸術大学": "Chayama-Kyoto University of the Arts",
  立花: "Tachibana", "鳴尾・武庫川女子大前": "Naruo-Mukogawajoshidai-mae",
};

const CITIES = {
  osaka: {
    operator: "Osaka Metro", by: "大阪市高速電気軌道", box: [34.5, 135.35, 34.85, 135.65], edges: [3, 7, 13, 19],
    lines: { 御堂筋線: "Midosuji Line", 谷町線: "Tanimachi Line", 四つ橋線: "Yotsubashi Line", 中央線: "Chuo Line", 千日前線: "Sennichimae Line",
      堺筋線: "Sakaisuji Line", 長堀鶴見緑地線: "Nagahori Tsurumi-ryokuchi Line", 今里筋線: "Imazatosuji Line", 南港ポートタウン線: "New Tram" },
    // Fares count these as one station
    joined: [["梅田", "東梅田"], ["梅田", "西梅田"]],
    // Rides to it cost more, so they have tiers of their own after the usual five
    dear: "夢洲",
  },
  kyoto: {
    operator: "Kyoto Subway", by: "京都市", box: [34.85, 135.6, 35.15, 135.9], edges: [3, 7, 11, 15],
    lines: { 烏丸線: "Karasuma Line", 東西線: "Tozai Line" },
  },
  nagoya: {
    operator: "Nagoya Subway", by: "名古屋市", box: [35, 136.75, 35.3, 137.1], edges: [3, 7, 11, 15],
    lines: { 東山線: "Higashiyama Line", "名港線・名城線": "Meijo Line", 名港線: "Meiko Line", 鶴舞線: "Tsurumai Line", 桜通線: "Sakura-dori Line", 上飯田線: "Kamiiida Line" },
    // Trains from the port run on along the loop, as far as Ozone
    through: { line: "名港線", along: "名港線・名城線", until: "大曽根" },
  },
};

const RAD = Math.PI / 180;
const km = (a, b) => 6371 * Math.hypot((b[1] - a[1]) * RAD * Math.cos(((a[0] + b[0]) / 2) * RAD), (b[0] - a[0]) * RAD);
const points = (text) => [...text.matchAll(/([\d.]+) ([\d.]+)/g)].map(([, lng, lat]) => [Number(lat), Number(lng)]);
const round = (n) => Number(n.toFixed(5));
const STEPS = "0123456789";
/** Written in kanji in Wikidata */
const KANJI = { あびこ: "我孫子", なかもず: "中百舌鳥" };

/** "Nagoyajō Station" → "Nagoyajo", as on the signs */
const signed = (en) => en.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s*\(.*?\)/g, "").replace(/\u2010/g, "-").replace(/ (railway |metro |subway )?station$/i, "").trim();

/** Each line of a railway, as its stations in order and the km between them */
function linesOf(eki, kukan) {
  const lines = new Map();
  for (const r of eki) {
    const [at] = points(r.at(-1));
    for (let i = 15; i + 8 < r.length - 1; i += 9) {
      if (!r[i + 1] || !r[i + 2]) continue;
      const key = `${r[2]}|${r[i + 1]}`;
      if (!lines.has(key)) lines.set(key, { by: r[2], name: r[i + 1], stops: [], hops: [] });
      lines.get(key).stops.push({ order: Number(r[i + 2]), name: r[4], at });
    }
  }
  for (const line of lines.values()) {
    line.stops.sort((a, b) => a.order - b.order);
    // The loop's list starts and ends at the same station
    const sections = kukan.filter((r) => r[2] === line.by && r[4] === line.name);
    line.hops = line.stops.slice(1).map((b, i) => ({ a: line.stops[i], b, km: km(line.stops[i].at, b.at), trains: 0 }));
    for (const s of sections) {
      let from = line.stops.findIndex((x) => x.name === s[6]);
      const to = line.stops.findLastIndex((x) => x.name === s[7]);
      if (from > to) from = line.stops.findIndex((x) => x.name === s[7]);
      if (from < 0 || to < 0) continue;
      const hops = line.hops.slice(Math.min(from, to), Math.max(from, to));
      // Straight lines are a little short. Together they come to the length the railway charges for
      const straight = hops.reduce((sum, h) => sum + h.km, 0);
      const long = Number(s[9]) || Number(s[8]) / 1000;
      for (const h of hops) {
        h.trains = Math.min(Number(s[10]), Number(s[11]));
        h.far = (h.km * long) / straight;
      }
    }
  }
  return lines;
}

/** Cells of each sheet in a workbook, by "row,column" */
function sheets(path) {
  const read = (part) => execFileSync("unzip", ["-p", path, part], { maxBuffer: 2 ** 26 }).toString("utf8");
  const shared = [...read("xl/sharedStrings.xml").matchAll(/<si>(.*?)<\/si>/gs)]
    .map(([, s]) => [...s.replace(/<rPh.*?<\/rPh>/gs, "").matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((t) => t[1]).join(""));
  const list = execFileSync("unzip", ["-Z1", path]).toString().split("\n").filter((f) => /^xl\/worksheets\/sheet\d+\.xml$/.test(f)).sort();
  return list.map((part) => new Map([...read(part).matchAll(/<c r="([A-Z]+)(\d+)"([^>]*?)>(?:<f[^>]*?(?:\/>|>[^<]*<\/f>))?<v>([^<]*)<\/v>/g)]
    .map(([, col, row, attrs, v]) => [`${row},${[...col].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0)}`, attrs.includes('t="s"') ? shared[+v] : v])));
}

/** Weekday departures from each station, in minutes, by "station|the way it goes", from Nagoya's pocket timetables */
export function departures(cells) {
  const title = [...cells].filter(([at]) => at.startsWith("1,")).map(([, v]) => v).find((v) => v.includes("駅"));
  const times = [];
  let hour;
  for (let row = 3; row < 60; row++) {
    const h = cells.get(`${row},2`);
    if (/^\d+$/.test(h ?? "")) hour = Number(h);
    if (hour === undefined) continue;
    // Weekends start at column 50
    for (let col = 5; col < 49; col++) {
      const m = cells.get(`${row},${col}`);
      if (/^\d{1,2}$/.test(m ?? "")) times.push(hour * 60 + Number(m));
    }
  }
  return [title, times.sort((a, b) => a - b)];
}

/** Minutes between two stations: how far one's daytime departures have to move to fit the other's best */
export function shift(a, b, most = 6) {
  const day = a.filter((t) => t >= 540 && t < 1200);
  let best = 0, least = Infinity;
  for (let s = 5; s <= most * 10; s++) {
    let off = 0;
    for (const t of day) {
      let near = Infinity;
      for (const u of b) near = Math.min(near, Math.abs(u - t - s / 10));
      off += near * near;
    }
    if (off < least - 1e-9) [best, least] = [s / 10, off];
  }
  return best;
}

/** The official seconds between Nagoya's stations, both ways averaged, by "one|other" */
function nagoyaTimes(folder) {
  const sheetsOf = (zip) => {
    const dir = execFileSync("mktemp", ["-d"]).toString().trim();
    // Their names aren't UTF-8, which unzip trips over, so each gets a number
    const names = execFileSync("python3", ["-I", "-c", `import sys,zipfile
z=zipfile.ZipFile(sys.argv[1])
for i,n in enumerate(x for x in z.infolist() if x.filename.endswith('.xlsx')):
    open(f'{sys.argv[2]}/{i}.xlsx','wb').write(z.read(n)); print(f'{i}.xlsx')`, join(folder, zip), dir]).toString().trim().split("\n");
    return names.flatMap((f) => sheets(join(dir, f))).map(departures).filter(([title]) => title);
  };
  const all = new Map();
  const pair = (list, stops, there, back) => stops.slice(1).forEach((b, i) => {
    const a = stops[i];
    const of = (name, way) => list.find(([title]) => title.startsWith(`${name}駅`) && way.test(title))?.[1];
    const tries = [[of(a, there), of(b, there)], [of(b, back), of(a, back)]]
      // Where trains start or end, there's nothing to match one list with the other
      .filter(([x, y]) => x && y && Math.abs(x.length - y.length) < 9).map(([x, y]) => shift(x, y));
    if (tries.length) all.set(`${a}|${b}`, Math.round((tries.reduce((s, t) => s + t, 0) / tries.length) * 60));
  });
  return { all, pair, sheetsOf };
}

/**
 * What a daytime train takes between each two of Kyoto's stations, by "one|the next": [seconds, trains a day's middle has].
 * Files list every train in a row: where it ends, where it starts, then a time at each station, "" where it doesn't go.
 */
export function trainTimes(files) {
  const found = new Map();
  for (const text of files) {
    const rows = parse(text);
    const head = rows.findIndex((r) => r[0].startsWith("行先"));
    if (head < 0) throw new Error("Kyoto's timetable isn't laid out as it was");
    for (const row of rows.slice(head + 1)) {
      const calls = row.flatMap((t, i) => {
        const [, h, m] = t.trim().match(/^(\d{1,2}):(\d\d)$/) ?? [];
        return i > 1 && h ? [[rows[head][i].trim(), Number(h) * 60 + Number(m)]] : [];
      });
      calls.slice(1).forEach(([b, there], i) => {
        const [a, left] = calls[i];
        if (left < 540 || left >= 1200) return;
        const cell = found.get(`${a}|${b}`) ?? found.set(`${a}|${b}`, [0, 0]).get(`${a}|${b}`);
        // It's when the train leaves, so it has stood there too. Where it ends it's when it gets there
        cell[0] += (there - left) * 60 - (i === calls.length - 2 ? 0 : STAND);
        cell[1]++;
      });
    }
  }
  return new Map([...found].map(([key, [sum, n]]) => [key, { seconds: Math.round(sum / n), trains: n }]));
}

/** Km from a station to each other one, along the lines */
function kmFrom(start, far) {
  const best = new Map([[start, 0]]), queue = [start];
  while (queue.length) {
    const here = queue.shift();
    for (const [to, d] of far.get(here) ?? []) {
      const total = best.get(here) + d;
      if (total < (best.get(to) ?? Infinity) - 1e-9) { best.set(to, total); queue.push(to); }
    }
  }
  return best;
}

function build(slug, folder, all, names, today) {
  const city = CITIES[slug];
  const [south, west, north, east] = city.box;
  const inside = ([lat, lng]) => lat > south && lat < north && lng > west && lng < east;
  const own = [...all.values()].filter((l) => l.by === city.by);
  const official = slug === "nagoya" ? nagoyaTimes(folder) : undefined;
  if (official) {
    const stops = (name) => own.find((l) => l.name === name).stops.map((s) => s.name);
    official.pair(official.sheetsOf("higashiyama.zip"), stops("東山線"), /藤が丘方面/, /高畑方面/);
    official.pair(official.sheetsOf("meijo.zip"), stops("名港線・名城線"), /右回り/, /左回り/);
    official.pair(official.sheetsOf("meiko.zip"), stops("名港線"), /大曽根/, /名古屋港/);
  }

  const trains = slug === "kyoto" ? trainTimes(readdirSync(join(folder, "kyoto")).filter((f) => f.endsWith(".csv")).map((f) => readFileSync(join(folder, "kyoto", f), "utf8").replace(/^\ufeff/, ""))) : undefined;

  const lines = [], stations = [], at = new Map(), legs = [], far = new Map(), on = new Map();
  const link = (a, b, d) => { for (const [x, y] of [[a, b], [b, a]]) far.set(x, [...(far.get(x) ?? []), [y, d]]); };
  const missing = [];
  const english = ({ name, at: spot }) => {
    if (ENGLISH[name]) return ENGLISH[name];
    const near = names.filter((n) => n.ja === name || n.ja === KANJI[name]).map((n) => [km(n.at, spot), n.en]).sort((a, b) => a[0] - b[0])[0];
    return near && near[0] <= 1.2 && /^[\x20-\x7e\u00c0-\u024f\u2010-\u2019]+$/.test(near[1]) ? signed(near[1]) : undefined;
  };
  const add = ({ name, at: spot }) => {
    if (!at.has(name)) {
      const en = english({ name, at: spot });
      if (!en) missing.push(name);
      at.set(name, stations.length);
      stations.push([en ?? name, name, round(spot[0]), round(spot[1])]);
    }
    return at.get(name);
  };
  for (const l of own) {
    const line = lines.push({ name: city.lines[l.name], stand: STAND }) - 1;
    if (!city.lines[l.name]) throw new Error(`${slug}: ${l.name} is new`);
    for (const { a, b, far: length, trains: daily } of l.hops) {
      const [i, j] = [add(a), add(b)];
      link(a.name, b.name, length);
      for (const s of [i, j]) on.set(s, (on.get(s) ?? new Set()).add(line));
      if (trains) {
        for (const [x, y, p, q] of [[a, b, i, j], [b, a, j, i]]) {
          const way = trains.get(`${x.name}|${y.name}`);
          if (!way) throw new Error(`${slug}: no trains from ${x.name} to ${y.name}`);
          // Half the usual gap over the 11 hours, on weekdays and at weekends together
          legs.push([line, p, q, way.seconds, Math.round((2 * 11 * 3600) / way.trains / 2)]);
        }
        continue;
      }
      const seconds = (official?.all.get(`${a.name}|${b.name}`) ?? HOP + (SLOWER[l.name] ?? 0) + PER_KM * length) - STAND;
      const wait = Math.round(WAIT / daily);
      legs.push([line, i, j, Math.round(seconds), wait], [line, j, i, Math.round(seconds), wait]);
    }
  }
  if (city.through) {
    const { line: name, along, until } = city.through;
    const [line, loop] = [name, along].map((n) => own.findIndex((l) => l.name === n));
    const wait = legs.find(([l]) => l === line)[4];
    const { hops } = own[loop];
    const pairs = new Set(hops.slice(0, hops.findIndex((h) => h.b.name === until) + 1).map((h) => [at.get(h.a.name), at.get(h.b.name)].sort().join()));
    for (const [l, i, j, seconds] of legs.filter((leg) => leg[0] === loop && pairs.has([leg[1], leg[2]].sort().join()))) {
      legs.push([line, i, j, seconds, wait]);
      for (const s of [i, j]) on.get(s).add(line);
    }
  }
  if (missing.length) throw new Error(`${slug}: no English name for ${missing.join(", ")}`);
  const known = stations.length;
  const changes = [...on].flatMap(([s, list]) => [...list].flatMap((a) => [...list].filter((b) => b !== a).map((b) => [s, a, b, CHANGE])));

  // Other railways are worked out as stopping trains, the way the subways are. Where there are expresses, a guess on the
  // fast side comes with them that's never offered: the app stays quiet where one might be far quicker
  for (const l of all.values()) {
    if (l.by === city.by || /新幹線/.test(l.name)) continue;
    const hops = l.hops.filter((h) => inside(h.a.at) && inside(h.b.at) && h.trains > 20);
    if (!hops.length) continue;
    const id = `${l.by} ${l.name}`;
    const local = LOCAL.test(id);
    const [operator, named] = OTHERS[id] ?? [];
    // West of Osaka the same trains go by another name
    const name = slug === "osaka" && named === "JR Kyoto Line" ? "JR Kyoto/Kobe Line" : named;
    const on = RUNS_ON[id];
    const offered = on ? lines.findIndex((x) => x.name === city.lines[on]) : !name ? -1
      : lines.some((x) => x.name === name) ? lines.findIndex((x) => x.name === name)
        : lines.push({ name, stand: STAND, operator, unpriced: 1 }) - 1;
    const line = local && offered >= 0 ? -1 : lines.push({ name: id, stand: 0, rough: 1 }) - 1;
    const place = ({ name, at: spot }) => {
      const key = `${l.by} ${name}`;
      const en = english({ name, at: spot });
      if (!at.has(key)) {
        const close = stations.map((s, i) => [km([s[2], s[3]], spot), i, s[1]]).filter(([d, i, ja]) => d <= SAME_KM && (i < known || ja === name)).sort((a, b) => a[0] - b[0])[0];
        at.set(key, close ? close[1] : stations.push([en ?? name, name, round(spot[0]), round(spot[1]), 1]) - 1);
      }
      const i = at.get(key);
      if (offered >= 0 && en) {
        // It has stops that can be offered, so it isn't only a guess
        stations[i].length = 4;
        // Hankyu's Karasuma is the subway's Shijo
        if (stations[i][0] !== en) (lines[offered].names ??= {})[i] = [en, name];
      }
      return i;
    };
    for (const h of hops) {
      const [i, j] = [place(h.a), place(h.b)];
      if (i === j) continue;
      const length = h.far ?? h.km;
      const wait = Math.round(WAIT / h.trains);
      const both = (line, seconds, wait) => legs.push([line, i, j, Math.round(seconds), wait], [line, j, i, Math.round(seconds), wait]);
      const stopping = HOP + (SLOWER[l.name] ?? 0) + (TRAM.test(id) ? 28 : 0) + PER_KM * length;
      if (offered >= 0) both(offered, stopping - STAND, local ? wait : Math.max(wait, Math.min(wait * 2, QUARTER)));
      if (line >= 0) both(line, local ? stopping : 15 + 55 * length, wait);
    }
  }

  for (const [a, b] of city.joined ?? []) link(a, b, 0);
  // Nagoya publishes which fare each two stations have. The others are worked out from the km they charge for
  const table = slug === "nagoya" ? sheets(join(folder, "distance.xlsx"))[1] : undefined;
  const col = table && new Map([...table].filter(([k]) => k.startsWith("1,")).map(([k, v]) => [v, k.split(",")[1]]));
  const row = table && new Map([...table].filter(([k]) => k.endsWith(",1")).map(([k, v]) => [v, k.split(",")[0]]));
  const rows = stations.slice(0, known).map(([, a], i) => {
    const away = kmFrom(a, far);
    return stations.slice(0, i + 1).map(([, b]) => {
      if (a === b) return ".";
      if (table) {
        const tier = table.get(`${row.get(a)},${col.get(b)}`) ?? table.get(`${row.get(b)},${col.get(a)}`);
        return /^[1-5]$/.test(tier ?? "") ? STEPS[tier - 1] : ".";
      }
      const d = away.get(b);
      // Km between two stations are worked out to about a tenth, so right at an edge it could be either
      if (d === undefined || city.edges.some((e) => Math.abs(d - e) < 0.15)) return ".";
      const tier = city.edges.filter((e) => d > e).length;
      return STEPS[tier + (city.dear === a || city.dear === b ? 5 : 0)];
    }).join("");
  });
  return {
    city: { osaka: "Osaka", kyoto: "Kyoto", nagoya: "Nagoya" }[slug], operator: city.operator, source: city.operator, currency: "JPY",
    updated: today, until: `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`,
    lines, stations, legs, slack: EXPRESS, splits: [], changes, fares: { tiers: [], rows },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const folder = process.argv[2];
  if (!folder) throw new Error("Usage: node scripts/build-japan-subways.mjs <folder with the source files>");
  const tabs = (file) => readFileSync(join(folder, file), "utf8").trimEnd().split("\n").slice(1).map((l) => l.split("\t"));
  const all = linesOf(tabs("eki.txt"), tabs("kukan.txt"));
  const names = parse(readFileSync(join(folder, "names.csv"), "utf8")).slice(1).filter((r) => r.length >= 3)
    .map(([ja, en, c]) => ({ ja: ja.replace(/\s*\(.*?\)/g, "").replace(/駅$/, ""), en, at: points(c)[0] })).filter((n) => n.at);
  const today = new Date().toISOString().slice(0, 10);
  for (const slug of Object.keys(CITIES)) {
    const net = build(slug, folder, all, names, today);
    writeFileSync(new URL(`../public/transit/${slug}.json`, import.meta.url), JSON.stringify(net));
    const cells = net.fares.rows.join("");
    console.log(slug, net.fares.rows.length, "stations,", net.legs.length, "sections,", cells.split(".").length - 1, "fares blank of", cells.length);
  }
}
