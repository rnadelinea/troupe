import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { GUIDE, findGuide, guideDateIssue } from "@/lib/guide";
import { cityByName, resolveCityMeta, type CatalogPlace } from "@/lib/city-catalog";

const photos = JSON.parse(readFileSync("data/place-photos.json", "utf8")) as Record<
  string,
  { name: string; city: string; author?: string; license?: string; page?: string }
>;
/** Every photo that is stored, with its size and version */
const stored = JSON.parse(readFileSync("data/photos.json", "utf8")) as Record<string, [number, string]>;
const isStored = (path: string) =>
  [path, `thumbs/small/${path}`, `thumbs/card/${path}`].every((file) => stored[file]?.[0] > 0);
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
    g.photos.forEach((f, i) => assert.ok(i ? stored[`guide/${f}`] : isStored(`guide/${f}`), f));
});

test("catalog photos exist, are credited and belong to a catalog place", () => {
  for (const [id, photo] of Object.entries(photos)) {
    const place = curated.find((p) => p.id === id);
    assert.equal(place?.name, photo.name, id);
    assert.equal(place?.city, photo.city, id);
    if (!photo.page) continue;
    assert.ok(photo.author && photo.license, id);
    assert.ok(isStored(`places/${id}.webp`), id);
  }
});

test("photos from other sites exist, name their page and don't repeat a credited one", () => {
  const extra = JSON.parse(readFileSync("data/non-commercial-photos.json", "utf8")) as Record<
    string,
    { name: string; city: string; file: string; source: string; page: string }
  >;
  for (const [id, photo] of Object.entries(extra)) {
    const place = curated.find((p) => p.id === id);
    assert.equal(place?.name, photo.name, id);
    assert.equal(place?.city, photo.city, id);
    assert.ok(photo.source && photo.page.startsWith("https://"), id);
    assert.ok(isStored(`non-commercial-photos/${photo.file}`), id);
    assert.ok(!photos[id], id);
  }
});

test("catalog coordinates are within a day trip of their city", () => {
  for (const p of curated.filter((p) => findGuide({ guideId: p.id }) || photos[p.id])) {
    const c = resolveCityMeta(p.city)!;
    const km = Math.hypot((p.lat - c.lat) * 111, (p.lng - c.lng) * 91);
    // Ha Long Bay, a day trip from Hanoi, is the farthest at 122 km
    assert.ok(km < 125, `${p.name}: ${Math.round(km)} km from ${p.city}`);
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

test("places that shut on a weekday warn on that day only", () => {
  const garden = findGuide({ guideId: "nara-isuien-garden" });
  assert.equal(guideDateIssue(garden, "2027-02-02"), "Usually closed on Tuesdays");
  assert.equal(guideDateIssue(garden, "2027-02-03"), "");
});

test("typing a city's name finds that city, a place's name doesn't", () => {
  assert.equal(cityByName("da nang")?.city, "Da Nang");
  assert.equal(cityByName("Da Nang Museum"), null);
  assert.equal(cityByName(""), null);
});
