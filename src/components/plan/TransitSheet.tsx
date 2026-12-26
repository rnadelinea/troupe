"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { ArrowDownUp, Check } from "lucide-react";
import { Bus, Car, Ferry, Footprints, TrainFront } from "@/components/icons";
import { Field } from "@/components/Field";
import { LockSetting } from "@/components/Lock";
import { ModalSheet, dismissSheet } from "@/components/ModalSheet";
import { railwayLogo, RAIL_OPERATORS } from "@/lib/brands";
import { resolveCityMeta } from "@/lib/city-catalog";
import { savedCurrency, SUPPORTED_CURRENCIES } from "@/lib/currency";
import { formatDuration, formatMinutesToTime, haversineKm } from "@/lib/travel";
import { formatDayShortDate } from "@/lib/trip-helpers";
import { getEffectiveField, type CurrencyCode, type ItineraryItem, type TransitRide, type Trip } from "@/types/trip";

const modes = {
  rail: { label: "Train", icon: TrainFront },
  bus: { label: "Bus", icon: Bus },
  car: { label: "Car", icon: Car },
  walk: { label: "Walk", icon: Footprints },
  ferry: { label: "Ferry", icon: Ferry },
};

export function RideMark({ ride }: { ride: Pick<TransitRide, "mode" | "operator"> }) {
  const logo = ride.mode === "rail" && ride.operator && railwayLogo(ride.operator, true);
  const Icon = modes[ride.mode].icon;
  return (
    <span className="ride-mark" data-logo={logo ? "" : undefined} aria-hidden="true">
      {logo ? <img src={logo} alt="" /> : <Icon />}
    </span>
  );
}

/** The railways on offer are Kansai's and Nagoya's. Elsewhere the line is typed in below. */
function nearRailways(city?: string) {
  const at = city ? resolveCityMeta(city) : null;
  return Boolean(at && haversineKm(34.69, 135.5, at.lat, at.lng) < 150);
}

