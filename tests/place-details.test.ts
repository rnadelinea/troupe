import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { addPlaceDetails } from "@/lib/place-details";
import { placeFacts } from "@/lib/place-facts";
import { klookOptions } from "@/lib/place-klook";
import { checkedPhoto } from "@/lib/place-photos";
import { placeDetails } from "../scripts/place-details.mjs";

const read = (name: string) => JSON.parse(readFileSync(`data/${name}.json`, "utf8"));
const cities = placeDetails();

test("no photo, fact or booking is lost between the cities", () => {
  const extra = Object.values(read("non-commercial-photos") as Record<string, { formerly?: string }>);
  assert.equal(
    cities.reduce((n, c) => n + c.photos.length, 0),
    Object.keys(read("place-photos")).length + extra.length + extra.filter((p) => p.formerly).length
  );
  assert.equal(cities.reduce((n, c) => n + c.facts.length, 0), read("place-facts.app").facts.length);
  assert.equal(cities.reduce((n, c) => n + Object.keys(c.klook).length, 0), Object.keys(read("place-klook").places).length);
});

test("a place is known once its own city has loaded", () => {
  const load = (city: string) => addPlaceDetails(cities.find((c) => c.city === city)!);
  assert.equal(checkedPhoto("Pantheon", "Rome"), null);
  load("Paris");
  assert.equal(checkedPhoto("Pantheon", "Rome"), null);
  load("Rome");
  assert.match(checkedPhoto("Pantheon", "Rome")?.url ?? "", /rome-pantheon/);
  assert.equal(placeFacts("Tofuku-ji", "Kyoto", ["2027-02-03"]), null);
  load("Kyoto");
  assert.ok(placeFacts("Tofuku-ji", "Kyoto", ["2027-02-03"]));
  assert.ok(klookOptions(["Fushimi Inari Taisha"]).length);
});
