import assert from "node:assert/strict";
import test from "node:test";
import { moveStops, withoutStops } from "@/lib/stops";
import type { ItineraryItem } from "@/types/trip";

const stop = (id: string, more: Partial<ItineraryItem> = {}) =>
  ({ id, dayId: "d1", startMinutes: 600, ...more }) as ItineraryItem;

test("several stops move together, and the rest stay", () => {
  const items = [stop("a"), stop("b", { isAllDay: true }), stop("c")];
  const moved = moveStops(items, ["a", "b"], { dayId: "d2", shift: -30, by: "me", at: "now" });
  assert.deepEqual(moved.map((i) => [i.dayId, i.startMinutes]), [["d2", 570], ["d2", 600], ["d1", 600]]);
  assert.equal(moved[2], items[2]);
});

test("removing a hotel's check-in removes its check-out", () => {
  const items = [stop("in", { stayId: "h1" }), stop("out", { stayId: "h1" }), stop("other", { stayId: "h2" }), stop("a")];
  assert.deepEqual(withoutStops(items, ["in"]).map((i) => i.id), ["other", "a"]);
  assert.deepEqual(withoutStops(items, ["a"]).map((i) => i.id), ["in", "out", "other"]);
});
