"use client";

import { Fragment, useState } from "react";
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
import { currentDrag, endDrag, startDrag, type DropHandler } from "@/components/plan/drag";
import { TransportIcon } from "@/components/plan/TransportIcon";
import { IconButton } from "@/components/Shell";
import { convertToPhp, formatPhp, getBudgetPhpPerPerson } from "@/lib/currency";
import { getItemIssues, lastTrainTimes, minutesIfToday } from "@/lib/day-plan";
import { buildSinglePlaceMapsUrl } from "@/lib/google-maps";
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
  onDrop: DropHandler;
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
  onDrop,
}: DayListProps) {
  const [over, setOver] = useState(false);
  const stops = getSortedDayTimedItems(trip, day.id);
  const allDay = getDayAllDayItems(trip, day.id);
  const flights = (trip.details?.flights ?? []).filter((f) => f.date === day.date);
  const totals = computeDayMetrics(trip, day.id, rates.toPhp);
  const name = `${weekday.format(new Date(`${day.date}T12:00:00Z`))}, ${formatDayShortDate(day.date)}`;
  const sums = [
    totals.phpPerPerson > 0 ? `${formatPhp(totals.phpPerPerson)} per person` : "",
    totals.totalTravelMinutes > 0 ? `${formatDuration(totals.totalTravelMinutes)} getting around` : "",
  ].filter(Boolean);

  return (
    <section
      className={`day-block winter ${agenda ? "agenda-block" : ""}`}
      aria-label={name}
      data-over={over ? "" : undefined}
      onDragOver={(e) => {
        if (!currentDrag()) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        setOver(false);
        onDrop(e, day.id);
      }}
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
            <li key={item.id}>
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

      <ol className="timeline" aria-label={name}>
        {stops.map((item, i) => {
          const next = stops[i + 1];
          const segment = next ? resolveTravelSegment(trip, item, next) : null;
          return (
            <Fragment key={item.id}>
              <Stop trip={trip} day={day} item={item} rates={rates} onSelect={onSelectItem} />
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
  onSelect,
}: {
  trip: Trip;
  day: TripDay;
  item: ItineraryItem;
  rates: ExchangeRatesState;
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
      draggable
      onDragStart={(e) =>
        startDrag(e, { kind: "itinerary-item", id: item.id, minutes: item.durationMinutes })
      }
      onDragEnd={endDrag}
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
