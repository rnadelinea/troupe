"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useCanEdit } from "@/lib/can-edit";
import { useDraftField } from "@/lib/use-draft";
import { ArrowDownUp, ChevronDown, Plus } from "lucide-react";
import { Bus, Car, Ferry, Footprints, TrainFront } from "@/components/icons";
import { Field } from "@/components/Field";
import { LockSetting } from "@/components/Lock";
import { ModalSheet, dismissSheet } from "@/components/ModalSheet";
import { railwayLogo } from "@/lib/brands";
import { railwaysOn } from "@/lib/railways";
import { changeWait, leaveAt, leaveLabel, tightTransfer, walkTo } from "@/lib/day-plan";
import { resolveCityMeta } from "@/lib/city-catalog";
import { savedCurrency, SUPPORTED_CURRENCIES } from "@/lib/currency";
import { calm, passOn } from "@/lib/motion";
import { formatDuration, formatMinutesToTime } from "@/lib/travel";
import { formatDayShortDate } from "@/lib/trip-helpers";
import { getEffectiveField, type CurrencyCode, type ItineraryItem, type TransitRide, type Trip } from "@/types/trip";

const modes = {
  rail: { label: "Train", icon: TrainFront },
  bus: { label: "Bus", icon: Bus },
  car: { label: "Car", icon: Car },
  walk: { label: "Walk", icon: Footprints },
  ferry: { label: "Ferry", icon: Ferry },
};

const WALKS = [0, 5, 10, 15, 20];

export const walkLabel = (mode?: TransitRide["mode"]) => (mode === "bus" ? "Walk to stop" : "Walk to station");

export function RideMark({ ride }: { ride: Pick<TransitRide, "mode" | "operator"> }) {
  const logo = ride.mode === "rail" && ride.operator && railwayLogo(ride.operator, true);
  const Icon = modes[ride.mode].icon;
  return (
    <span className="ride-mark" data-logo={logo ? "" : undefined} aria-hidden="true">
      {logo ? <img src={logo} alt="" /> : <Icon />}
    </span>
  );
}

