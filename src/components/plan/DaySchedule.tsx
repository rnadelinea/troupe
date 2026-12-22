"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { PlacePhoto } from "@/components/PlacePhoto";
import {
  currentDrag,
  endDrag,
  startDrag,
  type DropHandler,
} from "@/components/plan/drag";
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
  onDrop: DropHandler;
}

/** One day drawn to scale, beside a rail in the colors of the sky. */
export function DaySchedule({
  trip,
  day,
  onSelectItem,
  onResizeItem,
  onAdd,
  onDrop,
}: DayScheduleProps) {
  const lanesRef = useRef<HTMLDivElement>(null);
  const [slot, setSlot] = useState<{ start: number; minutes: number } | null>(null);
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

  function startAt(clientY: number, grabOffsetPx: number): number {
    const top = lanesRef.current?.getBoundingClientRect().top ?? 0;
    const minutes = from + ((clientY - grabOffsetPx - top) / HOUR_PX) * 60;
    return Math.max(from, Math.min(to - STEP, snap(minutes)));
  }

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

      <p className="schedule-hint">
        <i />
        Pull the bar under a stop to change how long it takes. Drag a stop to move it.
      </p>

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
          data-drop={slot ? "slot" : undefined}
          data-at={slot ? formatMinutesToTime(slot.start) : undefined}
          style={
            slot
              ? ({
                  "--at": `${px(slot.start - from)}px`,
                  "--slot": slot.minutes,
                } as React.CSSProperties)
              : undefined
          }
          onDragOver={(e) => {
            const drag = currentDrag();
            if (!drag) return;
            e.preventDefault();
            const start = startAt(e.clientY, drag.grabOffsetPx);
            if (slot?.start !== start) setSlot({ start, minutes: drag.minutes });
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSlot(null);
          }}
          onDrop={(e) => {
            setSlot(null);
            const { clientY } = e;
            onDrop(e, day.id, (offset) => startAt(clientY, offset));
          }}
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
  const [lifting, setLifting] = useState(false);
  const pullRef = useRef<{ y: number; minutes: number } | null>(null);
  const longest = 1440 - item.startMinutes;
  const limit = (minutes: number) => Math.max(STEP, Math.min(longest, snap(minutes)));
  const minutes = preview ?? item.durationMinutes;
  const height = Math.max(34, (Math.min(minutes, longest) / 60) * HOUR_PX - 3);
  const issues = getItemIssues(trip, day, item);
  const size = height < 50 ? "slim" : height > 100 ? "tall" : "";
  const width = 100 / lane.totalLanes;

  function pull(e: React.PointerEvent) {
    if (e.type === "pointerdown") {
      e.currentTarget.setPointerCapture(e.pointerId);
      pullRef.current = { y: e.clientY, minutes: item.durationMinutes };
      setPreview(item.durationMinutes);
      return;
    }
    const active = pullRef.current;
    if (!active) return;
    if (e.type === "pointermove") {
      active.minutes = limit(item.durationMinutes + ((e.clientY - active.y) / HOUR_PX) * 60);
      setPreview(active.minutes);
      return;
    }
    pullRef.current = null;
    setPreview(null);
    if (e.type === "pointerup" && active.minutes !== item.durationMinutes) {
      onResize(active.minutes);
    }
  }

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
      draggable={preview === null}
      onDragStart={(e) => {
        startDrag(e, { kind: "itinerary-item", id: item.id, minutes: item.durationMinutes });
        setLifting(true);
      }}
      onDragEnd={() => {
        endDrag();
        setLifting(false);
      }}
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
      <span
        className="stretch"
        role="slider"
        tabIndex={0}
        aria-label={`Length of ${item.title}`}
        aria-valuemin={STEP}
        aria-valuemax={longest}
        aria-valuenow={item.durationMinutes}
        aria-valuetext={formatDuration(item.durationMinutes)}
        // Pulling the bar changes the length, so it must not start a move
        draggable
        onDragStart={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onPointerDown={pull}
        onPointerMove={pull}
        onPointerUp={pull}
        onPointerCancel={pull}
        onKeyDown={(e) => {
          const by = { ArrowDown: STEP, ArrowRight: STEP, ArrowUp: -STEP, ArrowLeft: -STEP }[e.key];
          if (!by) return;
          e.preventDefault();
          onResize(limit(item.durationMinutes + by));
        }}
      />
    </div>
  );
}
