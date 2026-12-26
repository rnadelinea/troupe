// One color for each place photo, for the photo cards in Reels. Worked out here so phones don't have to.
// Runs before dev and build, so a new photo gets its color by itself: npm run photos:colors
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import sharp from "sharp";

const OUT = "data/photo-colors.json";
// The site is built without the photos. The saved colors stand
if (!existsSync("photos")) process.exit();
const guide = JSON.parse(readFileSync("data/guide.json", "utf8"));
const files = [
  ...new Set(guide.map((entry) => entry.photos?.[0]).filter(Boolean).map((name) => "guide/" + name)),
  ...readdirSync("photos/non-commercial-photos").filter((name) => name.endsWith(".webp")).map((name) => "non-commercial-photos/" + name),
  ...readdirSync("photos/places").filter((name) => name.endsWith(".webp")).map((name) => "places/" + name),
].sort();

const linear = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const channel = (v) => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)));
/** Oklab: distances in it match what the eye sees */
function toLab(red, green, blue) {
  const [r, g, b] = [linear(red), linear(green), linear(blue)];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
function toHex([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return "#" + [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((v) => channel(v).toString(16).padStart(2, "0")).join("");
}

const HUES = 18;
const SIDE = 48;
/** Yellow turns to mud when the card darkens it, so gold leans towards amber */
function warm([L, a, b]) {
  const hue = (Math.atan2(b, a) * 180) / Math.PI;
  if (hue < 66 || hue > 106) return [L, a, b];
  const turn = ((66 + (hue - 66) * 0.15) * Math.PI) / 180;
  const chroma = Math.hypot(a, b);
  return [L, chroma * Math.cos(turn), chroma * Math.sin(turn)];
}
/** Most photos have some blue sky. The place under it says more. */
const isSky = (row, L, a, b) => row < SIDE * 0.6 && L > 0.45 && b < -0.02 && Math.abs(a) < -b;
/** The hue that makes the picture: the one with the most colorful area, not the largest gray one */
async function colorOf(file) {
  const { data } = await sharp("photos/" + file).resize(SIDE, SIDE, { fit: "cover" })
    .flatten({ background: "#fff" }).toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  const bins = Array.from({ length: HUES }, () => [0, 0, 0, 0]);
  for (let i = 0; i < data.length; i += 3) {
    const [L, a, b] = toLab(data[i], data[i + 1], data[i + 2]);
    const chroma = Math.hypot(a, b);
    // Near-black and blown-out pixels carry no color worth using
    const weight = chroma ** 1.5 * Math.max(0, 1 - Math.abs(L - 0.62) * 1.9) *
      (isSky(i / 3 / SIDE, L, a, b) ? 0.2 : 1);
    const bin = bins[Math.floor(((Math.atan2(b, a) / (2 * Math.PI) + 1) % 1) * HUES)];
    [L, a, b, 1].forEach((v, k) => (bin[k] += v * weight));
  }
  // Neighbors count too, so a hue that falls between two bins isn't missed
  const sum = (i) => [-1, 0, 1].map((step) => bins[(i + step + HUES) % HUES]);
  const strength = (i) => sum(i).reduce((n, bin, k) => n + bin[3] * (k === 1 ? 1 : 0.5), 0);
  const best = bins.map((_, i) => i).reduce((a, b) => (strength(b) > strength(a) ? b : a));
  const total = sum(best).reduce((all, bin) => all.map((v, k) => v + bin[k]), [0, 0, 0, 0]);
  return total[3] < 1e-6 ? "#8d8f92" : toHex(warm(total.slice(0, 3).map((v) => v / total[3])));
}

const colors = {};
for (let i = 0; i < files.length; i += 8) {
  const batch = files.slice(i, i + 8);
  const found = await Promise.all(batch.map(colorOf));
  batch.forEach((file, k) => (colors[file.replace(/\.webp$/, "")] = found[k]));
}
const next = JSON.stringify(colors, null, 0).replaceAll(',"', ',\n"') + "\n";
let last = "";
try {
  last = readFileSync(OUT, "utf8").replaceAll("\r\n", "\n");
} catch {}
if (next !== last) writeFileSync(OUT, next);
