import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { priced, type Fares } from "@/lib/fares";
import { citiesOf } from "@/lib/transit-net";
import { rideBetween, stationNamed, type Network } from "@/lib/transit";
import type { Trip } from "@/types/trip";

const read = <T,>(file: string): T => JSON.parse(readFileSync(`public/transit/${file}.json`, "utf8"));
const realFares = read<Fares>("fares");
const city = (slug: string) => priced(read<Network>(slug), slug, realFares, "2027-01-03", "2027-01-03");

test("Taipei Metro serves lines, transfers, TWD fares and unpriced Airport MRT", () => {
  const taipei = city("taipei");
  const to101 = rideBetween(taipei, "Taipei Main", "Taipei 101/World Trade Center");
  assert.equal(to101?.line, "Tamsui-Xinyi Line");
  assert.equal(to101?.fare?.currency, "TWD");
  assert.equal(to101?.fare?.amount, 25);

  const toXimen = rideBetween(taipei, "Taipei Main", "Ximen");
  assert.equal(toXimen?.line, "Bannan Line");
  assert.equal(toXimen?.fare?.amount, 20);

  const toZoo = rideBetween(taipei, "Taipei Main", "Taipei Zoo");
  assert.ok(toZoo && toZoo.changes.length >= 1);
  assert.equal(toZoo?.fare?.currency, "TWD");

  const toAirport = rideBetween(taipei, "Taipei Main", "Airport Terminal 1");
  assert.equal(toAirport?.operator, "Taoyuan Metro");
  assert.equal(toAirport?.fare, undefined);

  assert.ok(stationNamed(taipei, "Chiang Kai-shek Memorial Hall") !== null);
  const walks = read<{ places: unknown[] }>("taipei-walks");
  assert.ok(Array.isArray(walks.places) && walks.places.length > 0);
});

test("Kaohsiung Metro serves Red, Orange and Light Rail with TWD fares and walks", () => {
  const kaohsiung = city("kaohsiung");
  const toZuoying = rideBetween(kaohsiung, "Formosa Boulevard", "Zuoying");
  assert.equal(toZuoying?.line, "Kaohsiung Red Line");
  assert.equal(toZuoying?.fare?.currency, "TWD");
  assert.ok((toZuoying?.fare?.amount ?? 0) >= 20);

  const toWeiwuying = rideBetween(kaohsiung, "Yanchengpu", "Weiwuying");
  assert.equal(toWeiwuying?.line, "Kaohsiung Orange Line");
  assert.equal(toWeiwuying?.fare?.currency, "TWD");

  const toPier2 = rideBetween(kaohsiung, "Formosa Boulevard", "Dayi Pier-2");
  assert.ok(toPier2 && toPier2.changes.length >= 1);

  const walks = read<{ places: unknown[] }>("kaohsiung-walks");
  assert.ok(Array.isArray(walks.places) && walks.places.length > 0);
});

test("Taichung MRT serves Green Line with TWD fares, TRA interchange and walks", () => {
  const taichung = city("taichung");
  const toHsr = rideBetween(taichung, "Taichung City Hall", "HSR Taichung");
  assert.equal(toHsr?.line, "Taichung MRT Green Line");
  assert.equal(toHsr?.fare?.currency, "TWD");
  assert.ok((toHsr?.fare?.amount ?? 0) >= 20);

  const toTra = rideBetween(taichung, "Taichung", "HSR Taichung");
  assert.equal(toTra?.operator, "Taiwan Railway");
  assert.equal(toTra?.fare, undefined);

  const day = { id: "d", date: "2027-01-03", city: "Taichung", dayNumber: 1 };
  const plan = { days: [day], items: [], savedPlaces: [] } as unknown as Trip;
  assert.deepEqual(citiesOf(plan, day), ["taichung"]);

  const walks = read<{ places: unknown[] }>("taichung-walks");
  assert.ok(Array.isArray(walks.places) && walks.places.length > 0);
});
