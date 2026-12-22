"use client";

import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { ModalSheet } from "@/components/ModalSheet";
import { DELAYS, minutesIfToday, planDelay } from "@/lib/day-plan";
import { formatMinutesToTime } from "@/lib/travel";
import type { Trip, TripDay } from "@/types/trip";

interface RunningLateSheetProps {
  open: boolean;
  onClose: () => void;
  trip: Trip;
  day: TripDay;
  onApply: (startTimes: Map<string, number>, delayMinutes: number) => void;
}

export function RunningLateSheet({
  open,
  onClose,
  trip,
  day,
  onApply,
}: RunningLateSheetProps) {
  const [delay, setDelay] = useState(30);
  const [pinned, setPinned] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!open) return;
    setDelay(30);
    setPinned(new Set());
  }, [open, day.id]);

  const rows = open
    ? planDelay(trip, day, delay, pinned, minutesIfToday(day))
    : [];
  const moving = rows.filter((r) => r.moved);

  function togglePin(id: string) {
    setPinned((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title="Running late"
      subtitle={`Day ${day.dayNumber}: push back what's still ahead`}
    >
      <div className="space-y-3.5">
        <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="How late">
          {DELAYS.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={delay === m}
              onClick={() => setDelay(m)}
              className={`rounded-xl border py-2.5 text-xs font-bold transition ${
                delay === m
                  ? "border-accent bg-accent text-on-accent"
                  : "border-line bg-surface text-ink hover:border-accent"
              }`}
            >
              {m === 60 ? "1 hour" : `${m} min`}
            </button>
          ))}
        </div>

        {rows.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted">
            Nothing timed is left on this day.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {rows.map(({ item, startMinutes, moved, issue }) => (
              <li key={item.id} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-ink">
                    {item.title}
                  </p>
                  <p className="text-xs tabular-nums text-muted">
                    {moved && (
                      <s className="mr-1.5 text-hint">
                        {formatMinutesToTime(item.startMinutes)}
                      </s>
                    )}
                    {formatMinutesToTime(startMinutes)}
                  </p>
                  {issue && (
                    <p className="mt-0.5 flex items-start gap-1 text-xs font-semibold text-warning">
                      <AlertTriangle
                        className="mt-0.5 h-3 w-3 shrink-0"
                        aria-hidden="true"
                      />
                      <span>{issue}</span>
                    </p>
                  )}
                </div>
                <label className="inline-flex shrink-0 items-center gap-1.5 py-2 text-xs font-semibold text-muted">
                  <input
                    type="checkbox"
                    checked={pinned.has(item.id)}
                    onChange={() => togglePin(item.id)}
                    className="h-4 w-4 rounded accent-accent"
                  />
                  Keep time
                </label>
              </li>
            ))}
          </ul>
        )}

        <button
          type="button"
          disabled={moving.length === 0}
          onClick={() => {
            onApply(
              new Map(moving.map((r) => [r.item.id, r.startMinutes])),
              delay
            );
            onClose();
          }}
          className="w-full rounded-xl bg-accent py-2.5 text-sm font-semibold text-on-accent hover:bg-ink disabled:opacity-60"
        >
          Move {moving.length} {moving.length === 1 ? "stop" : "stops"}
        </button>
      </div>
    </ModalSheet>
  );
}
