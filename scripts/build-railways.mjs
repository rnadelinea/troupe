// Turns OpenStreetMap track data into public/rail/kansai.geojson: one simple shape per line, in its own color.
// node scripts/build-railways.mjs <ways.json>, where ways.json is the Overpass API's answer to:
//   [out:json];way["railway"~"^(rail|subway|light_rail|monorail|tram|funicular)$"][!"service"](34.2,134.6,35.35,136.1);out tags geom;
// Map data © OpenStreetMap contributors, ODbL.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

/** The first match wins. Colors are the ones on the operators' signs where OpenStreetMap lists them. */
const LINES = [
  [/新幹線/, "Shinkansen", "#1f4fa3"],
  [/御堂筋/, "Midosuji Line", "#e5171f"],
  [/谷町/, "Tanimachi Line", "#522886"],
  [/四つ橋/, "Yotsubashi Line", "#0078be"],
  [/Metro中央/, "Chuo Line", "#019a66"],
  [/千日前/, "Sennichimae Line", "#e44d93"],
  [/堺筋/, "Sakaisuji Line", "#814721"],
  [/長堀鶴見/, "Nagahori Tsurumi-ryokuchi Line", "#a9cc51"],
  [/今里筋/, "Imazatosuji Line", "#ee7b1a"],
  [/ニュートラム/, "New Tram", "#00a0de"],
  [/北大阪急行/, "Kita-Osaka Kyuko Line", "#e5171f"],
  [/大阪モノレール/, "Osaka Monorail", "#2e4fb5"],
  [/烏丸/, "Karasuma Line", "#3cb371"],
  [/京都市営地下鉄東西/, "Kyoto Tozai Line", "#ff4500"],
  [/西神/, "Seishin-Yamate Line", "#00ae8e"],
  [/海岸線/, "Kaigan Line", "#267dce"],
  [/北神/, "Hokushin Line", "#9a6e5f"],
  [/ポートライナー/, "Port Liner", "#3573bd"],
  [/六甲ライナー/, "Rokko Liner", "#3e754e"],
  [/阪急電鉄(京都|千里)/, "Hankyu Kyoto Line", "#21ab36"],
  [/阪急電鉄嵐山/, "Hankyu Arashiyama Line", "#31b781"],
  [/阪急電鉄(宝塚|箕面)/, "Hankyu Takarazuka Line", "#f26627"],
  [/阪急電鉄/, "Hankyu Kobe Line", "#0d6fb8"],
  [/阪神電気鉄道なんば/, "Hanshin Namba Line", "#ff4500"],
  [/阪神電気鉄道/, "Hanshin Main Line", "#ff4500"],
  [/近畿日本鉄道(奈良|難波|生駒線)/, "Kintetsu Nara Line", "#d21644"],
  [/近畿日本鉄道(京都|橿原|天理|田原本)/, "Kintetsu Kyoto Line", "#fab202"],
  [/けいはんな/, "Kintetsu Keihanna Line", "#65c03a"],
  [/近畿日本鉄道(大阪|信貴)/, "Kintetsu Osaka Line", "#4694d1"],
  [/近畿日本鉄道(南大阪|長野|御所|道明寺|吉野)/, "Kintetsu Minami-Osaka Line", "#028e46"],
  [/泉北/, "Nankai Semboku Line", "#9bb43b"],
  [/関西空港線/, "Kansai Airport Line", "#007ac2"],
  [/南海.*(高野|汐見橋)/, "Nankai Koya Line", "#009a41"],
  [/南海電気鉄道空港/, "Nankai Airport Line", "#0065af"],
  [/南海電気鉄道(?!鋼索)/, "Nankai Main Line", "#0065af"],
  [/京阪電気鉄道(宇治|交野)/, "Keihan Uji Line", "#5ba094"],
  [/京阪電気鉄道/, "Keihan Line", "#2f7d5b"],
  [/鞍馬線/, "Eizan Kurama Line", "#d91235"],
  [/叡山本線/, "Eizan Main Line", "#2f8f3a"],
  [/京福電気鉄道嵐山/, "Randen Arashiyama Line", "#b8193f"],
  [/京福電気鉄道北野/, "Randen Kitano Line", "#406681"],
  [/嵯峨野観光/, "Sagano Scenic Railway", "#8a4b2a"],
  [/山陽電気鉄道/, "Sanyo Electric Railway", "#fa2b08"],
  [/神戸電鉄/, "Kobe Electric Railway", "#dd0033"],
  [/能勢電鉄/, "Nose Railway", "#bd2b3f"],
  [/阪堺線|上町線/, "Hankai Tramway", "#5b8c5a"],
  [/貴志川/, "Kishigawa Line", "#dc143c"],
  [/宮福/, "Miyafuku Line", "#ea4f6f"],
  [/大阪環状/, "Osaka Loop Line", "#e80000"],
  [/ゆめ咲/, "JR Yumesaki Line", "#24488c"],
  [/おおさか東/, "JR Osaka Higashi Line", "#447694"],
  [/JR東西線/, "JR Tozai Line", "#ee3689"],
  [/片町/, "JR Gakkentoshi Line", "#ee3689"],
  [/JR奈良/, "JR Nara Line", "#ba7c31"],
  [/大和路/, "JR Yamatoji Line", "#02ad73"],
  [/JR関西線/, "JR Kansai Line", "#02ad73"],
  [/阪和/, "JR Hanwa Line", "#ff8e1f"],
  [/JR和歌山/, "JR Wakayama Line", "#e58aa8"],
  [/まほろば/, "JR Man-yo Mahoroba Line", "#b4243c"],
  [/福知山/, "JR Takarazuka Line", "#e0a800"],
  [/湖西/, "JR Kosei Line", "#00a8d8"],
  [/草津/, "JR Kusatsu Line", "#5a9048"],
  [/山陰/, (lng, lat) => (lat < 35.12 && lng > 135.4 ? "JR Sagano Line" : "JR San-in Line"), "#7785c2"],
  [/播但/, "JR Bantan Line", "#a52f5d"],
  [/舞鶴/, "JR Maizuru Line", "#ff8e1f"],
  [/紀勢/, "JR Kisei Line", "#8a8f98"],
  [/加古川/, "JR Kakogawa Line", "#3a9a8c"],
  [/姫新/, "JR Kishin Line", "#c0504d"],
  [/東海道|山陽(本)?線/, (lng) => (lng < 135.495 ? "JR Kobe Line" : lng < 135.758 ? "JR Kyoto Line" : "JR Biwako Line"), "#0072bc"],
  [/ケーブル|鋼索|比叡山鉄道/, "Cable car", "#7b6f8a"],
];
/** Nobody can ride these */
const SKIP = /貨物|連絡線|ターミナル線|子供|スチーム|シャトル/;

