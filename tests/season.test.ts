import assert from "node:assert/strict";
import { test } from "node:test";
import { SEASON_SCRIPT } from "@/lib/season";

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
