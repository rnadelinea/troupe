import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { expandHome } from "../scripts/backup-cloud-trips.mjs";
import { flagSvg, loadFlags } from "../scripts/load-flags.mjs";
import { index as indexPhotos } from "../scripts/photos.mjs";
import { foldAccents, worthShowing } from "../scripts/place-filter.mjs";
import { isDuplicate } from "../scripts/refresh-catalog.mjs";
import { extract } from "../scripts/refresh-klook.mjs";

test("refresh-klook extract omits absent rating/reviews so existing values survive merge", () => {
  const row = {
    id: "123",
    title: "Osaka Aquarium Kaiyukan Ticket",
    anchor: "Admission Ticket",
    price: 20,
    rating: "4.8",
    reviews: "1.2K",
  };
  const pageWithoutStats = [
    "Osaka Aquarium Kaiyukan Ticket",
    "Admission Ticket",
    "From US$22",
  ].join("\n");
  const next = extract(row, pageWithoutStats);
  assert.equal(next.price, 22);
  assert.equal("rating" in next, false);
  assert.equal("reviews" in next, false);
  const merged = Object.assign({ ...row }, next);
  assert.equal(merged.rating, "4.8");
  assert.equal(merged.reviews, "1.2K");

  const pageWithStats = [
    "Osaka Aquarium Kaiyukan Ticket",
    "4.9/5",
    "3.4k reviews",
    "Admission Ticket",
    "US$21.50",
  ].join("\n");
  const full = extract(row, pageWithStats);
  assert.equal(full.price, 21.5);
  assert.equal(full.rating, "4.9");
  assert.equal(full.reviews, "3.4K");

  // Title with no 3-char alphanumeric tokens throws Title mismatch instead of TypeError
  assert.throws(() => extract({ ...row, title: "A!" }, pageWithoutStats), /Title mismatch/);
});

test("refresh-catalog isDuplicate uses kmBetween with 120m threshold", () => {
  const base = { id: "a", name: "Kiyomizu-dera Temple", lat: 34.9949, lng: 135.785 };
  // ~55m north: within 120m with overlapping name
  assert.equal(isDuplicate({ id: "b", name: "Kiyomizu-dera", lat: 34.9954, lng: 135.785 }, [base]), true);
  // ~222m north: beyond 120m, distinct name
  assert.equal(isDuplicate({ id: "c", name: "Kiyomizu-dera Viewpoint", lat: 34.9969, lng: 135.785 }, [base]), false);
});

test("photos index skips missing directories and keeps forward-slash keys", () => {
  const root = mkdtempSync(join(tmpdir(), "troupe-photos-"));
  try {
    mkdirSync(join(root, "photos", "guide"), { recursive: true });
    writeFileSync(join(root, "photos", "guide", "cover.webp"), Buffer.from("RIFF\x00\x00\x00\x00WEBP"));
    writeFileSync(join(root, "guide.json"), JSON.stringify([{ photos: ["cover.webp"] }]));
    const listPath = join(root, "photos.json");
    const found = indexPhotos({
      dir: join(root, "photos"),
      list: listPath,
      guide: join(root, "guide.json"),
    });
    assert.deepEqual(Object.keys(found), ["guide/cover.webp"]);
    assert.ok(readFileSync(listPath, "utf8").includes('"guide/cover.webp"'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("place-filter preserves punctuation for chains and folds accents", () => {
  assert.equal(foldAccents("Café Đà Nẵng 7-Eleven"), "cafe da nang 7-eleven");
  assert.equal(worthShowing({ name: "7-Eleven", source: "overpass" }), false);
  assert.equal(worthShowing({ name: "Đà Nẵng Heritage Museum", notes: "A museum.", source: "wikipedia" }), true);
});

test("backup-cloud expandHome handles POSIX and Windows separators", () => {
  assert.equal(expandHome("~/backups"), `${homedir()}/backups`);
  assert.equal(expandHome("~\\backups"), `${homedir()}\\backups`);
  assert.equal(expandHome("~other/backups"), "~other/backups");
  assert.equal(expandHome("/abs/path"), "/abs/path");
});

test("load-flags loads emblems and scales viewBox with optional second fill", () => {
  const flags = loadFlags();
  assert.ok(flags.japan);
  assert.ok(flags.korea);
  const svg = flagSvg(flags.korea, { height: 100, second: "#0047a0" });
  assert.equal(svg.height, 100);
  assert.ok(svg.width > 0);
  assert.ok(svg.shapes.includes('fill="#0047a0"'));
  assert.ok(!svg.shapes.includes('class="second"'));
});
