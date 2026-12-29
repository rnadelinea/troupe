"use client";

import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  Ribbon,
  CalendarDays,
  Clapperboard,
  Compass,
  Luggage,
  type Icon,
} from "@/components/icons";
import { CenterTab } from "@/components/CenterTab";
import { CoverFlag } from "@/components/CoverFlag";
import { useJelly } from "@/lib/jelly";
import { slideMark, sliding, type Mark, type Slide } from "@/lib/jelly";
import { calm, ease, swallowClick } from "@/lib/motion";
import type { CenterSlot } from "@/lib/use-center-tab";
import type { TripMember } from "@/types/trip";

export type MainTab = "plan" | "explore" | "reels" | "passes" | "saved" | "trip";

const SECTIONS: Array<[Exclude<MainTab, "passes">, string, Icon]> = [
  ["plan", "Plan", CalendarDays],
  ["explore", "Explore", Compass],
  ["reels", "Reels", Clapperboard],
  ["saved", "Saved", Ribbon],
  ["trip", "Trip", Luggage],
];

/** Where a tab stands in the bar, for the side its content comes in from */
export const placeOfTab = (tab: MainTab) =>
  tab === "passes" ? 2 : SECTIONS.findIndex(([id]) => id === tab);

export const isMainTab = (value: string): value is MainTab =>
  value === "passes" || SECTIONS.some(([id]) => id === value);

export const Navigation = memo(function Navigation({
  tab,
  centerSlot,
  tripId,
  savedCount,
  onChange,
  onSwapCenter,
}: {
  tab: MainTab;
  centerSlot: CenterSlot;
  tripId: string;
  savedCount: number;
  onChange: (tab: MainTab) => void;
  onSwapCenter: (slot: CenterSlot) => void;
}) {
  const barRef = useRef<HTMLElement>(null);
  const at = placeOfTab(tab);
  const nudge = useJelly(barRef, at);
  // While Reels is open, the centre slot always shows Reels; otherwise show the device's choice
  const shownCenter: CenterSlot = tab === "reels" ? "reels" : tab === "passes" ? "passes" : centerSlot;
  const was = useRef({ tripId, savedCount });
  // A place that gets saved shows where it went
  useEffect(() => {
    const last = was.current;
    was.current = { tripId, savedCount };
    if (last.tripId !== tripId || savedCount <= last.savedCount || calm()) return;
    barRef.current?.querySelector("[data-tab='saved'] svg")?.animate(
      [
        { transform: "none" },
        { transform: "translateY(-7px) scale(1.12, 1.06)", offset: 0.35, easing: "ease-in" },
        { transform: "translateY(0) scale(1.14, 0.84)", offset: 0.65, easing: ease },
        { transform: "none" },
      ],
      { duration: 460, delay: 110, easing: ease }
    );
  }, [tripId, savedCount]);
  return (
    <nav ref={barRef} className="navigation winter" aria-label="Trip">
      <span className="nav-land" aria-hidden="true">
        <span
          className="nav-hill"
          style={{ "--at": at } as CSSProperties}
        >
          <svg viewBox="0 0 150 16" preserveAspectRatio="none">
            <path d="M0 13C38 13 46 0 75 0S112 13 150 13V16H0Z" />
          </svg>
          <i />
        </span>
      </span>
      {SECTIONS.map(([id, label, Icon]) =>
        id === "reels" ? (
          <CenterTab
            key="center"
            shown={shownCenter}
            active={tab === "reels" || tab === "passes"}
            onSelect={(slot) => onChange(slot)}
            onSwap={(next) => {
              onSwapCenter(next);
              onChange(next);
            }}
            onNudge={nudge}
          />
        ) : (
          <button
            key={id}
            type="button"
            data-tab={id}
            aria-current={id === tab ? "page" : undefined}
            onClick={() => {
              if (id === tab) nudge();
              onChange(id);
            }}
          >
            <Icon aria-hidden="true" />
            <span>{label}</span>
          </button>
        )
      )}
    </nav>
  );
});

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: Icon;
  label: string;
}

