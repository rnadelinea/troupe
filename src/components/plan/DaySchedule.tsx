"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { PlacePhoto } from "@/components/PlacePhoto";
import { startPress, useCarriedStop, useDropZone } from "@/components/plan/drag";
import { StretchHandle } from "@/components/plan/StretchHandle";
import { getItemIssues, minutesIfToday } from "@/lib/day-plan";
import { computeOverlapLayout } from "@/lib/overlap";
import { skyBetween } from "@/lib/sky";
import { formatDuration, formatMinutesToTime } from "@/lib/travel";
import {
  formatDayShortDate,
  formatDayWeekday,
  getDayAllDayItems,
  getSortedDayTimedItems,
} from "@/lib/trip-helpers";
import { getEffectiveField, type ItineraryItem, type Trip, type TripDay } from "@/types/trip";

const HOUR_PX = 64;
const STEP = 15;
const snap = (minutes: number) => Math.round(minutes / STEP) * STEP;

interface DayScheduleProps {
  trip: Trip;
  day: TripDay;
  onSelectItem: (item: ItineraryItem) => void;
  onResizeItem: (item: ItineraryItem, minutes: number) => void;
  onAdd: () => void;
}

/** One day drawn to scale, beside a rail in the colors of the sky. */
export function DaySchedule({
  trip,
  day,
  onSelectItem,
  onResizeItem,
  onAdd,
}: DayScheduleProps) {
  const lanesRef = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const update = () => setNow(minutesIfToday(day));
    update();
    const timer = setInterval(update, 30_000);
    return () => clearInterval(timer);
  }, [day]);

  const stops = getSortedDayTimedItems(trip, day.id);
  const allDay = getDayAllDayItems(trip, day.id);
  const lanes = computeOverlapLayout(stops);
  const from = Math.min(7, ...stops.map((s) => Math.floor(s.startMinutes / 60))) * 60;
  const to = 1440;
  const hours = Array.from({ length: (to - from) / 60 + 1 }, (_, i) => from / 60 + i);
  const px = (minutes: number) => (minutes / 60) * HOUR_PX;

  const zone = `schedule-${day.id}`;
  const slot = useDropZone(zone, ({ payload, top }) => {
    if (payload.kind === "stop" && payload.allDay) return null;
    const y = top - (lanesRef.current?.getBoundingClientRect().top ?? 0);
    const start = Math.max(from, Math.min(to - STEP, snap(from + (y / HOUR_PX) * 60)));
    return {
      key: `${zone}-${start}`,
      dayId: day.id,
      start,
      same:
        payload.kind === "stop" && stops.some((s) => s.id === payload.id && s.startMinutes === start),
      slot: { top: px(start - from), height: payload.minutes, grows: 0 },
    };
  });

  return (
    <div className="schedule winter">
      <div className="schedule-head">
        <h2>
          {formatDayWeekday(day.date)}, {formatDayShortDate(day.date)}
        </h2>
      </div>

      {allDay.length > 0 && (
        <div className="anytime">
          {allDay.map((item) => (
            <button
              key={item.id}
              type="button"
              className="loose-stop"
              data-stop={item.id}
              onPointerDown={(e) =>
                startPress(e, { kind: "stop", id: item.id, minutes: item.durationMinutes, allDay: true })
              }
              onClick={() => onSelectItem(item)}
            >
              <span className="block-photo">
                <StopPhoto trip={trip} day={day} item={item} />
              </span>
              <b>{item.title}</b>
            </button>
          ))}
        </div>
      )}

      <div className="day-grid" style={{ height: px(to - from) }}>
        <div className="sky-rail" style={{ background: skyBetween(from, to) }} />
        {hours.map((h) => (
          <span key={h} className="hour" style={{ top: px(h * 60 - from) }}>
            {h === 24 ? "00" : h}:00
          </span>
        ))}
        <div
          ref={lanesRef}
          className="lanes"
          data-drop={zone}
          data-at={slot ? formatMinutesToTime(slot.start!) : undefined}
          style={
            slot?.slot
              ? ({
                  "--at": `${slot.slot.top}px`,
                  "--slot": slot.slot.height,
                } as React.CSSProperties)
              : undefined
          }
        >
          <button
            type="button"
            className="lane-add"
            aria-label={`Add a place on ${formatDayShortDate(day.date)}`}
            onClick={onAdd}
          />
          {stops.map((item) => (
            <Block
              key={item.id}
              trip={trip}
              day={day}
              item={item}
              top={px(item.startMinutes - from)}
              lane={lanes.get(item.id) ?? { lane: 0, totalLanes: 1 }}
              onSelect={() => onSelectItem(item)}
              onResize={(minutes) => onResizeItem(item, minutes)}
            />
          ))}
        </div>
        {now !== null && now >= from && (
          <div className="now" style={{ top: px(now - from) }}>
            <time>{formatMinutesToTime(now)}</time>
          </div>
        )}
      </div>
    </div>
  );
}

