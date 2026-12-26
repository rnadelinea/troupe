import assert from "node:assert/strict";
import test from "node:test";
import { withoutStops, withSameLock } from "@/lib/stops";
import type { ItineraryItem } from "@/types/trip";

const stop = (id: string, more: Partial<ItineraryItem> = {}) =>
  ({ id, dayId: "d1", startMinutes: 600, ...more }) as ItineraryItem;

test("removing a hotel's check-in removes its check-out", () => {
  const items = [stop("in", { stayId: "h1" }), stop("out", { stayId: "h1" }), stop("other", { stayId: "h2" }), stop("a")];
  assert.deepEqual(withoutStops(items, ["in"]).map((i) => i.id), ["other", "a"]);
  assert.deepEqual(withoutStops(items, ["a"]).map((i) => i.id), ["in", "out", "other"]);
});

test("a hotel's check-in and check-out are locked together", () => {
  const items = [stop("in", { stayId: "h1", locked: true }), stop("out", { stayId: "h1" }), stop("other", { stayId: "h2" })];
  const locked = withSameLock(items, "in");
  assert.deepEqual(locked.map((i) => Boolean(i.locked)), [true, true, false]);
  const opened = withSameLock(locked.map((i) => (i.id === "out" ? { ...i, locked: undefined } : i)), "out");
  assert.deepEqual(opened.map((i) => Boolean(i.locked)), [false, false, false]);
  assert.equal(withSameLock([stop("a")], "a").length, 1);
});
