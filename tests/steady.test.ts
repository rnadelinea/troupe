import assert from "node:assert/strict";
import test from "node:test";
import { steady } from "@/lib/steady";
import { formatDayShortDate, formatDayWeekday } from "@/lib/trip-helpers";

test("a steady handler stays the same function and runs its newest version", () => {
  const kept = { current: null };
  const draw = (trip: string) => steady(kept, { read: (more: string) => trip + more });
  const first = draw("old");
  const second = draw("new");
  assert.equal(first.read, second.read);
  assert.equal(first, second);
  assert.equal(first.read("!"), "new!");
});

test("a day's date reads the same wherever the phone is", () => {
  assert.equal(formatDayShortDate("2026-01-01"), "Jan 1");
  assert.equal(formatDayWeekday("2026-01-01"), "Thu");
  assert.equal(formatDayShortDate("soon"), "soon");
});
