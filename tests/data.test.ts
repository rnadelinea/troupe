import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { GUIDE, findGuide, guideDateIssue } from "@/lib/guide";
import { resolveCityMeta, type CatalogPlace } from "@/lib/city-catalog";

const curated = JSON.parse(
  readFileSync("data/curated-places.json", "utf8")
) as CatalogPlace[];

test("every guide place is in the catalog its city loads", () => {
  for (const g of GUIDE.filter((g) => !g.tip)) {
    const slug = resolveCityMeta(g.city)?.slug;
    assert.ok(slug, g.city);
    const file = JSON.parse(readFileSync(`public/catalog/${slug}.json`, "utf8"));
    assert.ok(file.places.some((p: CatalogPlace) => p.id === g.id), g.id);
  }
});

test("catalog ids are unique and guide photos exist", () => {
  assert.equal(new Set(curated.map((p) => p.id)).size, curated.length);
  for (const g of GUIDE)
    for (const f of g.photos) assert.ok(existsSync(`public/guide/${f}`), f);
});

test("guide coordinates are within a day trip of their city", () => {
  for (const p of curated.filter((p) => findGuide({ guideId: p.id }))) {
    const c = resolveCityMeta(p.city)!;
    const km = Math.hypot((p.lat - c.lat) * 111, (p.lng - c.lng) * 91);
    assert.ok(km < 90, `${p.name}: ${Math.round(km)} km from ${p.city}`);
  }
});

test("closures and event dates only warn when they apply", () => {
  const boat = findGuide({ name: "Hozugawa River Boat Ride" });
  assert.match(guideDateIssue(boat, "2027-02-01"), /Closed/);
  assert.equal(guideDateIssue(boat, "2027-02-02"), "");
  const cave = findGuide({ name: "Godaimatsu Cave" });
  assert.match(guideDateIssue(cave, "2028-01-10"), /Closed/);
  assert.equal(guideDateIssue(cave, "2028-05-10"), "");
  const village = findGuide({ name: "Shirakawa-go" });
  assert.match(guideDateIssue(village, "2027-02-05"), /Guide dates/);
  assert.equal(guideDateIssue(village, "2026-11-12"), "");
});