export function IconButton({ icon: Icon, label, className = "", ...props }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`icon-button ${className}`}
      {...props}
    >
      <Icon aria-hidden="true" />
    </button>
  );
}

const SYNC_LABEL = {
  local: "saved on this device",
  connecting: "connecting",
  live: "synced",
  offline: "offline, saved on this device",
  error: "sync error, changes saved on this device",
} as const;

export type SyncStatus = keyof typeof SYNC_LABEL;

/** Who you are, with a dot for how the trip is being saved. */
export function AccountButton({
  member,
  sync,
  onClick,
}: {
  member: TripMember;
  sync: SyncStatus;
  onClick: () => void;
}) {
  const label = `Profile: ${member.name} (${SYNC_LABEL[sync]})`;
  return (
    <button
      type="button"
      className="icon-button"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <span className="account-mark" data-sync={sync}>
        {member.initials}
      </span>
    </button>
  );
}

interface Place {
  left: number;
  width: number;
}
const placeOf = (el: HTMLElement): Place => ({ left: el.offsetLeft, width: el.offsetWidth });

const middle = ({ left, width }: Place): Mark => ({ x: left + width / 2, y: 0, width });

/** Slides the mark from where it was to its choice, as a drop that keeps inside the bar. */
function settle(bar: HTMLElement, chosen: HTMLElement, from: Mark) {
  const mark = chosen.querySelector<HTMLElement>(".filter-mark");
  if (!mark) return null;
  const now = middle(placeOf(chosen));
  const buttons = bar.querySelectorAll<HTMLElement>(":scope > button");
  const start = placeOf(buttons[0]).left;
  const last = placeOf(buttons[buttons.length - 1]);
  const end = last.left + last.width;
  // A line only gets longer. A block gets thinner with it
  const line = mark.offsetHeight < 5;
  return slideMark(mark, from, now, ({ x, width, stretch }) => {
    const longer = 1 + stretch * (line ? 0.15 : 0.3);
    const left = Math.max(start, x - (width * longer) / 2);
    const right = Math.min(end, x + (width * longer) / 2);
    const thin = line ? 1 : Math.min(1, 1 / longer);
    return `translateX(${(left + right) / 2 - now.x}px) scale(${(right - left) / now.width}, ${thin})`;
  });
}

