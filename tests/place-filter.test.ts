import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { worthShowing } from "../scripts/place-filter.mjs";

const wiki = (name: string, notes = "") => worthShowing({ name, notes, source: "wikipedia" });
const osm = (name: string) => worthShowing({ name, source: "overpass" });

test("places from the web are sights, not whatever is near the city's middle", () => {
  assert.ok(wiki("Chocolate Hills", "The Chocolate Hills are a geological formation in the Philippine province of Bohol."));
  assert.ok(wiki("Wat Phra Singh"));
  assert.ok(wiki("Trafalgar Square", "Trafalgar Square is a public square in the City of Westminster."));
  assert.ok(!wiki("2013 Bohol earthquake", "The 2013 Bohol earthquake occurred on October 15."));
  assert.ok(!wiki("Central Park metro station", "Central Park is a station on the Red line."));
  assert.ok(!wiki("HMS Stoic", "HMS Stoic was a S-class submarine."));
  assert.ok(osm("Thip Samai"));
  assert.ok(!worthShowing({ id: "ov-hanoi-n4311854914", source: "overpass", name: "Giang Cafe Hanoi" }));
  assert.ok(worthShowing({ id: "vn-giang-egg-coffee", source: "curated", name: "Cafe Giang" }));
  assert.ok(!osm("7-Eleven"));
  assert.ok(!osm("Tram Anh (SCAM no prices on menu)"));
});

test("the catalog holds only places worth showing", () => {
  for (const file of readdirSync("public/catalog").filter((f) => f !== "index.json"))
    for (const place of JSON.parse(readFileSync(`public/catalog/${file}`, "utf8")).places)
      assert.ok(worthShowing(place), `${file}: ${place.name}`);
});
