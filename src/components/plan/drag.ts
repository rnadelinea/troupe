import { useEffect, useRef, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { calm, ease, swallowClick, withoutGlide } from "@/lib/motion";
import { formatMinutesToTime } from "@/lib/travel";
import type { SavedPlace } from "@/types/trip";

export type DragPayload =
  | { kind: "stop"; id: string; minutes: number; allDay?: boolean }
  | { kind: "place"; place: SavedPlace; minutes: number }
  /** The Transit button. Its details are filled in once it lands */
  | { kind: "ride"; minutes: number };

/** What is carried, and where its card is on the screen */
export interface Carried {
  payload: DragPayload;
  /** Where its top edge counts as being */
  top: number;
  middle: number;
}

/** Where it would land. Without a start, a stop keeps its time and a place follows the day's last. */
export interface Placement {
  /** Changes when anything drawn for this placement changes */
  key: string;
  dayId: string;
  start?: number;
  /** The start follows the pointer, so it was picked on purpose */
  exact?: boolean;
  /** New start times for stops that have to make room */
  pushed?: Map<string, number>;
  /** A stop dropped back where it came from */
  same?: boolean;
  /** For a list: how far each stop slides, and the space left open */
  shifts?: Map<string, number>;
  slot?: { top: number; height: number; grows: number };
}

interface DragState {
  payload: DragPayload | null;
  zone: string | null;
  placement: Placement | null;
  /** Let go now and the stop leaves the plan */
  out: boolean;
}
interface Host {
  onDrop: (payload: DragPayload, placement: Placement) => void;
  onRemove: (id: string) => void;
}
type Resolver = (carried: Carried) => Placement | null;

const IDLE: DragState = { payload: null, zone: null, placement: null, out: false };
const HOLD_MS = 280;
const EDGE = 64;

let state = IDLE;
let host: Host | null = null;
const listeners = new Set<() => void>();
const zones = new Map<string, { current: Resolver }>();

function set(next: DragState) {
  state = next;
  listeners.forEach((l) => l());
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** The id of the stop being carried */
export const useCarriedStop = () =>
  useSyncExternalStore(
    subscribe,
    () => (state.payload?.kind === "stop" ? state.payload.id : null),
    () => null
  );
export const useLeaving = () =>
  useSyncExternalStore(subscribe, () => state.out, () => false);

/** Put `data-drop={id}` on the element. Returns where the carried card would land in it. */
export function useDropZone(id: string, resolve: Resolver): Placement | null {
  const latest = useRef(resolve);
  useEffect(() => {
    latest.current = resolve;
  });
  useEffect(() => {
    zones.set(id, latest);
    return () => void zones.delete(id);
  }, [id]);
  return useSyncExternalStore(
    subscribe,
    () => (state.zone === id ? state.placement : null),
    () => null
  );
}

export function useDragHost(next: Host) {
  usePressGuard();
  useEffect(() => {
    host = next;
    return () => { host = null; };
  });
}

export function usePressGuard() {
  useEffect(() => {
    // Has to be here before the finger lands, or iOS scrolls anyway
    const hold = (e: TouchEvent) => {
      if (session?.lifted && e.cancelable) e.preventDefault();
    };
    window.addEventListener("touchmove", hold, { passive: false });
    return () => {
      window.removeEventListener("touchmove", hold);
      session?.stop();
      set(IDLE);
    };
  }, []);
}

export { calm, ease };
const stopEls = () => [...document.querySelectorAll<HTMLElement>("[data-stop]")];

let session: { lifted: boolean; stop: () => void } | null = null;

/** Rotate the preview around the grip. Its parent stays exactly on the pointer. */
function carryMotion(card: HTMLElement, at: { x: number; y: number }, gripX: number) {
  const clamp = (n: number, max: number) => Math.max(-max, Math.min(max, n));
  // A grab near either end puts the weight on the opposite side.
  const lever = clamp(1 - 2 * gripX, 1);
  let angle = 0;
  let speed = (lever < 0 ? -1 : 1) * (52 + 36 * Math.abs(lever));
  let x = at.x;
  let y = at.y;
  let last = performance.now();
  let frame = 0;

  function spring(dt: number, target: number, landing = false) {
    // Small integration steps keep the same damping on slow and high-refresh screens.
    const steps = Math.ceil(dt * 240);
    const h = dt / steps;
    const stiffness = landing ? 650 : 320;
    const damping = landing ? 28 : 15;
    for (let i = 0; i < steps; i++) {
      speed += ((target - angle) * stiffness - speed * damping) * h;
      angle += speed * h;
    }
    return 9 * Math.tanh(angle / 9);
  }

  function swing(now: number) {
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
    const vx = (at.x - x) / dt;
    const vy = (at.y - y) / dt;
    x = at.x;
    y = at.y;
    last = now;
    const target = clamp(vx * 0.009 - vy * (0.009 * lever + (lever < 0 ? -0.004 : 0.004)), 10);
    const rotation = spring(dt, target);
    if (!target && Math.abs(angle) < 0.025 && Math.abs(speed) < 0.4) {
      card.style.rotate = "0deg";
      frame = 0;
      return;
    }
    card.style.rotate = `${rotation}deg`;
    frame = requestAnimationFrame(swing);
  }

  function wake() {
    if (frame) return;
    last = performance.now() - 8;
    frame = requestAnimationFrame(swing);
  }
  wake();
  return {
    wake,
    release() {
      cancelAnimationFrame(frame);
      if (calm()) return;
      // Continue the spring with its current angular velocity during the landing.
      const frames: Keyframe[] = [{ rotate: card.style.rotate || "0deg" }];
      for (let i = 1; i < 24; i++) frames.push({ rotate: `${spring(0.01, 0, true)}deg` });
      frames.push({ rotate: "0deg" });
      card.style.rotate = "0deg";
      card.animate(frames, 240);
    },
  };
}

/** A tile moves between groups without creating or removing a plan stop. */
interface TileDrag {
  kind: "tile";
  onDrop: (group: string) => void;
}

/** A mouse lifts after a few pixels. A finger has to hold still first, so the page still scrolls.
    The Transit button never scrolls the page, so it lifts as soon as it's pulled. */
export function startPress(e: React.PointerEvent<HTMLElement>, payload: DragPayload | TileDrag) {
  if (session || e.button !== 0 || !e.isPrimary) return;
  if ((e.target as Element).closest('[role="slider"]')) return;

  const source = e.currentTarget;
  const touch = e.pointerType !== "mouse";
  const from = { x: e.clientX, y: e.clientY };
  const at = { ...from };
  const events = new AbortController();
  const { signal } = events;
  let ghost: HTMLElement | null = null;
  let motion: ReturnType<typeof carryMotion> | undefined;
  let grab = { x: 0, y: 0 };
  let size = { width: 0, height: 0 };
  let frame = 0;
  let moved = false;
  let group: HTMLElement | null = null;
  /** What the pointer was over when the card last moved */
  let under: Element | null = null;

  const me = { lifted: false, stop: () => end(null) };
  session = me;
  const timer = touch ? setTimeout(lift, HOLD_MS) : undefined;

  function lift() {
    if (me.lifted) return;
    const rect = source.getBoundingClientRect();
    grab = { x: from.x - rect.left, y: from.y - rect.top };
    size = rect;
    const card = source.cloneNode(true) as HTMLElement;
    card.removeAttribute("data-stop");
    card.classList.add("drag-card");
    card.style.cssText = `width:${rect.width}px;height:${rect.height}px;transform-origin:${grab.x}px ${grab.y}px`;
    ghost = document.createElement("div");
    ghost.className = "drag-ghost winter";
    ghost.dataset.kind = payload.kind;
    ghost.setAttribute("aria-hidden", "true");
    ghost.append(card);
    ghost.style.setProperty("--grab-x", `${grab.x}px`);
    ghost.style.setProperty("--grab-y", `${grab.y}px`);
    document.body.append(ghost);
    if (!calm()) motion = carryMotion(card, at, grab.x / Math.max(1, rect.width));
    me.lifted = true;
    document.documentElement.dataset.dragging = payload.kind;
    if (touch) navigator.vibrate?.(10);
    if (payload.kind === "tile") source.setAttribute("data-lifting", "");
    else set({ ...IDLE, payload });
    follow();
    frame = requestAnimationFrame(tick);
  }

  function follow() {
    if (!ghost) return;
    ghost.style.transform = `translate3d(${at.x - grab.x}px, ${at.y - grab.y}px, 0)`;
    const inside = at.x >= 0 && at.y >= 0 && at.x < innerWidth && at.y < innerHeight;
    under = inside ? document.elementFromPoint(at.x, at.y) : null;
    if (payload.kind === "tile") {
      const next = under?.closest<HTMLElement>("[data-tile-group]") ?? null;
      if (group !== next) {
        group?.removeAttribute("data-over");
        group = next;
        group?.setAttribute("data-over", "");
      }
      return;
    }
    const spot = under?.closest<HTMLElement>("[data-drop]");
    // A short day ends well above the bottom of the screen. Everything under it still counts as that day
    const only = !spot && under && payload.kind === "ride" ? document.querySelector<HTMLElement>(".mode-day .day-block[data-drop]") : null;
    const zone = (spot ?? (only && at.y > only.getBoundingClientRect().top ? only : null))?.dataset.drop ?? null;
    const isStop = payload.kind === "stop";
    const placement = zone
      ? (zones.get(zone)?.current({
          payload,
          top: isStop ? at.y - grab.y : at.y,
          middle: isStop ? at.y - grab.y + size.height / 2 : at.y,
        }) ?? null)
      : null;
    const out = isStop && under !== null && !under.closest(".plan-column");
    ghost.toggleAttribute("data-out", out);
    // The card covers the spot it will land on, so it says the time itself
    const time = placement?.start === undefined ? undefined : formatMinutesToTime(placement.start);
    if (time === undefined) delete ghost.dataset.at;
    else if (ghost.dataset.at !== time) ghost.dataset.at = time;
    if (
      zone !== state.zone ||
      out !== state.out ||
      placement?.key !== state.placement?.key
    ) {
      set({ payload, zone, placement, out });
    }
  }

  /** Scrolls whatever is under the pointer when it nears an edge. */
  function tick() {
    frame = 0;
    if (moved) {
      moved = false;
      follow();
    }
    if (Math.hypot(at.x - from.x, at.y - from.y) < 12 || state.out) return;
    let box = under;
    while (box && !(box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY))) {
      box = box.parentElement;
    }
    const page = document.scrollingElement!;
    const root = !box || box === page || box === document.body;
    const scroller = root ? page : box!;
    const rect = root
      ? { top: 0, left: 0, right: innerWidth, bottom: innerHeight }
      : scroller.getBoundingClientRect();
    const calendar = document.querySelector(payload.kind === "tile" ? ".guide-top" : ".calendar-top");
    const covered = calendar && scroller.contains(calendar);
    const top = covered ? calendar.getBoundingClientRect().bottom : rect.top;
    if (covered && at.y < top) return;
    const dock = root ? parseFloat(getComputedStyle(document.querySelector(".app")!).paddingBottom) || 0 : 0;
    let bottom = Math.min(rect.bottom, innerHeight) - dock;
    // Past the end of the plan there is nowhere to put a stop
    if (payload.kind === "stop" && covered) {
      const end = document.querySelector(".day-stack")?.getBoundingClientRect().bottom ?? 0;
      if (end <= bottom) bottom = Infinity;
    }
    const pull = (near: number) => (near < EDGE ? Math.ceil(((EDGE - Math.max(0, near)) / EDGE) * 13) : 0);
    const y = pull(bottom - at.y) - pull(at.y - top);
    const x = root ? 0 : pull(rect.right - at.x) - pull(at.x - rect.left);
    if (!x && !y) return;
    const [left, before] = [scroller.scrollLeft, scroller.scrollTop];
    scroller.scrollBy({ left: scroller.scrollWidth > scroller.clientWidth ? x : 0, top: y, behavior: "instant" });
    if (scroller.scrollLeft !== left || scroller.scrollTop !== before) {
      moved = true;
      frame = requestAnimationFrame(tick);
    }
  }

  function end(result: "drop" | null) {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    motion?.release();
    events.abort();
    if (session === me) session = null;
    if (!me.lifted || !ghost) return;
    delete document.documentElement.dataset.dragging;
    if (payload.kind === "tile") {
      source.removeAttribute("data-lifting");
      group?.removeAttribute("data-over");
      const destination = group?.dataset.tileGroup;
      if (!result || !destination || group?.contains(source)) {
        if (source.isConnected) land(ghost, source);
        else ghost.remove();
        return;
      }
      flushSync(() => payload.onDrop(destination));
      const key = source.dataset.tileKey;
      const tile = key && group?.querySelector<HTMLElement>(`[data-tile-key="${CSS.escape(key)}"]`);
      if (tile) {
        const strip = tile.parentElement;
        if (strip && strip.scrollWidth > strip.clientWidth) {
          const box = tile.getBoundingClientRect();
          const view = strip.getBoundingClientRect();
          strip.scrollLeft += Math.min(0, box.left - view.left) + Math.max(0, box.right - view.right);
        }
        land(ghost, tile);
      } else fade(ghost, group);
      return;
    }
    const { placement, out, zone } = state;
    if (result && out && payload.kind === "stop") {
      const { id } = payload;
      fade(ghost);
      settle(() => host?.onRemove(id));
    } else if (result && placement && payload.kind === "ride") {
      fade(ghost, document.querySelector<HTMLElement>(`[data-drop="${zone}"] .drop-slot`));
      settle(() => {});
      // Its sheet opens once this press is over, or the browser takes letting go for a tap outside it
      setTimeout(() => host?.onDrop(payload, placement));
    } else if (result && placement && !placement.same) {
      const spot = document.querySelector<HTMLElement>(`[data-drop="${zone}"]`);
      const known = new Set(stopEls().map((el) => el.dataset.stop));
      settle(
        () => host?.onDrop(payload, placement),
        payload.kind === "stop" ? payload.id : undefined
      );
      const landed = stopEls().find((el) =>
        payload.kind === "stop" ? el.dataset.stop === payload.id : !known.has(el.dataset.stop)
      );
      if (landed) land(ghost, landed);
      else fade(ghost, spot);
    } else {
      // Nothing changes: the card goes back to where it was
      const home = source.isConnected ? source : null;
      if (!home) fade(ghost);
      settle(() => {}, payload.kind === "stop" ? payload.id : undefined);
      if (home) land(ghost, home);
    }
  }

  const options = { signal };
  window.addEventListener(
    "pointermove",
    (move) => {
      if (move.pointerId !== e.pointerId) return;
      at.x = move.clientX;
      at.y = move.clientY;
      if (me.lifted) {
        motion?.wake();
        moved = true;
        if (!frame) frame = requestAnimationFrame(tick);
        return;
      }
      const far = Math.hypot(at.x - from.x, at.y - from.y);
      if (touch ? far > 10 : far > 5) {
        if (touch && payload.kind !== "ride") end(null);
        else lift();
      }
    },
    options
  );
  window.addEventListener(
    "pointerup",
    (up) => {
      if (up.pointerId !== e.pointerId) return;
      if (me.lifted) {
        at.x = up.clientX;
        at.y = up.clientY;
        follow();
        swallowClick(60);
      }
      end("drop");
    },
    options
  );
  window.addEventListener(
    "pointercancel",
    (gone) => {
      if (gone.pointerId === e.pointerId) end(null);
    },
    options
  );
  window.addEventListener("blur", () => end(null), options);
  window.addEventListener(
    "keydown",
    (key) => {
      if (key.key !== "Escape" || !me.lifted) return;
      key.preventDefault();
      key.stopPropagation();
      swallowClick(60);
      end(null);
    },
    { signal, capture: true }
  );
  // The browser's own link drag and the long-press menu
  window.addEventListener("dragstart", (native) => native.preventDefault(), options);
  if (touch) window.addEventListener("contextmenu", (menu) => menu.preventDefault(), options);
}

/** Applies a change, then lets the other stops in the lists glide from where they were. */
function settle(change: () => void, carried?: string) {
  const still = calm();
  const before = new Map(
    stopEls().map((el) => [el.dataset.stop, el.getBoundingClientRect().top])
  );
  withoutGlide(() =>
    flushSync(() => {
      set(IDLE);
      change();
    })
  );
  if (still) return;
  for (const el of stopEls()) {
    if (!el.classList.contains("planned-stop") || el.dataset.stop === carried) continue;
    const was = before.get(el.dataset.stop);
    const by = was === undefined ? 0 : was - el.getBoundingClientRect().top;
    if (Math.abs(by) > 1 && Math.abs(by) < innerHeight) {
      el.animate([{ transform: `translateY(${by}px)` }, { transform: "none" }], {
        duration: 240,
        easing: ease,
      });
    }
  }
}

function finish(ghost: HTMLElement, animation: Animation, after?: () => void) {
  // A timer, because animations stand still while the page is in the background
  setTimeout(() => {
    animation.cancel();
    ghost.remove();
    after?.();
  }, Number(animation.effect?.getTiming().duration));
}

/** The card flies to the stop it became and turns into it. */
function land(ghost: HTMLElement, el: HTMLElement) {
  if (calm()) return ghost.remove();
  // Read where the stop ends up, not where its own transition starts
  el.style.transition = "none";
  let { left, top } = el.getBoundingClientRect();
  let scale = 1;
  // The pool and ranked rows use different icon sizes. Align the photos,
  // independent of caption wrapping, as the spring unwinds.
  if (ghost.dataset.kind === "tile") {
    const preview = ghost.querySelector<HTMLElement>(".tier-photo");
    const photo = el.querySelector(".tier-photo")?.getBoundingClientRect();
    if (preview?.offsetWidth && photo) {
      scale = photo.width / preview.offsetWidth;
      left = photo.left - preview.offsetLeft * scale;
      top = photo.top - preview.offsetTop * scale;
      ghost.style.transformOrigin = "top left";
    }
  }
  const transform = `translate3d(${left}px, ${top}px, 0)` + (scale === 1 ? "" : ` scale(${scale})`);
  ghost.toggleAttribute("data-landing", true);
  ghost.removeAttribute("data-out");
  delete ghost.dataset.at;
  const duration = 240;
  // The card is whole until it's down. A stop looks the same, so it takes over at once.
  // A place turns into something else, so the two cross over
  const swaps = ghost.dataset.kind === "stop" || ghost.dataset.kind === "tile";
  el.animate(
    swaps
      ? [{ opacity: 0 }, { opacity: 0, offset: 0.74 }, { opacity: 1, offset: 0.75 }, { opacity: 1 }]
      : [{ opacity: 0 }, { opacity: 0, offset: 0.6 }, { opacity: 1, offset: 0.9 }, { opacity: 1 }],
    duration
  );
  ghost.animate([{ opacity: 1 }, { opacity: 1, offset: 0.75 }, { opacity: 0 }], { duration, fill: "both" });
  finish(
    ghost,
    ghost.animate([{ transform }], { duration, easing: ease, fill: "both" }),
    () => el.style.removeProperty("transition")
  );
}

/** The card shrinks away, into `spot` if there is one. */
function fade(ghost: HTMLElement, spot?: HTMLElement | null) {
  if (calm()) return ghost.remove();
  const card = ghost.firstElementChild as HTMLElement;
  const to = spot?.getBoundingClientRect();
  const move = to
    ? { transform: `translate3d(${to.left + to.width / 2 - card.offsetWidth / 2}px, ${to.top + to.height / 2 - card.offsetHeight / 2}px, 0) scale(0.2)` }
    : {};
  if (!to) card.animate([{ scale: "0.7" }], { duration: 180, easing: "ease-in", fill: "forwards" });
  finish(ghost, ghost.animate([{ opacity: 0, ...move }], { duration: to ? 240 : 180, easing: "ease-in", fill: "forwards" }));
}
