"use client";

import { TierMark } from "./PlanTiers";
import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Plus } from "lucide-react";
import { BedDouble, Lock, Pin, QrCode, Timer, TrainFront } from "@/components/icons";
import { calm, ease, startPress, useCarriedStop, useDropZone } from "@/components/plan/drag";
import { BookedBadge } from "@/components/Booked";
import { KlookBadge } from "@/components/KlookOptions";
import { DayLockMark, LockMark, ownLock } from "@/components/Lock";
import { StopPhoto } from "@/components/plan/StopPhoto";
import { LastWalkLine, SuggestedLine, TransitLine, WalkLine, isTransit } from "./TransitLine";
import { DaySky, StopSky, WeatherCredit } from "@/components/plan/Weather";
import { EmptyMark } from "@/components/Postcards";
import { IconButton } from "@/components/Shell";
import { useCanEdit } from "@/lib/can-edit";
import { useGlide } from "@/lib/motion";
import { usePlaceDetails } from "@/lib/place-details";
import { getItemIssues, lastTrainTimes, minutesIfToday, walkTo } from "@/lib/day-plan";
import { dayLine, type DayPassLine } from "@/lib/passes";
import { placeInOrder, timeInList } from "@/lib/reorder";
import { canHaveBackup } from "@/lib/stops";
import { savedLegs, suggestRides, walkFromStation, type RideSuggestion, type Walk } from "@/lib/suggest-ride";
import type { SubwayRide } from "@/lib/transit";
import { useNetworks } from "@/lib/transit-net";
import { getEffectiveField } from "@/types/trip";
import { useWeather } from "@/lib/use-weather";
import type { StopWeather } from "@/lib/weather";
import { formatMinutesToTime } from "@/lib/travel";
import {
  formatDayShortDate,
  getDayAllDayItems,
  getSortedDayTimedItems,
} from "@/lib/trip-helpers";
import {
  type ItineraryItem,
  type Trip,
  type TripDay,
} from "@/types/trip";

const weekday = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" });

export const routeOf = (day: TripDay) =>
  day.transferToCity ? `${day.city} → ${day.transferToCity}` : day.city;

export interface DayActions {
  onEditDay: (day: TripDay) => void;
  onSelectItem: (item: ItineraryItem) => void;
  onRunningLate: () => void;
  onAddRide: (ride: RideSuggestion) => void;
  /** Trades a stop with its backup */
  onSwapBackup: (itemId: string) => void;
  onOpenDayPasses?: (line: DayPassLine) => void;
}

/** Minutes into the day there, or null when it isn't today. Draws again when that changes.
    Working it out is slow, so the agenda's other days don't keep asking. */
function useNow(day: TripDay, always: boolean) {
  const now = minutesIfToday(day);
  const [, tick] = useState(now);
  const watch = always || now !== null;
  useEffect(() => {
    if (!watch) return;
    const timer = setInterval(() => tick(minutesIfToday(day)), 30_000);
    return () => clearInterval(timer);
  }, [day, watch]);
  return now;
}

interface DayListProps extends DayActions {
  trip: Trip;
  day: TripDay;
  /** Set in the agenda, where each day has its own heading */
  agenda?: { onOpen: (dayId: string) => void; onAdd: (dayId: string) => void };
}

