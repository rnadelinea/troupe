import assert from "node:assert/strict";
import { test } from "node:test";
import { SEASON_SCRIPT, seasonAt } from "@/lib/season";
import { CITY_META_LIST } from "@/lib/city-catalog";

const seasonIn = (month: number) => {
  const dataset: { season?: string } = {};
  const FakeDate = class { getMonth() { return month; } };
  new Function("document", "Date", SEASON_SCRIPT)({ documentElement: { dataset } }, FakeDate);
  return dataset.season;
};

test("each month opens on its own season", () => {
  assert.deepEqual(
    Array.from({ length: 12 }, (_, month) => seasonIn(month)),
    ["winter", "winter", "spring", "spring", "spring", "summer", "summer", "summer", "autumn", "autumn", "autumn", "winter"],
  );
});

test("the tropics are sunny or rainy, by each place's own wet months", () => {
  const on = (month: string, where: string) => seasonAt(`2027-${month}-10`, where);
  assert.equal(on("01", "Bangkok"), "sunny");
  assert.equal(on("08", "Bangkok"), "rainy");
  assert.equal(on("08", "Da Nang"), "sunny");
  assert.equal(on("11", "Da Nang"), "rainy");
  assert.equal(on("01", "Bali"), "rainy");
  assert.equal(on("07", "MNL"), "rainy");
  assert.equal(on("01", "SIN"), "rainy");
});

test("the south is the other way round, and it only snows where it can", () => {
  assert.equal(seasonAt("2026-12-10", "Sydney"), "summer");
  assert.equal(seasonAt("2027-07-10", "Melbourne"), "mild");
  assert.equal(seasonAt("2027-01-10", "Hong Kong"), "mild");
  assert.equal(seasonAt("2027-01-10", "Hanoi"), "mild");
  assert.equal(seasonAt("2027-01-10", "Sapporo"), "winter");
  assert.equal(seasonAt("2027-04-10", "HND"), "spring");
});

test("no city in a tropical country is left with four seasons", () => {
  const tropical = CITY_META_LIST.filter((c) => ["Thailand", "Philippines", "Singapore", "Malaysia", "Indonesia"].includes(c.country));
  assert.ok(tropical.length > 5);
  for (const { city } of tropical) assert.match(seasonAt("2027-01-10", city), /sunny|rainy/, city);
});