/** One of a few. Tap a choice, or slide along the bar to it. */
export function FilterBar<T extends string>({
  label,
  options,
  value,
  onChange,
  children,
}: {
  label: string;
  options: Array<{ id: T; label: string }>;
  value: T;
  onChange: (id: T) => void;
  children?: ReactNode;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  const lastRef = useRef<HTMLElement | null>(null);
  /** Where the finger left the mark, for it to settle from */
  const heldRef = useRef<Place | null>(null);
  /** The mark's slide. Kept here because each choice draws a mark of its own */
  const slideRef = useRef<Slide | null>(null);
  useLayoutEffect(() => {
    const bar = barRef.current;
    const chosen = bar?.querySelector<HTMLElement>("[data-pressed]");
    if (!bar || !chosen) return;
    // Measured only now: the bar may have been in a closed sheet until this tap
    const from = lastRef.current;
    const last = heldRef.current ?? (from && placeOf(from));
    heldRef.current = null;
    lastRef.current = chosen;
    const now = placeOf(chosen);
    const underway = sliding(slideRef.current);
    slideRef.current?.clock.cancel();
    slideRef.current = null;
    // The mark slides over from the last choice. It's already in place on opening
    const slides = Boolean(last?.width) && (underway !== null || last?.left !== now.left) && !calm();
    bar.scrollTo({
      left: now.left - (bar.clientWidth - now.width) / 2,
      behavior: slides ? "smooth" : "auto",
    });
    if (slides && last) slideRef.current = settle(bar, chosen, underway ?? middle(last));
  }, [value]);

  // A bar that fits can be slid along. A longer one scrolls instead
  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    let width = bar.clientWidth;
    const measure = () => {
      bar.toggleAttribute("data-fits", bar.scrollWidth <= bar.clientWidth + 1);
      if (bar.clientWidth === width) return;
      width = bar.clientWidth;
      // In a narrower place the chosen one may have ended up out of sight
      const chosen = bar.querySelector<HTMLElement>("[data-pressed]");
      if (chosen) bar.scrollLeft = placeOf(chosen).left - (width - chosen.offsetWidth) / 2;
    };
    const watch = new ResizeObserver(measure);
    watch.observe(bar);
    for (const child of bar.children) watch.observe(child);
    return () => watch.disconnect();
  }, [options.length]);

  function startGlide(e: ReactPointerEvent<HTMLDivElement>) {
    const bar = barRef.current;
    const chosen = bar?.querySelector<HTMLElement>("[data-pressed]");
    const mark = chosen?.querySelector<HTMLElement>(".filter-mark");
    if (!bar || !chosen || !mark || !e.isPrimary || e.button || !bar.hasAttribute("data-fits"))
      return;
    const buttons = [...bar.querySelectorAll<HTMLElement>(":scope > button")];
    const { pointerId, clientX: startX } = e;
    const home = placeOf(chosen);
    let near: HTMLElement | null = null;
    let held = home;
    // Measured once as the slide begins. A bar that fits doesn't scroll
    let spots: Place[] = [];
    let edge = 0;

    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (!near && Math.abs(ev.clientX - startX) < 6) return;
      if (!near) {
        bar.setPointerCapture(pointerId);
        // From here the finger has it
        slideRef.current?.clock.cancel();
        slideRef.current = null;
        spots = buttons.map(placeOf);
        edge = bar.getBoundingClientRect().left + bar.clientLeft - bar.scrollLeft;
      }
      const x = ev.clientX - edge;
      const gap = (s: Place) => Math.abs(s.left + s.width / 2 - x);
      const spot = spots.reduce((a, b) => (gap(b) < gap(a) ? b : a));
      const next = buttons[spots.indexOf(spot)];
      if (next !== near) {
        near?.removeAttribute("data-near");
        next.setAttribute("data-near", "");
        near = next;
      }
      const { width } = spot;
      const end = spots.at(-1)!;
      const left = Math.max(
        spots[0].left,
        Math.min(end.left + end.width - width, x - width / 2)
      );
      held = { left, width };
      bar.setAttribute("data-gliding", "");
      mark.style.width = `${width}px`;
      mark.style.transform = `translateX(${left - home.left}px)`;
    };
    const stop = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      if (!near) return;
      near.removeAttribute("data-near");
      bar.removeAttribute("data-gliding");
      mark.removeAttribute("style");
      const picked = options[buttons.indexOf(near)];
      if (ev.type === "pointerup" && picked && near !== chosen) {
        heldRef.current = held;
        onChange(picked.id);
      } else slideRef.current = settle(bar, chosen, middle(held));
      swallowClick();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  }

  return (
    <div
      ref={barRef}
      className="filter-bar no-scrollbar relative"
      role="group"
      aria-label={label}
      onPointerDown={startGlide}
    >
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={o.id === value}
          data-pressed={o.id === value ? "" : undefined}
          onClick={() => onChange(o.id)}
        >
          {o.label}
          {o.id === value && <span className="filter-mark" />}
        </button>
      ))}
      {children}
    </div>
  );
}

/** The inked band at the top of every section but Plan and Reels. */
export function SectionHeader({
  title,
  tools,
  children,
}: {
  title: ReactNode;
  tools: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="guide-top cover-band winter">
      <div className="page-title">
        <h1 className="min-w-0 truncate">{title}</h1>
        <CoverFlag />
        <div className="tools">{tools}</div>
      </div>
      {children}
    </header>
  );
}
