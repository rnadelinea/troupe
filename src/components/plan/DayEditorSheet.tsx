"use client";

import { useEffect, useState } from "react";
import { ModalSheet } from "@/components/ModalSheet";
import { DEFAULT_WALK_MINUTES } from "@/lib/day-plan";
import { formatDayShortDate, formatDayWeekday } from "@/lib/trip-helpers";
import type { TripDay } from "@/types/trip";

const FIELD =
  "w-full rounded-lg border border-transparent bg-wash px-3 py-2.5 text-base outline-none focus:border-accent";

interface DayEditorSheetProps {
  day: TripDay | null;
  onClose: () => void;
  onSave: (day: TripDay) => void;
}

export function DayEditorSheet({ day, onClose, onSave }: DayEditorSheetProps) {
  const [city, setCity] = useState("");
  const [transfer, setTransfer] = useState("");
  const [notes, setNotes] = useState("");
  const [trainTime, setTrainTime] = useState("");
  const [trainWalk, setTrainWalk] = useState(DEFAULT_WALK_MINUTES);
  const [trainFrom, setTrainFrom] = useState("");

  useEffect(() => {
    if (!day) return;
    setCity(day.city);
    setTransfer(day.transferToCity ?? "");
    setNotes(day.notes ?? "");
    setTrainTime(day.lastTrain?.time ?? "");
    setTrainWalk(day.lastTrain?.walkMinutes ?? DEFAULT_WALK_MINUTES);
    setTrainFrom(day.lastTrain?.from ?? "");
  }, [day]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!day) return;
    onSave({
      ...day,
      city: city.trim() || day.city,
      transferToCity: transfer.trim() || undefined,
      notes: notes.trim() || undefined,
      lastTrain: trainTime
        ? {
            time: trainTime,
            walkMinutes: trainWalk,
            from: trainFrom.trim() || undefined,
          }
        : undefined,
    });
    onClose();
  }

  return (
    <ModalSheet
      open={Boolean(day)}
      onClose={onClose}
      title={day ? `${formatDayWeekday(day.date)}, ${formatDayShortDate(day.date)}` : "Edit day"}
      footer={
        <button type="submit" form="day-editor" className="primary flex-1">
          Save
        </button>
      }
    >
      <form id="day-editor" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1.5 text-sm font-semibold">
            <span>City</span>
            <input
              type="text"
              required
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className={FIELD}
            />
          </label>
          <label className="space-y-1.5 text-sm font-semibold">
            <span>Travel on to</span>
            <input
              type="text"
              value={transfer}
              onChange={(e) => setTransfer(e.target.value)}
              placeholder="Optional"
              className={FIELD}
            />
          </label>
        </div>
        <label className="block space-y-1.5 text-sm font-semibold">
          <span>Note</span>
          <textarea
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Check-out time, tickets, reminders…"
            className={FIELD}
          />
        </label>
        <fieldset className="space-y-1.5">
          <legend className="mb-1.5 text-sm font-semibold">Last train home</legend>
          <div className="grid grid-cols-2 gap-3">
            <input
              type="time"
              aria-label="Last train departs"
              value={trainTime}
              onChange={(e) => setTrainTime(e.target.value)}
              className={FIELD}
            />
            <select
              aria-label="Time needed to reach the station"
              value={trainWalk}
              onChange={(e) => setTrainWalk(Number(e.target.value))}
              className={FIELD}
            >
              {[5, 10, 15, 20, 30, 45, 60, 90].map((m) => (
                <option key={m} value={m}>
                  {m} min away
                </option>
              ))}
            </select>
            <input
              type="text"
              aria-label="Station the last train leaves from"
              value={trainFrom}
              onChange={(e) => setTrainFrom(e.target.value)}
              placeholder="Station"
              className={`col-span-2 ${FIELD}`}
            />
          </div>
        </fieldset>
      </form>
    </ModalSheet>
  );
}
