// The flag emblems for the invite email's banner, one PNG per country, from the app's own
// artwork. Email apps don't show SVG. Run after changing src/components/flags.tsx.
import { mkdirSync } from "node:fs";
import sharp from "sharp";
import { flagSvg, loadFlags } from "./load-flags.mjs";

const FLAGS = loadFlags();

const HEIGHT = 68;
const WIDTH = 106;
/** As in styles/plan.css: the emblem's size and cut are set against the banner's bottom edge */
const LOOKS = {
  japan: { fill: "#bc002d", size: 116, cut: 0.5, off: 32 },
  korea: { fill: "#cd2e3a", second: "#0047a0", size: 116, cut: 0.5, off: 32 },
  thailand: { fill: "#a51931", second: "#2d2a4a", size: 116, cut: 0.5, off: 35 },
  vietnam: { fill: "#ffde00", size: 124, cut: 0.56, off: 41 },
  philippines: { fill: "#ffde00", size: 126, cut: 0.57, off: 41 },
  taiwan: { fill: "#fff", size: 126, cut: 0.57, off: 41 },
  singapore: { fill: "#fff", size: 116, cut: 0.5, off: 54 },
  hongkong: { fill: "#fff", size: 116, cut: 0.5, off: 32 },
};

mkdirSync("public/email", { recursive: true });
for (const [country, flag] of Object.entries(FLAGS)) {
  const { fill, second, size, cut, off } = LOOKS[country];
  const { box, width, shapes } = flagSvg(flag, { height: size, second });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH * 3}" height="${HEIGHT * 3}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
<svg x="${WIDTH + off - width}" y="${HEIGHT - size * cut}" width="${width}" height="${size}" viewBox="${box}" fill="${fill}">${shapes}</svg></svg>`;
  await sharp(Buffer.from(svg)).png({ palette: true }).toFile(`public/email/${country}.png`);
}
