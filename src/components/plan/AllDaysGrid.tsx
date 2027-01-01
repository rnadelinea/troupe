"use client";

import { TierMark } from "./PlanTiers";
import { memo, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
} from "lucide-react";
import { startPress, useCarriedStop, useDropZone } from "@/components/plan/drag";
import { BookedBadge } from "@/components/Booked";
import { DayLockMark, LockMark } from "@/components/Lock";
import { StretchHandle } from "@/components/plan/StretchHandle";
import { Transfer, TransitLine, isTransit, transfersOf } from "./TransitLine";
import { useCanEdit } from "@/lib/can-edit";
import { usePlaceDetails } from "@/lib/place-details";
import { getItemIssues, minutesIfToday } from "@/lib/day-plan";
import { computeOverlapLayout } from "@/lib/overlap";
import { formatMinutesToTime } from "@/lib/travel";
import {
  formatDayShortDate,
  formatDayWeekday,
  getDayAllDayItems,
  getSortedDayTimedItems,
} from "@/lib/trip-helpers";
import {
  type ItineraryItem,
  type Trip,
  type TripDay,
} from "@/types/trip";

const USUAL_START_HOUR = 7;
const END_HOUR = 24;
/** Tall enough for half an hour to hold a time with the name under it */
const HOUR_HEIGHT_PX = 96;
/** Half an hour, the least the overlap layout sets aside. Any taller and it would cover the next stop */
const SHORTEST_PX = HOUR_HEIGHT_PX / 2 - 4;
/** The hours down the left, in the same unit as the columns so they line up */
const RAIL_PX = 52;
const DAY_PX = 168;
/** Beside another stop, a time, its lock and a warning still fit on one line */
const LANE_PX = 88;

interface AllDaysGridProps {
  trip: Trip;
  activeDay: TripDay;
  onSelectDay: (dayId: string) => void;
  onOpenDay: () => void;
  onSelectItem: (item: ItineraryItem) => void;
  onResizeItem: (item: ItineraryItem, minutes: number) => void;
}

