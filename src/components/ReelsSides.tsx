"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ReelsSwitch, type ReelsView } from "@/components/ReelsSwitch";
import { calm } from "@/lib/motion";

const SWEEP_MS = 760;
/** The deck comes down once the table's color has got this far, in ms from the start */
const DECK_WAITS_MS = 340;
/** How wide the lighter ring ahead of the color gets */
const RING = 80;

/**
 * The two halves of the Reels tab, and the switch over them. The table's color spreads from the switch over
 * the video that is playing, along with the finger or by itself after a tap. Going back it draws in again.
 */
export function ReelsSides({
  view,
  onView,
  videos,
  photos,
}: {
  view: ReelsView;
  onView: (view: ReelsView) => void;
  videos: () => ReactNode;
  photos: () => ReactNode;
}) {
  const onPhotos = view === "photos";
  /** While it moves, both halves are there */
  const [moving, setMoving] = useState<"finger" | "alone" | null>(null);
  const [last, setLast] = useState(view);
  /** The deck has been put down, so it has to be picked up on the way out */
  const [deck, setDeck] = useState(onPhotos);
  if (view !== last) {
    setLast(view);
    setMoving(calm() ? null : "alone");
    if (onPhotos) setDeck(true);
  } else if (!moving && deck !== onPhotos) setDeck(onPhotos);

  const boxRef = useRef<HTMLDivElement>(null);
  const sideRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLElement>(null);
  const ringRef = useRef<HTMLElement>(null);
  /** How far the color has spread: 0 is not at all, 1 is everywhere */
  const spread = useRef(onPhotos ? 1 : 0);
  const frame = useRef(0);

  function draw() {
    const side = sideRef.current;
    const table = tableRef.current;
    const ring = ringRef.current;
    const knob = boxRef.current?.querySelector(".reels-switch button:nth-of-type(2)")?.getBoundingClientRect();
    if (!side || !table || !ring || !knob) return;
    const box = table.getBoundingClientRect();
    const x = knob.x + knob.width / 2 - box.x;
    const y = knob.y + knob.height / 2 - box.y;
    const far = Math.hypot(Math.max(x, box.width - x), Math.max(y, box.height - y)) + 4;
    const circle = (r: number) => `circle(${r.toFixed(1)}px at ${x.toFixed(1)}px ${y.toFixed(1)}px)`;
    const r = far * spread.current;
    side.style.clipPath = table.style.clipPath = circle(r);
    ring.style.clipPath = circle(r + RING * Math.sin(Math.PI * spread.current));
  }

  /** Spreads or draws in from wherever it is now */
  function sweep(to: number) {
    cancelAnimationFrame(frame.current);
    const from = spread.current;
    const fresh = from === 0 || from === 1;
    const lasts = SWEEP_MS * Math.max(0.4, Math.abs(to - from));
    let start = 0;
    const next = (now: number) => {
      start ||= now;
      const t = Math.min(1, (now - start) / lasts);
      // From rest it gathers speed. Let go of by a finger it already has some
      const eased = fresh ? (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2) : 1 - (1 - t) ** 3;
      spread.current = from + (to - from) * eased;
      draw();
      if (t < 1) frame.current = requestAnimationFrame(next);
      else setMoving(null);
    };
    frame.current = requestAnimationFrame(next);
  }

  function follow(at: number) {
    if (calm()) return;
    cancelAnimationFrame(frame.current);
    const p = Math.max(0, Math.min(1, at));
    spread.current = p * p * (3 - 2 * p);
    setMoving("finger");
    draw();
  }

  const shown = useRef(view);
  useLayoutEffect(() => {
    if (shown.current === view) return;
    shown.current = view;
    const to = onPhotos ? 1 : 0;
    if (calm()) {
      spread.current = to;
      return;
    }
    const side = sideRef.current;
    if (onPhotos) side?.style.setProperty("--deck-waits", `${Math.round(DECK_WAITS_MS * (1 - spread.current))}ms`);
    sweep(to);
    // Another city's deck, later on, doesn't wait
    const timer = setTimeout(() => side?.style.removeProperty("--deck-waits"), 1500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);
  // In place before the first frame that shows both. Afterwards the page has no clip of its own
  useLayoutEffect(() => {
    if (moving) draw();
    else if (sideRef.current) sideRef.current.style.clipPath = "";
  }, [moving]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const state = !moving ? undefined : onPhotos ? "in" : deck ? "out" : "peek";
  return (
    <div ref={boxRef}>
      <ReelsSwitch
        view={view}
        onChange={onView}
        onGlide={follow}
        onRelease={() => {
          if (calm()) return;
          setMoving("alone");
          sweep(onPhotos ? 1 : 0);
        }}
      />
      {(!onPhotos || moving) && (
        <div key="videos" className={onPhotos ? "view-reels" : undefined} inert={onPhotos}>
          {videos()}
        </div>
      )}
      {moving && (
        <>
          <i ref={ringRef} className="photo-wipe ring" />
          <i ref={tableRef} className="photo-wipe" />
        </>
      )}
      {(onPhotos || moving) && (
        <div key="photos" ref={sideRef} className="photo-side" data-sweep={state} inert={!onPhotos}>
          {photos()}
        </div>
      )}
    </div>
  );
}
