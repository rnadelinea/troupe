"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Dots } from "@/components/Dots";
import { Plane } from "@/components/icons";
import { Field, FIELD } from "@/components/Field";
import { ImageAttachmentsPanel } from "@/components/ImageAttachmentsPanel";
import { ModalSheet } from "@/components/ModalSheet";
import { TicketReader } from "@/components/TicketReader";
import { ScanError, scanPassCodesFromFile, scanTicket } from "@/lib/scan";
import { useCanEdit } from "@/lib/can-edit";
import { fillBlanks, missingFrom, pickFlight, savedFlight, type FoundFlight } from "@/lib/ticket";
import type { ApplyPass } from "@/lib/edits/details";
import { AIRLINE_NAMES, airlineOf } from "@/lib/brands";
import { timeInAir } from "@/lib/flights";
import { formatDayShortDate, formatDayWeekday } from "@/lib/trip-helpers";
import { airportStep } from "@/lib/bookings";
import { formatDuration } from "@/lib/travel";
import { savedCurrency, SUPPORTED_CURRENCIES } from "@/lib/currency";
import type { PhotoChange } from "@/lib/edits/attachments";
import type { CurrencyCode, FlightDetail, Trip } from "@/types/trip";

const LEGS = ["Outbound", "Return", "Connecting", "Domestic"];

export function BookingCode({ value }: { value: string }) {
  const code = useRef<HTMLSpanElement>(null);
  const [status, setStatus] = useState<"copied" | "manual" | null>(null);
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(null), status === "manual" ? 4500 : 1800);
    return () => clearTimeout(timer);
  }, [status]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setStatus("copied");
    } catch {
      const selection = window.getSelection();
      if (selection && code.current) selection.selectAllChildren(code.current);
      setStatus("manual");
    }
  }
  return (
    <button
      type="button"
      className="booking-ref"
      title="Copy booking code"
      onClick={() => void copy()}
    >
      <small className={status === "manual" ? undefined : "sr-only"} role="status">
        {status === "manual" ? "Copy manually" : status === "copied" ? "Copied" : "Copy booking code"}
      </small>
      <b>
        <span ref={code}>{value}</span>
        {status === "copied" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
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
  onUpdateAttachments: (edit: PhotoChange) => number;
}) {
  const canEdit = useCanEdit();
  const airline = airlineOf(flight.flightNumber, flight.airline);
  const air = timeInAir(flight);
  const route = `${flight.fromCode} to ${flight.toCode}`;
  return (
    <article className="booking booking-flight" aria-label={`${airline.name}, ${route}`}>
      {/* The whole ticket opens it. What's inside stays above */}
      <button type="button" className="ticket-open" aria-haspopup="dialog" aria-label={`${canEdit ? "Edit" : "View"} ${route}`} onClick={onEdit} />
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
          {flight.bookingRef && <BookingCode key={flight.bookingRef} value={flight.bookingRef} />}
        </footer>
      )}
    </article>
  );
}

const blank = (date: string): Partial<FlightDetail> => ({
  label: "Outbound",
  date,
});

type FlightDraft = Partial<FlightDetail> & FoundFlight;
type TextField = Exclude<keyof FoundFlight, "isRefUnclear"> | "label" | "terminal" | "notes";

/** Only fields the scan actually changes should override the live flight. */
function ticketFields(found: FoundFlight, base: FlightDraft): FoundFlight {
  const fields: FoundFlight = {};
  for (const key of ["flightNumber", "fromCode", "toCode", "date", "departTime", "arriveTime", "bookingRef"] as const) {
    if (found[key] && found[key] !== base[key]) fields[key] = found[key];
  }
  if (!base.airline && found.airline) fields.airline = found.airline;
  if (found.isRefUnclear) fields.isRefUnclear = true;
  return fields;
}

