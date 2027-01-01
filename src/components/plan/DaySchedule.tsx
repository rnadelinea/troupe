"use client";

import { TierMark, useStopTier } from "./PlanTiers";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { startPress, useCarriedStop, useDropZone } from "@/components/plan/drag";
import { Transfer, TransitLine, isTransit, transfersOf } from "./TransitLine";
import { BookedBadge } from "@/components/Booked";
import { LockMark } from "@/components/Lock";
import { StopPhoto } from "@/components/plan/StopPhoto";
import { holdTitle } from "@/components/plan/useTuck";
import { StretchHandle } from "@/components/plan/StretchHandle";
import { useCanEdit } from "@/lib/can-edit";
import { usePlaceDetails } from "@/lib/place-details";
import { getItemIssues, minutesIfToday } from "@/lib/day-plan";
import { computeOverlapLayout } from "@/lib/overlap";
import { skyBetween } from "@/lib/sky";
import { formatDuration, formatMinutesToTime } from "@/lib/travel";
import {
  formatDayShortDate,
  getDayAllDayItems,
  getSortedDayTimedItems,
} from "@/lib/trip-helpers";
import { type ItineraryItem, type Trip, type TripDay } from "@/types/trip";

const HOUR_PX = 80;
const STEP = 15;
const snap = (minutes: number) => Math.round(minutes / STEP) * STEP;

const ALONE = { lane: 0, totalLanes: 1 };

interface DayScheduleProps {
  trip: Trip;
  day: TripDay;
  onSelectItem: (item: ItineraryItem) => void;
  onResizeItem: (item: ItineraryItem, minutes: number) => void;
  /** With the time tapped, if there was one */
  onAdd: (startMinutes?: number) => void;
}

/** One day drawn to scale, beside a rail in the colors of the sky. */
export const DaySchedule = memo(function DaySchedule({
  trip,
  day,
  onSelectItem,
  onResizeItem,
  onAdd,
}: DayScheduleProps) {
  const lanesRef = useRef<HTMLDivElement>(null);
  const nowRef = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => minutesIfToday(day));

  // Today opens at this moment, with the hour before it still in view
  useLayoutEffect(() => {
    if (!nowRef.current) return;
    holdTitle();
    nowRef.current.scrollIntoView({ block: "start", behavior: "instant" });
  }, []);

  useEffect(() => {
    const update = () => setNow(minutesIfToday(day));
    update();
    const timer = setInterval(update, 30_000);
    return () => clearInterval(timer);
  }, [day]);

  const stops = useMemo(() => getSortedDayTimedItems(trip, day.id), [trip, day.id]);
  const canEdit = useCanEdit();
  const allDay = getDayAllDayItems(trip, day.id);
  const lanes = useMemo(() => computeOverlapLayout(stops), [stops]);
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
      exact: true,
      same:
        payload.kind === "stop" && stops.some((s) => s.id === payload.id && s.startMinutes === start),
      slot: { top: px(start - from), height: payload.minutes, grows: 0 },
    };
  });

  return (
    <div className="schedule winter">
      {allDay.length > 0 && (
        <div className="anytime">
          {allDay.map((item) => (
            <button
              key={item.id}
              type="button"
              className="loose-stop"
              data-category={item.category}
              aria-haspopup="dialog"
              data-stop={item.id}
              onPointerDown={!canEdit || item.locked ? undefined : (e) =>
                startPress(e, { kind: "stop", id: item.id, minutes: item.durationMinutes, allDay: true })
              }
              onClick={() => onSelectItem(item)}
            >
              <b><TierMark item={item} />{item.title}</b>
              <LockMark item={item} day={day} />
              <span className="block-photo">
                <StopPhoto trip={trip} day={day} item={item} />
                <BookedBadge trip={trip} item={item} variant="photo" />
              </span>
            </button>
          ))}
        </div>
      )}

      <div
        className="day-grid"
        style={{ height: px(to - from), "--hour-height": `${HOUR_PX}px` } as React.CSSProperties}
      >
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
                  "--slot": `${px(slot.slot.height)}px`,
                } as React.CSSProperties)
              : undefined
          }
        >
          {canEdit && !day.locked && (
            <button
              type="button"
              className="lane-add"
              aria-label={`Add a place on ${formatDayShortDate(day.date)}`}
              onClick={(e) => {
                // The half hour under the finger. A keyboard press has no place
                const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
                onAdd(e.detail === 0 ? undefined : from + Math.floor((y / HOUR_PX) * 2) * 30);
              }}
            />
          )}
          {stops.map((item) => (
            <Block
              key={item.id}
              trip={trip}
              day={day}
              item={item}
              top={px(item.startMinutes - from)}
              lane={lanes.get(item.id) ?? ALONE}
              canEdit={canEdit}
              onSelect={onSelectItem}
              onResize={onResizeItem}
            />
          ))}
          {transfersOf(stops).map((change) => (
            <Transfer
              key={change.to.id}
              {...change}
              top={px(change.to.startMinutes - change.wait - from)}
              height={px(change.wait)}
            />
          ))}
        </div>
        {now !== null && now >= from && (
          <div ref={nowRef} className="now" style={{ top: px(now - from) }}>
            <time>{formatMinutesToTime(now)}</time>
          </div>
        )}
      </div>
    </div>
  );
});