function RailwayPicker({ operator, setOperator }: {
  operator: string;
  setOperator: (name: string) => void;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  // A chosen one further along starts in view
  useLayoutEffect(() => {
    const row = rowRef.current;
    const chosen = row?.querySelector('[aria-pressed="true"]');
    if (!row || !chosen) return;
    const past = chosen.getBoundingClientRect().right - row.getBoundingClientRect().right;
    if (past > 0) row.scrollLeft += past;
  }, []);
  return (
    <fieldset>
          <legend>Railway</legend>
          <div className="ride-operators no-scrollbar" ref={rowRef}>
            {RAIL_OPERATORS.map(name => (
              <button type="button" key={name} aria-pressed={operator === name}
                onClick={() => setOperator(operator === name ? "" : name)}>
                <RideMark ride={{ mode: "rail", operator: name }} />
                {name}
                {operator === name && <Check size={14} aria-hidden="true" />}
              </button>
            ))}
          </div>
    </fieldset>
  );
}

function minutes(time: string) {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

export interface RideDraft {
  dayId: string;
  start: number;
  item?: ItineraryItem;
  /** Known when it was dropped between two stops */
  from?: string;
  to?: string;
}

export function TransitSheet({ trip, draft, userId, onSave, onRemove, onClose }: {
  trip: Trip;
  draft: RideDraft;
  userId: string;
  onSave: (item: ItineraryItem) => void;
  onRemove: (item: ItineraryItem) => void;
  onClose: () => void;
}) {
  const item = draft.item;
  const saved = item?.ride;
  const budget = item && getEffectiveField(item.budget);
  const [dayId, setDayId] = useState(draft.dayId);
  const day = trip.days.find(d => d.id === dayId);
  const [mode, setMode] = useState<TransitRide["mode"]>(saved?.mode ?? "rail");
  const [operator, setOperator] = useState(saved?.operator ?? "");
  const [line, setLine] = useState(saved?.line ?? "");
  const [route, setRoute] = useState(saved?.route ?? "");
  const [locked, setLocked] = useState(Boolean(item?.locked));
  const [from, setFrom] = useState(saved?.from ?? draft.from ?? "");
  const [to, setTo] = useState(saved?.to ?? draft.to ?? "");
  const [depart, setDepart] = useState(formatMinutesToTime(draft.start));
  const [arrive, setArrive] = useState(formatMinutesToTime(Math.min(1440, draft.start + (item?.durationMinutes ?? 30))));
  const [fare, setFare] = useState(budget ? String(budget.amount) : "");
  const [currency, setCurrency] = useState<CurrencyCode>(budget?.currency ?? resolveCityMeta(day?.city ?? "")?.currency ?? savedCurrency() ?? "PHP");
  const [notes, setNotes] = useState(item?.notes ?? "");
  const start = minutes(depart);
  const end = arrive === "00:00" && start > 0 ? 1440 : minutes(arrive);
  const duration = end - start;
  const valid = Boolean(day && from.trim() && to.trim() && duration > 0);
  const conflict = trip.items.find(i => i.dayId === dayId && i.id !== item?.id && !i.isAllDay &&
    i.startMinutes < end && i.startMinutes + i.durationMinutes > start);
  const ride: TransitRide = {
    mode, from: from.trim(), to: to.trim(),
    operator: mode === "rail" ? operator || undefined : undefined,
    line: line.trim() || undefined,
    route: mode === "bus" ? route.trim() || undefined : undefined,
  };
  const service = mode === "bus"
    ? [["Bus", ride.line].filter(Boolean).join(" "), ride.route].filter(Boolean).join(" · ")
    : [ride.operator || modes[mode].label, ride.line].filter(Boolean).join(" · ");

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    const title = ride.line || ride.operator || ride.route ? service : modes[mode].label + " · " + ride.from + " → " + ride.to;
    onSave({
      ...item, id: item?.id ?? `it-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, dayId, title, ride,
      category: "transit", startMinutes: start, durationMinutes: duration, locked: locked || undefined,
      notes: notes.trim(), addedBy: item?.addedBy ?? userId, updatedBy: userId,
      updatedAt: new Date().toISOString(),
      location: { auto: null, manual: null, isOverridden: false, source: "manual" },
      budget: {
        auto: null, isOverridden: fare !== "", source: "manual",
        manual: fare === "" ? null : { amount: Number(fare), currency, unit: "per_person" },
      },
    });
    dismissSheet(e.currentTarget as Element);
  }

  return (
    <ModalSheet open onClose={onClose} title={item ? "Edit transit" : "Add transit"}
      done={<button form="ride-form" type="submit" className="sheet-done" disabled={!valid}>{item ? "Save" : "Add"}</button>}>
      <form id="ride-form" className="ride-form" onSubmit={save}>
        <div className="ride-modes" role="group" aria-label="Transport">
          {(Object.keys(modes) as TransitRide["mode"][]).map(key => {
            const { icon: Icon, label } = modes[key];
            return <button type="button" key={key} aria-pressed={mode === key}
              onClick={() => { if (mode !== key) { setMode(key); setLine(""); setRoute(""); } }}>
              <Icon aria-hidden="true" />{label}
            </button>;
          })}
        </div>
        <div className="ride-ticket">
          <div className="ride-service"><RideMark ride={ride} /><b>{service}</b>
            <output>{duration > 0 ? formatDuration(duration) : "—"}</output>
          </div>
          <div className="ride-route">
            <div>
              <input aria-label="From" required placeholder="From" value={from} onChange={e => setFrom(e.target.value)} />
              <input aria-label="Departure time" type="time" required disabled={locked} value={depart} onChange={e => setDepart(e.target.value)} />
            </div>
            <div>
              <input aria-label="To" required placeholder="To" value={to} onChange={e => setTo(e.target.value)} />
              <input aria-label="Arrival time" type="time" required disabled={locked} value={arrive} onChange={e => setArrive(e.target.value)} />
            </div>
            <button type="button" aria-label="Swap origin and destination" onClick={() => { setFrom(to); setTo(from); }}>
              <ArrowDownUp aria-hidden="true" size={17} />
            </button>
          </div>
          {duration <= 0 ? <p role="alert">Choose a later arrival on the same day.</p> :
            conflict && <p role="status">Overlaps with {conflict.title}</p>}
        </div>
        {mode === "rail" && (operator || nearRailways(trip.days.find(d => d.id === dayId)?.city)) && <RailwayPicker operator={operator} setOperator={setOperator} />}
        <div className="slip">
          <Field label="Day">
            <select disabled={locked} value={dayId} onChange={e => setDayId(e.target.value)}>
              {trip.days.map(d => <option key={d.id} value={d.id}>{formatDayShortDate(d.date)} · {d.city}</option>)}
            </select>
          </Field>
          <Field label={mode === "rail" ? "Line or train" : mode === "bus" ? "Bus number" : "Route"}>
            <input value={line} onChange={e => setLine(e.target.value)}
              placeholder={mode === "rail" ? "e.g. Haruka 15" : mode === "bus" ? "e.g. 205" : "Optional"} />
          </Field>
          {mode === "bus" && <Field label="Bus route">
            <input value={route} onChange={e => setRoute(e.target.value)} placeholder="Last stop or via" />
          </Field>}
          <Field label="Fare per person">
            <input type="number" min="0" step="0.01" inputMode="decimal" placeholder="Optional" value={fare} onChange={e => setFare(e.target.value)} />
          </Field>
          <Field label="Currency">
            <select value={currency} onChange={e => setCurrency(e.target.value as CurrencyCode)}>
              {SUPPORTED_CURRENCIES.map(c => <option key={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Notes">
            <textarea rows={2} placeholder="Platform, seat or transfer details" value={notes} onChange={e => setNotes(e.target.value)} />
          </Field>
        </div>
        {item && <div className="slip"><LockSetting locked={locked} onChange={setLocked} /></div>}
        {item && !locked && <button type="button" className="sheet-row sheet-remove" onClick={e => { onRemove({ ...item, locked }); dismissSheet(e.currentTarget); }}>Remove transit</button>}
      </form>
    </ModalSheet>
  );
}
