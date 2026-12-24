"use client";

import { useEffect, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { Trash2 } from "@/components/icons";
import { DayStrip } from "@/components/DayStrip";
import { ModalSheet } from "@/components/ModalSheet";
import { formatDuration, formatMinutesToTime } from "@/lib/travel";
import type { ItineraryItem, TripDay } from "@/types/trip";

const STEP = 15;
const LATEST = 24 * 60 - STEP;

interface StopsSheetProps {
  open: boolean;
  onClose: () => void;
  stops: ItineraryItem[];
  days: TripDay[];
  dayId: string;
  onMove: (ids: string[], dayId: string, shift: number) => void;
  onRemove: (ids: string[]) => void;
}

/** Changes every circled stop at once */
export function StopsSheet({ open, onClose, stops, days, dayId, onMove, onRemove }: StopsSheetProps) {
  const [toDay, setToDay] = useState(dayId);
  const [shift, setShift] = useState(0);
  useEffect(() => {
    if (!open) return;
    setToDay(dayId);
    setShift(0);
  }, [open, dayId]);

  const ids = stops.map((s) => s.id);
  const starts = stops.filter((s) => !s.isAllDay).map((s) => s.startMinutes);
  const canShift = (by: number) =>
    starts.length > 0 && Math.min(...starts) + by >= 0 && Math.max(...starts) + by <= LATEST;
  const count = `${stops.length} ${stops.length === 1 ? "stop" : "stops"}`;

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title={count}
      cover={<DayStrip days={days} dayId={toDay} onSelect={setToDay} />}
      done={
        <button
          type="button"
          className="sheet-done"
          disabled={!shift && toDay === dayId}
          onClick={() => {
            onMove(ids, toDay, shift);
            onClose();
          }}
        >
          Save
        </button>
      }
    >
      <div className="space-y-3">
        {starts.length > 0 && (
          <div className="slip">
            <div className="slip-line">
              <span aria-live="polite">
                {shift ? `${formatDuration(Math.abs(shift))} ${shift < 0 ? "earlier" : "later"}` : "Same time"}
              </span>
              <span className="flex">
                <button type="button" className="icon-button" aria-label="15 minutes earlier"
                  disabled={!canShift(shift - STEP)} onClick={() => setShift(shift - STEP)}>
                  <Minus aria-hidden="true" />
                </button>
                <button type="button" className="icon-button" aria-label="15 minutes later"
                  disabled={!canShift(shift + STEP)} onClick={() => setShift(shift + STEP)}>
                  <Plus aria-hidden="true" />
                </button>
              </span>
            </div>
          </div>
        )}
        <ul className="slip">
          {stops.map((stop) => (
            <li key={stop.id} className="slip-line">
              <span className="min-w-0 truncate">{stop.title}</span>
              {!stop.isAllDay && (
                <time className="shrink-0 tabular-nums text-muted">
                  {formatMinutesToTime(stop.startMinutes + shift)}
                </time>
              )}
            </li>
          ))}
        </ul>
        <div className="slip">
          <button
            type="button"
            className="sheet-row sheet-remove"
            onClick={() => {
              onRemove(ids);
              onClose();
            }}
          >
            <Trash2 aria-hidden="true" />
            Remove {count}
          </button>
        </div>
      </div>
    </ModalSheet>
  );
}
