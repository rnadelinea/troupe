import { useLayoutEffect, type RefObject } from "react";
import { calm } from "@/components/plan/drag";

/** How far the title goes, as in calendar.css */
const TITLE = 42;
/** A pull shorter than this does nothing, and one let go before OPEN springs back */
const SLACK = 24;
const OPEN = 90;
/** The same for a wheel or trackpad */
const WHEEL = 160;

/** Keeps the title in view when the page itself scrolls down to somewhere, until the person scrolls. */
export function holdTitle() {
  const el = document.querySelector(".calendar-top");
  if (!el?.hasAttribute("data-tucked")) el?.setAttribute("data-held", "");
}

/** On a phone, scrolling down tucks the title away and leaves the dates. Scrolling
    back up stops at the dates. Only a new, firm pull from there brings the title down. */
export function useTuck(header: RefObject<HTMLElement | null>, on: boolean) {
  useLayoutEffect(() => {
    const el = header.current;
    if (!el || !on) return;
    const phone = matchMedia("(max-width: 899px) and (min-height: 531px)");
    const short = matchMedia("(max-height: 530px)");
    const wide = matchMedia("(min-width: 900px)");
    const column = el.closest(".plan-column");
    let inset = 0;
    const tucked = () => el.hasAttribute("data-tucked");
    let touching = false;
    let rest: ReturnType<typeof setTimeout> | undefined;
    let still: ReturnType<typeof setTimeout> | undefined;

    // The emblem reaches well below the title. Fade both as the sticky header
    // travels, so there's nothing left to disappear when the scroll settles.
    const follow = () => {
      if ((!phone.matches && !short.matches) || tucked() || el.hasAttribute("data-held")) return;
      // In a short, wide window the plan scrolls inside its own column.
      const y = wide.matches && column ? column.scrollTop - inset : window.scrollY;
      if (y >= TITLE && el.hasAttribute("data-faded")) return;
      el.toggleAttribute("data-faded", y >= TITLE);
      if (y > 0 && y < TITLE && !calm()) {
        el.style.setProperty("--peek", String(1 - y / TITLE));
      } else {
        el.style.removeProperty("--peek");
      }
    };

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
      if (touching || tucked() || el.matches("[data-held], [data-letting-go]") || !phone.matches || document.documentElement.dataset.dragging) return;
      const y = window.scrollY;
      if (y <= 0) return;
      if (y >= TITLE - 1) {
        el.removeAttribute("data-sliding");
        el.setAttribute("data-tucked", "");
        el.removeAttribute("data-faded");
        el.style.removeProperty("--peek");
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
      follow();
      clearTimeout(rest);
      if (phone.matches && !tucked()) rest = setTimeout(settle, 120);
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
      if (from) drop();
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
      if (y < 8 && !pulled) return;
      if (e.cancelable) e.preventDefault();
      pulled = Math.max(0, y);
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
      if (!target.closest(".page-title") || !target.matches(":focus-visible")) return;
      if (tucked()) open();
      else if (el.hasAttribute("data-faded") || el.style.getPropertyValue("--peek")) holdTitle();
    };
    const resize = () => {
      inset = short.matches && wide.matches ? parseFloat(getComputedStyle(el).marginTop) : 0;
      if (!phone.matches) {
        drop();
        el.removeAttribute("data-tucked");
        el.removeAttribute("data-faded");
      }
      wait();
    };

    let letting: ReturnType<typeof setTimeout> | undefined;
    const release = () => {
      if (!el.hasAttribute("data-held")) return;
      el.setAttribute("data-letting-go", "");
      el.removeAttribute("data-held");
      follow();
      clearTimeout(letting);
      letting = setTimeout(() => {
        el.removeAttribute("data-letting-go");
        wait();
      }, 160);
    };

    const events = new AbortController();
    const { signal } = events;
    resize();
    window.addEventListener("scroll", wait, { passive: true, signal });
    column?.addEventListener("scroll", follow, { passive: true, signal });
    for (const kind of ["touchmove", "wheel", "keydown"]) {
      window.addEventListener(kind, release, { passive: true, signal });
    }
    window.addEventListener("touchstart", start, { passive: true, signal });
    window.addEventListener("touchmove", move, { passive: false, signal });
    window.addEventListener("touchend", end, { signal });
    window.addEventListener("touchcancel", end, { signal });
    window.addEventListener("wheel", wheel, { passive: true, signal });
    el.addEventListener("focusin", focus, { signal });
    phone.addEventListener("change", resize, { signal });
    short.addEventListener("change", resize, { signal });
    wide.addEventListener("change", resize, { signal });
    return () => {
      events.abort();
      clearTimeout(rest);
      clearTimeout(still);
      clearTimeout(letting);
      el.removeAttribute("data-held");
      el.removeAttribute("data-faded");
      el.removeAttribute("data-letting-go");
      el.removeAttribute("data-tucked");
      el.removeAttribute("data-sliding");
      el.style.removeProperty("--peek");
    };
  }, [header, on]);
}
