"use client";

import { memo, useEffect, useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { BedDouble, Plane } from "@/components/icons";
import { calm, useDropZone } from "@/components/plan/drag";
import type { Trip } from "@/types/trip";

const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });
const spoken = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  month: "long",
  day: "numeric",
  timeZone: "UTC",
});
const at = (date: string) => new Date(`${date}T12:00:00Z`);

// A longer trip scrolls inside the calendar, so the day below stays in reach.
const MAX_ROWS = 4;

const STEP: Record<string, number> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -7,
  ArrowDown: 7,
};

interface DateGridProps {
  /** With its flights as stops */
  trip: Trip;
  activeDayId: string | null;
  onSelect: (dayId: string) => void;
}

export const DateGrid = memo(function DateGrid({ trip, activeDayId, onSelect }: DateGridProps) {
  const gridRef = useRef<HTMLDivElement>(null);
  const rows = Math.ceil(trip.days.length / 7);
  const long = rows > MAX_ROWS;

  // Sticky headers and scroll targets sit below the calendar, whatever its height
  useEffect(() => {
    document.documentElement.style.setProperty(
      "--weeks",
      String(Math.min(MAX_ROWS, rows))
    );
  }, [rows]);

  useEffect(() => {
    const grid = gridRef.current;
    const chosen = grid?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (long && grid && chosen) grid.scrollTop = chosen.offsetTop - grid.clientHeight / 2;
  }, [long, activeDayId]);

  const markRef = useRef<HTMLSpanElement>(null);
  /** Where the mark was last seen, for it to set off from */
  const fromRef = useRef<{ x: number; y: number } | null>(null);
  const active = trip.days.findIndex((d) => d.id === activeDayId);

  useLayoutEffect(() => {
    const mark = markRef.current;
    const from = fromRef.current;
    if (!mark) {
      fromRef.current = null;
      return;
    }
    const to = { x: mark.offsetLeft, y: mark.offsetTop };
    fromRef.current = to;
    if (from) travel(mark, from.x - to.x, from.y - to.y);
  }, [active]);

  /** Slide along the dates and the mark comes with the finger. Letting go picks the day. */
  function startGlide(e: ReactPointerEvent<HTMLDivElement>) {
    const grid = gridRef.current;
    const mark = markRef.current;
    if (!grid || !mark || !e.isPrimary || e.button) return;
    const { pointerId, clientX: startX, clientY: startY } = e;
    const buttons = [...grid.querySelectorAll<HTMLElement>("button")];
    let near: HTMLElement | null = null;
    let held = { x: 0, y: 0 };
    // Measured once as the slide begins. Nothing scrolls until it ends
    let centers: Array<{ x: number; y: number }> = [];

    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (!near) {
        const [dx, dy] = [Math.abs(ev.clientX - startX), Math.abs(ev.clientY - startY)];
        if (dx < 8 || dx < dy) return;
        grid.setPointerCapture(pointerId);
        centers = buttons.map((button) => {
          const r = button.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        });
        grid.setAttribute("data-gliding", "");
      }
      let best = Infinity;
      let next = buttons[active];
      let middle = { x: 0, y: 0 };
      buttons.forEach((button, i) => {
        const c = centers[i];
        const gap = Math.hypot(c.x - ev.clientX, c.y - ev.clientY);
        if (gap >= best) return;
        [best, next, middle] = [gap, button, c];
      });
      if (next !== near) {
        near?.removeAttribute("data-near");
        next.setAttribute("data-near", "");
        near = next;
      }
      const home = centers[active];
      // Leans toward the finger but keeps to the dates
      const lean = Math.max(-14, Math.min(14, ev.clientX - middle.x));
      held = {
        x: middle.x + lean - home.x,
        y: middle.y - home.y,
      };
      mark.style.transform = `translate(${held.x}px, ${held.y}px)`;
    };
    const stop = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      if (!near) return;
      near.removeAttribute("data-near");
      grid.removeAttribute("data-gliding");
      mark.style.removeProperty("transform");
      const picked = trip.days[buttons.indexOf(near)];
      if (ev.type === "pointerup" && picked && picked.id !== activeDayId) {
        fromRef.current = { x: mark.offsetLeft + held.x, y: mark.offsetTop + held.y };
        onSelect(picked.id);
      } else travel(mark, held.x, held.y);
      // The release isn't also a tap
      const swallow = (click: MouseEvent) => {
        click.stopPropagation();
        click.preventDefault();
      };
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, true));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  }

  function handleKeys(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
    const from = buttons.indexOf(e.target as HTMLButtonElement);
    const to =
      e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 : from + (STEP[e.key] ?? NaN);
    if (from < 0 || !buttons[to]) return;
    e.preventDefault();
    buttons[to].focus({ preventScroll: true });
    buttons[to].click();
  }

  return (
    <div
      ref={gridRef}
      className={`date-grid ${long ? "long" : ""}`}
      style={{ "--rows": rows } as React.CSSProperties}
      role="group"
      aria-label="Trip days"
      onKeyDown={handleKeys}
      onPointerDown={startGlide}
    >
      {active >= 0 && (
        <span
          ref={markRef}
          className="date-mark"
          style={{ gridArea: `${Math.floor(active / 7) + 2} / ${(active % 7) + 1} / span 1 / span 1` }}
        />
      )}
      {Array.from({ length: 7 }, (_, i) => trip.days[i]).map((d, i) => (
        <span key={d?.id ?? i} className="weekday" aria-hidden="true">
          {d ? weekday.format(at(d.date)) : ""}
        </span>
      ))}
      {trip.days.map((day, i) => {
        const stops = trip.items.filter((i) => i.dayId === day.id);
        const count = stops.length;
        const flies = stops.some((s) => s.flightPart === "fly");
        const hotel = stops.some((s) => s.stay);
        const name = `${spoken.format(at(day.date))}, ${day.city}${
          count ? `, ${count} ${count === 1 ? "stop" : "stops"}` : ""
        }${flies ? ", flight" : ""}${hotel ? ", hotel check-in or check-out" : ""}`;
        return (
          <DateButton
            key={day.id}
            trip={trip}
            dayId={day.id}
            aria-pressed={i === active}
            aria-label={name}
            title={name}
            onClick={() => onSelect(day.id)}
          >
            <span className="date-number">{at(day.date).getUTCDate()}</span>
            {count > 0 && (
              <span className="date-dots" aria-hidden="true">
                {flies && <Plane />}
                {hotel && <BedDouble />}
                {!flies && !hotel && <i />}
              </span>
            )}
          </DateButton>
        );
      })}
    </div>
  );
});

