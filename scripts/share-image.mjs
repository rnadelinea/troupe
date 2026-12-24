// The pictures chat apps show under a Troupe link, 1200 by 630: public/share/<country>.png, and public/share.png
// for everywhere else. Chat apps keep a picture by its address, so raise SHARE_VERSION in src/lib/invite.ts after
// a change. The text uses this computer's Helvetica Neue, so look at the results after running it:
//   node --import ./tests/hooks.mjs scripts/share-image.mjs
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import ts from "typescript";
import { INVITE_COUNTRIES } from "../src/lib/invite.ts";

const { outputText } = ts.transpileModule(readFileSync("src/components/flags.tsx", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
});
const flags = {};
new Function("require", "exports", outputText)(createRequire(import.meta.url), flags);

/** The sky, the plane, the tear-off side, then the emblem's colours and where it sits */
const LOOKS = {
  japan: { sky: "#d3e3f1", plane: "#bc002d", side: "#fff", fill: "#bc002d" },
  korea: { sky: "#dcdff1", plane: "#cd2e3a", side: "#fff", fill: "#cd2e3a", second: "#0047a0" },
  thailand: { sky: "#fbdccb", plane: "#a51931" },
  vietnam: { sky: "#fbe2bd", plane: "#c41a14", side: "#c41a14", fill: "#ffde00" },
  taiwan: { sky: "#cfe6e2", plane: "#000095", side: "#000095", fill: "#fff" },
  singapore: { sky: "#f8dadb", plane: "#bd1b2b", side: "#bd1b2b", fill: "#fff", x: 345, y: 330, size: 480 },
  hongkong: { sky: "#fbdfcd", plane: "#bd1024", side: "#bd1024", fill: "#fff" },
  philippines: { sky: "#c8e6f2", plane: "#0038a8", side: "#0038a8", fill: "#ffde00" },
};
const LOGO = readFileSync("public/troupe.svg", "utf8");
const PLANE = "M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z";

const logo = (id, x, y, size) => `<clipPath id="${id}"><rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${size / 4}"/></clipPath>
<g clip-path="url(#${id})">${LOGO.replace("<svg ", `<svg x="${x}" y="${y}" `).replace('width="512" height="512"', `width="${size}" height="${size}"`)}</g>`;

/** The tear-off side, 400 by 510, with the emblem large and cut off as in the app's header */
function emblem(country) {
  // Its emblem in the app is two slanted stripes, which don't read as a flag here
  if (country === "thailand") {
    return [["#a51931", 510], ["#fff", 425], ["#2d2a4a", 340], ["#fff", 170], ["#a51931", 85]]
      .map(([fill, height]) => `<rect y="${510 - height}" width="400" height="${height}" fill="${fill}"/>`).join("");
  }
  const { side, fill, second, x = 290, y = 400, size = 560 } = LOOKS[country];
  const { box, art } = flags.FLAGS[country];
  const [, , boxWidth, boxHeight] = box.split(" ").map(Number);
  const width = (size * boxWidth) / boxHeight;
  return `<rect width="400" height="510" fill="${side}"/><svg x="${x - width / 2}" y="${y - size / 2}" width="${width}" height="${size}" viewBox="${box}" fill="${fill}">${
    renderToStaticMarkup(art).replaceAll('class="second"', `fill="${second}"`)}</svg>`;
}

const cloud = (x, y, scale) => `<path transform="translate(${x} ${y}) scale(${scale})" fill="#fff" d="M20 50a20 20 0 0 1 4-39.6A28 28 0 0 1 76 14a18 18 0 0 1 8 36z"/>`;

async function draw(file, name, { sky, plane, side }, picture) {
  const size = name.length > 10 ? 100 : name.length > 8 ? 108 : name.length > 7 ? 116 : 132;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" font-family="Helvetica Neue, Helvetica, Arial, sans-serif">
<mask id="ticket"><rect x="60" y="60" width="1080" height="510" rx="32" fill="#fff"/><circle cx="740" cy="60" r="24"/><circle cx="740" cy="570" r="24"/></mask>
<rect width="1200" height="630" fill="#243a5e"/>
<g mask="url(#ticket)"><rect width="1200" height="630" fill="${sky}"/>${cloud(420, 95, 1.1)}${cloud(610, 180, 0.8)}
<path d="M60 392Q250 330 440 372T740 340V570H60Z" fill="#fff" opacity=".5"/><path d="M60 420Q250 372 460 404T740 392V570H60Z" fill="#fff"/>
<svg x="740" y="60" width="400" height="510">${picture}</svg></g>
<path d="M740 96V540" stroke="${side === "#fff" ? "#c0c2ba" : "#fff"}" stroke-width="5" stroke-dasharray="14 12"/>
${logo("logo", 108, 100, 60)}<text x="184" y="145" font-size="43" font-weight="700" fill="#1b2230">Troupe</text>
<path d="M112 330C260 335 330 262 480 258" fill="none" stroke="#243a5e" opacity=".55" stroke-width="7" stroke-dasharray="1 19" stroke-linecap="round"/>
<path transform="translate(560 250) rotate(84) scale(5) translate(-11.5 -12)" fill="${plane}" d="${PLANE}"/>
<text x="108" y="526" font-size="${size}" font-weight="700" fill="#1b2230">${name}</text>
</svg>`;
  await sharp(Buffer.from(svg)).png({ palette: true, quality: 95, effort: 10 }).toFile(file);
}

mkdirSync("public/share", { recursive: true });
for (const [country, name] of Object.entries(INVITE_COUNTRIES)) {
  await draw(`public/share/${country}.png`, name, LOOKS[country], emblem(country));
}
await draw("public/share.png", "Anywhere", { sky: "#d3e3f1", plane: "#243a5e" },
  `<rect width="400" height="510" fill="#eef3f8"/>${logo("big", 90, 145, 220)}`);
