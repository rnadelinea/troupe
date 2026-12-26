// Static exports have no image optimizer at request time. Resize once at build time.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const guide = JSON.parse(readFileSync("data/guide.json", "utf8"));
const covers = new Set(guide.map(entry => entry.photos?.[0]).filter(Boolean));
const jobs = [];
const scriptTime = statSync(new URL(import.meta.url)).mtimeMs;

function add(source, dir, files, width, height, quality, since = 0) {
  mkdirSync(dir, { recursive: true });
  for (const name of files) {
    if (!name.endsWith(".webp")) continue;
    const input = join(source, name);
    const output = join(dir, name);
    const previous = statSync(output, { throwIfNoEntry: false });
    if (previous && previous.mtimeMs >= Math.max(since, statSync(input).mtimeMs)) continue;
    jobs.push(() => sharp(input)
      .resize({ width, height, withoutEnlargement: true })
      .webp({ quality, smartSubsample: true })
      .toFile(output));
  }
}

add("src/assets/rail", "public/thumbs/rail", readdirSync("src/assets/rail"), 64, undefined, 90, scriptTime);
add("src/assets/brands", "public/thumbs/brands", ["klook.webp"], 64, undefined, 90, scriptTime);
// Phones draw three pixels to a point: 60 points for a small one, about 200 for a card
// Only new photos get them: made again on another computer they differ by a few bytes, and every phone would download them again.
// The site is built without photos/
if (existsSync("photos")) for (const [folder, files] of [["guide", covers], ["places", readdirSync("photos/places")],
  ["non-commercial-photos", readdirSync("photos/non-commercial-photos")]]) {
  add("photos/" + folder, "photos/thumbs/small/" + folder, files, 192, 192, 80);
  add("photos/" + folder, "photos/thumbs/card/" + folder, files, 640, 600, 80);
}

// Bound concurrent decodes on smaller development machines.
for (let i = 0; i < jobs.length; i += 4) {
  await Promise.all(jobs.slice(i, i + 4).map(run => run()));
}
