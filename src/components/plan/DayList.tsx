"use client";

import { Fragment, useRef } from "react";
import {
  AlertTriangle,
  BedDouble,
  MapPin,
  Pencil,
  Pin,
  Plane,
  Plus,
  Timer,
  TrainFront,
} from "lucide-react";
import { PlacePhoto } from "@/components/PlacePhoto";
import { startPress, useCarriedStop, useDropZone } from "@/components/plan/drag";
import { TransportIcon } from "@/components/plan/TransportIcon";
import { IconButton } from "@/components/Shell";
import { convertToPhp, formatPhp, getBudgetPhpPerPerson } from "@/lib/currency";
import { getItemIssues, lastTrainTimes, minutesIfToday } from "@/lib/day-plan";
import { buildSinglePlaceMapsUrl } from "@/lib/google-maps";
import { placeInOrder } from "@/lib/reorder";
import { formatDuration, formatMinutesToTime } from "@/lib/travel";
import {
  computeDayMetrics,
  formatDayShortDate,
  getDayAllDayItems,
  getSortedDayTimedItems,
  resolveTravelSegment,
} from "@/lib/trip-helpers";
import {
  getEffectiveField,
  type ExchangeRatesState,
  type ItineraryItem,
  type TravelSegment,
  type Trip,
  type TripDay,
} from "@/types/trip";

const weekday = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" });

export const routeOf = (day: TripDay) =>
  day.transferToCity ? `${day.city} → ${day.transferToCity}` : day.city;

export interface DayActions {
  onEditDay: (day: TripDay) => void;
  onSelectItem: (item: ItineraryItem) => void;
  onSelectSegment: (
    from: ItineraryItem,
    to: ItineraryItem,
    segment: TravelSegment
  ) => void;
  onOpenFlights: () => void;
  onRunningLate: () => void;
}

interface DayListProps extends DayActions {
  trip: Trip;
  day: TripDay;
  rates: ExchangeRatesState;
  /** Set in the agenda, where each day has its own heading */
  agenda?: { onOpen: () => void; onAdd: () => void };
}

export function DayList({
  trip,
  day,
  rates,
  agenda,
  onEditDay,
  onSelectItem,
  onSelectSegment,
  onOpenFlights,
  onRunningLate,
}: DayListProps) {
  const listRef = useRef<HTMLOListElement>(null);
  const carried = useCarriedStop();
  const stops = getSortedDayTimedItems(trip, day.id);
  const allDay = getDayAllDayItems(trip, day.id);
  const flights = (trip.details?.flights ?? []).filter((f) => f.date === day.date);
  const totals = computeDayMetrics(trip, day.id, rates.toPhp);
  const name = `${weekday.format(new Date(`${day.date}T12:00:00Z`))}, ${formatDayShortDate(day.date)}`;
  const sums = [
    totals.phpPerPerson > 0 ? `${formatPhp(totals.phpPerPerson)} per person` : "",
    totals.totalTravelMinutes > 0 ? `${formatDuration(totals.totalTravelMinutes)} getting around` : "",
  ].filter(Boolean);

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
    return {
      key: `${zone}-${index}`,
      dayId: day.id,
      same,
      start: same ? moving?.startMinutes : placed?.start,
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
            <button type="button" onClick={agenda.onOpen}>
              <span>
                {name}
                <small>{routeOf(day)}</small>
              </span>
            </button>
          </h2>
          <IconButton icon={Plus} label={`Add on ${formatDayShortDate(day.date)}`} onClick={agenda.onAdd} />
        </div>
      ) : (
        <div className="day-extras">
          <button type="button" className="own-note set" onClick={() => onEditDay(day)}>
            <MapPin aria-hidden="true" />
            {routeOf(day)}
          </button>
          {minutesIfToday(day) !== null && stops.length > 0 && (
            <button type="button" className="own-note set" onClick={onRunningLate}>
              <Timer aria-hidden="true" />
              Running late
            </button>
          )}
          <button
            type="button"
            className={`own-note ${day.lastTrain ? "set" : ""}`}
            onClick={() => onEditDay(day)}
          >
            <TrainFront aria-hidden="true" />
            {day.lastTrain
              ? `Leave by ${lastTrainTimes(day.lastTrain).leaveLabel} for the ${day.lastTrain.time} last train`
              : "Add last train"}
          </button>
          <button
            type="button"
            className={`own-note ${day.notes ? "set full" : ""}`}
            onClick={() => onEditDay(day)}
          >
            <Pencil aria-hidden="true" />
            {day.notes || "Add a note"}
          </button>
        </div>
      )}
      {agenda && day.notes && <p className="own-note">{day.notes}</p>}

      {(flights.length > 0 || allDay.length > 0) && (
        <ul className="booking-lines">
          {flights.map((f) => (
            <li key={f.id}>
              <button type="button" onClick={onOpenFlights}>
                <Plane aria-hidden="true" />
                <b>
                  {f.fromCode} to {f.toCode}
                </b>
                <small>{[f.departTime, f.flightNumber].filter(Boolean).join(" · ")}</small>
              </button>
            </li>
          ))}
          {allDay.map((item) => (
            <li
              key={item.id}
              data-stop={item.id}
              data-lifting={carried === item.id ? "" : undefined}
              onPointerDown={(e) =>
                startPress(e, { kind: "stop", id: item.id, minutes: item.durationMinutes, allDay: true })
              }
            >
              <button type="button" onClick={() => onSelectItem(item)}>
                {item.category === "stay" ? (
                  <BedDouble aria-hidden="true" />
                ) : (
                  <Pin aria-hidden="true" />
                )}
                <b>{item.title}</b>
                <small>All day</small>
              </button>
            </li>
          ))}
        </ul>
      )}

      {!agenda && sums.length > 0 && <p className="day-sum">{sums.join(" · ")}</p>}

      <ol
        ref={listRef}
        className="timeline"
        aria-label={name}
        data-sorting={sorting ? "" : undefined}
        style={sorting ? ({ "--grows": `${sorting.grows}px` } as React.CSSProperties) : undefined}
      >
        {stops.map((item, i) => {
          const next = stops[i + 1];
          const segment = next ? resolveTravelSegment(trip, item, next) : null;
          return (
            <Fragment key={item.id}>
              <Stop
                trip={trip}
                day={day}
                item={item}
                rates={rates}
                lifting={carried === item.id}
                shift={over?.shifts?.get(item.id) ?? 0}
                onSelect={onSelectItem}
              />
              {next && segment && !agenda && (
                <TravelLine
                  from={item}
                  to={next}
                  segment={segment}
                  rates={rates}
                  onSelect={() => onSelectSegment(item, next, segment)}
                />
              )}
            </Fragment>
          );
        })}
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
      {stops.length === 0 && !agenda && <p className="empty-plan">Nothing planned yet</p>}
    </section>
  );
}

