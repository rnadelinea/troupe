import { useCallback, useLayoutEffect, useRef, type RefObject } from "react";
import { calm } from "@/lib/motion";

/** Where the disc is (in tabs), how far it is stretched, and how fast each is changing */
export interface Drop {
  at: number;
  speed: number;
  stretch: number;
  wobble: number;
}

const FRAME = 1000 / 60;
const STEPS = 8;
/** One spring moves the disc. A looser one shapes it, so it still wobbles once it has arrived */
const TRAVEL = { pull: 260, drag: 23 };
const SHAPE = { pull: 520, drag: 15 };
/** How hard a tap pokes a disc that stays where it is */
const NUDGE = 6;

/** Moves a drop on towards `to` by one frame */
export function advance(drop: Drop, to: number, seconds: number, travel = TRAVEL) {
  const dt = seconds / STEPS;
  for (let i = 0; i < STEPS; i++) {
    drop.speed += (travel.pull * (to - drop.at) - travel.drag * drop.speed) * dt;
    drop.at += drop.speed * dt;
    // The faster it goes the longer it gets, up to a limit
    const pulled = 0.42 * Math.tanh(Math.abs(drop.speed) * 0.1);
    drop.wobble += (SHAPE.pull * (pulled - drop.stretch) - SHAPE.drag * drop.wobble) * dt;
    drop.stretch += drop.wobble * dt;
  }
}

/** Every frame of the disc's way to `to`, worked out ahead so that the browser can play it alone */
function path(from: Drop, to: number): Drop[] {
  const frames = [from];
  const drop = { ...from };
  while (frames.length < 90) {
    advance(drop, to, FRAME / 1000);
    frames.push({ ...drop });
    const { at, speed, stretch, wobble } = drop;
    const still =
      Math.abs(to - at) < 0.002 &&
      Math.abs(speed) < 0.02 &&
      Math.abs(stretch) < 0.004 &&
      Math.abs(wobble) < 0.08;
    if (still) break;
  }
  return frames;
}

/** Longer means thinner, as it would be if it were full of water */
const squash = ({ stretch }: Drop) => `${1 + stretch} ${1 / (1 + stretch)}`;

/** Round in front, drawn out behind */
function outline({ speed }: Drop) {
  const tail = 13 * Math.tanh(speed * 0.12);
  const left = 50 + tail;
  const right = 50 - tail;
  return `${left}% ${right}% ${right}% ${left}% / 50%`;
}

/**
 * Carries the bar's disc to the chosen tab like a drop of jelly.
 * Returns a nudge, for a tap on the tab that is already chosen.
 */
export function useJelly(ref: RefObject<HTMLElement | null>, index: number) {
  const last = useRef(index);
  const run = useRef<{ frames: Drop[]; clock: Animation; all: Animation[] } | null>(null);

  const play = useCallback((from: number, to: number, push: number) => {
    const bar = ref.current;
    const hill = bar?.querySelector<HTMLElement>(".nav-hill");
    const disc = hill?.querySelector<HTMLElement>("i");
    if (!bar || !hill || !disc) return;

    // A second tap picks the disc up mid-move, at the speed and shape it has
    let start: Drop = { at: from, speed: 0, stretch: 0, wobble: 0 };
    const old = run.current;
    if (old && old.clock.playState === "running") {
      const frame = Math.round(Number(old.clock.currentTime ?? 0) / FRAME);
      start = old.frames[Math.min(frame, old.frames.length - 1)];
    }
    old?.all.forEach((a) => a.cancel());
    run.current = null;
    if (calm()) return;

    // On a wide screen the bar stands upright and the icon draws the disc, which only jiggles in place
    const still = !hill.offsetWidth;
    const frames = still
      ? path({ at: to, speed: 0, stretch: 0, wobble: NUDGE }, to)
      : path({ ...start, wobble: start.wobble + push }, to);
    const timing = { duration: (frames.length - 1) * FRAME };
    if (still) {
      const icon = bar.querySelector('[aria-current="page"] svg');
      if (!icon) return;
      const clock = icon.animate({ scale: frames.map(squash) }, timing);
      run.current = { frames, clock, all: [clock] };
      return;
    }
    const clock = hill.animate(
      { transform: frames.map((f) => `translateX(${f.at * 100}%)`) },
      timing
    );
    run.current = {
      frames,
      clock,
      all: [
        clock,
        disc.animate({ scale: frames.map(squash) }, timing),
        disc.animate({ borderRadius: frames.map(outline) }, timing),
      ],
    };
  }, [ref]);

  useLayoutEffect(() => {
    const from = last.current;
    last.current = index;
    if (from !== index) play(from, index, 0);
  }, [index, play]);

  return useCallback(() => play(last.current, last.current, NUDGE), [play]);
}