/** Adds a flight, or edits the one it is given. */
export function FlightSheet({
  open,
  flightId,
  trip,
  firebaseUid,
  currentUserId,
  onClose,
  onSave,
  onReadPass,
  onRemove,
  onUpdateAttachments,
}: {
  open: boolean;
  flightId: string | null;
  trip: Trip;
  firebaseUid: string | null;
  currentUserId: string;
  onClose: () => void;
  onSave: (flight: FlightDetail) => void;
  onReadPass: ApplyPass;
  onRemove: (flight: FlightDetail) => void;
  onUpdateAttachments: (flightId: string, edit: PhotoChange) => number;
}) {
  const canEdit = useCanEdit();
  const [edits, setEdits] = useState<FlightDraft>({});
  const [cost, setCost] = useState<{ amount: string; currency: CurrencyCode } | null>(null);
  const [home, setHome] = useState<CurrencyCode>("PHP");
  const [scan, setScan] = useState<{ next?: FoundFlight; matchId?: string } | null>(null);
  const [pass, setPass] = useState<{ flightId: string; text?: string; isProblem?: boolean } | null>(null);
  const targetId = flightId ?? scan?.matchId;
  const live = targetId ? trip.details?.flights.find((f) => f.id === targetId) : undefined;
  const last = useRef<FlightDetail | undefined>(undefined);
  if (live) last.current = live;
  const flight = live ?? (last.current?.id === targetId ? last.current : undefined);
  const removed = Boolean(targetId && !live);
  const base: FlightDraft = flight ?? (scan ? {} : blank(trip.startDate));
  const draft: FlightDraft = { ...base, ...edits };
  if (edits.airport) draft.airport = { ...flight?.airport, ...edits.airport };
  const fare = cost?.amount ?? (flight?.fare ? String(flight.fare.amount) : "");
  const currency = cost?.currency ?? flight?.fare?.currency ?? home;
  const dirty = Object.keys(edits).length > 0 || Boolean(cost);
  const scans = useRef(new Map<string, symbol>());
  useLayoutEffect(() => {
    if (open) {
      setPass((p) => (p && !p.text && p.flightId === flightId ? p : null));
      setEdits({});
      setCost(null);
      setHome(savedCurrency() ?? "PHP");
      setScan(null);
    }
  }, [open, flightId, trip.id]);

  const input = (key: TextField) => ({
    className: FIELD,
    value: draft[key] ?? "",
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
      const text = e.target.value;
      setEdits((d) => {
        const next = { ...d };
        if (text === (base[key] ?? "")) delete next[key];
        else next[key] = text;
        return next;
      });
    },
  });
  const value = (key: TextField) => (draft[key] ?? "").trim();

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
            setEdits((d) => ({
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
    if (!canEdit || removed) return;
    if (flight && !dirty) return onClose();
    const flightNumber = value("flightNumber").toUpperCase();
    onSave({
      id: flight?.id ?? `flt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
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
      attachments: flight?.attachments,
      ...(draft.airport ? { airport: draft.airport } : {}),
      fare: !cost ? flight?.fare : Number(fare) > 0 ? { amount: Number(fare), currency } : undefined,
      addedBy: flight?.addedBy ?? currentUserId,
      addedAt: flight?.addedAt ?? new Date().toISOString(),
    });
    onClose();
  }

  const missing = scan ? missingFrom(draft) : [];
  const next = scan?.next;

  function fillFrom(flights: FoundFlight[]): string | void {
    if (!scan) {
      const saved = trip.details?.flights ?? [];
      const picked = pickFlight(flights, saved);
      if (!picked.flight) return "No flight found on that ticket.";
      const found = picked.flight;
      const match = savedFlight(found, saved);
      const goesBack = saved.some((f) => f.fromCode === found.toCode && found.date && f.date < found.date);
      setScan({ next: picked.next, matchId: match?.id });
      setEdits((d) => ({
        ...(!match ? { label: goesBack ? "Return" : "Outbound" } : {}),
        ...ticketFields(found, match ?? {}),
        ...d,
      }));
      return;
    }
    const filled = fillBlanks(draft, flights);
    if (!filled) return "That ticket is for a different flight.";
    const left = missingFrom(filled);
    setEdits((d) => ({ ...d, ...ticketFields(filled, draft) }));
    if (left.length === missing.length) return `No ${left.join(" or ")} on that one. Try your boarding pass, or type it in.`;
  }

  /** The picture is already saved. This brings the flight in line with what it says. */
  async function readBoardingPass(source: FlightDetail, files: File[], ids: string[]) {
    const id = source.id;
    const request = Symbol();
    scans.current.set(id, request);
    setPass({ flightId: id });
    const say = (text: string, isProblem = false) =>
      setPass((p) => (p?.flightId === id ? { flightId: id, text, isProblem } : p));
    const found: FoundFlight[] = [];
    let hasBarcode = false;
    let scanError: string | undefined;
    for (const file of files) {
      try {
        found.push(...(await scanTicket(file, source.date)));
      } catch (err) {
        if (err instanceof ScanError && err.message && !scanError) scanError = err.message;
      }
      if (!hasBarcode) {
        const codes = await scanPassCodesFromFile(file).catch(() => []);
        if (codes.length > 0) hasBarcode = true;
      }
      if (scans.current.get(id) !== request) return;
    }
    scans.current.delete(id);
    if (found.length === 0) {
      if (hasBarcode) {
        say("Boarding pass saved to Passes.");
        return;
      }
      onUpdateAttachments(id, { kind: "markNotBoardingPass", ids });
      say(
        scanError ??
          "Saved to the flight, but no boarding pass was found on it so it won’t show in Passes.",
        true
      );
      return;
    }
    const update = onReadPass(source, found, ids);
    if (update === "unavailable") {
      setPass((p) => p?.flightId === id ? null : p);
      return;
    }
    if (update === "changed") return say("The flight changed while we read the pass. We kept the newer details.", true);
    if (!update) {
      const [other] = found;
      const name = other.fromCode && other.toCode ? `${other.fromCode} to ${other.toCode}` : other.flightNumber;
      onUpdateAttachments(id, { kind: "markNotBoardingPass", ids });
      say(`This pass is for ${name ?? "another flight"}, so it won’t show in Passes.`, true);
      return;
    }
    if (update.changed.length === 0) {
      say("Your boarding pass matches these details.");
      return;
    }
    say(`Updated from your boarding pass: ${update.changed.join(", ")}.`);
  }

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title={!canEdit || removed ? "Flight" : flight ? "Edit flight" : "Add a flight"}
      dirty={dirty}
      notice={removed && <p role="status">This flight was removed. You can still copy your notes.</p>}
      done={canEdit && !removed && (
        <button type="submit" form="flight-form" className="sheet-done">
          Save
        </button>
      )}
    >
      <form id="flight-form" onSubmit={handleSubmit} className="space-y-3">
        {open && canEdit && !removed && !flightId && (!scan || missing.length > 0) && (
          <TicketReader
            near={trip.startDate}
            label={scan ? `Scan ticket for ${missing.length > 1 ? "the rest" : missing[0]}` : undefined}
            onFound={fillFrom}
          />
        )}
        {scan && !removed && (missing.length === 0 || next) && (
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
        <fieldset className="slip min-w-0" disabled={!canEdit}>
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
              <input type="text" required pattern=".*\S.*" maxLength={5} placeholder="MNL" autoCapitalize="characters" {...input("fromCode")} />
            </Field>
            <Field label="To">
              <input type="text" required pattern=".*\S.*" maxLength={5} placeholder="KIX" autoCapitalize="characters" {...input("toCode")} />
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
                onChange={(e) => setCost({ amount: e.target.value, currency })}
              />
            </Field>
            <Field label="Currency">
              <select value={currency} onChange={(e) => setCost({ amount: fare, currency: e.target.value as CurrencyCode })}>
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Notes">
            <textarea rows={2} {...input("notes")} />
          </Field>
        </fieldset>
        {flight && flightId && !removed && (
          <div className="slip">
            <ImageAttachmentsPanel
              key={flight.id}
              tripId={trip.id}
              firebaseUid={firebaseUid}
              currentUserId={currentUserId}
              attachments={flight.attachments ?? []}
              compact
              kind="pass"
              uploadButtonLabel="Add boarding pass"
              onChange={(edit) => onUpdateAttachments(flight.id, edit)}
              onAdded={(files, ids) => void readBoardingPass(flight, files, ids)}
            />
            {pass?.flightId === flight.id && (
              <p
                role="status"
                className={`flex items-center gap-2 py-2 text-sm ${pass.isProblem ? "text-danger" : "text-muted"}`}
              >
                {!pass.text && <Dots />}
                {pass.text ?? "Reading your boarding pass…"}
              </p>
            )}
          </div>
        )}
        {flight && flightId && canEdit && !removed && (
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
