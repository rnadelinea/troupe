"use client";

import { useEffect, useState } from "react";
import { Field, FIELD } from "@/components/Field";
import { ModalSheet } from "@/components/ModalSheet";
import { MAX_DAYS, withDates } from "@/lib/bookings";
import { formatDayShortDate } from "@/lib/trip-helpers";
import type { Trip } from "@/types/trip";

export function EditTripSheet({
  trip,
  onClose,
  onSave,
}: {
  trip: Trip | null;
  onClose: () => void;
  onSave: (title: string, startDate: string, dayCount: number) => void;
}) {
  const [title, setTitle] = useState("");
  const [start, setStart] = useState("");
  const [days, setDays] = useState("");
  useEffect(() => {
    if (!trip) return;
    setTitle(trip.title);
    setStart(trip.startDate);
    setDays(String(trip.days.length));
  }, [trip]);

  const count = Number(days);
  const next =
    trip && start && Number.isInteger(count) && count >= 1 && count <= MAX_DAYS
      ? withDates(trip, start, count)
      : null;
  const lost = trip && next ? trip.items.length - next.items.length : 0;
  const notes = [
    trip && next && (start !== trip.startDate || count !== trip.days.length)
      ? `${formatDayShortDate(next.startDate)} to ${formatDayShortDate(next.endDate)}.`
      : "",
    lost > 0 ? `This removes ${lost} ${lost === 1 ? "stop" : "stops"} on the days you’re cutting.` : "",
    trip?.details?.flights.length && start && start !== trip.startDate ? "Flights keep their own dates." : "",
  ].filter(Boolean);

  return (
    <ModalSheet
      open={Boolean(trip)}
      onClose={onClose}
      title="Edit trip"
      done={
        <button type="submit" form="trip-form" className="sheet-done">
          Save
        </button>
      }
    >
      <form
        id="trip-form"
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim() || !next) return;
          onSave(title.trim(), start, count);
          onClose();
        }}
      >
        <div className="slip">
          <Field label="Name">
            <input type="text" required className={FIELD} value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <div className="slip-row">
            <Field label="Starts">
              <input type="date" required className={FIELD} value={start} onChange={(e) => setStart(e.target.value)} />
            </Field>
            <Field label="Days">
              <input
                type="number"
                inputMode="numeric"
                required
                min="1"
                max={MAX_DAYS}
                className={`${FIELD} tabular-nums`}
                value={days}
                onChange={(e) => setDays(e.target.value)}
              />
            </Field>
          </div>
        </div>
        {notes.length > 0 && (
          <p role="status" className="px-1 text-sm text-muted">
            {notes.join(" ")}
          </p>
        )}
      </form>
    </ModalSheet>
  );
}