function Stop({
  trip,
  day,
  item,
  rates,
  lifting,
  shift,
  onSelect,
}: {
  trip: Trip;
  day: TripDay;
  item: ItineraryItem;
  rates: ExchangeRatesState;
  lifting: boolean;
  /** How far it slides to make room */
  shift: number;
  onSelect: (item: ItineraryItem) => void;
}) {
  const place = trip.savedPlaces.find((p) => p.id === item.savedPlaceId);
  const location = getEffectiveField(item.location);
  const price = getBudgetPhpPerPerson(
    getEffectiveField(item.budget),
    Math.max(1, trip.members.length),
    rates.toPhp
  );
  const issues = getItemIssues(trip, day, item);
  const end = item.startMinutes + item.durationMinutes;

  return (
    <li
      className="planned-stop"
      data-stop={item.id}
      data-lifting={lifting ? "" : undefined}
      style={shift ? { transform: `translateY(${shift}px)` } : undefined}
      onPointerDown={(e) =>
        startPress(e, { kind: "stop", id: item.id, minutes: item.durationMinutes })
      }
    >
      <button
        type="button"
        className="stop-photo"
        tabIndex={-1}
        aria-hidden="true"
        onClick={() => onSelect(item)}
      >
        <PlacePhoto
          tripId={trip.id}
          name={item.title}
          city={location?.city ?? day.city}
          category={item.category}
          guideId={item.guideId}
          attachment={item.attachments?.[0] ?? place?.attachments?.[0]}
        />
      </button>
      <div className="stop-main">
        <button
          type="button"
          className="stop-label"
          aria-haspopup="dialog"
          onClick={() => onSelect(item)}
        >
          <time dateTime={`${day.date}T${formatMinutesToTime(item.startMinutes)}`}>
            {formatMinutesToTime(item.startMinutes)}–{formatMinutesToTime(end)}
            {price > 0 && <span> · {formatPhp(price)}</span>}
          </time>
          <b>{item.title}</b>
          {item.notes && <span className="note">{item.notes}</span>}
        </button>
        {issues.map((issue) => (
          <small key={issue} className="stop-warning">
            <AlertTriangle aria-hidden="true" />
            {issue}
          </small>
        ))}
      </div>
      <a
        className="icon-button map-link"
        href={buildSinglePlaceMapsUrl(item.title, location)}
        target="_blank"
        rel="noreferrer"
        aria-label={`Open ${item.title} in Maps`}
        title="Open in Maps"
      >
        <MapPin aria-hidden="true" />
      </a>
    </li>
  );
}

function TravelLine({
  from,
  to,
  segment,
  rates,
  onSelect,
}: {
  from: ItineraryItem;
  to: ItineraryItem;
  segment: TravelSegment;
  rates: ExchangeRatesState;
  onSelect: () => void;
}) {
  const time = getEffectiveField(segment.travelTime);
  if (!time) return null;
  const fare = segment.transitFare ? getEffectiveField(segment.transitFare) : null;
  const gap = to.startMinutes - (from.startMinutes + from.durationMinutes);
  const tight = time.minutes > gap;
  return (
    <li className="travel-line">
      <button type="button" aria-haspopup="dialog" className={tight ? "tight" : ""} onClick={onSelect}>
        <TransportIcon mode={time.mode} />
        {[
          formatDuration(time.minutes),
          fare && fare.amount > 0
            ? formatPhp(convertToPhp(fare.amount, fare.currency, rates.toPhp))
            : "",
          tight ? `only ${formatDuration(Math.max(0, gap))} free` : "",
        ]
          .filter(Boolean)
          .join(" · ")}
      </button>
    </li>
  );
}
