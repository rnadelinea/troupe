import { useEffect, type RefObject } from "react";
import { calm } from "@/components/plan/drag";

/** How far the title goes, as in calendar.css */
const TITLE = 42;
/** A pull shorter than this does nothing, and one let go before OPEN springs back */
const SLACK = 24;
const OPEN = 90;
/** The same for a wheel or trackpad */
const WHEEL = 160;

/** On a phone, scrolling down tucks the title away and leaves the dates. Scrolling
    back up stops at the dates. Only a new, firm pull from there brings the title down. */
export function useTuck(header: RefObject<HTMLElement | null>, on: boolean) {
  useEffect(() => {
    const el = header.current;
    if (!el || !on) return;
    const phone = matchMedia("(max-width: 899px) and (min-height: 531px)");
    const tucked = () => el.hasAttribute("data-tucked");
    let touching = false;
    let rest: ReturnType<typeof setTimeout> | undefined;
    let still: ReturnType<typeof setTimeout> | undefined;

    /** Slides to wherever the next change puts it */
    const slide = () => {
      el.setAttribute("data-sliding", "");
      clearTimeout(still);
      still = setTimeout(() => el.removeAttribute("data-sliding"), 300);
    };
    const open = () => {
      slide();
      el.removeAttribute("data-tucked");
      el.style.removeProperty("--peek");
    };

    // Once the page rests, the title's space leaves it, so the day's start is the very top.
    // Not before: moving the page mid-scroll would stop it dead
    const settle = () => {
      if (touching || tucked() || !phone.matches || document.documentElement.dataset.dragging) return;
      const y = window.scrollY;
      if (y <= 0) return;
      if (y >= TITLE - 1) {
        el.removeAttribute("data-sliding");
        el.setAttribute("data-tucked", "");
        window.scrollTo({ top: Math.max(0, y - TITLE), behavior: "instant" });
        return;
      }
      const room = document.documentElement.scrollHeight - window.innerHeight;
      window.scrollTo({
        top: y > TITLE / 2 && room >= TITLE ? TITLE : 0,
        behavior: calm() ? "instant" : "smooth",
      });
    };
    const wait = () => {
      clearTimeout(rest);
      rest = setTimeout(settle, 120);
    };

    let from: { x: number; y: number } | null = null;
    let pulled = 0;
    const drop = () => {
      if (pulled > SLACK) slide();
      el.style.removeProperty("--peek");
      from = null;
      pulled = 0;
    };
    const start = (e: TouchEvent) => {
      touching = true;
      const target = e.target as Element;
      const ours = target.closest(".planning-layout") && !target.closest('[role="slider"]');
      // A swipe that began further down never counts, however hard it was
      from =
        tucked() && ours && e.touches.length === 1 && window.scrollY <= 0
          ? { x: e.touches[0].clientX, y: e.touches[0].clientY }
          : null;
      pulled = 0;
    };
    const move = (e: TouchEvent) => {
      if (!from) return;
      const x = Math.abs(e.touches[0].clientX - from.x);
      const y = e.touches[0].clientY - from.y;
      const sideways = pulled === 0 && x > 8 && x > y;
      if (sideways || (pulled === 0 && y < -4) || e.touches.length > 1 || document.documentElement.dataset.dragging) {
        drop();
        return;
      }
      if (y < 8) return;
      if (e.cancelable) e.preventDefault();
      pulled = y;
      el.removeAttribute("data-sliding");
      const peek = Math.max(0, Math.min(TITLE, (y - SLACK) * 0.36));
      el.style.setProperty("--peek", String(peek / TITLE));
    };
    const end = (e: TouchEvent) => {
      touching = e.touches.length > 0;
      if (from && e.type === "touchend" && pulled >= OPEN) {
        from = null;
        pulled = 0;
        open();
      } else if (from) drop();
      wait();
    };

    let spun = 0;
    let lastWheel = 0;
    let fromTop = false;
    const wheel = (e: WheelEvent) => {
      if (e.timeStamp - lastWheel > 160) {
        fromTop = window.scrollY <= 0;
        spun = 0;
      }
      lastWheel = e.timeStamp;
      if (!tucked() || !fromTop || e.deltaY >= 0) return;
      if ((e.target as Element).closest("dialog")) return;
      spun -= e.deltaY;
      if (spun >= WHEEL) open();
    };
    // Reached by keyboard or a screen reader
    const focus = (e: FocusEvent) => {
      const target = e.target as Element;
      if (tucked() && target.closest(".page-title") && target.matches(":focus-visible")) open();
    };
    const resize = () => {
      if (!phone.matches) el.removeAttribute("data-tucked");
    };

    const events = new AbortController();
    const { signal } = events;
    window.addEventListener("scroll", wait, { passive: true, signal });
    window.addEventListener("touchstart", start, { passive: true, signal });
    window.addEventListener("touchmove", move, { passive: false, signal });
    window.addEventListener("touchend", end, { signal });
    window.addEventListener("touchcancel", end, { signal });
    window.addEventListener("wheel", wheel, { passive: true, signal });
    el.addEventListener("focusin", focus, { signal });
    phone.addEventListener("change", resize, { signal });
    return () => {
      events.abort();
      clearTimeout(rest);
      clearTimeout(still);
      el.removeAttribute("data-tucked");
      el.removeAttribute("data-sliding");
      el.style.removeProperty("--peek");
    };
  }, [header, on]);
}
