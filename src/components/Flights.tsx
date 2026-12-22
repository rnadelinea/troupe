"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Trash2 } from "lucide-react";
import { Field, FIELD } from "@/components/Field";
import { ImageAttachmentsPanel } from "@/components/ImageAttachmentsPanel";
import { ModalSheet } from "@/components/ModalSheet";
import { IconButton } from "@/components/Shell";
import { AIRLINE_NAMES, airlineOf } from "@/lib/brands";
import { toMinutes } from "@/lib/day-plan";
import { zonedInstant, zoneForAirport } from "@/lib/timezones";
import { formatDuration } from "@/lib/travel";
import { formatDayShortDate, formatDayWeekday } from "@/lib/trip-helpers";
import type { FlightDetail, ImageAttachment, Trip } from "@/types/trip";

const LEGS = ["Outbound", "Return", "Connecting", "Domestic"];

/** Both times are local, so the airports' time zones decide how long the flight is. */
function timeInAir(flight: FlightDetail): { label: string; nextDay: boolean } {
  const from = zoneForAirport(flight.fromCode);
  const to = zoneForAirport(flight.toCode);
  if (!from || !to || !flight.departTime || !flight.arriveTime) {
    return { label: "", nextDay: false };
  }
  const left = zonedInstant(flight.date, toMinutes(flight.departTime), from);
  const landed = zonedInstant(flight.date, toMinutes(flight.arriveTime), to);
  let minutes = Math.round((landed.getTime() - left.getTime()) / 60_000);
  const nextDay = minutes <= 0;
  if (nextDay) minutes += 1440;
  return { label: formatDuration(minutes), nextDay };
}

function BookingCode({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <button
      type="button"
      className="booking-ref"
      title="Copy booking code"
      onClick={() =>
        void navigator.clipboard?.writeText(value).then(
          () => setCopied(true),
          () => {}
        )
      }
    >
      <small role="status">{copied ? "Copied" : "Booking code"}</small>
      <b>
        {value}
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      </b>
    </button>
  );
}

export function FlightTicket({
  flight,
  trip,
  firebaseUid,
  currentUserId,
  onEdit,
  onUpdateAttachments,
}: {
  flight: FlightDetail;
  trip: Trip;
  firebaseUid: string | null;
  currentUserId: string;
  onEdit: () => void;
  onUpdateAttachments: (attachments: ImageAttachment[], addedLabel?: string) => void;
}) {
  const airline = airlineOf(flight.flightNumber, flight.airline);
  const air = timeInAir(flight);
  const route = `${flight.fromCode} to ${flight.toCode}`;
  return (
    <article className="booking booking-flight" aria-label={`${airline.name}, ${route}`}>
      <header>
        {airline.logo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            className={`airline airline-${airline.id}`}
            src={airline.logo}
            alt={airline.name}
          />
        ) : (
          <h4>{airline.name || "Flight"}</h4>
        )}
        <span className="flight-date">
          <b>
            {formatDayWeekday(flight.date)}, {formatDayShortDate(flight.date)}
          </b>
          {flight.flightNumber && <small>{flight.flightNumber}</small>}
        </span>
      </header>
      <div className="route">
        <div className="airport">
          <b>{flight.fromCode}</b>
          <time>{flight.departTime}</time>
        </div>
        <span className="flight-path">{air.label}</span>
        <div className="airport">
          <b>{flight.toCode}</b>
          <time>
            {flight.arriveTime}
            {air.nextDay && <small> +1 day</small>}
          </time>
        </div>
      </div>
      {(flight.terminal || flight.notes) && (
        <p className="booking-note">
          {[flight.terminal, flight.notes].filter(Boolean).join("\n")}
        </p>
      )}
      {Boolean(flight.attachments?.length) && (
        <div className="mt-3">
          <ImageAttachmentsPanel
            tripId={trip.id}
            firebaseUid={firebaseUid}
            currentUserId={currentUserId}
            attachments={flight.attachments!}
            maxImages={0}
            compact
            onChange={onUpdateAttachments}
          />
        </div>
      )}
      <footer>
        {flight.bookingRef && <BookingCode value={flight.bookingRef} />}
        <div className="booking-actions">
          <button type="button" aria-haspopup="dialog" aria-label={`Edit ${route}`} onClick={onEdit}>
            Edit
          </button>
        </div>
      </footer>
    </article>
  );
}

const blank = (date: string): Partial<FlightDetail> => ({
  label: "Outbound",
  date,
  departTime: "08:00",
  arriveTime: "13:00",
});

