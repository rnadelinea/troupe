import { useEffect, useRef, type RefObject } from "react";
import { calm, ease } from "@/lib/motion";

/** Swipe sideways for the next or previous day. The page follows the finger a little. */
export function useDaySwipe(
  ref: RefObject<HTMLElement | null>,
  { enabled, first, last, onStep }: { enabled: boolean; first: boolean; last: boolean; onStep: (way: 1 | -1) => void }
) {
  const latest = useRef({ first, last, onStep });
  latest.current = { first, last, onStep };
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    let from: { x: number; y: number; at: number } | null = null;
    let swiping = false;
    let dx = 0;

    const settle = () => {
      const now = el.style.translate;
      el.style.translate = "";
      if (now && !calm()) el.animate([{ translate: now }, { translate: "0" }], { duration: 260, easing: ease });
    };
    const start = (e: TouchEvent) => {
      const target = e.target as Element;
      const touch = e.touches[0];
      // The screen's edges belong to the phone's own Back gesture
      from = e.touches.length === 1 && touch.clientX > 24 && touch.clientX < innerWidth - 24 && !target.closest("input, textarea")
        ? { x: touch.clientX, y: touch.clientY, at: e.timeStamp }
        : null;
      swiping = false;
      dx = 0;
    };
    const move = (e: TouchEvent) => {
      if (!from) return;
      dx = e.touches[0].clientX - from.x;
      const dy = e.touches[0].clientY - from.y;
      if (document.documentElement.dataset.dragging || e.touches.length > 1) from = null;
      else if (!swiping && Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) from = null;
      else if (!swiping && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.6) swiping = true;
      if (!from) return settle();
      if (!swiping) return;
      if (e.cancelable) e.preventDefault();
      const end = dx > 0 ? latest.current.first : latest.current.last;
      const reach = end ? 18 : 64;
      el.style.translate = `${Math.sign(dx) * reach * (1 - Math.exp(-Math.abs(dx) / (reach * 2)))}px`;
    };
    const stop = (e: TouchEvent) => {
      if (!from || !swiping) return;
      const fast = Math.abs(dx) / Math.max(1, e.timeStamp - from.at) > 0.45 && Math.abs(dx) > 28;
      const way = dx < 0 ? 1 : -1;
      const end = way < 0 ? latest.current.first : latest.current.last;
      from = null;
      if (e.type === "touchend" && !end && (fast || Math.abs(dx) > 72)) {
        el.style.translate = "";
        latest.current.onStep(way);
      } else {
        settle();
      }
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", stop);
    el.addEventListener("touchcancel", stop);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", stop);
      el.removeEventListener("touchcancel", stop);
    };
  }, [ref, enabled]);
}