/** Every day side by side. Stops can be dragged across days and hours. */
export const AllDaysGrid = memo(function AllDaysGrid({
  trip,
  activeDay,
  onSelectDay,
  onOpenDay,
  onSelectItem,
  onResizeItem,
}: AllDaysGridProps) {
  const hasAnyAllDayItems = trip.items.some((i) => i.isAllDay);
  const canEdit = useCanEdit();
  const scrollRef = useRef<HTMLDivElement>(null);
  // Early flights open the grid up earlier. It still opens on the morning
  const startHour = Math.min(
    USUAL_START_HOUR,
    ...trip.items.filter((i) => !i.isAllDay).map((s) =>
      Math.floor(s.startMinutes / 60)
    )
  );
  const hours = Array.from({ length: END_HOUR - startHour }, (_, i) => startHour + i);
  useEffect(() => {
    // During the trip it opens an hour before now, like the schedule
    const now = trip.days.map(minutesIfToday).find((minutes) => minutes !== null);
    const from = Math.max(USUAL_START_HOUR, (now ?? 0) / 60 - 1);
    scrollRef.current?.scrollTo({ top: (from - startHour) * HOUR_HEIGHT_PX });
    // Only as it opens. After that it's the person's to scroll
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startHour]);
  // On a long trip, the day that was open is the first one shown
  const openedRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const day = openedRef.current;
    if (day) scrollRef.current?.scrollTo({ left: day.offsetLeft - RAIL_PX });
  }, []);
  // A day widens for the stops it has side by side. The others keep their width
  const dayWidths = trip.days.map((day) => {
    const lanes = [...computeOverlapLayout(getSortedDayTimedItems(trip, day.id)).values()].map((l) => l.totalLanes);
    return Math.max(DAY_PX, ...lanes.map((n) => (n > 1 ? n * LANE_PX : 0)));
  });
  const columns = `${RAIL_PX}px ${dayWidths.map((px) => `minmax(${px}px, ${px}fr)`).join(" ")}`;
  const totalGridHeightPx = hours.length * HOUR_HEIGHT_PX;

  return (
    <section
      aria-label="All days multi-city calendar grid"
      className="all-days isolate overflow-hidden rounded-lg bg-surface"
    >
      <div
        tabIndex={0}
        role="region"
        aria-label="Scrollable multi-day calendar"
        ref={scrollRef}
        className="all-days-scroll"
      >
        <div
          className="min-w-max"
          style={{
            width: `max(100%, ${dayWidths.reduce((sum, px) => sum + px, RAIL_PX)}px)`,
          }}
        >
          {/* STICKY DAY HEADERS ROW */}
          <div
            className="sticky top-0 z-30 grid border-b border-line bg-surface"
            style={{
              gridTemplateColumns: columns,
            }}
          >
            {/* Top-left corner spacer */}
            <div className="sticky left-0 z-40 flex items-center justify-center border-r border-line bg-wash text-xs font-bold text-hint">
            </div>

            {trip.days.map((day) => {
              return (
                <div
                  key={day.id}
                  ref={day.id === activeDay?.id ? openedRef : undefined}
                  className="border-r border-line bg-surface last:border-r-0"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectDay(day.id);
                      onOpenDay();
                    }}
                    className="min-h-11 w-full min-w-0 px-2.5 text-left text-sm font-medium text-ink"
                  >
                    {formatDayWeekday(day.date)} {formatDayShortDate(day.date)}<DayLockMark day={day} />
                  </button>
                </div>
              );
            })}
          </div>

          {/* OPTIONAL ALL-DAY ROW */}
          {hasAnyAllDayItems && (
            <div
              className="grid border-b border-line bg-wash"
              style={{
                gridTemplateColumns: columns,
              }}
            >
              <div className="sticky left-0 z-20 flex items-center justify-end border-r border-line bg-wash px-1.5 py-1.5 text-xs font-bold text-hint">
              </div>
              {trip.days.map((day) => {
                const pins = getDayAllDayItems(trip, day.id);
                return (
                  <div
                    key={day.id}
                    data-drop={`grid-${day.id}`}
                    className="border-r border-line last:border-r-0 p-1.5 space-y-1"
                  >
                    {pins.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        data-stop={item.id}
                        data-category={item.category}
                        onPointerDown={!canEdit || item.locked ? undefined : (e) =>
                          startPress(e, { kind: "stop", id: item.id, minutes: item.durationMinutes, allDay: true })
                        }
                        onClick={() => onSelectItem(item)}
                        className="flex w-full items-center rounded-lg px-2 py-1 text-left text-xs font-bold text-accent"
                      >
                        <LockMark item={item} day={day} />
                        <b className="min-w-0 truncate"><TierMark item={item} />{item.title}</b>
                        <BookedBadge trip={trip} item={item} variant="inline" />
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
          )}

          {/* TIME GRID BODY */}
          <div
            className="grid"
            style={{
              gridTemplateColumns: columns,
            }}
          >
            {/* Sticky Left Time Gutter */}
            <div
              className="sticky left-0 z-20 border-r border-line bg-wash"
              style={{ height: `${totalGridHeightPx}px` }}
            >
              {hours.map((hour) => (
                <div
                  key={hour}
                  style={{ height: `${HOUR_HEIGHT_PX}px` }}
                  className="border-b border-line pr-1.5 pt-1 text-right text-xs font-semibold text-hint tabular-nums"
                >
                  {hour}:00
                </div>
              ))}
            </div>

            {/* Day Columns */}
            {trip.days.map((day) => {
              const dayTimed = getSortedDayTimedItems(trip, day.id);
              const overlapLayout = computeOverlapLayout(dayTimed);

              return (
                <div
                  key={day.id}
                  data-drop={`grid-${day.id}`}
                  style={{ height: `${totalGridHeightPx}px` }}
                  className="relative border-r border-line bg-surface last:border-r-0"
                >
                  {hours.map((hour) => (
                    <div
                      key={hour}
                      style={{ height: `${HOUR_HEIGHT_PX}px` }}
                      className="border-b border-line"
                    />
                  ))}
                  <GridDrop trip={trip} dayId={day.id} startHour={startHour} />

                  {/* Absolutely Positioned Proportional Event Blocks */}
                  {dayTimed.map((item) => {
                    const startOffsetMins = Math.max(
                      0,
                      item.startMinutes - startHour * 60
                    );
                    const topPx = (startOffsetMins / 60) * HOUR_HEIGHT_PX;
                    const laneInfo = overlapLayout.get(item.id) ?? {
                      lane: 0,
                      totalLanes: 1,
                    };
                    const widthPct = 100 / laneInfo.totalLanes;
                    const leftPct = laneInfo.lane * widthPct;

                    return (
                      <GridStop
                        key={item.id}
                        trip={trip}
                        day={day}
                        item={item}
                        top={topPx + 2}
                        left={leftPct}
                        width={widthPct}
                        canEdit={canEdit}
                        onSelect={onSelectItem}
                        onResize={onResizeItem}
                      />
                    );
                  })}
                  {transfersOf(dayTimed).map((change) => (
                    <Transfer
                      key={change.to.id}
                      {...change}
                      top={((change.to.startMinutes - change.wait) / 60 - startHour) * HOUR_HEIGHT_PX}
                      height={(change.wait / 60) * HOUR_HEIGHT_PX}
                    />
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
});

/** Fills a day's column behind its stops, and shows the time a stop would land on. */
function GridDrop({
  trip,
  dayId,
  startHour,
}: {
  trip: Trip;
  dayId: string;
  startHour: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const zone = `grid-${dayId}`;
  const over = useDropZone(zone, ({ payload, top }) => {
    if (payload.kind === "stop" && payload.allDay) {
      return {
        key: zone,
        dayId,
        same: trip.items.some((i) => i.id === payload.id && i.dayId === dayId),
      };
    }
    const y = top - (ref.current?.getBoundingClientRect().top ?? 0);
    const start = Math.max(
      startHour * 60,
      Math.min(END_HOUR * 60 - 15, startHour * 60 + Math.round(((y / HOUR_HEIGHT_PX) * 60) / 15) * 15)
    );
    return {
      key: `${zone}-${start}`,
      dayId,
      start,
      exact: true,
      same:
        payload.kind === "stop" &&
        trip.items.some((i) => i.id === payload.id && i.dayId === dayId && i.startMinutes === start),
      slot: {
        top: ((start - startHour * 60) / 60) * HOUR_HEIGHT_PX + 2,
        height: Math.max(SHORTEST_PX, (payload.minutes / 60) * HOUR_HEIGHT_PX - 4),
        grows: 0,
      },
    };
  });
  return (
    <div ref={ref} className="pointer-events-none absolute inset-0">
      {over?.slot && (
        <div className="grid-slot" style={{ top: over.slot.top, height: over.slot.height }}>
          {formatMinutesToTime(over.start!)}
        </div>
      )}
    </div>
  );
}

/** On its own, so stretching or carrying one stop doesn't redraw every day. */
const GridStop = memo(function GridStop({ trip, day, item, top, left, width, canEdit, onSelect, onResize }: {
  trip: Trip;
  day: TripDay;
  item: ItineraryItem;
  top: number;
  /** In percent of the day's column */
  left: number;
  width: number;
  canEdit: boolean;
  onSelect: (item: ItineraryItem) => void;
  onResize: (item: ItineraryItem, minutes: number) => void;
}) {
  const [pulling, setPulling] = useState<number | null>(null);
  const carried = useCarriedStop() === item.id;
  const minutes = pulling ?? item.durationMinutes;
  const transit = isTransit(item);
  const heightPx = Math.max(transit ? 28 : SHORTEST_PX, (minutes / 60) * HOUR_HEIGHT_PX - 4);
  usePlaceDetails();
  const issues = getItemIssues(trip, day, item);

  return (
    <div
      data-stop={item.id}
      data-category={item.category}
      onPointerDown={!canEdit || item.locked ? undefined : (e) =>
        startPress(e, {
          kind: "stop",
          id: item.id,
          minutes: item.durationMinutes,
        })
      }
      onClick={() => onSelect(item)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(item);
        }
      }}
      style={{
        top: `${top}px`,
        height: `${heightPx}px`,
        left: `calc(${left}% + 4px)`,
        width: `calc(${width}% - 8px)`,
      }}
      className={`grid-stop ${transit ? "timed-transit" : ""} absolute z-10 cursor-pointer overflow-hidden rounded-lg ${width < 100 ? "px-1" : "px-2"} ${heightPx < 56 ? "py-0.5" : "py-1.5"} transition hover:z-15 hover:border-accent ${
        pulling !== null ? "z-20 border-accent" : ""
      } ${carried ? "opacity-30" : ""}`}
    >
      {transit ? <TransitLine trip={trip} item={item} day={day} minutes={minutes} warning={issues.join(". ")} /> : <>
      <div className="flex items-center justify-between gap-1 text-xs leading-tight font-semibold text-muted tabular-nums">
        <span className="truncate">
          {formatMinutesToTime(item.startMinutes)}<LockMark item={item} day={day} />
        </span>
        <div className="flex items-center gap-1 shrink-0">
          {issues.length > 0 && (
            <span
              role="img"
              aria-label={issues.join(". ")}
              title={issues.join(". ")}
            >
              <AlertTriangle
                className="h-3 w-3 text-warning"
                aria-hidden="true"
              />
            </span>
          )}
        </div>
      </div>

      <p
        className={`${heightPx <= 64 ? "line-clamp-1" : "mt-0.5 line-clamp-2"} text-sm font-medium leading-tight text-ink`}
      >
        <TierMark item={item} />{item.title}
      </p>
      <BookedBadge trip={trip} item={item} variant="block" />

      </>}
      {canEdit && !item.locked && <StretchHandle
        item={item}
        hourPx={HOUR_HEIGHT_PX}
        onPreview={setPulling}
        onResize={(m) => onResize(item, m)}
      />}
    </div>
  );
});
