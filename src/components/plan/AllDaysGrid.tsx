"use client";

import { useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  MapPin,
  Pencil,
  StickyNote,
} from "lucide-react";
import { startPress, useCarriedStop, useDropZone } from "@/components/plan/drag";
import { StretchHandle } from "@/components/plan/StretchHandle";
import { KlookMark } from "@/components/KlookMark";
import { TransportIcon } from "@/components/plan/TransportIcon";
import { formatPhp, getBudgetPhpPerPerson } from "@/lib/currency";
import { getItemIssues } from "@/lib/day-plan";
import { computeOverlapLayout } from "@/lib/overlap";
import { formatDuration, formatMinutesToTime } from "@/lib/travel";
import {
  computeDayMetrics,
  formatDayShortDate,
  formatDayWeekday,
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

const START_HOUR = 7;
const END_HOUR = 23;
const SCHEDULE_HOURS = Array.from(
  { length: END_HOUR - START_HOUR },
  (_, idx) => idx + START_HOUR
);
const HOUR_HEIGHT_PX = 68;

interface AllDaysGridProps {
  trip: Trip;
  activeDay: TripDay;
  rates: ExchangeRatesState;
  onSelectDay: (dayId: string) => void;
  onOpenDay: () => void;
  onEditDay: (day: TripDay) => void;
  onSelectItem: (item: ItineraryItem) => void;
  onSelectSegment: (
    from: ItineraryItem,
    to: ItineraryItem,
    segment: TravelSegment
  ) => void;
  onResizeItem: (item: ItineraryItem, minutes: number) => void;
}

/** Every day side by side. Stops can be dragged across days and hours. */
export function AllDaysGrid({
  trip,
  activeDay,
  rates,
  onSelectDay,
  onOpenDay,
  onEditDay,
  onSelectItem,
  onSelectSegment,
  onResizeItem,
}: AllDaysGridProps) {
  const [pulling, setPulling] = useState<{ id: string; minutes: number } | null>(null);
  const carried = useCarriedStop();
  const travelerCount = Math.max(1, trip.members.length);
  const hasAnyAllDayItems = trip.items.some((i) => i.isAllDay);
  const totalGridHeightPx = SCHEDULE_HOURS.length * HOUR_HEIGHT_PX;

  return (
    <section
      aria-label="All days multi-city calendar grid"
      className="rounded-2xl border border-line bg-surface overflow-hidden"
    >
      <div
        tabIndex={0}
        role="region"
        aria-label="Scrollable multi-day calendar"
        className="overflow-x-auto overflow-y-auto max-h-[calc(100dvh-var(--calendar)-var(--dock)-1.5rem)]"
      >
        <div
          className="min-w-max"
          style={{
            width: `max(100%, ${52 + trip.days.length * 172}px)`,
          }}
        >
          {/* STICKY DAY HEADERS ROW */}
          <div
            className="sticky top-0 z-30 grid border-b border-line bg-surface"
            style={{
              gridTemplateColumns: `3.25rem repeat(${trip.days.length}, minmax(10.5rem, 1fr))`,
            }}
          >
            {/* Top-left corner spacer */}
            <div className="sticky left-0 z-40 flex items-center justify-center border-r border-line bg-wash text-xs font-bold text-hint">
              Time
            </div>

            {trip.days.map((day) => {
              const dm = computeDayMetrics(trip, day.id, rates.toPhp);
              const isSelected = day.id === activeDay?.id;
              return (
                <div
                  key={day.id}
                  className={`border-r border-line last:border-r-0 p-2.5 transition ${
                    isSelected ? "bg-selected" : "bg-surface"
                  }`}
                >
                  <div className="flex items-start justify-between gap-1">
                    <button
                      type="button"
                      onClick={() => onSelectDay(day.id)}
                      className="min-w-0 text-left"
                    >
                      <p className="text-xs font-bold text-hint">
                        {formatDayWeekday(day.date)}{" "}
                        {formatDayShortDate(day.date)}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 text-xs font-bold text-ink">
                        <MapPin
                          className="h-3 w-3 shrink-0 text-accent"
                          aria-hidden="true"
                        />
                        <span className="truncate">
                          {day.city}
                          {day.transferToCity
                            ? ` → ${day.transferToCity}`
                            : ""}
                        </span>
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => onEditDay(day)}
                      aria-label={`Edit Day ${day.dayNumber} city and notes`}
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-hint hover:bg-wash hover:text-accent"
                    >
                      <Pencil className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="mt-1.5 flex items-center justify-between gap-1 text-xs tabular-nums">
                    <span className="rounded-md bg-selected px-1.5 py-0.5 font-bold text-accent">
                      {formatPhp(dm.phpPerPerson)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectDay(day.id);
                        onOpenDay();
                      }}
                      className="font-semibold text-hint hover:text-accent"
                    >
                      {dm.itemCount} {dm.itemCount === 1 ? "stop" : "stops"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* OPTIONAL ALL-DAY ROW */}
          {hasAnyAllDayItems && (
            <div
              className="grid border-b border-line bg-wash"
              style={{
                gridTemplateColumns: `3.25rem repeat(${trip.days.length}, minmax(10.5rem, 1fr))`,
              }}
            >
              <div className="sticky left-0 z-20 flex items-center justify-end border-r border-line bg-wash px-1.5 py-1.5 text-xs font-bold text-hint">
                All-day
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
                        onPointerDown={(e) =>
                          startPress(e, { kind: "stop", id: item.id, minutes: item.durationMinutes, allDay: true })
                        }
                        onClick={() => onSelectItem(item)}
                        className="w-full truncate rounded-lg border border-line bg-wash px-2 py-1 text-left text-xs font-bold text-accent hover:bg-selected"
                      >
                        {item.title}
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
              gridTemplateColumns: `3.25rem repeat(${trip.days.length}, minmax(10.5rem, 1fr))`,
            }}
          >
            {/* Sticky Left Time Gutter */}
            <div
              className="sticky left-0 z-20 border-r border-line bg-wash"
              style={{ height: `${totalGridHeightPx}px` }}
            >
              {SCHEDULE_HOURS.map((hour) => (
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
              const isSelectedCol = day.id === activeDay?.id;

              return (
                <div
                  key={day.id}
                  data-drop={`grid-${day.id}`}
                  style={{ height: `${totalGridHeightPx}px` }}
                  className={`relative border-r border-line last:border-r-0 ${
                    isSelectedCol ? "bg-selected" : "bg-surface"
                  }`}
                >
                  {SCHEDULE_HOURS.map((hour) => (
                    <div
                      key={hour}
                      style={{ height: `${HOUR_HEIGHT_PX}px` }}
                      className="border-b border-line"
                    />
                  ))}
                  <GridDrop trip={trip} dayId={day.id} />

                  {/* Absolutely Positioned Proportional Event Blocks */}
                  {dayTimed.map((item, idx) => {
                    const effBudget = getEffectiveField(item.budget);
                    const phpPerPax = getBudgetPhpPerPerson(
                      effBudget,
                      travelerCount,
                      rates.toPhp
                    );

                    const startOffsetMins = Math.max(
                      0,
                      item.startMinutes - START_HOUR * 60
                    );
                    const topPx = (startOffsetMins / 60) * HOUR_HEIGHT_PX;
                    const minutes =
                      pulling?.id === item.id ? pulling.minutes : item.durationMinutes;
                    const heightPx = Math.max(
                      46,
                      (minutes / 60) * HOUR_HEIGHT_PX - 4
                    );
                    const isCompact = heightPx < 66;
                    const issues = getItemIssues(trip, day, item);

                    // Travel connector pill to next item
                    const nextItem = dayTimed[idx + 1];
                    const seg = nextItem
                      ? resolveTravelSegment(trip, item, nextItem)
                      : null;
                    const segTime = seg
                      ? getEffectiveField(seg.travelTime)
                      : null;
                    const gapMinutes = nextItem
                      ? nextItem.startMinutes -
                        (item.startMinutes + item.durationMinutes)
                      : null;
                    const isTightGap =
                      gapMinutes !== null &&
                      segTime !== null &&
                      segTime.minutes > gapMinutes;

                    const connectorTopPx = topPx + heightPx + 3;
                    const laneInfo = overlapLayout.get(item.id) ?? {
                      lane: 0,
                      totalLanes: 1,
                    };
                    const widthPct = 100 / laneInfo.totalLanes;
                    const leftPct = laneInfo.lane * widthPct;

                    return (
                      <div key={item.id}>
                        <div
                          data-stop={item.id}
                          onPointerDown={(e) =>
                            startPress(e, {
                              kind: "stop",
                              id: item.id,
                              minutes: item.durationMinutes,
                            })
                          }
                          onClick={() => onSelectItem(item)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              onSelectItem(item);
                            }
                          }}
                          style={{
                            top: `${topPx + 2}px`,
                            height: `${heightPx}px`,
                            left: `calc(${leftPct}% + 4px)`,
                            width: `calc(${widthPct}% - 8px)`,
                          }}
                          className={`grid-stop absolute z-10 cursor-pointer overflow-hidden rounded-xl border border-line bg-surface px-2 py-1.5 transition hover:z-15 hover:border-accent ${
                            pulling?.id === item.id ? "z-20 border-accent" : ""
                          } ${carried === item.id ? "opacity-30" : ""}`}
                        >
                          <div className="flex items-center justify-between gap-1 text-xs font-semibold text-muted tabular-nums">
                            <span className="truncate">
                              {formatMinutesToTime(item.startMinutes)}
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
                              {item.attachments && item.attachments.length > 0 && (
                                <span
                                  title={`${item.attachments.length} photo/voucher attached`}
                                  className="inline-flex items-center gap-0.5 rounded bg-wash px-1 py-0.2 text-xs font-bold text-muted"
                                >
                                  <Camera className="h-2.5 w-2.5" aria-hidden="true" />
                                  {item.attachments.length}
                                </span>
                              )}
                              {phpPerPax > 0 && (
                                <span
                                  className={`shrink-0 rounded px-1 py-0.2 font-bold ${
                                    item.budget.isOverridden
                                      ? "bg-warning-fill text-warning"
                                      : item.budget.source === "klook"
                                        ? "bg-wash text-accent"
                                        : "bg-selected text-accent"
                                  }`}
                                >
                                  {formatPhp(phpPerPax)}
                                </span>
                              )}
                            </div>
                          </div>

                          <p className="mt-0.5 line-clamp-2 text-xs font-bold leading-tight text-ink">
                            {item.title}
                          </p>

                          {!isCompact && (
                            <div className="mt-1 flex items-center gap-1.5 text-xs text-hint">
                              <span>{formatDuration(minutes)}</span>
                              {item.budget.source === "klook" && (
                                <KlookMark />
                              )}
                              {item.notes && (
                                <StickyNote
                                  className="ml-auto h-3 w-3 shrink-0 text-hint"
                                  aria-label="Has notes"
                                />
                              )}
                            </div>
                          )}
                          <StretchHandle
                            item={item}
                            hourPx={HOUR_HEIGHT_PX}
                            onPreview={(m) =>
                              setPulling(m === null ? null : { id: item.id, minutes: m })
                            }
                            onResize={(m) => onResizeItem(item, m)}
                          />
                        </div>

                        {/* Travel Time Pill between consecutive blocks in column */}
                        {nextItem && seg && segTime && laneInfo.totalLanes === 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              onSelectSegment(item, nextItem, seg)
                            }
                            style={{ top: `${connectorTopPx}px` }}
                            className={`absolute left-2 z-10 inline-flex max-w-[calc(100%-1rem)] items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-bold transition ${
                              isTightGap
                                ? "border-warning/25 bg-warning-fill text-warning hover:bg-warning-fill"
                                : "border-line bg-wash text-muted hover:border-accent hover:text-accent"
                            }`}
                          >
                            <TransportIcon mode={segTime.mode} />
                            <span className="tabular-nums truncate">
                              {formatDuration(segTime.minutes)}
                              {seg.travelTime.isOverridden ? " ✎" : ""}
                            </span>
                            {isTightGap && (
                              <AlertTriangle
                                className="h-2.5 w-2.5 shrink-0 text-warning"
                                aria-label="Tight travel gap"
                              />
                            )}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

/** Fills a day's column behind its stops, and shows the time a stop would land on. */
function GridDrop({ trip, dayId }: { trip: Trip; dayId: string }) {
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
      START_HOUR * 60,
      Math.min(END_HOUR * 60 - 15, START_HOUR * 60 + Math.round(((y / HOUR_HEIGHT_PX) * 60) / 15) * 15)
    );
    return {
      key: `${zone}-${start}`,
      dayId,
      start,
      same:
        payload.kind === "stop" &&
        trip.items.some((i) => i.id === payload.id && i.dayId === dayId && i.startMinutes === start),
      slot: {
        top: ((start - START_HOUR * 60) / 60) * HOUR_HEIGHT_PX + 2,
        height: Math.max(46, (payload.minutes / 60) * HOUR_HEIGHT_PX - 4),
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
