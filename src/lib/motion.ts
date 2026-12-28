import { useLayoutEffect, useRef, type RefObject } from "react";
import { flushSync } from "react-dom";

export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
/** The same curve as --ease in base.css */
export const ease = "cubic-bezier(0.2, 0.75, 0.24, 1)";

/** The same curve as --spring in base.css */
const spring = "cubic-bezier(0.34, 1.45, 0.5, 1)";

/** How long the old page takes to go, and the new one to come up */
const LEAVE = 140;
const ARRIVE = 340;
let finishTurn: (() => void) | null = null;
/**
 * Fades the page into what `change` makes of it, by way of the old page's color. One plain sheet of
 * that color covers the page while it changes, and only the sheet's opacity moves. A view transition
 * looks the same, but it pictures the whole page twice and works out every style again.
 */
export function turnPage(change: () => void) {
  finishTurn?.();
  if (calm()) return change();
  const own = getComputedStyle(document.querySelector(".app") ?? document.body).backgroundColor;
  const bar = document.querySelector<HTMLElement>(".navigation");
  const veil = document.createElement("div");
  veil.className = "page-veil";
  // Pages without a color of their own show the one behind all of them
  if (!/^(transparent|rgba\(0, 0, 0, 0\))$/.test(own)) veil.style.background = own;
  bar?.setAttribute("data-turning", "");
  document.body.append(veil);
  const cover = veil.animate([{ opacity: 0 }, { opacity: 1 }], { duration: LEAVE, easing: "ease-in-out" });

  // Timers, because animations stand still while the page is in the background
  let changed = false;
  const swap = () => {
    if (changed) return;
    changed = true;
    flushSync(change);
  };
  let timer = setTimeout(() => {
    swap();
    // Two at once on one element can't run off the main thread
    cover.cancel();
    veil.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ARRIVE, easing: "ease-out", fill: "forwards" });
    timer = setTimeout(finish, ARRIVE);
  }, LEAVE);
  // A finger coming down ends it, and lands on the new page
  function finish() {
    clearTimeout(timer);
    document.removeEventListener("pointerdown", finish, true);
    if (finishTurn === finish) finishTurn = null;
    swap();
    veil.remove();
    bar?.removeAttribute("data-turning");
  }
  finishTurn = finish;
  document.addEventListener("pointerdown", finish, true);
}

const PASS = 420;
/**
 * Moves a card on to the next one like it: what it showed slides out to the left as what `change`
 * makes of it follows from the right, or the other way round to go back. The card itself stays,
 * and grows or shrinks to fit.
 */
export function passOn(card: HTMLElement, change: () => void, back = false) {
  if (calm()) return flushSync(change);
  card.querySelector(":scope > [data-passing]")?.remove();
  const before = card.offsetHeight;
  const old = card.cloneNode(true) as HTMLElement;
  // A copy keeps what fields started with, not what was typed. It's only a picture, so it can't hold up the form
  const typed = card.querySelectorAll("input");
  old.querySelectorAll("input").forEach((field, i) => {
    field.value = typed[i].value;
    field.required = false;
  });
  old.dataset.passing = "";
  old.inert = true;
  flushSync(change);

  const way = back ? -1 : 1;
  const timing = { duration: PASS, easing: ease };
  const after = card.offsetHeight;
  if (after !== before) card.animate([{ height: `${before}px` }, { height: `${after}px` }], timing);
  for (const part of card.children) part.animate([{ translate: `${way * card.offsetWidth}px 0` }, { translate: "0 0" }], timing);
  for (let el = card.nextElementSibling; el; el = el.nextElementSibling) el.animate([{ opacity: 0.25 }, { opacity: 1 }], timing);
  card.append(old);
  old.animate([{ translate: "0 0" }, { translate: `${way * -100}% 0` }], { ...timing, fill: "forwards" });
  // A timer, because animations stand still while the page is in the background
  setTimeout(() => old.remove(), PASS);
}

let held = false;
/** Runs a change whose rows are moved by something else, such as a drop */
export function withoutGlide(change: () => void) {
  held = true;
  try {
    change();
  } finally {
    held = false;
  }
}

interface Spot {
  x: number;
  y: number;
  w: number;
  h: number;
}
const GLIDE = "glide";
const spotOf = (el: HTMLElement): Spot => ({
  x: el.offsetLeft,
  y: el.offsetTop,
  w: el.offsetWidth,
  h: el.offsetHeight,
});

