import { useEffect, useRef, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { formatMinutesToTime } from "@/lib/travel";
import type { SavedPlace } from "@/types/trip";

export type DragPayload =
  | { kind: "stop"; id: string; minutes: number; allDay?: boolean }
  | { kind: "place"; place: SavedPlace; minutes: number };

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
  useEffect(() => {
    host = next;
  });
  useEffect(() => {
    // Has to be here before the finger lands, or iOS scrolls anyway
    const hold = (e: TouchEvent) => {
      if (session?.lifted && e.cancelable) e.preventDefault();
    };
    window.addEventListener("touchmove", hold, { passive: false });
    return () => {
      window.removeEventListener("touchmove", hold);
      session?.stop();
      host = null;
      set(IDLE);
    };
  }, []);
}

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const ease = "cubic-bezier(0.2, 0.75, 0.24, 1)";
const stopEls = () => [...document.querySelectorAll<HTMLElement>("[data-stop]")];

let session: { lifted: boolean; stop: () => void } | null = null;

/** A mouse lifts after a few pixels. A finger has to hold still first, so the page still scrolls. */
export function startPress(e: React.PointerEvent<HTMLElement>, payload: DragPayload) {
  if (session || e.button !== 0 || !e.isPrimary) return;
  if ((e.target as Element).closest('[role="slider"]')) return;

  const source = e.currentTarget;
  const touch = e.pointerType !== "mouse";
  const from = { x: e.clientX, y: e.clientY };
  const at = { ...from };
  const events = new AbortController();
  const { signal } = events;
  let ghost: HTMLElement | null = null;
  let grab = { x: 0, y: 0 };
  let size = { width: 0, height: 0 };
  let frame = 0;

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
    me.lifted = true;
    document.documentElement.dataset.dragging = payload.kind;
    if (touch) navigator.vibrate?.(10);
    set({ ...IDLE, payload });
    follow();
    frame = requestAnimationFrame(tick);
  }

  function follow() {
    if (!ghost) return;
    ghost.style.transform = `translate3d(${at.x - grab.x}px, ${at.y - grab.y}px, 0)`;
    const inside = at.x >= 0 && at.y >= 0 && at.x < innerWidth && at.y < innerHeight;
    const under = inside ? document.elementFromPoint(at.x, at.y) : null;
    const zone = under?.closest<HTMLElement>("[data-drop]")?.dataset.drop ?? null;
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
    if (placement?.start === undefined) delete ghost.dataset.at;
    else ghost.dataset.at = formatMinutesToTime(placement.start);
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
    frame = requestAnimationFrame(tick);
    if (Math.hypot(at.x - from.x, at.y - from.y) < 12 || state.out) return;
    let box = document.elementFromPoint(at.x, at.y);
    while (box && !(box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY))) {
      box = box.parentElement;
    }
    const page = document.scrollingElement!;
    const root = !box || box === page || box === document.body;
    const scroller = root ? page : box!;
    const rect = root
      ? { top: 0, left: 0, right: innerWidth, bottom: innerHeight }
      : scroller.getBoundingClientRect();
    const calendar = document.querySelector(".calendar-top");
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
    if (scroller.scrollLeft !== left || scroller.scrollTop !== before) follow();
  }

  function end(result: "drop" | null) {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    events.abort();
    if (session === me) session = null;
    if (!me.lifted || !ghost) return;
    delete document.documentElement.dataset.dragging;
    const { placement, out, zone } = state;
    if (result && out && payload.kind === "stop") {
      const { id } = payload;
      fade(ghost);
      settle(() => host?.onRemove(id));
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
      if (me.lifted) return follow();
      const far = Math.hypot(at.x - from.x, at.y - from.y);
      if (touch ? far > 10 : far > 5) {
        if (touch) end(null);
        else lift();
      }
    },
    options
  );
  window.addEventListener(
    "pointerup",
    (up) => {
      if (up.pointerId !== e.pointerId) return;
      if (me.lifted) swallowClick();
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
      swallowClick();
      end(null);
    },
    { signal, capture: true }
  );
  // The browser's own link drag and the long-press menu
  window.addEventListener("dragstart", (native) => native.preventDefault(), options);
  if (touch) window.addEventListener("contextmenu", (menu) => menu.preventDefault(), options);
}

/** Letting go of a card must not also open it. */
function swallowClick() {
  const stop = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
  };
  window.addEventListener("click", stop, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", stop, { capture: true }), 60);
}

/** Applies a change, then lets the other stops in the lists glide from where they were. */
function settle(change: () => void, carried?: string) {
  const still = calm();
  const before = new Map(
    stopEls().map((el) => [el.dataset.stop, el.getBoundingClientRect().top])
  );
  flushSync(() => {
    set(IDLE);
    change();
  });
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
  const to = el.getBoundingClientRect();
  ghost.toggleAttribute("data-landing", true);
  ghost.removeAttribute("data-out");
  delete ghost.dataset.at;
  const timing = { duration: 240, easing: ease, fill: "both" } as const;
  el.animate([{ opacity: 0 }, { opacity: 0, offset: 0.7 }, { opacity: 1 }], timing.duration);
  finish(
    ghost,
    ghost.animate(
      [{ opacity: 1, offset: 0.75 }, { transform: `translate3d(${to.left}px, ${to.top}px, 0)`, opacity: 0 }],
      timing
    ),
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
