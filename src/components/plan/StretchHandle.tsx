"use client";

import { useRef } from "react";
import { formatDuration } from "@/lib/travel";
import type { ItineraryItem } from "@/types/trip";

const STEP = 15;

/** The bar under a stop. Pulling it, or the arrow keys, changes how long the stop takes. */
export function StretchHandle({
  item,
  hourPx,
  onPreview,
  onResize,
}: {
  item: ItineraryItem;
  /** How tall an hour is drawn */
  hourPx: number;
  /** The length while pulling, null once let go */
  onPreview: (minutes: number | null) => void;
  onResize: (minutes: number) => void;
}) {
  const pullRef = useRef<{ y: number; minutes: number } | null>(null);
  const longest = Math.max(STEP, 1440 - item.startMinutes);
  const limit = (minutes: number) =>
    Math.max(STEP, Math.min(longest, Math.round(minutes / STEP) * STEP));

  function pull(e: React.PointerEvent) {
    if (e.type === "pointerdown") {
      e.currentTarget.setPointerCapture(e.pointerId);
      pullRef.current = { y: e.clientY, minutes: item.durationMinutes };
      onPreview(item.durationMinutes);
      return;
    }
    const active = pullRef.current;
    if (!active) return;
    if (e.type === "pointermove") {
      active.minutes = limit(item.durationMinutes + ((e.clientY - active.y) / hourPx) * 60);
      onPreview(active.minutes);
      return;
    }
    pullRef.current = null;
    onPreview(null);
    if (e.type === "pointerup" && active.minutes !== item.durationMinutes) {
      onResize(active.minutes);
    }
  }

  return (
    <span
      className="stretch"
      role="slider"
      tabIndex={0}
      title="Pull to change the length"
      aria-label={`Length of ${item.title}`}
      aria-valuemin={STEP}
      aria-valuemax={longest}
      aria-valuenow={item.durationMinutes}
      aria-valuetext={formatDuration(item.durationMinutes)}
      // Pulling the bar changes the length, so it must not start a move or open the stop
      draggable
      onDragStart={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={pull}
      onPointerMove={pull}
      onPointerUp={pull}
      onPointerCancel={pull}
      onKeyDown={(e) => {
        e.stopPropagation();
        const by = { ArrowDown: STEP, ArrowRight: STEP, ArrowUp: -STEP, ArrowLeft: -STEP }[e.key];
        if (!by) return;
        e.preventDefault();
        onResize(limit(item.durationMinutes + by));
      }}
    />
  );
}
