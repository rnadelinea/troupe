import assert from "node:assert/strict";
import test from "node:test";
import { timeInList } from "@/lib/reorder";

const rows = [
  { middle: 50, start: 600, end: 665 },
  { middle: 150, start: 840, end: 900 },
];

test("a ride pulled down the list moves through the free time between two stops", () => {
  assert.equal(timeInList(rows, 51), 665);
  assert.equal(timeInList(rows, 100), 750);
  assert.equal(timeInList(rows, 149), 825);
});

test("before the first stop and after the last, each bit further is a quarter hour", () => {
  assert.equal(timeInList(rows, 50), 570);
  assert.equal(timeInList(rows, 30), 555);
  assert.equal(timeInList(rows, 151), 900);
  assert.equal(timeInList(rows, 183), 930);
  assert.equal(timeInList([rows[0]], 67), 675);
  assert.equal(timeInList(rows, 99_999), 1425);
});

test("an empty day starts at nine, and stops with no time between them leave one time", () => {
  assert.equal(timeInList([], -20), 540);
  assert.equal(timeInList([], 32), 570);
  assert.equal(timeInList([rows[0], { middle: 150, start: 665, end: 700 }], 120), 665);
});
