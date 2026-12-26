"use client";

import { useEffect, useRef } from "react";
import { formatDayShortDate, formatDayWeekday } from "@/lib/trip-helpers";
import type { TripDay } from "@/types/trip";

interface DayStripProps {
  days: TripDay[];
  dayId: string;
  onSelect: (dayId: string) => void;
  disabled?: boolean;
}

/** Every trip day in one row that scrolls sideways, opened at the chosen day. */
export function DayStrip({ days, dayId, onSelect, disabled }: DayStripProps) {
  const rowRef = useRef<HTMLDivElement>(null);
  const centredRef = useRef(false);

  // Centres the chosen day once, when the sheet has opened and the day is known
  useEffect(() => {
    const row = rowRef.current;
    if (!row || centredRef.current) return;
    const observer = new ResizeObserver(() => {
      const chosen = row.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (!row.clientWidth || !chosen) return;
      observer.disconnect();
      centredRef.current = true;
      const by =
        chosen.getBoundingClientRect().left - row.getBoundingClientRect().left;
      row.scrollLeft += by - (row.clientWidth - chosen.offsetWidth) / 2;
    });
    observer.observe(row);
    return () => observer.disconnect();
  }, [dayId]);

  return (
    <div className="day-strip no-scrollbar" ref={rowRef} role="group" aria-label="Day">
      {days.map((d) => (
        <button
          key={d.id}
          type="button"
          disabled={disabled || (d.locked && d.id !== dayId)}
          aria-pressed={d.id === dayId}
          aria-label={`${formatDayWeekday(d.date)}, ${formatDayShortDate(d.date)}, ${d.city}${d.locked ? ", locked" : ""}`}
          onClick={() => onSelect(d.id)}
        >
          <small>{formatDayWeekday(d.date)}</small>
          {Number(d.date.slice(-2))}
        </button>
      ))}
    </div>
  );
}
