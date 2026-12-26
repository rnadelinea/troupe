import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import type { CatalogPlace } from "@/lib/city-catalog";
import { catalogPlaceToSearchResult, placeResultToSavedPlace } from "@/lib/client-services";
import {
  cardsLeft,
  citiesIn,
  inArea,
  lastChoice,
  photoDeck,
  photoOf,
  readSkipped,
  tintOf,
  wayOf,
  writeSkipped,
  type Choice,
} from "@/lib/photo-cards";
import "./all-details.mjs";

const catalog = readdirSync("public/catalog")
  .filter((file) => file !== "index.json")
  .flatMap((file) => JSON.parse(readFileSync(`public/catalog/${file}`, "utf8")).places as CatalogPlace[])
  .map(catalogPlaceToSearchResult);
const stored = JSON.parse(readFileSync("data/photos.json", "utf8"));
const none = { saved: [], skipped: [], city: null };
const save = (item: (typeof catalog)[number]) => placeResultToSavedPlace(item, { memberId: "u" });
function memory() {
  const kept = new Map<string, string>();
  return { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
}

test("only places in the trip's cities, each with a photo that exists", () => {
  const deck = photoDeck(catalog, ["Kyoto", "Nara"]);
  assert.ok(deck.length > 50);
  assert.deepEqual([...new Set(deck.map((i) => i.city))].sort(), ["Kyoto", "Nara"]);
  for (const item of photoDeck(catalog, ["Japan", "South Korea", "Vietnam"])) {
    const photo = photoOf(item);
    assert.ok(photo && stored[`${photo}.webp`], `${item.name} has no photo`);
    assert.match(tintOf(item), /^#[0-9a-f]{6}$/);
  }
  assert.equal(new Set(deck.map((i) => i.id)).size, deck.length);
});

test("a country in a city's name doesn't let in the rest of the country", () => {
  assert.ok(inArea({ city: "Kyoto" }, ["Kyoto, Japan"]));
  assert.ok(!inArea({ city: "Osaka" }, ["Kyoto, Japan"]));
  assert.ok(!inArea({ city: "Busan" }, ["Seoul"]));
  assert.ok(inArea({ city: "Busan" }, ["South Korea"]));
  assert.deepEqual(photoDeck(catalog, []), []);
  assert.deepEqual(photoDeck(catalog, ["Atlantis"]), []);
});

test("a photo belongs to its own city", () => {
  const item = photoDeck(catalog, ["Kyoto"])[0];
  assert.ok(photoOf(item));
  assert.equal(photoOf({ ...item, city: "Seoul" }), null);
});

test("cities are offered in the order of the trip, and one can be chosen", () => {
  const cities = ["Osaka", "Kyoto", "Nara"];
  const deck = photoDeck(catalog, cities);
  assert.deepEqual(citiesIn(deck, cities), cities);
  // All of them together take turns
  assert.equal(new Set(deck.slice(0, 3).map((i) => i.city)).size, 3);
  const nara = cardsLeft(deck, { ...none, city: "Nara" });
  assert.ok(nara.length > 0 && nara.every((i) => i.city === "Nara"));
});

test("saving takes a card out of the deck, and unsaving puts it back in its place", () => {
  const deck = photoDeck(catalog, ["Kyoto"]);
  const saved = [save(deck[0])];
  const left = cardsLeft(deck, { ...none, saved });
  assert.equal(left.length, deck.length - 1);
  assert.equal(left[0].id, deck[1].id);
  assert.equal(cardsLeft(deck, none)[0].id, deck[0].id);
});

test("skips are kept for each trip on this device, and can be seen again", () => {
  const store = memory();
  const deck = photoDeck(catalog, ["Nara"]);
  writeSkipped(store, "a", deck.map((i) => i.id));
  assert.deepEqual(readSkipped(store, "b"), []);
  assert.deepEqual(cardsLeft(deck, { ...none, skipped: readSkipped(store, "a") }), []);
  writeSkipped(store, "a", []);
  assert.equal(cardsLeft(deck, { ...none, skipped: readSkipped(store, "a") }).length, deck.length);
  store.setItem("troupe_skipped_photos_v1", "not json");
  assert.deepEqual(readSkipped(store, "a"), []);
});

test("undo goes back one choice at a time and passes over what was undone elsewhere", () => {
  const [a, b, c] = photoDeck(catalog, ["Kyoto"]);
  const history: Choice[] = [{ item: a, way: "skip" }, { item: b, way: "save" }, { item: c, way: "save" }];
  const now = { saved: [save(b), save(c)], skipped: [a.id] };
  assert.equal(lastChoice(history, now)?.choice.item.id, c.id);
  assert.equal(lastChoice(history, now)?.before.length, 2);
  // c was removed from Saved some other way
  assert.equal(lastChoice(history, { ...now, saved: [save(b)] })?.choice.item.id, b.id);
  assert.equal(lastChoice(history, { ...now, saved: [] })?.choice.item.id, a.id);
  assert.equal(lastChoice(history, { saved: [], skipped: [] }), null);
});

test("right saves, left skips, and a small or reversed move does neither", () => {
  assert.equal(wayOf(150, 0, 340), "save");
  assert.equal(wayOf(-150, 0, 340), "skip");
  assert.equal(wayOf(60, 0, 340), null);
  assert.equal(wayOf(60, 0.9, 340), "save");
  assert.equal(wayOf(-60, -0.9, 340), "skip");
  assert.equal(wayOf(150, -0.9, 340), null);
});