/** Adds a flight, or edits the one it is given. */
export function FlightSheet({
  open,
  flight,
  trip,
  firebaseUid,
  currentUserId,
  onClose,
  onSave,
  onRemove,
  onUpdateAttachments,
}: {
  open: boolean;
  flight: FlightDetail | null;
  trip: Trip;
  firebaseUid: string | null;
  currentUserId: string;
  onClose: () => void;
  onSave: (flight: FlightDetail) => void;
  onRemove: (flight: FlightDetail) => void;
  onUpdateAttachments: (
    flightId: string,
    attachments: ImageAttachment[],
    addedLabel?: string
  ) => void;
}) {
  const [draft, setDraft] = useState<Partial<FlightDetail>>(blank(trip.startDate));
  const flightId = flight?.id;
  useEffect(() => {
    if (open) setDraft(flight ?? blank(trip.startDate));
    // Refill only when another flight opens, not when its photos change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, flightId]);

  const input = (key: keyof FlightDetail) => ({
    className: FIELD,
    value: (draft[key] as string | undefined) ?? "",
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setDraft((d) => ({ ...d, [key]: e.target.value })),
  });
  const text = (key: keyof FlightDetail) => ((draft[key] as string | undefined) ?? "").trim();

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const flightNumber = text("flightNumber").toUpperCase();
    onSave({
      id: flight?.id ?? `flt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      label: text("label") || "Flight",
      airline: text("airline") || airlineOf(flightNumber, "").name || "Flight",
      flightNumber,
      fromCode: text("fromCode").toUpperCase(),
      toCode: text("toCode").toUpperCase(),
      date: text("date"),
      departTime: text("departTime"),
      arriveTime: text("arriveTime"),
      bookingRef: text("bookingRef").toUpperCase() || undefined,
      terminal: text("terminal") || undefined,
      notes: text("notes") || undefined,
      attachments: flight?.attachments,
      addedBy: flight?.addedBy ?? currentUserId,
      addedAt: flight?.addedAt ?? new Date().toISOString(),
    });
    onClose();
  }

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title={flight ? "Edit flight" : "Add a flight"}
      footer={
        <>
          {flight && (
            <IconButton
              icon={Trash2}
              label="Remove flight"
              onClick={() => {
                onRemove(flight);
                onClose();
              }}
            />
          )}
          <button type="submit" form="flight-form" className="primary flex-1">
            Save
          </button>
        </>
      }
    >
      <form id="flight-form" onSubmit={handleSubmit} className="grid grid-cols-2 gap-3">
        <Field label="Flight number">
          <input type="text" placeholder="5J 5054" autoCapitalize="characters" {...input("flightNumber")} />
        </Field>
        <Field label="Airline">
          <input type="text" list="airline-names" {...input("airline")} />
          <datalist id="airline-names">
            {AIRLINE_NAMES.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </Field>
        <Field label="From">
          <input type="text" required maxLength={5} placeholder="MNL" autoCapitalize="characters" {...input("fromCode")} />
        </Field>
        <Field label="To">
          <input type="text" required maxLength={5} placeholder="KIX" autoCapitalize="characters" {...input("toCode")} />
        </Field>
        <Field label="Date">
          <input type="date" required {...input("date")} />
        </Field>
        <Field label="Leg">
          <select {...input("label")}>
            {[...new Set([...LEGS, draft.label ?? "Outbound"])].map((leg) => (
              <option key={leg}>{leg}</option>
            ))}
          </select>
        </Field>
        <Field label="Departs">
          <input type="time" required {...input("departTime")} />
        </Field>
        <Field label="Arrives">
          <input type="time" required {...input("arriveTime")} />
        </Field>
        <Field label="Booking code">
          <input type="text" autoCapitalize="characters" {...input("bookingRef")} />
        </Field>
        <Field label="Terminal">
          <input type="text" {...input("terminal")} />
        </Field>
        <Field label="Notes" className="col-span-2">
          <textarea rows={2} {...input("notes")} />
        </Field>
        {flight && (
          <div className="col-span-2">
            <ImageAttachmentsPanel
              tripId={trip.id}
              firebaseUid={firebaseUid}
              currentUserId={currentUserId}
              attachments={flight.attachments ?? []}
              compact
              uploadButtonLabel="Add boarding pass"
              onChange={(next, addedLabel) => onUpdateAttachments(flight.id, next, addedLabel)}
            />
          </div>
        )}
      </form>
    </ModalSheet>
  );
}