/** Runs the mark in from (x, y), stretching along the week as it goes. */
function travel(mark: HTMLElement, x: number, y: number) {
  if ((!x && !y) || calm()) return;
  const stretch = y ? 1 : 1 + Math.min(0.45, Math.abs(x) / 260);
  mark.animate(
    [
      { transform: `translate(${x}px, ${y}px)` },
      { transform: `translate(${x * 0.35}px, ${y * 0.35}px) scale(${stretch}, ${2 - Math.max(1, stretch ** 0.4)})`, offset: 0.35 },
      { transform: `translate(${x * -0.03}px, ${y * -0.03}px)`, offset: 0.75 },
      { transform: "none" },
    ],
    { duration: 340, easing: "ease-out" }
  );
}

/** A stop dropped on a date keeps its time. */
function DateButton({
  trip,
  dayId,
  ...props
}: { trip: Trip; dayId: string } & React.ComponentProps<"button">) {
  const zone = `date-${dayId}`;
  const over = useDropZone(zone, ({ payload }) => ({
    key: zone,
    dayId,
    same:
      payload.kind === "stop" && trip.items.find((i) => i.id === payload.id)?.dayId === dayId,
  }));
  return (
    <button
      type="button"
      className="date-button"
      data-drop={zone}
      data-over={over ? "" : undefined}
      {...props}
    />
  );
}
