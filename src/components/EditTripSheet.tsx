"use client";

import { useEffect, useState } from "react";
import { Field, FIELD } from "@/components/Field";
import { ModalSheet } from "@/components/ModalSheet";
import type { Trip } from "@/types/trip";

export function EditTripSheet({
  trip,
  onClose,
  onSave,
}: {
  trip: Trip | null;
  onClose: () => void;
  onSave: (title: string, startDate: string) => void;
}) {
  const [title, setTitle] = useState("");
  const [start, setStart] = useState("");
  useEffect(() => {
    if (!trip) return;
    setTitle(trip.title);
    setStart(trip.startDate);
  }, [trip]);

  return (
    <ModalSheet
      open={Boolean(trip)}
      onClose={onClose}
      title="Edit trip"
      footer={
        <button type="submit" form="trip-form" className="primary flex-1">
          Save
        </button>
      }
    >
      <form
        id="trip-form"
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim() || !start) return;
          onSave(title.trim(), start);
          onClose();
        }}
      >
        <Field label="Name">
          <input type="text" required className={FIELD} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="Starts">
          <input type="date" required className={FIELD} value={start} onChange={(e) => setStart(e.target.value)} />
        </Field>
        {trip && start && start !== trip.startDate && (
          <p className="text-sm text-muted">Every day moves with it. Flights keep their dates.</p>
        )}
      </form>
    </ModalSheet>
  );
}
