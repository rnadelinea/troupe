"use client";

import { Fragment, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useCanEdit } from "@/lib/can-edit";
import { useDraftField } from "@/lib/use-draft";
import { ArrowDownUp, Check, ChevronDown, ChevronLeft, Plus } from "lucide-react";
import { Bus, Car, Ferry, Footprints, TrainFront } from "@/components/icons";
import { BookedSetting } from "@/components/Booked";
import { Field } from "@/components/Field";
import { LockSetting } from "@/components/Lock";
import { ModalSheet, dismissSheet } from "@/components/ModalSheet";
import { railwayLogo } from "@/lib/brands";
import { railwaysOn, usualMode } from "@/lib/railways";
import { changeWait, leaveAt, leaveLabel, tightTransfer, walkTo } from "@/lib/day-plan";
import { resolveCityMeta } from "@/lib/city-catalog";
import { savedCurrency, SUPPORTED_CURRENCIES } from "@/lib/currency";
import { calm, passOn } from "@/lib/motion";
import { MapAnchor } from "@/components/plan/MapLinks";
import { mapLinks } from "@/lib/map-links";
import { doorToDoor, mapEnds, rideKey, savedLegs, transferNote, typedRide, walkFromStation, walkToStation, waysAround, type RideSuggestion } from "@/lib/suggest-ride";
import { stationNames } from "@/lib/transit";
import { useNetworks } from "@/lib/transit-net";
import { rideName } from "@/lib/ride";
import { withFlightStops } from "@/lib/bookings";
import { formatDuration, formatMinutesToTime, parseDurationMinutes } from "@/lib/travel";
import { roomAfterRide, roomForRide, withTimes } from "@/lib/reorder";
import { formatDayShortDate, getSortedDayTimedItems } from "@/lib/trip-helpers";
import { RideLegs, lineColor } from "./RideLegs";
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

/** What was changed in a ride but not saved yet */
export interface RideEdits {
  dayId?: string;
  mode?: TransitRide["mode"];
  operator?: string;
  line?: string;
  walk?: number;
  locked?: boolean;
  booked?: boolean;
  from?: string;
  to?: string;
  depart?: string;
  arrive?: string;
  fare?: string;
  currency?: CurrencyCode;
  notes?: string;
}

export interface RideDraft {
  dayId: string;
  start: number;
  /** The start was picked on purpose, so a suggested ride doesn't move it */
  exact?: boolean;
  item?: ItineraryItem;
  /** Known when it was dropped between two stops */
  from?: string;
  to?: string;
  /** The one that was suggested */
  mode?: TransitRide["mode"];
  suggestion?: RideSuggestion;
  /** The ride it carries on from. The sheet stays open, so this is what tells the two apart */
  after?: string;
  /** The saved ride to step back to */
  previous?: RideDraft;
  /** The ride stepped back from, to go on to again */
  next?: RideDraft;
  /** Typed before stepping away from it */
  edits?: RideEdits;
}

