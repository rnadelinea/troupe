"use client";

import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { FilterBar } from "@/components/Shell";
import { ModalSheet } from "@/components/ModalSheet";
import { DELAYS, minutesIfToday, planDelay } from "@/lib/day-plan";
import { formatDuration, formatMinutesToTime } from "@/lib/travel";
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
      cover={
        <FilterBar
          label="How late"
          options={DELAYS.map((m) => ({ id: `${m}`, label: formatDuration(m) }))}
          value={`${delay}`}
          onChange={(m) => setDelay(Number(m))}
        />
      }
      done={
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
          className="sheet-done"
        >
          Move {moving.length} {moving.length === 1 ? "stop" : "stops"}
        </button>
      }
    >
      <>
        {rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">
            No stops left today
          </p>
        ) : (
          <ul className="slip">
            {rows.map(({ item, startMinutes, moved, issue }) => (
              <li key={item.id} className="slip-line">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">
                    {item.title}
                  </p>
                  <p className="text-sm font-normal tabular-nums text-muted">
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
                <label className="inline-flex shrink-0 items-center gap-2 py-3 text-sm font-medium text-muted">
                  <input
                    type="checkbox"
                    checked={pinned.has(item.id) || Boolean(item.locked)}
                    disabled={item.locked}
                    onChange={() => togglePin(item.id)}
                    className="h-4 w-4 rounded accent-accent"
                  />
                  {item.locked ? "Locked" : "Keep time"}
                </label>
              </li>
            ))}
          </ul>
        )}
      </>
    </ModalSheet>
  );
}
