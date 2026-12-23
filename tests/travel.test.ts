import assert from "node:assert/strict";
import { test } from "node:test";
import { SEED_TRIPS } from "@/data/seed";
import { FALLBACK_RATES_TO_PHP } from "@/lib/currency";
import { computeTripMetrics } from "@/lib/trip-helpers";

test("nothing is charged for travel nobody added", () => {
  for (const trip of SEED_TRIPS) {
    const without = { ...trip, travelSegments: {}, items: trip.items.filter((i) => i.category !== "transit") };
    assert.equal(computeTripMetrics(without, FALLBACK_RATES_TO_PHP).byCategoryPhpPerPerson.transit, 0);
  }
});
