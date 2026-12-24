// The picture on top of the invite email: Troupe's logo over three postcards per country, from the app's own
// drawings. Email apps don't show SVG. Run after changing src/lib/place-art.ts:
//   node --import ./tests/hooks.mjs scripts/invite-postcards.mjs
import { mkdirSync, readFileSync } from "node:fs";
import sharp from "sharp";
import { placeArt } from "../src/lib/place-art.ts";

const WIDTH = 520;
const HEIGHT = 216;
/** Room above the postcards for the logo. It is in the picture so that a blocked picture takes it away too */
const TOP = 18;
const LOGO = readFileSync("public/troupe.svg", "utf8").replace("<svg ", '<svg x="24" y="20" ').replace('width="512" height="512"', 'width="28" height="28"');
/** Left, front and right card, then the sky and the hill behind them */
const SCENES = {
  japan: { cards: ["Kinkaku-ji", "Fushimi Inari Taisha", "Osaka Castle"], sky: "#d3e3f1", hill: "#e6f0f8", snow: true },
  korea: { cards: ["Jogyesa", "Gyeongbokgung", "N Seoul Tower"], sky: "#dcdff1", hill: "#ebedf8", snow: true },
  vietnam: { cards: ["Ha Long Bay", "Golden Bridge", "Hoi An Ancient Town"], sky: "#fbe2bd", hill: "#fdf0dc" },
  thailand: { cards: ["Elephant sanctuary", "Wat Arun", "Jodd Fairs"], sky: "#fbdccb", hill: "#fdece2" },
  taiwan: { cards: ["Raohe Night Market", "Taipei 101", "Jiufen"], sky: "#cfe6e2", hill: "#e4f2ef" },
  singapore: { cards: ["Maxwell Food Centre", "Gardens by the Bay", "Jewel Changi"], sky: "#f8dadb", hill: "#fcebeb" },
  hongkong: { cards: ["Dim sum", "Victoria Peak", "Harbour"], sky: "#fbdfcd", hill: "#fdeee4" },
  philippines: { cards: ["Mayon Volcano", "Jeepney", "El Nido Island"], sky: "#c8e6f2", hill: "#e0f2f8" },
  anywhere: { cards: ["Harbour", "Mountain", "Beach"], sky: "#d3e3f1", hill: "#e6f0f8" },
};
const SNOW = [[38, 40, 3], [82, 96, 2], [64, 22, 2], [118, 30, 2.5], [74, 146, 2.5], [24, 122, 2.5], [150, 20, 2], [206, 14, 2.5],
  [318, 16, 2], [372, 26, 2.5], [414, 40, 2], [432, 28, 3], [486, 52, 2.5], [462, 104, 2], [498, 128, 3], [446, 144, 2.5]];

let ids = 0;
/** As in components/PlaceIcon.tsx, cut to a card with a white edge */
function card(name, x, y, size, turn) {
  const art = placeArt(name);
  if (!art) throw new Error(`No drawing for ${name}`);
  const clip = `c${ids++}`;
  const folds = new Map();
  for (const { ink, shade } of art.shapes) if (shade && !folds.has(ink)) folds.set(ink, { id: `f${ids++}`, shade });
  const edge = 5;
  const box = `x="${-edge}" y="${-edge}" width="${size + 2 * edge}" height="${size + 2 * edge}" rx="22"`;
  return `<g transform="translate(${x} ${y}) rotate(${turn} ${size / 2} ${size / 2})">
<rect ${box} fill="#243a5e" opacity=".26" filter="url(#soft)"/><rect ${box} fill="#fff"/>
<clipPath id="${clip}"><rect width="${size}" height="${size}" rx="17"/></clipPath>
${[...folds].map(([ink, { id, shade }]) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" x2="48" y1="0" y2="0"><stop offset=".5" stop-color="${ink}"/><stop offset=".5" stop-color="${shade}"/></linearGradient>`).join("")}
<g clip-path="url(#${clip})"><rect width="${size}" height="${size}" fill="${art.sky}"/><g transform="scale(${size / 48})" stroke-linecap="round" stroke-linejoin="round">${art.shapes.map(({ ink, shade, d, line }) => {
    const paint = shade ? `url(#${folds.get(ink).id})` : ink;
    return `<path d="${d}" fill="${line ? "none" : paint}" stroke="${paint}" stroke-width="${line ?? 0.7}"/>`;
  }).join("")}</g></g></g>`;
}

mkdirSync("public/email", { recursive: true });
for (const [country, { cards: [left, front, right], sky, hill, snow }] of Object.entries(SCENES)) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH * 2}" height="${(HEIGHT + TOP) * 2}" viewBox="0 0 ${WIDTH} ${HEIGHT + TOP}">
<filter id="soft" x="-30%" y="-30%" width="160%" height="170%"><feOffset dy="7"/><feGaussianBlur stdDeviation="8"/></filter>
<rect width="${WIDTH}" height="${HEIGHT + TOP}" fill="${sky}"/>
<clipPath id="logo"><rect x="24" y="20" width="28" height="28" rx="7"/></clipPath><g clip-path="url(#logo)">${LOGO}</g>
<text x="61" y="40.5" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-size="18" font-weight="700" fill="#1b2230">Troupe</text>
<g transform="translate(0 ${TOP})">
${snow ? "" : `<circle cx="470" cy="46" r="24" fill="#fff" opacity=".6"/>`}
<path d="M0 168Q130 128 270 160T520 146V216H0Z" fill="${hill}"/>
${snow ? SNOW.filter(([x, y]) => x > 136 || y + TOP > 58).map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/>`).join("") : ""}
${card(left, 100, 53, 98, -8)}${card(right, 322, 53, 98, 8)}${card(front, 204, 35, 112, 0)}
<path d="M0 194Q120 172 262 192T520 184V217H0Z" fill="#fff"/></g></svg>`;
  await sharp(Buffer.from(svg)).png({ palette: true, quality: 90, effort: 10 }).toFile(`public/email/ticket-${country}.png`);
}
