/** How a card moves: held by a finger, thrown, or springing back. Lengths in px, time in seconds, angles in radians. */
export interface Body {
  /** Where the middle of the card is, measured from its place on the deck */
  x: number;
  y: number;
  angle: number;
  vx: number;
  vy: number;
  spin: number;
}
export interface Point {
  x: number;
  y: number;
}
export interface Size {
  w: number;
  h: number;
}

export const still = (): Body => ({ x: 0, y: 0, angle: 0, vx: 0, vy: 0, spin: 0 });

/** Short enough that the springs behave the same at any frame rate */
const STEP = 1 / 240;
const GRAVITY = 1100;
const MOST_TILT = 0.3;
const MOST_SPIN = 7;
/** How far it leans once it is a full card's width out */
const LEAN = 0.17;
const clamp = (v: number, most: number) => Math.max(-most, Math.min(most, v));

export function turn(p: Point, angle: number): Point {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
}

function steps(dt: number, step: (h: number) => void) {
  const n = Math.max(1, Math.round(dt / STEP));
  for (let i = 0; i < n; i++) step(dt / n);
}

/**
 * Held at `grip`, a point on the card measured from its middle. That point stays under the finger and
 * the rest of the card swings around it: one held by its top trails behind, one held by its bottom tips over.
 */
export function hold(b: Body, grip: Point, finger: Point, dt: number, { w, h }: Size) {
  const from = turn(grip, b.angle);
  const was = { x: b.x + from.x, y: b.y + from.y };
  const speed = { x: (finger.x - was.x) / dt, y: (finger.y - was.y) / dt };
  // Smoothed, since a finger is reported in uneven little jumps
  const vx = b.vx + (speed.x - b.vx) * 0.4;
  const vy = b.vy + (speed.y - b.vy) * 0.4;
  const heft = (w * w + h * h) / 12 + from.x * from.x + from.y * from.y;
  b.spin = clamp(b.spin + (from.x * (vy - b.vy) - from.y * (vx - b.vx)) / heft, MOST_SPIN);
  b.vx = vx;
  b.vy = vy;
  const lean = ((finger.x - grip.x) / w) * LEAN * (0.45 - grip.y / h);
  steps(dt, (s) => {
    b.spin += ((lean - b.angle) * 150 - b.spin * 15) * s;
    b.angle = clamp(b.angle + b.spin * s, MOST_TILT);
  });
  const now = turn(grip, b.angle);
  b.x = finger.x - now.x;
  b.y = finger.y - now.y;
}

/** Let go of without choosing. True once it has come to rest. */
export function settle(b: Body, dt: number, to: Pick<Body, "x" | "y" | "angle"> = still()): boolean {
  steps(dt, (s) => {
    b.vx += ((to.x - b.x) * 230 - b.vx * 20) * s;
    b.vy += ((to.y - b.y) * 230 - b.vy * 20) * s;
    b.spin += ((to.angle - b.angle) * 190 - b.spin * 15) * s;
    b.x += b.vx * s;
    b.y += b.vy * s;
    b.angle += b.spin * s;
  });
  const near = Math.hypot(b.x - to.x, b.y - to.y) < 0.3 && Math.abs(b.angle - to.angle) < 0.002;
  const slow = Math.hypot(b.vx, b.vy) < 6 && Math.abs(b.spin) < 0.03;
  if (near && slow) Object.assign(b, still(), { x: to.x, y: to.y, angle: to.angle });
  return near && slow;
}

/** Sends it off sideways, keeping what it already had. It covers `far` within `time`. */
export function launch(b: Body, side: 1 | -1, far: number, time: number) {
  const least = Math.max(0, far - side * b.x) / time;
  b.vx = side * Math.min(5000, Math.max(least, side * b.vx));
  b.vy = clamp(b.vy, 1400);
  // One pushed off from rest gets a small turn, as from a thumb
  if (Math.abs(b.spin) < 0.6) b.spin = side * 0.9;
}

export function fly(b: Body, dt: number) {
  steps(dt, (s) => {
    b.vy += GRAVITY * s;
    b.x += b.vx * s;
    b.y += b.vy * s;
    b.angle += b.spin * s;
  });
}
