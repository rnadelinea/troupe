"use client";

import { useDraftField } from "@/lib/use-draft";
import { Field, FIELD } from "@/components/Field";
import { ModalSheet } from "@/components/ModalSheet";
import { MAX_DAYS, withDates } from "@/lib/bookings";
import { formatDayShortDate } from "@/lib/trip-helpers";
import { tripRoute } from "@/lib/trip-route";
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
  const [title, setTitle, renamed] = useDraftField(trip?.id, trip?.title ?? "");
  const [start, setStart, moved] = useDraftField(trip?.id, trip?.startDate ?? "");
  const [days, setDays, resized] = useDraftField(trip?.id, String(trip?.days.length ?? ""));
  const dirty = renamed || moved || resized;

  const count = Number(days);
  const next =
    trip && /^\d{4}-\d{2}-\d{2}$/.test(start) && Number.isInteger(count) && count >= 1 && count <= MAX_DAYS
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
      dirty={dirty}
      done={
        <button type="submit" form="trip-form" className="sheet-done" disabled={!title.trim() || !next}>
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
          if (dirty) onSave(title.trim(), start, count);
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
          {trip && tripRoute(trip) && (
            <div className="cell">
              <span className="cell-label">Cities</span>
              <span className="ml-auto min-w-0 py-2 text-right text-muted">{tripRoute(trip)}</span>
            </div>
          )}
        </div>
        <p className="px-1 text-sm text-muted">To change a city, tap the day’s name in Plan.</p>
        {notes.length > 0 && (
          <p role="status" className="px-1 text-sm text-muted">
            {notes.join(" ")}
          </p>
        )}
      </form>
    </ModalSheet>
  );
}
