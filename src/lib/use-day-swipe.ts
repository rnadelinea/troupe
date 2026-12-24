import { useEffect, useRef, type RefObject } from "react";
import { startCircle, type Point } from "@/lib/circle";
import { calm, ease, swallowClick } from "@/lib/motion";

/** Swipe sideways for the next or previous day. The page follows the finger a little.
    A swipe that turns and comes back around is a circle instead, and picks the stops inside it. */
export function useDaySwipe(
  ref: RefObject<HTMLElement | null>,
  { enabled, first, last, onStep, onCircle }: {
    enabled: boolean;
    first: boolean;
    last: boolean;
    onStep: (way: 1 | -1) => void;
    /** Left out where nothing can be changed */
    onCircle?: (ids: string[]) => void;
  }
) {
  const latest = useRef({ first, last, onStep, onCircle });
  latest.current = { first, last, onStep, onCircle };
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    let from: { x: number; y: number; at: number } | null = null;
    let swiping = false;
    let dx = 0;
    let path: Point[] = [];
    let circle: ReturnType<typeof startCircle> | null = null;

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
      path = from ? [{ x: from.x, y: from.y }] : [];
      // A second finger ends it
      circle?.end(false);
      circle = null;
    };
    const move = (e: TouchEvent) => {
      if (circle) {
        if (e.cancelable) e.preventDefault();
        circle.add({ x: e.touches[0].clientX, y: e.touches[0].clientY });
        return;
      }
      if (!from) return;
      path.push({ x: e.touches[0].clientX, y: e.touches[0].clientY });
      dx = e.touches[0].clientX - from.x;
      const dy = e.touches[0].clientY - from.y;
      if (document.documentElement.dataset.dragging || e.touches.length > 1) from = null;
      else if (!swiping && Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) from = null;
      else if (!swiping && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.6) swiping = true;
      if (!from) return settle();
      if (!swiping) return;
      if (e.cancelable) e.preventDefault();
      if (latest.current.onCircle && Math.abs(dy) > 40 && Math.abs(dy) > Math.abs(dx) * 0.6) {
        from = null;
        settle();
        circle = startCircle(el, path);
        return;
      }
      const end = dx > 0 ? latest.current.first : latest.current.last;
      const reach = end ? 18 : 64;
      el.style.translate = `${Math.sign(dx) * reach * (1 - Math.exp(-Math.abs(dx) / (reach * 2)))}px`;
    };
    const stop = (e: TouchEvent) => {
      if (circle) {
        const ids = circle.end(e.type === "touchend");
        circle = null;
        if (ids.length) latest.current.onCircle?.(ids);
        return;
      }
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
    // With a mouse, a circle starts anywhere but on a stop, which it would carry
    const press = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button !== 0 || !latest.current.onCircle) return;
      if ((e.target as Element).closest('[data-stop], [role="slider"], input, textarea')) return;
      const line: Point[] = [{ x: e.clientX, y: e.clientY }];
      let drawn: ReturnType<typeof startCircle> | null = null;
      const events = new AbortController();
      const { signal } = events;
      const finish = (keep: boolean) => {
        events.abort();
        if (!drawn) return;
        swallowClick();
        const ids = drawn.end(keep);
        // After the release, which a sheet already open would take for a click outside it
        if (ids.length) setTimeout(() => latest.current.onCircle?.(ids));
      };
      window.addEventListener("pointermove", (m) => {
        const at = { x: m.clientX, y: m.clientY };
        if (drawn) return drawn.add(at);
        if (Math.hypot(at.x - line[0].x, at.y - line[0].y) < 8) return;
        line.push(at);
        drawn = startCircle(el, line);
      }, { signal });
      window.addEventListener("pointerup", () => finish(true), { signal });
      window.addEventListener("pointercancel", () => finish(false), { signal });
      window.addEventListener("blur", () => finish(false), { signal });
    };
    el.addEventListener("pointerdown", press);
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", stop);
    el.addEventListener("touchcancel", stop);
    return () => {
      circle?.end(false);
      el.removeEventListener("pointerdown", press);
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", stop);
      el.removeEventListener("touchcancel", stop);
    };
  }, [ref, enabled]);
}