function RailwayPicker({ names, operator, setOperator }: {
  names: string[];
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
    if (past > -16) row.scrollLeft += past + 16;
  }, []);
  return (
    <fieldset>
      <legend>Railway</legend>
      <div className="ride-operators no-scrollbar" ref={rowRef}>
        {names.map(name => (
          <button type="button" key={name} aria-pressed={operator === name}
            onClick={() => setOperator(operator === name ? "" : name)}>
            <RideMark ride={{ mode: "rail", operator: name }} />
            {name}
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
  /** The ride it carries on from. The sheet stays open, so this is what tells the two apart */
  after?: string;
}

export function TransitSheet({ trip, draft, userId, onSave, onNext, onRemove, onClose }: {
  trip: Trip;
  draft: RideDraft;
  userId: string;
  onSave: (item: ItineraryItem) => void;
  /** Starts the next ride where this one ends */
  onNext: (ride: { id: string; dayId: string; end: number; to: string }) => void;
  onRemove: (item: ItineraryItem) => void;
  onClose: () => void;
}) {
  const canEdit = useCanEdit();
  const latest = draft.item && trip.items.find((i) => i.id === draft.item?.id);
  const removed = Boolean(draft.item && !latest);
  const item = latest ?? draft.item;
  // Never the id of the ride before it, or what was changed there would show up in this one
  const key = item?.id ?? (draft.after ? `after-${draft.after}` : trip.id);
  const toRef = useRef<HTMLInputElement>(null);
  const saved = item?.ride;
  const budget = item && getEffectiveField(item.budget);
  const [dayId, setDayId, moved] = useDraftField(key, item?.dayId ?? draft.dayId);
  const day = trip.days.find(d => d.id === dayId);
  const dayLocked = Boolean(item && trip.days.find(d => d.id === item.dayId)?.locked);
  const [mode, setMode, modeChanged] = useDraftField<TransitRide["mode"]>(key, saved?.mode ?? "rail");
  const [operator, setOperator, operatorChanged] = useDraftField(key, saved?.operator ?? "");
  const [line, setLine, lineChanged] = useDraftField(key, saved?.line ?? "");
  const [route, setRoute, busRouteChanged] = useDraftField(key, saved?.route ?? "");
  const [walk, setWalk, walkChanged] = useDraftField(key, saved?.walkMinutes ?? 0);
  const [walkOpen, setWalkOpen] = useState(false);
  const [locked, setLocked, lockChanged] = useDraftField(key, Boolean(item?.locked));
  const [from, setFrom, fromChanged] = useDraftField(key, saved?.from ?? draft.from ?? "");
  const [to, setTo, toChanged] = useDraftField(key, saved?.to ?? draft.to ?? "");
  const initialStart = item?.startMinutes ?? draft.start;
  const [depart, setDepart, departChanged] = useDraftField(key, formatMinutesToTime(initialStart));
  const [arrive, setArrive, arriveChanged] = useDraftField(key, formatMinutesToTime(Math.min(1440, initialStart + (item?.durationMinutes ?? 30))));
  const [fare, setFare, fareChanged] = useDraftField(key, budget ? String(budget.amount) : "");
  const [currency, setCurrency, currencyChanged] = useDraftField<CurrencyCode>(key, budget?.currency ?? resolveCityMeta(day?.city ?? "")?.currency ?? savedCurrency() ?? "PHP");
  const [notes, setNotes, notesChanged] = useDraftField(key, item?.notes ?? "");
  const routeChanged = modeChanged || operatorChanged || lineChanged || busRouteChanged || fromChanged || toChanged;
  const dirty = routeChanged || walkChanged || lockChanged || moved || departChanged || arriveChanged || fareChanged || currencyChanged || notesChanged;
  const start = minutes(depart);
  const end = arrive === "00:00" && start > 0 ? 1440 : minutes(arrive);
  const duration = end - start;
  const valid = Boolean(day && !removed && canEdit && from.trim() && to.trim() && duration > 0);
  // A chosen railway stays on offer when the day moves somewhere else
  const nearby = useMemo(() => railwaysOn(trip, dayId), [trip, dayId]);
  const railways = operator && !nearby.includes(operator) ? [operator, ...nearby] : nearby;
  const ride: TransitRide = {
    mode, from: from.trim(), to: to.trim(),
    operator: mode === "rail" ? operator || undefined : undefined,
    line: line.trim() || undefined,
    route: mode === "bus" ? route.trim() || undefined : undefined,
    walkMinutes: walkTo({ ride: { mode, walkMinutes: walk, from, to } }) || undefined,
  };
  const timed = { ride, startMinutes: start };
  const clashes = (since: number) => trip.items.find(i => i.dayId === dayId && i.id !== item?.id && !i.isAllDay &&
    leaveAt(i) < end && i.startMinutes + i.durationMinutes > since);
  // Carrying on from a ride that ends at this station, so there's no walk to it unless one was set
  const change = walk > 0 ? undefined : trip.items.find(i =>
    i.dayId === dayId && i.id !== item?.id && !i.isAllDay && changeWait(i, timed) !== null);
  const transfer = tightTransfer(change, timed);
  const conflict = clashes(start);
  const walkConflict = !conflict && clashes(leaveAt(timed));
  const service = mode === "bus"
    ? [["Bus", ride.line].filter(Boolean).join(" "), ride.route].filter(Boolean).join(" · ")
    : [ride.operator || modes[mode].label, ride.line].filter(Boolean).join(" · ");

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    const form = e.currentTarget as Element;
    const next = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value === "next";
    const id = item?.id ?? `it-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const finish = () => {
      if (!next) return dismissSheet(form);
      passOn(form.querySelector<HTMLElement>(".ride-ticket")!, () => {
        setWalkOpen(false);
        onNext({ id, dayId, end, to: ride.to });
      });
      const behavior = calm() ? "auto" : "smooth";
      form.closest(".sheet-body")?.scrollTo({ top: 0, behavior });
      form.querySelector(".ride-operators")?.scrollTo({ left: 0, behavior });
      toRef.current?.focus({ preventScroll: true });
    };
    if (item && !dirty) return finish();
    const title = ride.line || ride.operator || ride.route ? service : modes[mode].label + " · " + ride.from + " → " + ride.to;
    onSave({
      ...item, id, dayId,
      title: item && !routeChanged ? item.title : title,
      ride: saved && !routeChanged ? { ...saved, walkMinutes: ride.walkMinutes } : ride,
      category: "transit", startMinutes: start, locked: locked || undefined,
      durationMinutes: item && !departChanged && !arriveChanged ? item.durationMinutes : duration,
      notes: item && !notesChanged ? item.notes : notes.trim(), addedBy: item?.addedBy ?? userId, updatedBy: userId,
      updatedAt: new Date().toISOString(),
      location: item?.location ?? { auto: null, manual: null, isOverridden: false, source: "manual" },
      budget: item && !fareChanged && !currencyChanged ? item.budget : {
        auto: null, isOverridden: fare !== "", source: "manual",
        manual: fare === "" ? null : { amount: Number(fare), currency, unit: "per_person" },
      },
    });
    finish();
  }

  return (
    <ModalSheet open onClose={onClose} title={!canEdit ? "Transit" : item ? "Edit transit" : "Add transit"}
      dirty={dirty}
      notice={removed ? "This ride was removed. You can still copy your notes." : !day && "This day was removed. Choose another day."}
      done={canEdit && <button form="ride-form" type="submit" className="sheet-done" disabled={!valid}>{item ? "Save" : "Add"}</button>}>
      <form id="ride-form" onSubmit={save}>
        <fieldset disabled={!canEdit} className="ride-form min-w-0">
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
          {!change && (mode === "rail" || mode === "bus") && (canEdit || walk > 0) && (
            <div className="ride-walk">
              <button type="button" aria-expanded={walkOpen} onClick={() => setWalkOpen(!walkOpen)}>
                <Footprints aria-hidden="true" />
                {walkLabel(mode)}
                <span>{!walk ? "Add" : `${walk} min${depart ? ` · leave ${leaveLabel(timed)}` : ""}`}</span>
                <ChevronDown size={16} aria-hidden="true" />
              </button>
              {walkOpen && (
                <div role="group" aria-label="Minutes to walk">
                  {WALKS.map(m => (
                    <button type="button" key={m} aria-pressed={walk === m} onClick={() => setWalk(m)}>{m || "None"}</button>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="ride-route">
            <div>
              <input aria-label="From" required placeholder="From" value={from} onChange={e => setFrom(e.target.value)} />
              <input aria-label="Departure time" type="time" required disabled={locked || dayLocked} value={depart} onChange={e => setDepart(e.target.value)} />
            </div>
            <div>
              <input ref={toRef} aria-label="To" required placeholder="To" value={to} onChange={e => setTo(e.target.value)} />
              <input aria-label="Arrival time" type="time" required disabled={locked || dayLocked} value={arrive} onChange={e => setArrive(e.target.value)} />
            </div>
            <button type="button" aria-label="Swap origin and destination" onClick={() => { setFrom(to); setTo(from); }}>
              <ArrowDownUp aria-hidden="true" size={17} />
            </button>
          </div>
          {duration <= 0 ? <p role="alert">Choose a later arrival on the same day.</p> :
            conflict ? <p role="status">Overlaps with {conflict.title}</p> :
            walkConflict ? <p role="status">The walk overlaps with {walkConflict.title}</p> :
            transfer !== null && <p role="status">Only {transfer} min to transfer</p>}
          {canEdit && !removed && !dayLocked && <button type="submit" name="then" value="next" className="ride-next" disabled={!valid || end >= 1440}>
            <Plus size={17} aria-hidden="true" />Add next ride
          </button>}
        </div>
        {mode === "rail" && railways.length > 0 && <RailwayPicker key={`${key} ${dayId}`} names={railways} operator={operator} setOperator={setOperator} />}
        <div className="slip">
          <Field label="Day">
            <select disabled={locked || dayLocked} value={dayId} onChange={e => setDayId(e.target.value)}>
              {!day && <option value={dayId} disabled>Choose a day</option>}
              {trip.days.map(d => <option key={d.id} value={d.id} disabled={d.locked && d.id !== dayId}>{formatDayShortDate(d.date)} · {d.city}</option>)}
            </select>
          </Field>
          <Field label={mode === "rail" ? "Line or train" : mode === "bus" ? "Bus" : "Route"}>
            <input value={line} onChange={e => setLine(e.target.value)}
              placeholder={mode === "rail" ? "e.g. Haruka 15" : mode === "bus" ? "e.g. 205" : "Optional"} />
          </Field>
          {mode === "bus" && <Field label="Route">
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
        {item && canEdit && !removed && <div className="slip"><LockSetting locked={locked} withDay={dayLocked} onChange={setLocked} /></div>}
        {item && canEdit && !removed && !locked && !dayLocked && <button type="button" className="sheet-row sheet-remove" onClick={e => { onRemove({ ...item, locked }); dismissSheet(e.currentTarget); }}>Remove transit</button>}
        </fieldset>
      </form>
    </ModalSheet>
  );
}
