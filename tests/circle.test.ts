import assert from "node:assert/strict";
import test from "node:test";
import { holds, isLoop, type Point } from "@/lib/circle";

const around = (cx: number, cy: number, rx: number, ry: number, turn = 0.95): Point[] =>
  Array.from({ length: 40 }, (_, i) => {
    const a = -Math.PI / 2 + (i / 39) * turn * 2 * Math.PI;
    return { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) };
  });
const row = (top: number) => ({ left: 18, top, width: 354, height: 60 });

test("a loop left a little open still counts, and a swipe doesn't", () => {
  assert.ok(isLoop(around(150, 300, 100, 90)));
  assert.ok(!isLoop(around(150, 300, 100, 90, 0.5)));
  assert.ok(!isLoop(Array.from({ length: 20 }, (_, i) => ({ x: i * 12, y: i * i * 0.2 }))));
});

test("it takes the stops it goes around, and leaves the ones it only touches", () => {
  const loop = around(150, 300, 130, 90);
  assert.deepEqual([130, 200, 270, 340, 410].map((top) => holds(loop, row(top))), [false, true, true, true, false]);
  // Around the pictures is enough
  assert.ok(holds(around(48, 230, 45, 50), row(200)));
});
