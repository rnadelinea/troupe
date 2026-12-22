"use client";

import { useEffect, useRef } from "react";
import { useDropZone } from "@/components/plan/drag";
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
  trip: Trip;
  activeDayId: string | null;
  onSelect: (dayId: string) => void;
}

export function DateGrid({ trip, activeDayId, onSelect }: DateGridProps) {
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
    >
      {Array.from({ length: 7 }, (_, i) => trip.days[i]).map((d, i) => (
        <span key={d?.id ?? i} className="weekday" aria-hidden="true">
          {d ? weekday.format(at(d.date)) : ""}
        </span>
      ))}
      {trip.days.map((day) => {
        const count = trip.items.filter((i) => i.dayId === day.id).length;
        const active = day.id === activeDayId;
        const name = `${spoken.format(at(day.date))}, ${day.city}${
          count ? `, ${count} ${count === 1 ? "stop" : "stops"}` : ""
        }`;
        return (
          <DateButton
            key={day.id}
            trip={trip}
            dayId={day.id}
            aria-pressed={active}
            aria-label={name}
            title={name}
            onClick={() => onSelect(day.id)}
          >
            {active && <span className="date-disc" />}
            <span className="date-number">{at(day.date).getUTCDate()}</span>
            {count > 0 && (
              <span className="date-dots" aria-hidden="true">
                {Array.from({ length: Math.min(3, count) }, (_, i) => (
                  <i key={i} />
                ))}
              </span>
            )}
          </DateButton>
        );
      })}
    </div>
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