/** On its own, so a card carried over the day, or the minute passing, doesn't redraw every stop. */
const Block = memo(function Block({
  trip,
  day,
  item,
  top,
  lane,
  canEdit,
  onSelect,
  onResize,
}: {
  trip: Trip;
  day: TripDay;
  item: ItineraryItem;
  top: number;
  lane: { lane: number; totalLanes: number };
  canEdit: boolean;
  onSelect: (item: ItineraryItem) => void;
  onResize: (item: ItineraryItem, minutes: number) => void;
}) {
  const [preview, setPreview] = useState<number | null>(null);
  const lifting = useCarriedStop() === item.id;
  const longest = 1440 - item.startMinutes;
  const minutes = preview ?? item.durationMinutes;
  const transit = isTransit(item);
  const rank = useStopTier(item);
  const height = Math.max(transit ? 28 : 36, (Math.min(minutes, longest) / 60) * HOUR_PX - 4);
  usePlaceDetails();
  const issues = getItemIssues(trip, day, item);
  const size = height < 56 ? "slim" : height >= 110 ? "tall" : "";
  const start = formatMinutesToTime(item.startMinutes);
  const end = formatMinutesToTime(item.startMinutes + minutes);
  const warning = issues.join(". ");
  const width = 100 / lane.totalLanes;

  return (
    <div
      className={`stop-block ${size}${transit ? " timed-transit" : ""}`}
      data-category={item.category}
      data-resizing={preview !== null ? "" : undefined}
      data-lifting={lifting ? "" : undefined}
      style={{
        top,
        height,
        left: `${lane.lane * width}%`,
        width: `calc(${width}% - ${lane.totalLanes > 1 ? 4 : 0}px)`,
      }}
      data-stop={item.id}
      onPointerDown={!canEdit || item.locked ? undefined : (e) =>
        startPress(e, { kind: "stop", id: item.id, minutes: item.durationMinutes })
      }
    >
      <button
        type="button"
        className="block-stop"
        aria-haspopup="dialog"
        aria-label={transit ? undefined : [`${item.title}, ${start}–${end}`, rank && `Tier ${rank}`, item.locked && "Locked", warning].filter(Boolean).join(". ")}
        title={`${item.title} · ${start}–${end}`}
        onClick={() => onSelect(item)}
      >
        {transit ? <TransitLine trip={trip} item={item} day={day} minutes={minutes} warning={warning} /> : <>
        <span className="block-text">
          <b><TierMark rank={rank} />{item.title}</b>
          <small className="block-time">
            {start}<span>–{end}</span><LockMark item={item} day={day} />
          </small>
          {size === "tall" && warning && (
            <small className="stop-warning">{warning}</small>
          )}
        </span>
        {warning && (
          <span className="block-alert" title={warning}>
            <AlertTriangle aria-hidden="true" />
          </span>
        )}
        {size !== "slim" ? (
          <span className="block-photo">
            <StopPhoto trip={trip} day={day} item={item} />
            <BookedBadge trip={trip} item={item} variant="photo" />
          </span>
        ) : (
          <BookedBadge trip={trip} item={item} variant="block" />
        )}
        </>}
      </button>
      {preview !== null && <span className="block-length">{formatDuration(preview)}</span>}
      {canEdit && !item.locked && <StretchHandle
        item={item}
        hourPx={HOUR_PX}
        onPreview={setPreview}
        onResize={(minutes) => onResize(item, minutes)}
      />}
    </div>
  );
});
