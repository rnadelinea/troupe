"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, Copy, Loader2 } from "lucide-react";
import { Plane } from "@/components/icons";
import { Field, FIELD } from "@/components/Field";
import { ImageAttachmentsPanel } from "@/components/ImageAttachmentsPanel";
import { ModalSheet } from "@/components/ModalSheet";
import { TicketReader } from "@/components/TicketReader";
import { scanTicket } from "@/lib/scan";
import { fillBlanks, missingFrom, pickFlight, savedFlight, updateFromPass, type FoundFlight } from "@/lib/ticket";
import { AIRLINE_NAMES, airlineOf } from "@/lib/brands";
import { timeInAir } from "@/lib/flights";
import { formatDayShortDate, formatDayWeekday } from "@/lib/trip-helpers";
import { airportStep } from "@/lib/bookings";
import { formatDuration } from "@/lib/travel";
import { savedCurrency, SUPPORTED_CURRENCIES } from "@/lib/currency";
import type { CurrencyCode, FlightDetail, ImageAttachment, Trip } from "@/types/trip";

const LEGS = ["Outbound", "Return", "Connecting", "Domestic"];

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
      <span className="sr-only" role="status">{copied ? "Copied" : "Booking code"}</span>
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
      {/* The whole ticket opens it. What's inside stays above */}
      <button type="button" className="ticket-open" aria-haspopup="dialog" aria-label={`Edit ${route}`} onClick={onEdit} />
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
        <span className="flight-path">
          {air.label}
          <i aria-hidden="true">
            <Plane />
          </i>
        </span>
        <div className="airport">
          <b>{flight.toCode}</b>
          <time>
            {flight.arriveTime}
            {air.nextDay && <small aria-label="the next day">+1</small>}
          </time>
        </div>
      </div>
      {/* Two lines of it. The rest is in the sheet the ticket opens */}
      {flight.notes && <p className="booking-note">{flight.notes}</p>}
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
      {(flight.terminal || flight.bookingRef) && (
        <footer>
          <span className="ticket-gate">{flight.terminal}</span>
          {flight.bookingRef && <BookingCode value={flight.bookingRef} />}
        </footer>
      )}
    </article>
  );
}

const blank = (date: string): Partial<FlightDetail> => ({
  label: "Outbound",
  date,
});