function StopPhoto({ trip, day, item }: { trip: Trip; day: TripDay; item: ItineraryItem }) {
  const place = trip.savedPlaces.find((p) => p.id === item.savedPlaceId);
  return (
    <PlacePhoto
      tripId={trip.id}
      name={item.title}
      city={getEffectiveField(item.location)?.city ?? day.city}
      category={item.category}
      guideId={item.guideId}
      attachment={item.attachments?.[0] ?? place?.attachments?.[0]}
    />
  );
}

function Block({
  trip,
  day,
  item,
  top,
  lane,
  onSelect,
  onResize,
}: {
  trip: Trip;
  day: TripDay;
  item: ItineraryItem;
  top: number;
  lane: { lane: number; totalLanes: number };
  onSelect: () => void;
  onResize: (minutes: number) => void;
}) {
  const [preview, setPreview] = useState<number | null>(null);
  const lifting = useCarriedStop() === item.id;
  const longest = 1440 - item.startMinutes;
  const minutes = preview ?? item.durationMinutes;
  const height = Math.max(34, (Math.min(minutes, longest) / 60) * HOUR_PX - 3);
  const issues = getItemIssues(trip, day, item);
  const size = height < 50 ? "slim" : height > 100 ? "tall" : "";
  const width = 100 / lane.totalLanes;

  return (
    <div
      className={`stop-block ${size} ${lane.totalLanes > 1 ? "shared" : ""}`}
      data-resizing={preview !== null ? "" : undefined}
      data-lifting={lifting ? "" : undefined}
      style={{
        top,
        height,
        left: `${lane.lane * width}%`,
        width: `calc(${width}% - ${lane.totalLanes > 1 ? 4 : 0}px)`,
      }}
      data-stop={item.id}
      onPointerDown={(e) =>
        startPress(e, { kind: "stop", id: item.id, minutes: item.durationMinutes })
      }
    >
      <button type="button" className="block-stop" aria-haspopup="dialog" onClick={onSelect}>
        <span className="block-photo">
          <StopPhoto trip={trip} day={day} item={item} />
        </span>
        <span className="block-text">
          <b>{item.title}</b>
          <small>
            {formatMinutesToTime(item.startMinutes)}–
            {formatMinutesToTime(item.startMinutes + minutes)}
          </small>
          {size === "tall" && issues.length > 0 && (
            <small className="stop-warning">{issues.join(". ")}</small>
          )}
        </span>
        {size !== "tall" && issues.length > 0 && (
          <span className="block-alert" role="img" aria-label={issues.join(". ")} title={issues.join(". ")}>
            <AlertTriangle aria-hidden="true" />
          </span>
        )}
      </button>
      {preview !== null && <span className="block-length">{formatDuration(preview)}</span>}
      <StretchHandle
        item={item}
        hourPx={HOUR_PX}
        onPreview={setPreview}
        onResize={onResize}
      />
    </div>
  );
}
