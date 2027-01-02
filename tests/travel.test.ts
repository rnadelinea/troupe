import assert from "node:assert/strict";
import { test } from "node:test";
import { SEED_TRIPS } from "@/data/seed";
import { FALLBACK_RATES_TO_PHP } from "@/lib/currency";
import { parseDurationMinutes } from "@/lib/travel";
import { computeTripMetrics } from "@/lib/trip-helpers";

test("nothing is charged for travel nobody added", () => {
  for (const trip of SEED_TRIPS) {
    const without = { ...trip, travelSegments: {}, items: trip.items.filter((i) => i.category !== "transit") };
    assert.equal(computeTripMetrics(without, FALLBACK_RATES_TO_PHP).byCategoryPhpPerPerson.transit, 0);
  }
});

test("parseDurationMinutes parses minutes and hour+minute strings", () => {
  assert.equal(parseDurationMinutes("45"), 45);
  assert.equal(parseDurationMinutes("28m"), 28);
  assert.equal(parseDurationMinutes(" 15 min "), 15);
  assert.equal(parseDurationMinutes("1h"), 60);
  assert.equal(parseDurationMinutes("1h 30m"), 90);
  assert.equal(parseDurationMinutes("1h30"), 90);
  assert.equal(parseDurationMinutes("2 hrs 5 mins"), 125);
  assert.equal(parseDurationMinutes("0"), null);
  assert.equal(parseDurationMinutes("0h 0m"), null);
  assert.equal(parseDurationMinutes(""), null);
  assert.equal(parseDurationMinutes("abc"), null);
});
