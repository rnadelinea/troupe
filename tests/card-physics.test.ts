import assert from "node:assert/strict";
import test from "node:test";
import { fly, hold, launch, settle, still, turn } from "@/lib/card-physics";

const size = { w: 350, h: 700 };
const frame = 1 / 60;

test("the point that was grabbed stays under the finger", () => {
  const card = still();
  const grip = { x: 60, y: -200 };
  for (let i = 1; i <= 30; i++) {
    const finger = { x: 60 + i * 9, y: -200 + i * 2 };
    hold(card, grip, finger, frame, size);
    const at = turn(grip, card.angle);
    assert.ok(Math.hypot(card.x + at.x - finger.x, card.y + at.y - finger.y) < 0.001);
  }
});

test("a card swings the other way when held by its bottom", () => {
  const pulled = (gripY: number) => {
    const card = still();
    for (let i = 1; i <= 6; i++) hold(card, { x: 0, y: gripY }, { x: i * 14, y: gripY }, frame, size);
    return card.angle;
  };
  assert.ok(pulled(-280) > 0.02);
  assert.ok(pulled(280) < -0.02);
});

test("a card let go of comes back to rest, at any frame rate", () => {
  for (const dt of [1 / 30, 1 / 60, 1 / 120]) {
    const card = { ...still(), x: 90, y: 30, angle: 0.2, vx: 900, spin: 3 };
    let time = 0;
    while (!settle(card, dt)) assert.ok((time += dt) < 1.5, `still moving at ${dt}`);
    assert.deepEqual(card, still());
  }
});

test("a thrown card is gone in time, and a harder throw is faster", () => {
  for (const side of [1, -1] as const) {
    const slow = { ...still(), x: side * 120 };
    const hard = { ...still(), x: side * 120, vx: side * 3000 };
    for (const card of [slow, hard]) launch(card, side, 420, 0.36);
    for (let t = 0; t < 0.36; t += frame) [slow, hard].forEach((card) => fly(card, frame));
    assert.ok(side * slow.x >= 420);
    assert.ok(side * hard.x > side * slow.x);
  }
});