export function TransitSheet({ trip, draft, userId, onSave, onNext, onBack, onRemove, onHide, onClose }: {
  trip: Trip;
  draft: RideDraft;
  userId: string;
  /** `moved`: later stops that make room for it */
  onSave: (item: ItineraryItem, moved: Map<string, number>) => void;
  /** Starts the next ride where this one ends */
  onNext: (saved: ItineraryItem) => void;
  onBack: (edits: RideEdits) => void;
  onRemove: (item: ItineraryItem) => void;
  /** Stops suggesting it */
  onHide: (ride: RideSuggestion) => void;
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
  // Settled per ride and day, so someone else's edit can't switch it while you type
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const usual = useMemo(() => usualMode(trip, dayId), [key, dayId]);
  const [mode, setMode, modeChanged] = useDraftField<TransitRide["mode"]>(key, saved?.mode ?? draft.mode ?? usual);
  const [pickedOperator, setOperator, operatorChanged] = useDraftField(key, saved?.operator ?? "");
  const [walkOpen, setWalkOpen] = useState(false);
  const [editingDuration, setEditingDuration] = useState(false);
  const [durationText, setDurationText] = useState("");
  const [shiftLater, setShiftLater] = useState(false);
  const durationInputRef = useRef<HTMLInputElement>(null);
  const beforeArriveRef = useRef<string | null>(null);
  const [locked, setLocked, lockChanged] = useDraftField(key, Boolean(item?.locked));
  const [booked, setBooked, bookedChanged] = useDraftField(key, Boolean(item?.booked));
  // Between two subway stations the times, line and fare fill themselves in. Anything typed over them stays
  const nets = useNetworks(trip, day);
  const editable = canEdit && !locked && !dayLocked;
  // Flights are part of the day too, and nothing drives straight past one
  const current = useMemo(() => withFlightStops(trip), [trip]);
  // A suggestion can leave after the next stop starts. That one moves back, or the ride would come after it
  const { suggestion } = draft;
  const planned = useMemo(() => {
    if (!suggestion || item) return current;
    const ready = suggestion.start + suggestion.minutes + suggestion.after.minutes;
    return withTimes(current, roomForRide(current, getSortedDayTimedItems(current, suggestion.dayId), suggestion.fromId, suggestion, ready));
  }, [current, suggestion, item]);
  const ways = useMemo(
    () => editable && day && !draft.after ? waysAround(planned, day, nets, item?.startMinutes ?? draft.start, item?.id) : [],
    [editable, planned, day, nets, item?.startMinutes, item?.id, draft.start, draft.after]);
  const chosen = !item || modeChanged ? ways.find((w) => w.mode === mode) : undefined;
  const [from, setFrom, fromChanged] = useDraftField(key, chosen?.from ?? saved?.from ?? draft.from ?? "");
  const [to, setTo, toChanged] = useDraftField(key, chosen?.to ?? saved?.to ?? draft.to ?? "");
  const way = fromChanged || toChanged ? undefined : chosen;
  // Each way there has its own walk, so its own time to set off. A later time was picked on purpose
  const initialStart = item?.startMinutes ??
    (way && !draft.exact && (draft.start < way.start || ways.some((w) => w.start === draft.start)) ? way.start : draft.start);
  const [depart, setDepart, departChanged] = useDraftField(key, formatMinutesToTime(initialStart));
  const rerouted = !item || modeChanged || fromChanged || toChanged;
  const found = useMemo(
    () => mode === "rail" && rerouted && editable ? typedRide(nets, from, to, minutes(depart)) : null,
    [nets, mode, rerouted, editable, from, to, depart]);
  // Another railway was chosen, and it may go there too
  const train = found && (operatorChanged || saved?.operator) && pickedOperator && pickedOperator !== found.operator ? null : found;
  // Buses are slower at some hours than others, so another time to leave is another time to arrive
  const byRoad = useMemo(
    () => !way || !day || mode === "rail" ? null
      : waysAround(planned, day, nets, item?.startMinutes ?? draft.start, item?.id, minutes(depart)).find((w) => w.mode === mode && w.line === way.line) ?? null,
    [way, day, mode, planned, nets, item?.startMinutes, item?.id, draft.start, depart]);
  const auto = mode === "rail" ? train : byRoad;
  // What was filled in for the old stations is wrong for the new ones. What someone typed is kept
  const was = useMemo(
    () => rerouted && item && saved?.mode === "rail" ? typedRide(nets, saved.from, saved.to, item.startMinutes) : null,
    [nets, rerouted, item, saved]);
  // Older bus rides have their route on its own. It shares the field with the number now
  const savedLine = modeChanged || !saved || (was && saved.line === was.line) ? ""
    : saved.mode === "bus" ? rideName(saved) : saved.line ?? "";
  const savedNotes = was && item?.notes === transferNote(was) ? "" : item?.notes ?? "";
  const oldFare = Boolean(item && !item.budget.isOverridden && (modeChanged || (was?.fare && budget?.amount === was.fare.amount)));
  const autoFare = item?.budget.isOverridden ? undefined : auto?.fare;
  const walkThere = useMemo(
    () => mode === "rail" && day ? walkToStation(planned, day, nets, train?.from ?? from, minutes(depart), item?.id) : undefined,
    [mode, train, from, planned, day, nets, depart, item?.id]);
  // From another train's station there's no place before it to walk from, but the way there knows
  const autoWalk = train ? walkThere?.minutes ?? (way?.mode === "rail" ? way.walk : undefined) : byRoad?.walk;
  const [walk, setWalk, walkChanged] = useDraftField(key, autoWalk ?? saved?.walkMinutes ?? 0);
  const operator = operatorChanged ? pickedOperator : auto?.operator ?? pickedOperator;
  const [line, setLine, lineChanged, clearLine] = useDraftField(key, auto?.line ?? savedLine);
  const forGroup = !autoFare && !modeChanged && budget?.unit === "group_total";
  const legs = lineChanged ? null : train ?? (rerouted ? null : savedLegs(nets, saved, minutes(depart)));
  const [arrive, setArrive, arriveChanged] = useDraftField(key, formatMinutesToTime(auto
    ? minutes(depart) + auto.minutes
    : Math.min(1440, initialStart + (item?.durationMinutes ?? 30))));
  const [fare, setFare, fareChanged] = useDraftField(key, autoFare ? String(autoFare.amount) : budget && !oldFare ? String(budget.amount) : "");
  const [currency, setCurrency, currencyChanged] = useDraftField<CurrencyCode>(key, autoFare?.currency ?? budget?.currency ?? resolveCityMeta(day?.city ?? "")?.currency ?? savedCurrency() ?? "PHP");
  const [notes, setNotes, notesChanged] = useDraftField(key, savedNotes);
  const routeChanged = modeChanged || operatorChanged || lineChanged || fromChanged || toChanged;
  const dirty = routeChanged || walkChanged || lockChanged || bookedChanged || moved || departChanged || arriveChanged || fareChanged || currencyChanged || notesChanged;
  // Reset inline duration & overlap shift state when switching rides
  useLayoutEffect(() => {
    setEditingDuration(false);
    setShiftLater(false);
  }, [key]);
  // Focus and select the duration input as soon as it opens inline
  useLayoutEffect(() => {
    if (!editingDuration) return;
    durationInputRef.current?.focus();
    durationInputRef.current?.select();
  }, [editingDuration]);
  // Puts back what was typed here before stepping to another ride
  useLayoutEffect(() => {
    const e = draft.edits;
    if (!e) return;
    if (e.dayId !== undefined) setDayId(e.dayId);
    if (e.mode !== undefined) setMode(e.mode);
    if (e.operator !== undefined) setOperator(e.operator);
    if (e.line !== undefined) setLine(e.line);
    if (e.walk !== undefined) setWalk(e.walk);
    if (e.locked !== undefined) setLocked(e.locked);
    if (e.booked !== undefined) setBooked(e.booked);
    if (e.from !== undefined) setFrom(e.from);
    if (e.to !== undefined) setTo(e.to);
    if (e.depart !== undefined) setDepart(e.depart);
    if (e.arrive !== undefined) setArrive(e.arrive);
    if (e.fare !== undefined) setFare(e.fare);
    if (e.currency !== undefined) setCurrency(e.currency);
    if (e.notes !== undefined) setNotes(e.notes);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);
  const stations = mode === "rail" && canEdit && nets.length ? "subway-stations" : undefined;
  const before = draft.previous?.item && trip.items.find(i => i.id === draft.previous?.item?.id);
  const start = minutes(depart);
  const end = arrive === "00:00" && start > 0 ? 1440 : minutes(arrive);
  const duration = end - start;
  // Ours is the usual time, not a promise. One somebody typed is taken as it is
  const worked = !arriveChanged && Boolean(auto || legs?.minutes === duration);
  const valid = Boolean(day && !removed && canEdit && from.trim() && to.trim() && duration > 0);
  // A chosen railway stays on offer when the day moves somewhere else
  const nearby = useMemo(() => railwaysOn(trip, dayId), [trip, dayId]);
  const railways = operator && !nearby.includes(operator) ? [operator, ...nearby] : nearby;
  const ride: TransitRide = {
    // A station someone typed gets its full name
    mode, from: auto?.from ?? from.trim(), to: auto?.to ?? to.trim(),
    operator: mode === "rail" ? operator || undefined : undefined,
    line: line.trim() || undefined,
    walkMinutes: walkTo({ ride: { mode, walkMinutes: walk, from, to } }) || undefined,
  };
  const timed = { ride, startMinutes: start };
  // Carrying on from a ride that ends at this station, so there's no walk to it unless one was set
  const change = walk > 0 ? undefined : trip.items.find(i =>
    i.dayId === dayId && i.id !== item?.id && !i.isAllDay && changeWait(i, timed) !== null);
  const transfer = tightTransfer(change, timed);
  const maps = useMemo(() => {
    if (!day || !ride.from || !ride.to) return [];
    const [a, b] = mapEnds(planned, day, nets, ride, start, item?.id);
    return mapLinks(a, b, mode, day.city);
  }, [planned, day, nets, ride.from, ride.to, start, item?.id, mode]);
  const after = useMemo(
    () => day && ride.to ? walkFromStation(planned, day, nets, ride, start, item?.id) : undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [planned, day, nets, mode, ride.to, start, item?.id]);
  // The walks are ours even when the times were typed, so with them it's an estimate
  const total = duration > 0 ? doorToDoor(duration, walkTo(timed), after) : undefined;
  const dayStops = getSortedDayTimedItems(current, dayId);
  const possibleRoom = editable && duration > 0
    ? suggestion && !item && dayId === suggestion.dayId
      ? roomForRide(current, dayStops, suggestion.fromId, { start }, end + (after?.minutes ?? 0))
      : roomAfterRide(current, dayStops, item?.id, start, end + (after?.minutes ?? 0))
    : new Map<string, number>();
  const room = shiftLater ? possibleRoom : new Map<string, number>();
  const spread = withTimes(trip, room);
  const makesWay = trip.items.find(i => room.has(i.id));
  const wouldMove = trip.items.find(i => possibleRoom.has(i.id));
  const clashes = (since: number) => spread.items.find(i => i.dayId === dayId && i.id !== item?.id && !i.isAllDay &&
    leaveAt(i) < end && i.startMinutes + i.durationMinutes > since);
  const conflict = clashes(start);
  const walkConflict = !conflict && clashes(leaveAt(timed));
  const canSave = dirty || room.size > 0;
  const service = mode === "bus"
    ? ["Bus", ride.line].filter(Boolean).join(" ")
    : [ride.operator || modes[mode].label, ride.line].filter(Boolean).join(" · ");

  function openDurationEdit() {
    if (!editable) return;
    beforeArriveRef.current = arrive;
    setDurationText(duration > 0 ? String(duration) : "");
    setEditingDuration(true);
  }

  function handleDurationChange(value: string) {
    setDurationText(value);
    const parsed = parseDurationMinutes(value);
    if (parsed === null) return;
    setArrive(formatMinutesToTime(Math.min(1440, start + parsed)));
  }

  function cancelDurationEdit() {
    if (beforeArriveRef.current !== null) setArrive(beforeArriveRef.current);
    setEditingDuration(false);
  }

  function commitDurationEdit() {
    setEditingDuration(false);
  }

  /** Swaps in another ride, with the ticket sliding the way it was asked to go */
  function step(form: Element, change: () => void, back = false) {
    passOn(form.querySelector<HTMLElement>(".ride-ticket")!, () => {
      setWalkOpen(false);
      setEditingDuration(false);
      setShiftLater(false);
      change();
    }, back);
    const behavior = calm() ? "auto" : "smooth";
    form.closest(".sheet-body")?.scrollTo({ top: 0, behavior });
    form.querySelector(".ride-operators")?.scrollTo({ left: 0, behavior });
    // Only a new ride has something to type first. Anywhere else the keyboard would be in the way
    const focus = back || draft.next ? form.querySelector<HTMLElement>(".ride-next") : toRef.current;
    focus?.focus({ preventScroll: true });
  }

  function goBack(e: React.MouseEvent) {
    const edits: RideEdits = {
      dayId: moved ? dayId : undefined,
      mode: modeChanged ? mode : undefined,
      operator: operatorChanged ? operator : undefined,
      line: lineChanged ? line : undefined,
      walk: walkChanged ? walk : undefined,
      locked: lockChanged ? locked : undefined,
      booked: bookedChanged ? booked : undefined,
      from: fromChanged ? from : undefined,
      to: toChanged ? to : undefined,
      depart: departChanged ? depart : undefined,
      arrive: arriveChanged ? arrive : undefined,
      fare: fareChanged ? fare : undefined,
      currency: currencyChanged ? currency : undefined,
      notes: notesChanged ? notes : undefined,
    };
    step(e.currentTarget.closest("form")!, () => onBack(edits), true);
  }

  // What was typed in the ride after this one isn't saved yet, so Save goes on to it rather than closing
  const waiting = Object.values(draft.next?.edits ?? {}).some(value => value !== undefined);

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    const form = e.currentTarget as Element;
    const next = waiting || ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value === "next";
    const id = item?.id ?? `it-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const finish = (done: ItineraryItem) => next ? step(form, () => onNext(done)) : dismissSheet(form);
    if (item && !canSave) return finish(item);
    const title = ride.line || ride.operator ? service : modes[mode].label + " · " + ride.from + " → " + ride.to;
    const done: ItineraryItem = {
      ...item, id, dayId,
      suggested: !item && way && auto && !dirty && start === way.start ? true : undefined,
      title: item && !routeChanged ? item.title : title,
      ride: saved && !routeChanged ? { ...saved, walkMinutes: ride.walkMinutes } : ride,
      category: "transit", startMinutes: start, locked: locked || undefined, booked: booked || undefined,
      durationMinutes: item && !auto && !departChanged && !arriveChanged ? item.durationMinutes : duration,
      notes: item && !rerouted && !notesChanged ? item.notes : notes.trim(), addedBy: item?.addedBy ?? userId, updatedBy: userId,
      updatedAt: new Date().toISOString(),
      location: item?.location ?? { auto: null, manual: null, isOverridden: false, source: "manual" },
      budget: autoFare && !fareChanged && !currencyChanged ? {
        auto: { ...autoFare, unit: "per_person" }, manual: null, isOverridden: false,
        source: "maps", sourceLabel: auto!.source, fetchedAt: auto!.updated,
      } : item && !oldFare && !fareChanged && !currencyChanged ? item.budget : {
        auto: null, isOverridden: fare !== "", source: "manual",
        manual: fare === "" ? null : { amount: Number(fare), currency, unit: forGroup ? "group_total" : "per_person" },
      },
    };
    onSave(done, room);
    finish(done);
  }

  return (
    <ModalSheet open onClose={onClose} title={!canEdit ? "Transit" : item ? "Edit transit" : "Add transit"}
      dirty={canSave || waiting}
      notice={removed ? "This ride was removed. You can still copy your notes." : !day && "This day was removed. Choose another day."}
      done={canEdit && <button form="ride-form" type="submit" className="sheet-done" disabled={!valid}>{item ? "Save" : "Add"}</button>}>
      <form id="ride-form" onSubmit={save}>
        <fieldset disabled={!canEdit} className="ride-form min-w-0">
        <div className="ride-modes" role="group" aria-label="Transport">
          {(Object.keys(modes) as TransitRide["mode"][]).map(key => {
            const { icon: Icon, label } = modes[key];
            const way = fromChanged || toChanged ? undefined : ways.find((w) => w.mode === key);
            // The best way now can be another than the one that was saved, and the ticket has that one's time
            const takes = way && (key === mode && duration > 0 ? total ?? duration : doorToDoor(way.minutes, way.walk, way.after) ?? way.minutes);
            return <button type="button" key={key} aria-pressed={mode === key}
              onClick={() => { if (mode !== key) { setMode(key); clearLine(); } }}>
              <Icon aria-hidden="true" />{label}{takes && <small>{formatDuration(takes)}</small>}
            </button>;
          })}
        </div>
        <div className="ride-ticket">
          <div className="ride-service"><RideMark ride={ride} /><b>{legs && legs.legs.length > 1 ? legs.operator : service}</b>
            {!editable ? (
              <output>{duration <= 0 ? "—" : total ? <>Est. {formatDuration(total)} <small>{formatDuration(total - duration)} walk</small></>
                : `${worked ? "Est. " : ""}${formatDuration(duration)}`}</output>
            ) : editingDuration ? (
              <label className="ride-duration editing">
                <input
                  ref={durationInputRef}
                  type="text"
                  inputMode="numeric"
                  aria-label="Ride duration in minutes"
                  value={durationText}
                  size={Math.max(2, durationText.length || 2)}
                  onChange={e => handleDurationChange(e.target.value)}
                  onBlur={commitDurationEdit}
                  onKeyDown={e => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitDurationEdit();
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      cancelDurationEdit();
                    }
                  }}
                />
                <small>min</small>
              </label>
            ) : (
              <button
                type="button"
                className="ride-duration"
                title="Edit ride duration"
                aria-label={duration > 0 ? `Ride duration ${formatDuration(duration)}. Tap to edit` : "Edit ride duration"}
                onClick={openDurationEdit}
              >
                {duration <= 0 ? "—" : total
                  ? <>Est. <span className="ride-duration-val">{formatDuration(total)}</span> <small>{formatDuration(total - duration)} walk</small></>
                  : <>{worked ? "Est. " : ""}<span className="ride-duration-val">{formatDuration(duration)}</span></>}
              </button>
            )}
          </div>
          {before?.ride && (
            <button type="button" className="ride-back" onClick={goBack}
              aria-label={`Back to ${before.ride.from} → ${before.ride.to}, ${formatMinutesToTime(before.startMinutes)}`}>
              <ChevronLeft size={16} aria-hidden="true" />
              <span>{before.ride.from} → {before.ride.to}</span>
              <time>{formatMinutesToTime(before.startMinutes)}</time>
            </button>
          )}
          {!change && (mode === "rail" || mode === "bus") && (canEdit || walk > 0) && (
            <div className="ride-walk">
              <button type="button" aria-expanded={walkOpen} onClick={() => setWalkOpen(!walkOpen)}>
                <Footprints aria-hidden="true" />
                {walkThere?.exit && walk === walkThere.minutes ? `Walk to Exit ${walkThere.exit}` : walkLabel(mode)}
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
          <div className="ride-route" data-legs={legs?.legs.length} style={legs ? {
            "--line-first": lineColor(legs.legs[0].line, legs.operator.startsWith("Busan")),
            "--line-last": lineColor(legs.legs.at(-1)!.line, legs.operator.startsWith("Busan")),
          } as React.CSSProperties : undefined}>
            <div>
              <input aria-label="From" required placeholder="From" list={stations} value={from} onChange={e => setFrom(e.target.value)} />
              <input aria-label="Departure time" type="time" required disabled={locked || dayLocked} value={depart} onChange={e => setDepart(e.target.value)} />
            </div>
            {legs && <RideLegs ride={legs} operator={legs.operator} />}
            <div>
              <input ref={toRef} aria-label="To" required placeholder="To" list={stations} value={to} onChange={e => setTo(e.target.value)} />
              <input aria-label="Arrival time" type="time" required disabled={locked || dayLocked} value={arrive} onChange={e => setArrive(e.target.value)} />
            </div>
            <button type="button" aria-label="Swap origin and destination" onClick={() => { setFrom(to); setTo(from); }}>
              <ArrowDownUp aria-hidden="true" size={17} />
            </button>
          </div>
          {stations && <datalist id={stations}>
            {nets.flatMap(net => stationNames(net).map(name => <option key={`${net.city} ${name}`} value={name} />))}
          </datalist>}
          {after && <p className="ride-source">
            {formatDuration(after.minutes)} walk from {after.exit ? `Exit ${after.exit}` : mode === "bus" ? "the stop" : "the station"}
          </p>}
          {maps.length > 0 && <p className="ride-source">
            {auto || legs || total ? "Estimate only. Check" : "Open in"}{" "}
            {maps.map((link, i) => <Fragment key={link.app}>
              {i > 0 && " or "}<MapAnchor link={link}>{link.app}</MapAnchor>
            </Fragment>)}
          </p>}
          {duration <= 0 ? <p role="alert">Choose a later arrival on the same day.</p> :
            (makesWay || conflict || walkConflict || wouldMove) && (
              <div className="ride-overlap" role="status" data-shifted={makesWay ? "" : undefined}>
                <span>
                  {makesWay
                    ? room.size > 1
                      ? `Moves ${room.size} stops back, starting with ${makesWay.title}`
                      : `Moves ${makesWay.title} to ${formatMinutesToTime(room.get(makesWay.id)!)}`
                    : conflict
                      ? `Overlaps with ${conflict.title}`
                      : walkConflict
                        ? `The walk overlaps with ${walkConflict.title}`
                        : `Walk reaches ${wouldMove!.title}`}
                </span>
                {possibleRoom.size > 0 && editable && (
                  <button
                    type="button"
                    className="ride-shift"
                    aria-pressed={shiftLater}
                    onClick={() => setShiftLater(v => !v)}
                  >
                    {shiftLater ? <><Check size={13} aria-hidden="true" />Shifting later stops</> : "Shift later stops"}
                  </button>
                )}
              </div>
            )}
          {duration > 0 && transfer !== null && <p role="status">Only {transfer} min to transfer</p>}
          {/* A walk ends where you are going, and one to a station belongs to its train or bus */}
          {canEdit && !removed && !dayLocked && (mode !== "walk" || draft.next) && <button type="submit" name="then" value="next" className="ride-next" disabled={!valid || end >= 1440}>
            {draft.next ? "Next ride" : <><Plus size={17} aria-hidden="true" />Add next ride</>}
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
              placeholder={mode === "rail" ? "e.g. Haruka 15" : mode === "bus" ? "e.g. 205 · Kinkakuji-michi" : "Optional"} />
          </Field>
          <Field label={forGroup ? "Fare for the group" : "Fare per person"}
            aside={autoFare && !fareChanged && !currencyChanged && <small>{autoFare.currency === "KRW" ? "Adult, transit card" : "Adult"}</small>}>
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
        {canEdit && !removed && (
          <div className="slip">
            <BookedSetting booked={booked} onChange={setBooked} />
            <LockSetting locked={locked} withDay={dayLocked} onChange={setLocked} />
          </div>
        )}
        {item && canEdit && !removed && !locked && !dayLocked && <button type="button" className="sheet-row sheet-remove" onClick={e => { onRemove({ ...item, locked }); dismissSheet(e.currentTarget); }}>Remove transit</button>}
        {suggestion && !item && canEdit && !dayLocked && !day?.hiddenRides?.includes(rideKey(suggestion)) &&
          <button type="button" className="sheet-row ride-hide" onClick={e => { onHide(suggestion); dismissSheet(e.currentTarget); }}>Hide this suggestion</button>}
        </fieldset>
      </form>
    </ModalSheet>
  );
}
