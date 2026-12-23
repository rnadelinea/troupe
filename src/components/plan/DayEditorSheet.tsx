"use client";

import { useEffect, useState } from "react";
import { Field, FIELD } from "@/components/Field";
import { ModalSheet } from "@/components/ModalSheet";
import { DEFAULT_WALK_MINUTES } from "@/lib/day-plan";
import { formatDayShortDate, formatDayWeekday } from "@/lib/trip-helpers";
import type { TripDay } from "@/types/trip";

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
      done={
        <button type="submit" form="day-editor" className="sheet-done">
          Save
        </button>
      }
    >
      <form id="day-editor" onSubmit={handleSubmit} className="slip">
        <div className="slip-row">
          <Field label="City">
            <input
              type="text"
              required
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className={FIELD}
            />
          </Field>
          <Field label="Next city">
            <input
              type="text"
              value={transfer}
              onChange={(e) => setTransfer(e.target.value)}
              placeholder="Optional"
              className={FIELD}
            />
          </Field>
        </div>
        <Field label="Notes">
          <textarea
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Check-out time, tickets, reminders…"
            className={FIELD}
          />
        </Field>
        <Field label="Last train">
          <input
            type="time"
            value={trainTime}
            onChange={(e) => setTrainTime(e.target.value)}
            className={FIELD}
          />
        </Field>
        <Field label="Leaves from">
          <input
            type="text"
            value={trainFrom}
            onChange={(e) => setTrainFrom(e.target.value)}
            placeholder="Station name"
            className={FIELD}
          />
        </Field>
        <Field label="Walk to station">
          <select
            value={trainWalk}
            onChange={(e) => setTrainWalk(Number(e.target.value))}
            className={FIELD}
          >
            {[5, 10, 15, 20, 30, 45, 60, 90].map((m) => (
              <option key={m} value={m}>
                {m} min
              </option>
            ))}
          </select>
        </Field>
      </form>
    </ModalSheet>
  );
}