const M = 111320;
const COS = Math.cos((34.8 * Math.PI) / 180);
const flat = ([lng, lat]) => [lng * M * COS, lat * M];
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

const groups = new Map();
for (const { tags, geometry } of JSON.parse(readFileSync(process.argv[2], "utf8")).elements) {
  const known = tags.name && !SKIP.test(tags.name) && LINES.find(([match]) => match.test(tags.name));
  if (!known && !(tags.name && tags["name:en"] && !SKIP.test(tags.name))) continue;
  const points = geometry.map((p) => [p.lon, p.lat]);
  const [lng, lat] = points[points.length >> 1];
  const name = !known ? tags["name:en"] : typeof known[1] === "function" ? known[1](lng, lat) : known[1];
  const color = known ? known[2] : "#7b8494";
  if (!groups.has(name)) groups.set(name, { color, ways: [] });
  groups.get(name).ways.push(points);
}

const steps = (points, every = 10) => points.slice(1).flatMap((to, i) => {
  const a = flat(points[i]), b = flat(to), n = Math.max(1, Math.ceil(gap(a, b) / every));
  return Array.from({ length: n + 1 }, (_, k) => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
});
const lengthOf = (points) => points.slice(1).reduce((sum, p, i) => sum + gap(flat(points[i]), flat(p)), 0);

/** Leaves out a track that runs beside one already kept. */
function single(ways) {
  const CELL = 14;
  const cells = new Set();
  return ways.sort((a, b) => lengthOf(b) - lengthOf(a)).filter((way) => {
    const at = steps(way).map(([x, y]) => [Math.round(x / CELL), Math.round(y / CELL)]);
    const beside = at.every(([x, y]) => [-1, 0, 1].some((i) => [-1, 0, 1].some((j) => cells.has(`${x + i},${y + j}`))));
    for (const [x, y] of at) cells.add(`${x},${y}`);
    return !beside;
  });
}

/** Joins pieces end to end. */
function join(ways) {
  const left = ways.map((way) => [...way]);
  const lines = [];
  while (left.length) {
    let line = left.pop();
    for (let grew = true; grew; ) {
      grew = false;
      for (let i = 0; i < left.length; i++) {
        const way = left[i];
        const same = (a, b) => a[0] === b[0] && a[1] === b[1];
        if (same(line.at(-1), way[0])) line = [...line, ...way.slice(1)];
        else if (same(line.at(-1), way.at(-1))) line = [...line, ...way.reverse().slice(1)];
        else if (same(line[0], way.at(-1))) line = [...way, ...line.slice(1)];
        else if (same(line[0], way[0])) line = [...way.reverse(), ...line.slice(1)];
        else continue;
        left.splice(i, 1);
        grew = true;
        break;
      }
    }
    lines.push(line);
  }
  return lines;
}

/** Drops points that move the line by less than `slack` meters. */
function simplify(points, slack = 9) {
  if (points.length < 3) return points;
  const a = flat(points[0]), b = flat(points.at(-1)), long = gap(a, b);
  let far = 0, at = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const p = flat(points[i]);
    const off = long ? Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / long : gap(a, p);
    if (off > far) [far, at] = [off, i];
  }
  return far <= slack ? [points[0], points.at(-1)]
    : [...simplify(points.slice(0, at + 1), slack).slice(0, -1), ...simplify(points.slice(at), slack)];
}

/** Lighter where the color would sink into the dark map */
function onDark(hex) {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const light = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
  const mix = Math.max(0, Math.min(0.5, (0.55 - light) * 1.1));
  return "#" + rgb.map((v) => Math.round(v + (255 - v) * mix).toString(16).padStart(2, "0")).join("");
}

const features = [...groups].map(([name, { color, ways }]) => ({
  type: "Feature",
  properties: { name, color, dark: onDark(color) },
  geometry: {
    type: "MultiLineString",
    coordinates: join(single(join(ways))).map((line) => simplify(line).map((p) => p.map((v) => Number(v.toFixed(5))))),
  },
}));
mkdirSync("public/rail", { recursive: true });
writeFileSync("public/rail/kansai.geojson", JSON.stringify({ type: "FeatureCollection", features }));
console.log(features.map((f) => `${f.properties.name}: ${f.geometry.coordinates.length} parts, ${f.geometry.coordinates.flat().length} points`).join("\n"));