/** Where a row still on its way is right now, so a second change picks it up mid-move */
function underway(el: HTMLElement) {
  const running = el.getAnimations().filter((a) => a.id === GLIDE);
  if (!running.length) return { x: 0, y: 0 };
  const at = new DOMMatrix(getComputedStyle(el).transform);
  running.forEach((a) => a.cancel());
  return { x: at.m41, y: at.m42 };
}

/**
 * Call as a popover starts to close. The browser takes the real one away at once, and Safari can't
 * hold it back, so a copy fades in its place. The copy ignores taps, and what's under it is live.
 */
export function fadePopover(menu: HTMLElement) {
  if (calm() || !menu.parentElement || !menu.matches(":popover-open")) return;
  const copy = menu.cloneNode(true) as HTMLElement;
  // First, so it goes whatever happens next
  setTimeout(() => copy.remove(), 140);
  copy.removeAttribute("id");
  copy.setAttribute("aria-hidden", "true");
  copy.inert = true;
  copy.dataset.leaving = "";
  copy.popover = "manual";
  copy.style.animation = "none";
  copy.style.pointerEvents = "none";
  menu.parentElement.append(copy);
  try {
    copy.showPopover();
  } catch {
    // Without the fade the menu just goes
    return copy.remove();
  }
  // A copied list starts at its top
  const lists = copy.querySelectorAll("*");
  menu.querySelectorAll("*").forEach((el, i) => {
    if (el.scrollTop) lists[i].scrollTop = el.scrollTop;
  });
  copy.animate([{ opacity: 1 }, { opacity: 0, scale: 0.97 }], { duration: 140, easing: "ease-out", fill: "forwards" });
}

/** A removed row stays a moment, out of the way, to fade where it was */
function leave(list: HTMLElement, el: HTMLElement, at: Spot) {
  el.removeAttribute("data-stop");
  el.dataset.leaving = "";
  el.inert = true;
  el.style.cssText = `position:absolute;margin:0;left:${at.x}px;top:${at.y}px;width:${at.w}px;height:${at.h}px;pointer-events:none`;
  list.append(el);
  el.animate([{ opacity: 1 }, { opacity: 0, transform: "scale(0.97)" }], {
    duration: 160,
    easing: "ease-out",
    fill: "forwards",
  });
  // A timer, because animations stand still while the page is in the background
  setTimeout(() => el.remove(), 160);
}

/**
 * Rows glide to their new places when one is added, removed or resized.
 * A new `scope` means other content, such as another day or filter: nothing glides then,
 * and with `fade` the whole list fades in.
 */
export function useGlide(
  ref: RefObject<HTMLElement | null>,
  scope: unknown = null,
  { fade = false }: { fade?: boolean } = {}
) {
  const last = useRef<{ list: HTMLElement; scope: unknown; spots: Map<HTMLElement, Spot> } | null>(null);
  useLayoutEffect(() => {
    const list = ref.current;
    if (!list || (!held && document.documentElement.dataset.dragging)) return;
    const rows = ([...list.children] as HTMLElement[]).filter((el) => el.dataset.leaving === undefined);
    const spots = new Map(rows.map((el) => [el, spotOf(el)]));
    const was = last.current;
    last.current = { list, scope, spots };
    if (held || !was || was.list !== list || calm() || !list.offsetWidth) return;
    if (was.scope !== scope) {
      if (fade) list.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: "ease-out" });
      return;
    }
    // Rows measured while hidden, or before the list was turned, have nowhere to glide from
    if (![...was.spots.values()].some((s) => s.w)) return;

    const gone = [...was.spots].filter(([el]) => !el.isConnected);
    if (gone.length <= 4) gone.forEach(([el, at]) => leave(list, el, at));

    for (const [el, now] of spots) {
      const from = was.spots.get(el);
      if (!from) {
        el.animate([{ opacity: 0, transform: "translateY(-6px)" }, { opacity: 1, transform: "none" }], {
          duration: 240,
          easing: ease,
        });
        // Its picture is pressed into place like a tile
        el.querySelector(".stop-photo")?.animate([{ scale: 0.8 }, { scale: 1 }], { duration: 420, easing: spring });
        continue;
      }
      if (from.x === now.x && from.y === now.y) continue;
      const on = underway(el);
      const x = from.x - now.x + on.x;
      const y = from.y - now.y + on.y;
      if (Math.abs(y) > innerHeight) continue;
      el.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], {
        id: GLIDE,
        duration: 300,
        easing: ease,
      });
    }
  });
}

/** Suppresses the synthetic click event fired after a drag or swipe gesture. */
export function swallowClick(ms = 0): void {
  const stop = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
  };
  window.addEventListener("click", stop, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", stop, { capture: true }), ms);
}

