"use client";

import { useDraftField } from "@/lib/use-draft";
import { Field, FIELD } from "@/components/Field";
import { LockSetting } from "@/components/Lock";
import { ModalSheet } from "@/components/ModalSheet";
import { useCanEdit } from "@/lib/can-edit";
import { DEFAULT_WALK_MINUTES } from "@/lib/day-plan";
import { formatDayShortDate, formatDayWeekday } from "@/lib/trip-helpers";
import type { TripDay } from "@/types/trip";

interface DayEditorSheetProps {
  day: TripDay | null;
  removed?: boolean;
  onClose: () => void;
  onSave: (day: TripDay) => void;
}

export function DayEditorSheet({ day, removed, onClose, onSave }: DayEditorSheetProps) {
  const canEdit = useCanEdit();
  const [city, setCity, cityChanged] = useDraftField(day?.id, day?.city ?? "");
  const [transfer, setTransfer, transferChanged] = useDraftField(day?.id, day?.transferToCity ?? "");
  const [notes, setNotes, notesChanged] = useDraftField(day?.id, day?.notes ?? "");
  const [trainTime, setTrainTime, timeChanged] = useDraftField(day?.id, day?.lastTrain?.time ?? "");
  const [trainWalk, setTrainWalk, walkChanged] = useDraftField(day?.id, day?.lastTrain?.walkMinutes ?? DEFAULT_WALK_MINUTES);
  const [trainFrom, setTrainFrom, fromChanged] = useDraftField(day?.id, day?.lastTrain?.from ?? "");
  const [locked, setLocked, lockChanged] = useDraftField(day?.id, Boolean(day?.locked));
  const dirty = lockChanged || cityChanged || transferChanged || notesChanged || timeChanged || walkChanged || fromChanged;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit || !day || removed) return;
    if (!dirty) return onClose();
    onSave({
      ...day,
      city: city.trim() || day.city,
      transferToCity: transfer.trim() || undefined,
      locked: locked || undefined,
      notes: notesChanged ? notes.trim() || undefined : day.notes,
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
      dirty={canEdit && dirty}
      notice={removed && "This day was removed. You can still copy your notes."}
      title={day ? `${formatDayWeekday(day.date)}, ${formatDayShortDate(day.date)}` : "Edit day"}
      done={canEdit ? (
        <button type="submit" form="day-editor" className="sheet-done" disabled={removed}>
          Save
        </button>
      ) : undefined}
    >
      <form id="day-editor" onSubmit={handleSubmit}>
        <fieldset disabled={!canEdit} className="space-y-3">
        <div className="slip">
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
        </div>
        <div className="slip">
          <LockSetting label="Lock day" locked={locked} onChange={setLocked} />
        </div>
        </fieldset>
      </form>
    </ModalSheet>
  );
}
