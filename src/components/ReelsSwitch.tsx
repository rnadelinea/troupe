"use client";

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { advance, type Drop } from "@/lib/jelly";
import { calm } from "@/lib/motion";

export type ReelsView = "videos" | "photos";
const VIEWS: Array<{ id: ReelsView; label: string }> = [
  { id: "videos", label: "Videos" },
  { id: "photos", label: "Photos" },
];
const VIEW_KEY = "troupe_reels_view_v1";

/**
 * Which half of the Reels tab is showing, as it was left on this device.
 * A trip with no videos opens on its photos, until someone picks a side for it.
 */
export function useReelsView(tripId: string | undefined, noVideos: boolean): [ReelsView, (view: ReelsView) => void] {
  const [view, setView] = useState<ReelsView>("videos");
  const [pickedFor, setPickedFor] = useState<string>();
  useEffect(() => {
    if (localStorage.getItem(VIEW_KEY) === "photos") setView("photos");
  }, []);
  function change(next: ReelsView) {
    setView(next);
    setPickedFor(tripId);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // The choice lasts until the app closes
    }
  }
  return [noVideos && pickedFor !== tripId ? "photos" : view, change];
}

/** Keeps the switch's place in a page's top row. The one switch itself lies over both pages */
export const ReelsSwitchSpace = () => <span className="reels-switch-space" />;

/** The mark keeps up with a finger, but still lags enough to stretch */
const HELD = { pull: 1100, drag: 52 };
/** How far the dark lettering reaches past the switch, so a stretched mark isn't cut off */
const SPILL = 8;
const GAP = 3;

/**
 * Tap a side or slide along to it. The mark is the same drop of jelly as the tab bar's, and the lettering
 * under it changes color right at its edge: the mark is a window onto a second, dark set of labels.
 */
export function ReelsSwitch({
  view,
  onChange,
  onGlide,
  onRelease,
}: {
  view: ReelsView;
  onChange: (view: ReelsView) => void;
  /** Where the mark is while a finger has it: 0 is videos, 1 is photos */
  onGlide: (at: number) => void;
  /** Let go of on the side it came from */
  onRelease: () => void;
}) {
  const index = VIEWS.findIndex((v) => v.id === view);
  const barRef = useRef<HTMLDivElement>(null);
  const inkRef = useRef<HTMLSpanElement>(null);
  const drop = useRef<Drop>({ at: index, speed: 0, stretch: 0, wobble: 0 });
  const finger = useRef<number | null>(null);
  const goal = useRef(index);
  const frame = useRef(0);
  const glide = useRef(onGlide);
  glide.current = onGlide;

  function draw() {
    const bar = barRef.current;
    const ink = inkRef.current;
    if (!bar || !ink) return;
    const { at, speed, stretch } = drop.current;
    const w = bar.clientWidth;
    const h = bar.clientHeight;
    const half = (w - GAP * 2) / 2;
    const longer = 1 + stretch * 0.3;
    const tall = (h - GAP * 2) / longer;
    const middle = GAP + half * (at + 0.5);
    const y = SPILL + (h - tall) / 2;
    const left = SPILL + middle - (half * longer) / 2;
    const right = SPILL + w - middle - (half * longer) / 2;
    ink.style.clipPath = `inset(${y}px ${right}px ${y}px ${left}px round ${7 + 9 * Math.tanh(Math.abs(speed) * 0.12)}px)`;
    // Pulled past its end, the whole switch gives a little
    bar.style.translate = `${(at - Math.max(0, Math.min(1, at))) * 26}px`;
  }

  function run() {
    if (frame.current) return;
    let was = performance.now();
    const next = (now: number) => {
      const dt = Math.min(0.032, Math.max(0.001, (now - was) / 1000));
      was = now;
      const held = finger.current;
      const to = held ?? goal.current;
      const d = drop.current;
      if (calm()) Object.assign(d, { at: to, speed: 0, stretch: 0, wobble: 0 });
      else advance(d, to, dt, held === null ? undefined : HELD);
      const rests = Math.abs(d.at - to) < 0.002 && Math.abs(d.speed) < 0.02 && Math.abs(d.stretch) < 0.004 && Math.abs(d.wobble) < 0.08;
      if (rests && held === null) Object.assign(d, { at: to, speed: 0, stretch: 0, wobble: 0 });
      draw();
      if (held !== null) glide.current(d.at);
      frame.current = rests && held === null ? 0 : requestAnimationFrame(next);
    };
    frame.current = requestAnimationFrame(next);
  }

  useLayoutEffect(() => {
    goal.current = index;
    draw();
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);
  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    },
    []
  );

  function grab(e: ReactPointerEvent<HTMLDivElement>) {
    const bar = barRef.current;
    if (!bar || !e.isPrimary || e.button) return;
    const { pointerId, clientX: startX } = e;
    // It gives under the finger straight away
    if (!calm()) drop.current.wobble += 4;
    run();
    let side = goal.current;
    const at = (x: number) => {
      const box = bar.getBoundingClientRect();
      const raw = (x - box.left - GAP) / ((box.width - GAP * 2) / 2) - 0.5;
      const inside = Math.max(0, Math.min(1, raw));
      return inside + Math.tanh(raw - inside) * 0.14;
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (finger.current === null) {
        if (Math.abs(ev.clientX - startX) < 5) return;
        bar.setPointerCapture(pointerId);
      }
      finger.current = at(ev.clientX);
      const over = Math.round(Math.max(0, Math.min(1, finger.current)));
      if (over !== side) navigator.vibrate?.(6);
      side = over;
      run();
    };
    const stop = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      if (finger.current === null) return;
      // A flick carries on to the side it was going to
      const aim = finger.current + Math.max(-0.4, Math.min(0.4, drop.current.speed * 0.06));
      finger.current = null;
      const picked = VIEWS[aim > 0.5 ? 1 : 0].id;
      if (ev.type === "pointerup" && picked !== view) onChange(picked);
      else onRelease();
      run();
      // The release isn't also a tap
      const swallow = (click: MouseEvent) => {
        click.stopPropagation();
        click.preventDefault();
      };
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, true));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  }

  return (
    <div ref={barRef} className="reels-switch" data-view={view} role="group" aria-label="Videos or photos" onPointerDown={grab}>
      {VIEWS.map((v) => (
        <button key={v.id} type="button" aria-pressed={v.id === view} onClick={() => onChange(v.id)}>
          {v.label}
        </button>
      ))}
      <span ref={inkRef} className="switch-ink" aria-hidden="true">
        {VIEWS.map((v) => (
          <span key={v.id}>{v.label}</span>
        ))}
      </span>
    </div>
  );
}