export const DayList = memo(function DayList({
  trip,
  day,
  agenda,
  onEditDay,
  onSelectItem,
  onRunningLate,
  onAddRide,
  onSwapBackup,
  onOpenDayPasses,
}: DayListProps) {
  const listRef = useRef<HTMLOListElement>(null);
  const allDayRef = useRef<HTMLUListElement>(null);
  useGlide(listRef, day.id);
  useGlide(allDayRef, day.id);
  const carried = useCarriedStop();
  const now = useNow(day, !agenda);
  const stops = useMemo(() => getSortedDayTimedItems(trip, day.id), [trip, day.id]);
  const weather = useWeather(trip, day);
  const nets = useNetworks(trip, day);
  const rides = useMemo(() => suggestRides(trip, day, nets), [trip, day, nets]);
  const legs = useMemo(() => new Map(trip.items.filter((item) => item.dayId === day.id && item.ride)
    .map((item) => [item.id, savedLegs(nets, item.ride, item.startMinutes) ?? undefined])), [trip, day, nets]);
  const lastWalks = useMemo(() => new Map(trip.items.filter((item) => item.dayId === day.id && item.ride)
    .map((item) => [item.id, rides.has(item.id) ? undefined : walkFromStation(trip, day, nets, item.ride!, item.startMinutes, item.id)])), [trip, day, nets, rides]);
  // Ours, not a map app's, so the day says so once
  const estimated = rides.size > 0 || [...legs.values(), ...lastWalks.values()].some(Boolean);
  const canEdit = useCanEdit();
  const canAdd = canEdit && !day.locked;
  const allDay = getDayAllDayItems(trip, day.id);
  const passLine = useMemo(() => {
    void now;
    return !agenda ? dayLine(trip, day, new Date()) : null;
  }, [trip, day, agenda, now]);
  const name = `${weekday.format(new Date(`${day.date}T12:00:00Z`))}, ${formatDayShortDate(day.date)}`;

  const zone = `list-${day.id}`;
  const over = useDropZone(zone, ({ payload, top: cardTop, middle }) => {
    const list = listRef.current;
    const id = payload.kind === "stop" ? payload.id : "";
    const moving = trip.items.find((i) => i.id === id);
    const others = stops.filter((s) => s.id !== id);
    const home = stops.findIndex((s) => s.id === id);
    if (payload.kind === "stop" && payload.allDay) {
      return { key: zone, dayId: day.id, same: moving?.dayId === day.id };
    }
    const ride = payload.kind === "ride";
    if (ride && list && others.length === 0) {
      const start = timeInList([], middle - list.getBoundingClientRect().top);
      return { key: `${zone}-${start}`, dayId: day.id, start, exact: true };
    }
    if (!list || others.length === 0) return { key: zone, dayId: day.id, same: home >= 0 };

    // Where every stop rests, whatever it has slid to for now
    const rows = [...list.querySelectorAll<HTMLElement>("[data-stop]")].map((el) => ({
      id: el.dataset.stop!,
      top: el.offsetTop,
      height: el.offsetHeight,
    }));
    // A neighbor gives way once the card's leading edge is halfway over it
    const listTop = list.getBoundingClientRect().top;
    const [leadUp, center, leadDown] = [cardTop, middle, 2 * middle - cardTop].map((y) => y - listTop);
    const index = rows.filter((r, i) => {
      const edge = home < 0 ? center : i < home ? leadUp : leadDown;
      return r.id !== id && r.top + r.height / 2 < edge;
    }).length;

    // Stack them in the new order, keeping the space between one place and the next
    const height = rows.find((r) => r.id === id)?.height ?? 84;
    const order = rows.filter((r) => r.id !== id);
    order.splice(index, 0, { id: "", top: 0, height });
    const shifts = new Map<string, number>();
    let slotTop = 0;
    let top = rows[0].top;
    order.forEach((row, i) => {
      if (row.id) shifts.set(row.id, top - row.top);
      else slotTop = top;
      const here = rows[i];
      const next = rows[i + 1];
      top += row.height + (here && next ? next.top - here.top - here.height : 0);
    });
    const placed = placeInOrder(trip, others, index, payload.minutes, moving);
    const same = home === index;
    const picked = ride
      ? timeInList(rows.flatMap((r) => {
          const stop = stops.find((s) => s.id === r.id);
          return stop ? [{ middle: r.top + r.height / 2, start: stop.startMinutes, end: stop.startMinutes + stop.durationMinutes }] : [];
        }), center)
      : undefined;
    return {
      key: `${zone}-${index}-${picked ?? ""}`,
      exact: ride,
      dayId: day.id,
      same,
      start: picked ?? (same ? moving?.startMinutes : placed?.start),
      pushed: placed?.pushed,
      shifts,
      slot: { top: slotTop, height, grows: home < 0 ? height : 0 },
    };
  });
  const sorting = over?.slot ?? null;

  return (
    <section
      className={`day-block winter ${agenda ? "agenda-block" : ""}`}
      aria-label={name}
      data-over={over ? "" : undefined}
      data-drop={zone}
    >
      {agenda ? (
        <div className="day-title">
          <h2>
            <button type="button" onClick={() => agenda.onOpen(day.id)}>
              <span>
                {name}<DayLockMark day={day} />
                <small>{routeOf(day)}{weather.day && ` · ${weather.day.summary}`}</small>
              </span>
            </button>
          </h2>
          {weather.day && <DaySky weather={weather.day} />}
          {canAdd && <IconButton icon={Plus} label={`Add on ${formatDayShortDate(day.date)}`} onClick={() => agenda.onAdd(day.id)} />}
        </div>
      ) : (
        <>
          {passLine && onOpenDayPasses && (
            <button
              type="button"
              className="own-note"
              onClick={() => onOpenDayPasses(passLine)}
            >
              {passLine.hotelOnly ? <BedDouble aria-hidden="true" /> : <QrCode aria-hidden="true" />}
              {passLine.text}
            </button>
          )}
          {now !== null && canAdd && stops.some((s) => !s.flightPart && s.startMinutes > now) && (
            <button type="button" className="own-note" onClick={onRunningLate}>
              <Timer aria-hidden="true" />
              Running late
            </button>
          )}
          {day.lastTrain && (
            <button type="button" className="own-note" onClick={() => onEditDay(day)}>
              <TrainFront aria-hidden="true" />
              Last train {day.lastTrain.time}, leave by {lastTrainTimes(day.lastTrain).leaveLabel}
            </button>
          )}
          {day.notes && (
            <button type="button" className="own-note" onClick={() => onEditDay(day)}>
              {day.notes}
            </button>
          )}
        </>
      )}

      {allDay.length > 0 && (
        <ul ref={allDayRef} className="booking-lines">
          {allDay.map((item) => (
            <li
              key={item.id}
              data-stop={item.id}
              data-lifting={carried === item.id ? "" : undefined}
              onPointerDown={!canEdit || item.locked ? undefined : (e) =>
                startPress(e, { kind: "stop", id: item.id, minutes: item.durationMinutes, allDay: true })
              }
            >
              <button type="button" onClick={() => onSelectItem(item)}>
                {ownLock(item, day) ? (
                  <Lock role="img" aria-label="Locked" />
                ) : item.category === "stay" ? (
                  <BedDouble aria-hidden="true" />
                ) : (
                  <Pin aria-hidden="true" />
                )}
                <b><TierMark item={item} />{item.title}</b>
                <BookedBadge trip={trip} item={item} variant="inline" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <ol
        ref={listRef}
        className="timeline"
        aria-label={name}
        data-sorting={sorting ? "" : undefined}
        style={sorting ? ({ "--grows": `${sorting.grows}px` } as React.CSSProperties) : undefined}
      >
        {stops.map((item, i) => (
          <Fragment key={item.id}>
          <Stop
            trip={trip}
            day={day}
            item={item}
            compactTransit={isTransit(item)}
            legs={legs.get(item.id)}
            after={lastWalks.get(item.id)}
            first={i === 0}
            last={i === stops.length - 1}
            lifting={carried === item.id}
            when={whenIs(item, now)}
            shift={over?.shifts?.get(item.id) ?? 0}
            weather={weather.stops.get(item.id)}
            onSelect={onSelectItem}
            canEdit={canEdit}
            onSwap={canAdd && !item.locked ? onSwapBackup : undefined}
          />
          {rides.has(item.id) && (
            <li className="day-transit ride-suggested" data-walk="">
              <SuggestedLine ride={rides.get(item.id)!} onAdd={canAdd ? onAddRide : undefined} />
            </li>
          )}
          </Fragment>
        ))}
        {sorting && (
          <li
            className="drop-slot"
            aria-hidden="true"
            style={{ height: sorting.height, transform: `translateY(${sorting.top}px)` }}
          >
            {over?.start !== undefined && formatMinutesToTime(over.start)}
          </li>
        )}
      </ol>
      {!agenda && estimated && <p className="weather-credit">Transit routes and times are estimates</p>}
      {!agenda && (weather.day || weather.stops.size > 0) && <WeatherCredit />}
      {stops.length === 0 && !agenda && <p className="empty-plan"><EmptyMark kind="other" />Nothing planned yet</p>}
    </section>
  );
});

const whenIs = (item: ItineraryItem, now: number | null) =>
  now === null || now < item.startMinutes ? undefined
    : now < item.startMinutes + item.durationMinutes ? "now" : "past";

/** On its own, so carrying a card only redraws the stops that make way for it. */
const Stop = memo(function Stop({
  trip,
  day,
  item,
  compactTransit,
  legs,
  after,
  first,
  last,
  lifting,
  when,
  shift,
  weather,
  canEdit,
  onSelect,
  onSwap,
}: {
  trip: Trip;
  day: TripDay;
  item: ItineraryItem;
  compactTransit: boolean;
  legs?: SubwayRide;
  /** The walk from where it ends to the next stop */
  after?: Walk;
  first: boolean;
  last: boolean;
  lifting: boolean;
  when?: "now" | "past";
  /** How far it slides to make room */
  shift: number;
  /** The same one until the forecast or the plan changes */
  weather?: StopWeather;
  canEdit: boolean;
  onSelect: (item: ItineraryItem) => void;
  /** Without it, the backup can't be swapped in */
  onSwap?: (itemId: string) => void;
}) {
  usePlaceDetails();
  const rowRef = useRef<HTMLLIElement>(null);
  // One takes the other's place: it rises as it goes in, and sinks as it goes back
  const swapped = Boolean(item.backup?.original);
  const wasSwapped = useRef(swapped);
  useLayoutEffect(() => {
    if (wasSwapped.current === swapped) return;
    wasSwapped.current = swapped;
    if (calm()) return;
    rowRef.current?.querySelectorAll(".stop-photo, .stop-label, .stop-backup > span").forEach((part) =>
      part.animate([{ opacity: 0, transform: `translateY(${swapped ? 10 : -10}px)` }, { opacity: 1, transform: "none" }],
        { duration: 260, easing: ease }));
  }, [swapped]);
  const issues = getItemIssues(trip, day, item);
  const end = item.startMinutes + item.durationMinutes;
  const walk = compactTransit && walkTo(item) > 0;
  // Where to go with the bags. The city alone says nothing
  const at = item.stay === "in" ? getEffectiveField(item.location) : null;
  const address = at && at.address !== at.city ? at.address : "";

  return (
    <li
      ref={rowRef}
      className={compactTransit ? "planned-stop day-transit" : "planned-stop"}
      data-stop={item.id}
      // A ride with nothing before or after it is where the line starts or stops
      data-starts={compactTransit && first ? "" : undefined}
      data-ends={compactTransit && last ? "" : undefined}
      data-walk={walk || after ? "" : undefined}
      data-when={when}
      aria-current={when === "now" ? "time" : undefined}
      data-lifting={lifting ? "" : undefined}
      style={shift ? { transform: `translateY(${shift}px)` } : undefined}
      onPointerDown={!canEdit || item.locked ? undefined : (e) =>
        startPress(e, { kind: "stop", id: item.id, minutes: item.durationMinutes })
      }
    >
      {compactTransit ? (
        <button type="button" className="transit-action" aria-haspopup="dialog" onClick={() => onSelect(item)}>
          {walk && <WalkLine item={item} />}
          <TransitLine trip={trip} item={item} day={day} warning={issues.join(". ")} legs={legs} underWalk={walk} after={after} />
          {after && <LastWalkLine item={item} walk={after} />}
        </button>
      ) : <>
      <button
        type="button"
        className="stop-photo"
        tabIndex={-1}
        aria-hidden="true"
        onClick={() => onSelect(item)}
      >
        <StopPhoto trip={trip} day={day} item={item} />
        <BookedBadge trip={trip} item={item} variant="photo" />
        <KlookBadge
          names={[item.title, trip.savedPlaces.find((p) => p.id === item.savedPlaceId)?.name]}
          url={item.klookUrl}
        />
      </button>
      <div className="stop-main">
        <button
          type="button"
          className="stop-label"
          aria-haspopup="dialog"
          onClick={() => onSelect(item)}
        >
          <b><TierMark item={item} />{item.title}</b>
          <time dateTime={`${day.date}T${formatMinutesToTime(item.startMinutes)}`}>
            {formatMinutesToTime(item.startMinutes)}–{formatMinutesToTime(end)}<LockMark item={item} day={day} />
          </time>
          {address && <small className="stop-address">{address}</small>}
        </button>
        {issues.map((issue) => (
          <small key={issue} className="stop-warning">
            <AlertTriangle aria-hidden="true" />
            {issue}
          </small>
        ))}
      </div>
      {weather && <StopSky weather={weather} />}
      {item.backup && canHaveBackup(item) && when !== "past" && (
        <div className="stop-backup">
          <span>{swapped ? "Was" : "Or"} {item.backup.title}</span>
          {onSwap && (
            <button type="button" aria-label={`${swapped ? "Undo, back" : "Swap"} to ${item.backup.title}`} onClick={() => onSwap(item.id)}>
              {swapped ? "Undo" : "Swap"}
            </button>
          )}
        </div>
      )}
      </>}
    </li>
  );
});
