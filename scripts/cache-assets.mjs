// Embed revisions in the exported worker. Only files actually requested are cached.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const assets = {};
let remaining = 24 * 1024 * 1024;
for (const dir of ["catalog", "details", "transit", "thumbs/rail", "thumbs/brands"]) {
  for (const name of readdirSync("out/" + dir, { recursive: true }).sort()) {
    if (!name.endsWith(["catalog", "details", "transit"].includes(dir) ? ".json" : ".webp")) continue;
    const path = dir + "/" + name.replaceAll("\\", "/");
    const data = readFileSync("out/" + path);
    if (data.length > remaining || data.length > 1024 * 1024) continue;
    remaining -= data.length;
    assets[path] = createHash("sha256").update(data).digest("hex").slice(0, 16);
  }
}
// The main font is otherwise only found once the styles have arrived, and the text changes shape
let page = readFileSync("out/index.html", "utf8");
const media = readdirSync("out/_next/static/media");
const font = media.find((name) => /-latin-wght-normal\..*woff2$/.test(name));
const styles = page.match(/<link rel="stylesheet" href="([^"]*?)_next\/static\//);
if (font && styles && !page.includes('as="font"')) {
  page = page.replace(styles[0],
    `<link rel="preload" as="font" type="font/woff2" crossorigin="" href="${styles[1]}_next/static/media/${font}"/>` + styles[0]);
  writeFileSync("out/index.html", page);
}
// What the app needs to open without a connection: the page's files, and our own parts that load later.
// Libraries and the Klook listings are large and seldom used, so they are only kept once used.
const lazy = Object.entries(JSON.parse(readFileSync(".next/react-loadable-manifest.json", "utf8")))
  .filter(([name]) => !name.includes("node_modules") && / -> (\.|@\/)/.test(name) && !name.endsWith(".json"))
  .flatMap(([, { files }]) => files.map((file) => "_next/" + file));
const shell = [...new Set([
  ...(page.match(/_next\/static\/[^"\\]+/g) ?? []),
  ...lazy,
  ...media.map((name) => "_next/static/media/" + name),
  "manifest.webmanifest",
])].filter((path) => !path.endsWith(".gz") && !path.includes("polyfills"));
const later = readdirSync("out/_next/static/chunks")
  .filter((name) => name.endsWith(".js") && !/^(framework|main|polyfills)-/.test(name))
  .map((name) => "_next/static/chunks/" + name)
  .filter((path) => !shell.includes(path));
const version = createHash("sha256").update(page).digest("hex").slice(0, 16);
const photosOrigin = new URL(process.env.NEXT_PUBLIC_PHOTOS_URL || "https://troupe-storage.troupe-07d.workers.dev").origin;
const worker = readFileSync("public/sw.js", "utf8");
writeFileSync("out/sw.js", "self.troupeAssets = " + JSON.stringify(assets) +
  ";\nself.troupeShell = " + JSON.stringify({ version, files: shell, later }) +
  ";\nself.troupePhotosOrigin = " + JSON.stringify(photosOrigin) + ";\n" + worker);