/** What a ticket says as a draft: the flight already in the trip if it is there, or a new one. */
function draftOf(found: FoundFlight, trip: Trip): Partial<FlightDetail> & FoundFlight {
  const flights = trip.details?.flights ?? [];
  const saved = savedFlight(found, flights);
  if (saved) {
    return {
      ...saved,
      ...found,
      airline: saved.airline || found.airline,
      bookingRef: found.bookingRef ?? saved.bookingRef,
    };
  }
  const goesBack = flights.some(
    (f) => f.fromCode === found.toCode && Boolean(found.date) && f.date < found.date!
  );
  return { label: goesBack ? "Return" : "Outbound", ...found };
}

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
  const [draft, setDraft] = useState<Partial<FlightDetail> & FoundFlight>(blank(trip.startDate));
  const [fare, setFare] = useState("");
  const [currency, setCurrency] = useState<CurrencyCode>("PHP");
  const [scan, setScan] = useState<{ next?: FoundFlight; missing: string[] } | null>(null);
  const [pass, setPass] = useState<{ flightId: string; text?: string; isProblem?: boolean } | null>(null);
  const flightId = flight?.id;
  // Reading a pass takes a few seconds, and the trip may change or the sheet close meanwhile
  const latest = useRef({ trip, onSave });
  useLayoutEffect(() => {
    latest.current = { trip, onSave };
  });
  useEffect(() => {
    if (open) {
      setPass((p) => (p && !p.text && p.flightId === flightId ? p : null));
      setDraft(flight ?? blank(trip.startDate));
      setFare(flight?.fare ? String(flight.fare.amount) : "");
      setCurrency(flight?.fare?.currency ?? savedCurrency() ?? "PHP");
      setScan(null);
    }
    // Refill only when another flight opens, not when its photos change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, flightId]);

  const input = (key: keyof FlightDetail) => ({
    className: FIELD,
    value: (draft[key] as string | undefined) ?? "",
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setDraft((d) => ({ ...d, [key]: e.target.value })),
  });
  const value = (key: keyof FlightDetail) => ((draft[key] as string | undefined) ?? "").trim();

  const airportField = (part: "in" | "out", label: string, lengths: number[]) => {
    const { minutes } = airportStep(trip, {
      id: "",
      fromCode: "",
      toCode: "",
      ...draft,
      // The usual still shows before the times are in
      departTime: draft.departTime || "12:00",
      arriveTime: draft.arriveTime || "15:00",
    } as FlightDetail, part);
    return (
      <Field label={label}>
        <select
          value={minutes}
          onChange={(e) => {
            const next = Number(e.target.value);
            setDraft((d) => ({
              ...d,
              airport: { ...d.airport, [part]: { offset: part === "in" ? -next : 0, minutes: next } },
            }));
          }}
        >
          {[...new Set([0, ...lengths, minutes])]
            .sort((a, b) => a - b)
            .map((m) => (
              <option key={m} value={m}>
                {m === 0 ? "Not in plan" : formatDuration(m)}
              </option>
            ))}
        </select>
      </Field>
    );
  };

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const flightNumber = value("flightNumber").toUpperCase();
    onSave({
      id: flight?.id ?? draft.id ?? `flt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      label: value("label") || "Flight",
      airline: value("airline") || airlineOf(flightNumber, "").name || "Flight",
      flightNumber,
      fromCode: value("fromCode").toUpperCase(),
      toCode: value("toCode").toUpperCase(),
      date: value("date"),
      departTime: value("departTime"),
      arriveTime: value("arriveTime"),
      bookingRef: value("bookingRef").toUpperCase() || undefined,
      terminal: value("terminal") || undefined,
      notes: value("notes") || undefined,
      attachments: flight?.attachments ?? draft.attachments,
      ...(draft.airport ? { airport: draft.airport } : {}),
      ...(Number(fare) > 0 ? { fare: { amount: Number(fare), currency } } : {}),
      addedBy: flight?.addedBy ?? draft.addedBy ?? currentUserId,
      addedAt: flight?.addedAt ?? draft.addedAt ?? new Date().toISOString(),
    });
    onClose();
  }

  const { missing = [], next } = scan ?? {};

  function fillFrom(flights: FoundFlight[]): string | void {
    if (!scan) {
      const picked = pickFlight(flights, trip.details?.flights ?? []);
      const filled = draftOf(picked.flight, trip);
      setScan({ next: picked.next, missing: missingFrom(filled) });
      setDraft(filled);
      return;
    }
    const filled = fillBlanks(draft, flights);
    if (!filled) return "That ticket is for a different flight.";
    const left = missingFrom(filled);
    setDraft(filled);
    setScan({ ...scan, missing: left });
    if (left.length === missing.length) return `No ${left.join(" or ")} on that one. Try your boarding pass, or type it in.`;
  }

  /** The picture is already saved. This brings the flight in line with what it says. */
  async function readBoardingPass(id: string, near: string, files: File[]) {
    setPass({ flightId: id });
    const say = (text: string, isProblem = false) =>
      setPass((p) => (p?.flightId === id ? { flightId: id, text, isProblem } : p));
    const found: FoundFlight[] = [];
    for (const file of files) found.push(...(await scanTicket(file, near).catch(() => [])));
    if (found.length === 0) {
      say("Saved, but the flight on it couldn’t be read. Add a closer scan of your ticket to fill in the details.", true);
      return;
    }
    const { trip: now, onSave: save } = latest.current;
    const flights = now.details?.flights ?? [];
    const saved = flights.find((f) => f.id === id);
    if (!saved) return;
    const update = updateFromPass(saved, found, flights);
    if (!update) {
      const [other] = found;
      const name = other.fromCode && other.toCode ? `${other.fromCode} to ${other.toCode}` : other.flightNumber;
      say(`This pass is for ${name ?? "another flight"}, so the details stay as they were.`, true);
      return;
    }
    if (update.changed.length === 0) {
      say("Your boarding pass matches these details.");
      return;
    }
    save(update.flight);
    const { flightNumber, airline, fromCode, toCode, date, departTime, arriveTime, bookingRef } = update.flight;
    setDraft((d) =>
      d.id === id ? { ...d, flightNumber, airline, fromCode, toCode, date, departTime, arriveTime, bookingRef } : d
    );
    say(`Updated from your boarding pass: ${update.changed.join(", ")}.`);
  }

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title={flight ? "Edit flight" : "Add a flight"}
      done={
        <button type="submit" form="flight-form" className="sheet-done">
          Save
        </button>
      }
    >
      <form id="flight-form" onSubmit={handleSubmit} className="space-y-3">
        {open && !flight && (!scan || missing.length > 0) && (
          <TicketReader
            near={trip.startDate}
            label={scan ? `Scan ticket for ${missing.length > 1 ? "the rest" : missing[0]}` : undefined}
            onFound={fillFrom}
          />
        )}
        {scan && (missing.length === 0 || next) && (
          <p role="status" className="ticket-note text-muted">
            {missing.length === 0 &&
              (draft.date! < trip.startDate || draft.date! > trip.endDate
                ? "This is outside your trip dates, so it won’t show in Plan. "
                : draft.id
                  ? "Already in your trip. Saving updates it. "
                  : "Check it against your ticket, then save. ")}
            {next &&
              `To add ${
                next.fromCode && next.toCode ? `${next.fromCode} to ${next.toCode}` : "the other flight"
              }, save this and scan again.`}
          </p>
        )}
        <div className="slip">
          <div className="slip-row">
            <Field label="Flight number">
              <input type="text" placeholder={scan ? "" : "5J 5054"} autoCapitalize="characters" {...input("flightNumber")} />
            </Field>
            <Field label="Airline">
              <input type="text" list="airline-names" {...input("airline")} />
              <datalist id="airline-names">
                {AIRLINE_NAMES.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </Field>
          </div>
          <div className="slip-row slip-pair">
            <Field label="From">
              <input type="text" required maxLength={5} placeholder="MNL" autoCapitalize="characters" {...input("fromCode")} />
            </Field>
            <Field label="To">
              <input type="text" required maxLength={5} placeholder="KIX" autoCapitalize="characters" {...input("toCode")} />
            </Field>
          </div>
          <div className="slip-row">
            <Field label="Date">
              <input type="date" required {...input("date")} />
            </Field>
            <Field label="Flight type">
              <select {...input("label")}>
                {[...new Set([...LEGS, draft.label ?? "Outbound"])].map((leg) => (
                  <option key={leg}>{leg}</option>
                ))}
              </select>
            </Field>
          </div>
          <div className="slip-row">
            <Field label="Departs">
              <input type="time" required {...input("departTime")} />
            </Field>
            <Field label="Arrives">
              <input type="time" required {...input("arriveTime")} />
            </Field>
          </div>
          <div className="slip-row">
            {airportField("in", "Airport check-in", [60, 90, 120, 150, 180, 240])}
            {airportField("out", "After landing", [30, 45, 60, 90, 120])}
          </div>
          <div className="slip-row">
            <Field label="Booking code">
              <input type="text" autoCapitalize="characters" {...input("bookingRef")} />
            </Field>
            <Field label="Terminal">
              <input type="text" {...input("terminal")} />
            </Field>
          </div>
          <div className="slip-row slip-money">
            <Field label="Fare per person">
              <input
                type="number"
                min="0"
                step="any"
                inputMode="decimal"
                placeholder="Optional"
                value={fare}
                onChange={(e) => setFare(e.target.value)}
              />
            </Field>
            <Field label="Currency">
              <select value={currency} onChange={(e) => setCurrency(e.target.value as CurrencyCode)}>
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Notes">
            <textarea rows={2} {...input("notes")} />
          </Field>
        </div>
        {flight && (
          <div className="slip">
            <ImageAttachmentsPanel
              tripId={trip.id}
              firebaseUid={firebaseUid}
              currentUserId={currentUserId}
              attachments={flight.attachments ?? []}
              compact
              uploadButtonLabel="Add boarding pass"
              onChange={(next, addedLabel) => onUpdateAttachments(flight.id, next, addedLabel)}
              onAdded={(files) => void readBoardingPass(flight.id, flight.date, files)}
            />
            {pass?.flightId === flight.id && (
              <p
                role="status"
                className={`flex items-center gap-2 py-2 text-sm ${pass.isProblem ? "text-danger" : "text-muted"}`}
              >
                {!pass.text && <Loader2 className="h-3.5 w-3.5 flex-none animate-spin" aria-hidden="true" />}
                {pass.text ?? "Reading your boarding pass…"}
              </p>
            )}
          </div>
        )}
        {flight && (
          <div className="slip">
            <button
              type="button"
              className="sheet-row sheet-remove"
              onClick={() => {
                onRemove(flight);
                onClose();
              }}
            >
              Remove flight
            </button>
          </div>
        )}
      </form>
    </ModalSheet>
  );
}
