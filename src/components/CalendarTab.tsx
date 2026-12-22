"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CalendarDays,
  Camera,
  Car,
  ChevronDown,
  ChevronUp,
  Clock,
  Columns3,
  Footprints,
  GripVertical,
  MapPin,
  Pencil,
  Plus,
  StickyNote,
  Ticket,
  Timer,
  TrainFront,
} from "lucide-react";
import { ModalSheet } from "@/components/ModalSheet";
import { RunningLateSheet } from "@/components/RunningLateSheet";
import {
  convertToPhp,
  formatCurrency,
  formatPhp,
  getBudgetPhpPerPerson,
} from "@/lib/currency";
import {
  DEFAULT_WALK_MINUTES,
  getItemIssues,
  lastTrainTimes,
} from "@/lib/day-plan";
import { formatDuration, formatMinutesToTime } from "@/lib/travel";
import {
  CATEGORY_STYLE,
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
  type SavedPlace,
  type TravelSegment,
  type Trip,
  type TripDay,
} from "@/types/trip";

const START_HOUR = 7; // 7:00 AM
const END_HOUR = 23; // 11:00 PM
const SCHEDULE_HOURS = Array.from(
  { length: END_HOUR - START_HOUR },
  (_, idx) => idx + START_HOUR
); // 7 AM to 10 PM slots
const HOUR_HEIGHT_PX = 68; // vertical scale for All-Days Google Calendar grid

function computeOverlapLayout(
  items: ItineraryItem[]
): Map<string, { lane: number; totalLanes: number }> {
  const result = new Map<string, { lane: number; totalLanes: number }>();
  if (items.length === 0) return result;

  // Group into connected overlap clusters so non-overlapping blocks stay full width
  let cluster: ItineraryItem[] = [];
  let clusterEnd = -1;

  const flushCluster = () => {
    if (cluster.length === 0) return;
    const laneEnds: number[] = [];
    const assigned: Array<{ id: string; lane: number }> = [];

    for (const item of cluster) {
      const start = item.startMinutes;
      const end = item.startMinutes + Math.max(30, item.durationMinutes);
      let laneIdx = laneEnds.findIndex((le) => le <= start);
      if (laneIdx === -1) {
        laneIdx = laneEnds.length;
        laneEnds.push(end);
      } else {
        laneEnds[laneIdx] = end;
      }
      assigned.push({ id: item.id, lane: laneIdx });
    }

    const totalLanes = Math.max(1, laneEnds.length);
    for (const entry of assigned) {
      result.set(entry.id, { lane: entry.lane, totalLanes });
    }
    cluster = [];
    clusterEnd = -1;
  };

  for (const item of items) {
    const start = item.startMinutes;
    const end = item.startMinutes + Math.max(30, item.durationMinutes);
    if (cluster.length > 0 && start >= clusterEnd) {
      flushCluster();
    }
    cluster.push(item);
    clusterEnd = Math.max(clusterEnd, end);
  }
  flushCluster();

  return result;
}

interface CalendarTabProps {
  trip: Trip;
  activeDayId: string;
  rates: ExchangeRatesState;
  onSelectDay: (dayId: string) => void;
  onAddDay: () => void;
  onUpdateDay: (day: TripDay) => void;
  onSelectItem: (item: ItineraryItem) => void;
  onSelectSegment: (
    from: ItineraryItem,
    to: ItineraryItem,
    segment: TravelSegment
  ) => void;
  onScheduleSavedPlace: (
    place: SavedPlace,
    dayId: string,
    startMinutes?: number
  ) => void;
  onMoveItemTime: (
    itemId: string,
    newStartMinutes: number,
    newDayId?: string
  ) => void;
  onDelayDay: (startTimes: Map<string, number>, delayMinutes: number) => void;
  onOpenAddPlace: (initialMode?: "places" | "klook" | "custom") => void;
}

export function CalendarTab({
  trip,
  activeDayId,
  rates,
  onSelectDay,
  onAddDay,
  onUpdateDay,
  onSelectItem,
  onSelectSegment,
  onScheduleSavedPlace,
  onMoveItemTime,
  onDelayDay,
  onOpenAddPlace,
}: CalendarTabProps) {
  const [calendarView, setCalendarView] = useState<"all" | "day">("all");
  const [trayExpanded, setTrayExpanded] = useState(false);
  const [trayListFilter, setTrayListFilter] = useState<string>("all");

  // Reset tray list filter when switching between trips so each trip's pool stays isolated
  useEffect(() => {
    setTrayListFilter("all");
  }, [trip.id]);
  const [dragOverCell, setDragOverCell] = useState<{
    dayId: string;
    hour: number;
  } | null>(null);
  const [isDraggingAny, setIsDraggingAny] = useState(false);

  // Day City / Notes modal state
  const [editingDayTarget, setEditingDayTarget] = useState<TripDay | null>(null);
  const [dayCity, setDayCity] = useState("");
  const [dayTransfer, setDayTransfer] = useState("");
  const [dayNotes, setDayNotes] = useState("");
  const [lastTrainTime, setLastTrainTime] = useState("");
  const [lastTrainWalk, setLastTrainWalk] = useState(DEFAULT_WALK_MINUTES);
  const [lastTrainFrom, setLastTrainFrom] = useState("");
  const [runningLateOpen, setRunningLateOpen] = useState(false);

  const activeDay =
    trip.days.find((d) => d.id === activeDayId) ?? trip.days[0];
  const timedItems = activeDay ? getSortedDayTimedItems(trip, activeDay.id) : [];
  const allDayItems = activeDay ? getDayAllDayItems(trip, activeDay.id) : [];
  const dayMetrics = activeDay
    ? computeDayMetrics(trip, activeDay.id, rates.toPhp)
    : null;
  const travelerCount = Math.max(1, trip.members.length);

  const scheduledPlaceIds = new Set(
    trip.items.map((i) => i.savedPlaceId).filter(Boolean)
  );
  const unscheduledPlaces = trip.savedPlaces.filter(
    (p) => !scheduledPlaceIds.has(p.id)
  );
  const baseTrayPlaces =
    unscheduledPlaces.length > 0 ? unscheduledPlaces : trip.savedPlaces;
  const trayPlaces =
    trayListFilter === "all"
      ? baseTrayPlaces
      : trip.savedPlaces.filter((p) => p.listIds?.includes(trayListFilter));

  const hasAnyAllDayItems = trip.items.some((i) => i.isAllDay);

  function openDayEditor(day: TripDay) {
    setEditingDayTarget(day);
    setDayCity(day.city);
    setDayTransfer(day.transferToCity ?? "");
    setDayNotes(day.notes ?? "");
    setLastTrainTime(day.lastTrain?.time ?? "");
    setLastTrainWalk(day.lastTrain?.walkMinutes ?? DEFAULT_WALK_MINUTES);
    setLastTrainFrom(day.lastTrain?.from ?? "");
  }

  function handleSaveDayMeta(e: React.FormEvent) {
    e.preventDefault();
    if (!editingDayTarget) return;
    onUpdateDay({
      ...editingDayTarget,
      city: dayCity.trim() || editingDayTarget.city,
      transferToCity: dayTransfer.trim() || undefined,
      notes: dayNotes.trim() || undefined,
      lastTrain: lastTrainTime
        ? {
            time: lastTrainTime,
            walkMinutes: lastTrainWalk,
            from: lastTrainFrom.trim() || undefined,
          }
        : undefined,
    });
    setEditingDayTarget(null);
  }

  function handleDropOnCell(e: React.DragEvent, targetDayId: string, hour: number) {
    e.preventDefault();
    setDragOverCell(null);
    setIsDraggingAny(false);

    const raw = e.dataTransfer.getData("application/x-troupe");
    if (!raw) return;
    try {
      const payload = JSON.parse(raw) as
        | { kind: "saved-place"; id: string }
        | { kind: "itinerary-item"; id: string };

      if (payload.kind === "saved-place") {
        const place = trip.savedPlaces.find((p) => p.id === payload.id);
        if (place) {
          onScheduleSavedPlace(place, targetDayId, hour * 60);
        }
      } else if (payload.kind === "itinerary-item") {
        onMoveItemTime(payload.id, hour * 60, targetDayId);
      }
    } catch {
      // ignore malformed drop payload
    }
  }

  const TransportIcon = ({ mode }: { mode: string }) => {
    if (mode === "walk")
      return <Footprints className="h-3 w-3 shrink-0" aria-hidden="true" />;
    if (mode === "drive")
      return <Car className="h-3 w-3 shrink-0" aria-hidden="true" />;
    return <TrainFront className="h-3 w-3 shrink-0" aria-hidden="true" />;
  };

  // Group timed items into the hour bucket matching their start time (for 1-Day view)
  const itemsByHour = new Map<number, ItineraryItem[]>();
  for (const item of timedItems) {
    const h = Math.min(22, Math.max(7, Math.floor(item.startMinutes / 60)));
    const list = itemsByHour.get(h) ?? [];
    list.push(item);
    itemsByHour.set(h, list);
  }

  const totalGridHeightPx = SCHEDULE_HOURS.length * HOUR_HEIGHT_PX;

  return (
    <div className="space-y-3 pb-36 lg:grid lg:grid-cols-[minmax(0,1fr)_19.5rem] lg:items-start lg:gap-4 lg:space-y-0 lg:pb-8">
      {/* MAIN COLUMN */}
      <div className="min-w-0 space-y-3">
        {/* Top Controls Row: All Days vs 1 Day Toggle + Add Day + Klook */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="tablist"
            aria-label="Calendar layout mode"
            className="inline-flex rounded-xl bg-slate-200/75 p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={calendarView === "all"}
              onClick={() => setCalendarView("all")}
              className={`troupe-tab inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                calendarView === "all"
                  ? "bg-white text-teal-800 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Columns3 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>All Days ({trip.days.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={calendarView === "day"}
              onClick={() => setCalendarView("day")}
              className={`troupe-tab inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                calendarView === "day"
                  ? "bg-white text-teal-800 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
              <span>1 Day</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onAddDay}
              className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs hover:border-teal-400 hover:text-teal-800"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add Day</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenAddPlace("klook")}
              className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-xl bg-orange-50 border border-orange-200/70 px-2.5 py-1.5 text-xs font-bold text-[#ff5b00] hover:bg-orange-100"
            >
              <Ticket className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>+ Klook</span>
            </button>
          </div>
        </div>

        {/* ============================================================ */}
        {/* VIEW 1: GOOGLE CALENDAR–STYLE ALL DAYS MULTI-COLUMN GRID     */}
        {/* ============================================================ */}
        {calendarView === "all" && (
          <section
            aria-label="All days multi-city calendar grid"
            className="rounded-2xl border border-slate-200/90 bg-white shadow-2xs overflow-hidden"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/80 px-3.5 py-2 text-[11px] text-slate-500">
              <span>
                {isDraggingAny
                  ? "Drop onto any day & hour slot to schedule or move"
                  : "Swipe sideways to compare all days · drag cards across days or hours"}
              </span>
            </div>

            <div
              tabIndex={0}
              role="region"
              aria-label="Scrollable multi-day calendar"
              className="overflow-x-auto overflow-y-auto max-h-[calc(100dvh-16rem)] lg:max-h-[calc(100dvh-11rem)]"
            >
              <div
                className="min-w-max"
                style={{
                  width: `max(100%, ${52 + trip.days.length * 172}px)`,
                }}
              >
                {/* STICKY DAY HEADERS ROW */}
                <div
                  className="sticky top-0 z-30 grid border-b border-slate-200 bg-white/95 backdrop-blur-xs"
                  style={{
                    gridTemplateColumns: `3.25rem repeat(${trip.days.length}, minmax(10.5rem, 1fr))`,
                  }}
                >
                  {/* Top-left corner spacer */}
                  <div className="sticky left-0 z-40 flex items-center justify-center border-r border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-400">
                    Time
                  </div>

                  {trip.days.map((day) => {
                    const dm = computeDayMetrics(trip, day.id, rates.toPhp);
                    const isSelected = day.id === activeDay?.id;
                    return (
                      <div
                        key={day.id}
                        className={`border-r border-slate-200/80 last:border-r-0 p-2.5 transition ${
                          isSelected ? "bg-teal-50/60" : "bg-white"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1">
                          <button
                            type="button"
                            onClick={() => onSelectDay(day.id)}
                            className="min-w-0 text-left"
                          >
                            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                              Day {day.dayNumber} · {formatDayWeekday(day.date)}{" "}
                              {formatDayShortDate(day.date)}
                            </p>
                            <p className="mt-0.5 flex items-center gap-1 text-xs font-extrabold text-slate-900">
                              <MapPin
                                className="h-3 w-3 shrink-0 text-teal-700"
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
                            onClick={() => openDayEditor(day)}
                            aria-label={`Edit Day ${day.dayNumber} city and notes`}
                            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-teal-700"
                          >
                            <Pencil className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>

                        <div className="mt-1.5 flex items-center justify-between gap-1 text-[10px] tabular-nums">
                          <span className="rounded-md bg-teal-50 px-1.5 py-0.5 font-bold text-teal-800">
                            {formatPhp(dm.phpPerPerson)}/pax
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              onSelectDay(day.id);
                              setCalendarView("day");
                            }}
                            className="font-semibold text-slate-400 hover:text-teal-700"
                          >
                            {dm.itemCount} stops · Focus →
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* OPTIONAL ALL-DAY ROW */}
                {hasAnyAllDayItems && (
                  <div
                    className="grid border-b border-slate-200 bg-indigo-50/25"
                    style={{
                      gridTemplateColumns: `3.25rem repeat(${trip.days.length}, minmax(10.5rem, 1fr))`,
                    }}
                  >
                    <div className="sticky left-0 z-20 flex items-center justify-end border-r border-slate-200 bg-slate-50 px-1.5 py-1.5 text-[9px] font-bold uppercase text-slate-400">
                      All-day
                    </div>
                    {trip.days.map((day) => {
                      const pins = getDayAllDayItems(trip, day.id);
                      return (
                        <div
                          key={day.id}
                          className="border-r border-slate-200/80 last:border-r-0 p-1.5 space-y-1"
                        >
                          {pins.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => onSelectItem(item)}
                              className="w-full truncate rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-left text-[11px] font-bold text-indigo-900 hover:bg-indigo-100"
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
                    className="sticky left-0 z-20 border-r border-slate-200 bg-slate-50"
                    style={{ height: `${totalGridHeightPx}px` }}
                  >
                    {SCHEDULE_HOURS.map((hour) => (
                      <div
                        key={hour}
                        style={{ height: `${HOUR_HEIGHT_PX}px` }}
                        className="border-b border-slate-100 pr-1.5 pt-1 text-right text-[10px] font-semibold text-slate-400 tabular-nums"
                      >
                        {hour % 12 === 0 ? 12 : hour % 12}
                        {hour >= 12 ? "p" : "a"}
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
                        style={{ height: `${totalGridHeightPx}px` }}
                        className={`relative border-r border-slate-200/80 last:border-r-0 ${
                          isSelectedCol ? "bg-teal-50/15" : "bg-white"
                        }`}
                      >
                        {/* Background Droppable Hour Slots */}
                        {SCHEDULE_HOURS.map((hour) => {
                          const isOver =
                            dragOverCell?.dayId === day.id &&
                            dragOverCell?.hour === hour;
                          return (
                            <div
                              key={hour}
                              style={{ height: `${HOUR_HEIGHT_PX}px` }}
                              onDragOver={(e) => {
                                e.preventDefault();
                                setDragOverCell({ dayId: day.id, hour });
                              }}
                              onDragLeave={() => {
                                setDragOverCell((prev) =>
                                  prev?.dayId === day.id && prev?.hour === hour
                                    ? null
                                    : prev
                                );
                              }}
                              onDrop={(e) => handleDropOnCell(e, day.id, hour)}
                              className={`border-b border-slate-100 transition-colors ${
                                isOver
                                  ? "bg-teal-100/70 ring-2 ring-inset ring-teal-500"
                                  : ""
                              }`}
                            >
                              {isOver && (
                                <div className="px-1.5 pt-1 text-[10px] font-bold text-teal-800">
                                  Drop · {formatMinutesToTime(hour * 60)}
                                </div>
                              )}
                            </div>
                          );
                        })}

                        {/* Absolutely Positioned Proportional Event Blocks */}
                        {dayTimed.map((item, idx) => {
                          const cat = CATEGORY_STYLE[item.category];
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
                          const heightPx = Math.max(
                            46,
                            (item.durationMinutes / 60) * HOUR_HEIGHT_PX - 4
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
                                draggable
                                onDragStart={(e) => {
                                  setIsDraggingAny(true);
                                  e.dataTransfer.setData(
                                    "application/x-troupe",
                                    JSON.stringify({
                                      kind: "itinerary-item",
                                      id: item.id,
                                    })
                                  );
                                }}
                                onDragEnd={() => {
                                  setIsDraggingAny(false);
                                  setDragOverCell(null);
                                }}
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
                                className={`absolute z-10 cursor-pointer overflow-hidden rounded-xl border border-slate-200/95 border-l-4 ${cat.cardAccent} bg-white px-2 py-1.5 shadow-xs transition hover:z-15 hover:border-teal-400 hover:shadow-sm`}
                              >
                                <div className="flex items-center justify-between gap-1 text-[10px] font-semibold text-slate-500 tabular-nums">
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
                                          className="h-3 w-3 text-amber-700"
                                          aria-hidden="true"
                                        />
                                      </span>
                                    )}
                                    {item.attachments && item.attachments.length > 0 && (
                                      <span
                                        title={`${item.attachments.length} photo/voucher attached`}
                                        className="inline-flex items-center gap-0.5 rounded bg-slate-100 px-1 py-0.2 text-[9px] font-bold text-slate-600"
                                      >
                                        <Camera className="h-2.5 w-2.5" aria-hidden="true" />
                                        {item.attachments.length}
                                      </span>
                                    )}
                                    {phpPerPax > 0 && (
                                      <span
                                        className={`shrink-0 rounded px-1 py-0.2 font-bold ${
                                          item.budget.isOverridden
                                            ? "bg-amber-100 text-amber-800"
                                            : item.budget.source === "klook"
                                              ? "bg-orange-50 text-[#ff5b00]"
                                              : "bg-teal-50 text-teal-800"
                                        }`}
                                      >
                                        {formatPhp(phpPerPax)}
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <p className="mt-0.5 line-clamp-2 text-[11px] font-bold leading-tight text-slate-900">
                                  {item.title}
                                </p>

                                {!isCompact && (
                                  <div className="mt-1 flex items-center gap-1.5 text-[10px] text-slate-400">
                                    <span>{formatDuration(item.durationMinutes)}</span>
                                    {item.budget.source === "klook" && (
                                      <span className="font-bold text-[#ff5b00]">
                                        · Klook
                                      </span>
                                    )}
                                    {item.notes && (
                                      <StickyNote
                                        className="ml-auto h-3 w-3 shrink-0 text-slate-400"
                                        aria-label="Has notes"
                                      />
                                    )}
                                  </div>
                                )}
                              </div>

                              {/* Travel Time Pill between consecutive blocks in column */}
                              {nextItem && seg && segTime && laneInfo.totalLanes === 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSelectSegment(item, nextItem, seg)
                                  }
                                  style={{ top: `${connectorTopPx}px` }}
                                  className={`absolute left-2 z-10 inline-flex max-w-[calc(100%-1rem)] items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold shadow-2xs transition ${
                                    isTightGap
                                      ? "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                                      : "border-slate-200 bg-slate-50/95 text-slate-600 hover:border-teal-400 hover:text-teal-800"
                                  }`}
                                >
                                  <TransportIcon mode={segTime.mode} />
                                  <span className="tabular-nums truncate">
                                    {formatDuration(segTime.minutes)}
                                    {seg.travelTime.isOverridden ? " ✎" : ""}
                                  </span>
                                  {isTightGap && (
                                    <AlertTriangle
                                      className="h-2.5 w-2.5 shrink-0 text-amber-700"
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
        )}

        {/* ============================================================ */}
        {/* VIEW 2: FOCUSED 1-DAY DETAILED TIMELINE                      */}
        {/* ============================================================ */}
        {calendarView === "day" && (
          <>
            {/* Multi-City Day Strip */}
            <div
              className="day-strip-scroller gap-2 pb-1"
              role="tablist"
              aria-label="Trip days"
            >
              {trip.days.map((day) => {
                const selected = day.id === activeDay?.id;
                return (
                  <button
                    key={day.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={(e) => {
                      onSelectDay(day.id);
                      e.currentTarget.scrollIntoView({
                        block: "nearest",
                        inline: "nearest",
                      });
                    }}
                    className={`day-strip-item flex flex-col items-start rounded-2xl border px-3.5 py-2 text-left transition ${
                      selected
                        ? "border-teal-700 bg-teal-700 text-white shadow-sm"
                        : "border-slate-200/90 bg-white text-slate-700 hover:border-teal-300"
                    }`}
                  >
                    <span
                      className={`text-[10px] font-bold uppercase tracking-wider ${
                        selected ? "text-teal-100" : "text-slate-400"
                      }`}
                    >
                      Day {day.dayNumber} · {formatDayWeekday(day.date)}{" "}
                      {formatDayShortDate(day.date)}
                    </span>
                    <span className="mt-0.5 flex items-center gap-1 text-xs font-bold">
                      <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>
                        {day.city}
                        {day.transferToCity ? ` → ${day.transferToCity}` : ""}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Active Day Header Card */}
            {activeDay && dayMetrics && (
              <div className="rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => openDayEditor(activeDay)}
                    className="group flex items-center gap-2 text-left"
                  >
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                      <MapPin className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div>
                      <div className="flex items-center gap-1.5">
                        <h2 className="text-sm font-bold text-slate-900">
                          Day {activeDay.dayNumber}: {activeDay.city}
                          {activeDay.transferToCity
                            ? ` → ${activeDay.transferToCity}`
                            : ""}
                        </h2>
                        <Pencil
                          className="h-3 w-3 text-slate-400 group-hover:text-teal-700"
                          aria-hidden="true"
                        />
                      </div>
                      <p className="text-[11px] text-slate-500">
                        {formatDayWeekday(activeDay.date)},{" "}
                        {formatDayShortDate(activeDay.date)} ·{" "}
                        {dayMetrics.itemCount} stops ·{" "}
                        {formatDuration(dayMetrics.totalTravelMinutes)} transit
                      </p>
                    </div>
                  </button>

                  <div className="rounded-xl bg-teal-50/90 px-3 py-1.5 text-right tabular-nums">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-teal-700">
                      Day Est. (PHP)
                    </p>
                    <p className="text-sm font-extrabold text-teal-900">
                      {formatPhp(dayMetrics.phpPerPerson)}
                      <span className="text-[11px] font-medium text-teal-700">
                        /pax
                      </span>
                    </p>
                  </div>
                </div>

                {activeDay.notes && (
                  <p className="mt-2.5 flex items-start gap-1.5 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    <StickyNote
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-600"
                      aria-hidden="true"
                    />
                    <span>{activeDay.notes}</span>
                  </p>
                )}

                {(activeDay.lastTrain || timedItems.length > 0) && (
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    {activeDay.lastTrain ? (
                      <button
                        type="button"
                        onClick={() => openDayEditor(activeDay)}
                        className="inline-flex items-center gap-1.5 py-1.5 font-semibold text-slate-700 hover:text-teal-800"
                      >
                        <TrainFront className="h-3.5 w-3.5" aria-hidden="true" />
                        Leave by {lastTrainTimes(activeDay.lastTrain).leaveLabel}{" "}
                        for the {activeDay.lastTrain.time} last train
                      </button>
                    ) : (
                      <span />
                    )}
                    {timedItems.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setRunningLateOpen(true)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:border-teal-400 hover:text-teal-800"
                      >
                        <Timer className="h-3.5 w-3.5" aria-hidden="true" />
                        Running late
                      </button>
                    )}
                  </div>
                )}

                {allDayItems.length > 0 && (
                  <div className="mt-2.5 space-y-1.5 border-t border-slate-100 pt-2.5">
                    {allDayItems.map((item) => {
                      const effBudget = getEffectiveField(item.budget);
                      const phpPerPax = getBudgetPhpPerPerson(
                        effBudget,
                        travelerCount,
                        rates.toPhp
                      );
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => onSelectItem(item)}
                          className="flex w-full items-center justify-between gap-2 rounded-xl border border-indigo-200/70 bg-indigo-50/60 px-3 py-2 text-left transition hover:bg-indigo-50"
                        >
                          <div className="min-w-0">
                            <span className="text-[10px] font-bold uppercase tracking-wide text-indigo-700">
                              All-Day
                            </span>
                            <p className="truncate text-xs font-bold text-slate-900">
                              {item.title}
                            </p>
                          </div>
                          {phpPerPax > 0 && (
                            <span className="shrink-0 rounded-lg bg-white px-2 py-0.5 text-[11px] font-bold text-indigo-800 tabular-nums shadow-2xs">
                              {formatPhp(phpPerPax)}/pax
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Vertical Hourly Slots for Active Day */}
            <section
              aria-label="Daily time-blocked itinerary"
              className="rounded-2xl border border-slate-200/90 bg-white shadow-2xs overflow-hidden"
            >
              <div className="divide-y divide-slate-100">
                {SCHEDULE_HOURS.map((hour) => {
                  const bucketItems = itemsByHour.get(hour) ?? [];
                  const isDropTarget =
                    activeDay &&
                    dragOverCell?.dayId === activeDay.id &&
                    dragOverCell?.hour === hour;

                  return (
                    <div
                      key={hour}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (activeDay) {
                          setDragOverCell({ dayId: activeDay.id, hour });
                        }
                      }}
                      onDragLeave={() => {
                        setDragOverCell((prev) =>
                          prev?.hour === hour ? null : prev
                        );
                      }}
                      onDrop={(e) =>
                        activeDay && handleDropOnCell(e, activeDay.id, hour)
                      }
                      className={`grid grid-cols-[3.5rem_minmax(0,1fr)] transition-colors ${
                        isDropTarget
                          ? "bg-teal-50/90 ring-2 ring-inset ring-teal-500"
                          : "bg-white"
                      }`}
                    >
                      <div className="border-r border-slate-100 px-1.5 py-2.5 text-right text-[11px] font-semibold text-slate-400 tabular-nums">
                        {hour % 12 === 0 ? 12 : hour % 12}
                        {hour >= 12 ? " PM" : " AM"}
                      </div>

                      <div className="min-w-0 min-h-[3.25rem] p-2 space-y-2">
                        {bucketItems.length === 0 && isDropTarget && (
                          <div className="rounded-xl border border-dashed border-teal-500 bg-teal-50 px-3 py-2 text-center text-xs font-semibold text-teal-800">
                            Drop here for {formatMinutesToTime(hour * 60)}
                          </div>
                        )}

                        {bucketItems.map((item) => {
                          const cat = CATEGORY_STYLE[item.category];
                          const effBudget = getEffectiveField(item.budget);
                          const effLoc = getEffectiveField(item.location);
                          const phpPerPax = getBudgetPhpPerPerson(
                            effBudget,
                            travelerCount,
                            rates.toPhp
                          );
                          const issues = activeDay
                            ? getItemIssues(trip, activeDay, item)
                            : [];
                          const itemIndex = timedItems.findIndex(
                            (t) => t.id === item.id
                          );
                          const nextItem =
                            itemIndex >= 0
                              ? timedItems[itemIndex + 1]
                              : undefined;
                          const segment = nextItem
                            ? resolveTravelSegment(trip, item, nextItem)
                            : null;
                          const segTime = segment
                            ? getEffectiveField(segment.travelTime)
                            : null;
                          const segFare = segment?.transitFare
                            ? getEffectiveField(segment.transitFare)
                            : null;
                          const gapMinutes = nextItem
                            ? nextItem.startMinutes -
                              (item.startMinutes + item.durationMinutes)
                            : null;
                          const isTightGap =
                            gapMinutes !== null &&
                            segTime !== null &&
                            segTime.minutes > gapMinutes;

                          return (
                            <div key={item.id} className="min-w-0 space-y-1.5">
                              <div
                                draggable
                                onDragStart={(e) => {
                                  setIsDraggingAny(true);
                                  e.dataTransfer.setData(
                                    "application/x-troupe",
                                    JSON.stringify({
                                      kind: "itinerary-item",
                                      id: item.id,
                                    })
                                  );
                                }}
                                onDragEnd={() => {
                                  setIsDraggingAny(false);
                                  setDragOverCell(null);
                                }}
                                onClick={() => onSelectItem(item)}
                                role="button"
                                tabIndex={0}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    onSelectItem(item);
                                  }
                                }}
                                className={`group cursor-pointer rounded-xl border border-slate-200/90 border-l-4 ${cat.cardAccent} bg-white p-2.5 shadow-2xs transition hover:border-slate-300 hover:shadow-xs`}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-slate-500 tabular-nums">
                                      <Clock
                                        className="h-3 w-3 text-slate-400"
                                        aria-hidden="true"
                                      />
                                      <span>
                                        {formatMinutesToTime(item.startMinutes)}{" "}
                                        –{" "}
                                        {formatMinutesToTime(
                                          item.startMinutes +
                                            item.durationMinutes
                                        )}
                                      </span>
                                      <span className="text-slate-300">·</span>
                                      <span>
                                        {formatDuration(item.durationMinutes)}
                                      </span>
                                      {item.attachments && item.attachments.length > 0 && (
                                        <span className="inline-flex items-center gap-0.5 rounded-full bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold text-teal-700">
                                          <Camera className="h-2.5 w-2.5" aria-hidden="true" />
                                          {item.attachments.length}
                                        </span>
                                      )}
                                    </div>

                                    <p className="mt-1 text-sm font-bold text-slate-900">
                                      {item.title}
                                    </p>

                                    {effLoc && (
                                      <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
                                        <MapPin
                                          className="h-3 w-3 shrink-0 text-slate-400"
                                          aria-hidden="true"
                                        />
                                        <span className="truncate">
                                          {effLoc.address}
                                        </span>
                                        {item.location.isOverridden && (
                                          <span className="shrink-0 text-amber-600 font-semibold">
                                            ✎
                                          </span>
                                        )}
                                      </p>
                                    )}
                                  </div>

                                  <div className="flex shrink-0 flex-col items-end gap-1">
                                    <GripVertical
                                      className="h-4 w-4 text-slate-300 group-hover:text-slate-500"
                                      aria-hidden="true"
                                    />
                                    {effBudget && effBudget.amount > 0 && (
                                      <div className="text-right tabular-nums">
                                        <span
                                          className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-bold ${
                                            item.budget.isOverridden
                                              ? "bg-amber-50 text-amber-800 border border-amber-200/80"
                                              : item.budget.source === "klook"
                                                ? "bg-orange-50 text-[#ff5b00] border border-orange-200/70"
                                                : "bg-slate-100 text-slate-700"
                                          }`}
                                        >
                                          {item.budget.source === "klook" &&
                                            !item.budget.isOverridden && (
                                              <Ticket
                                                className="h-2.5 w-2.5"
                                                aria-hidden="true"
                                              />
                                            )}
                                          {item.budget.isOverridden && (
                                            <Pencil
                                              className="h-2.5 w-2.5"
                                              aria-hidden="true"
                                            />
                                          )}
                                          {formatCurrency(
                                            effBudget.amount,
                                            effBudget.currency
                                          )}
                                        </span>
                                        <p className="mt-0.5 text-[10px] font-semibold text-teal-700">
                                          ≈ {formatPhp(phpPerPax)}/pax
                                        </p>
                                      </div>
                                    )}
                                  </div>
                                </div>

                                {issues.length > 0 && (
                                  <p className="mt-1.5 flex items-start gap-1.5 text-xs font-semibold text-amber-800">
                                    <AlertTriangle
                                      className="mt-0.5 h-3 w-3 shrink-0"
                                      aria-hidden="true"
                                    />
                                    <span>{issues.join(". ")}</span>
                                  </p>
                                )}

                                {item.notes && (
                                  <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600">
                                    <StickyNote
                                      className="mt-0.5 h-3 w-3 shrink-0 text-slate-400"
                                      aria-hidden="true"
                                    />
                                    <span className="line-clamp-2">
                                      {item.notes}
                                    </span>
                                  </p>
                                )}
                              </div>

                              {nextItem && segment && segTime && (
                                <div className="flex items-center pl-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onSelectSegment(item, nextItem, segment)
                                    }
                                    className={`inline-flex flex-wrap items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                                      isTightGap
                                        ? "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                                        : "border-slate-200 bg-slate-50 text-slate-600 hover:border-teal-300 hover:bg-teal-50/50 hover:text-teal-800"
                                    }`}
                                  >
                                    <TransportIcon mode={segTime.mode} />
                                    <span className="tabular-nums">
                                      {formatDuration(segTime.minutes)}
                                    </span>
                                    {segment.travelTime.isOverridden && (
                                      <span
                                        title="Edited manually — tap to edit or re-fetch"
                                        className="text-amber-600"
                                      >
                                        ✎
                                      </span>
                                    )}
                                    {segFare && segFare.amount > 0 && (
                                      <span className="text-slate-400 tabular-nums">
                                        ·{" "}
                                        {formatCurrency(
                                          segFare.amount,
                                          segFare.currency
                                        )}{" "}
                                        (
                                        {formatPhp(
                                          convertToPhp(
                                            segFare.amount,
                                            segFare.currency,
                                            rates.toPhp
                                          )
                                        )}
                                        )
                                      </span>
                                    )}
                                    {isTightGap && (
                                      <span className="inline-flex items-center gap-0.5 font-bold text-amber-800">
                                        <AlertTriangle
                                          className="h-3 w-3"
                                          aria-hidden="true"
                                        />
                                        Tight gap ({Math.max(0, gapMinutes ?? 0)}m)
                                      </span>
                                    )}
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}
      </div>

      {/* RIGHT / PULL-UP SAVED PLACES TRAY */}
      <aside
        aria-label="Saved places tray"
        className="fixed inset-x-0 bottom-[calc(4.1rem+env(safe-area-inset-bottom,0px))] z-20 mx-auto max-w-7xl px-3 lg:sticky lg:top-20 lg:inset-auto lg:px-0"
      >
        <div className="rounded-2xl border border-slate-200 bg-white/95 shadow-lg backdrop-blur-md lg:shadow-2xs">
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
            <button
              type="button"
              onClick={() => setTrayExpanded((v) => !v)}
              className="flex flex-1 items-center gap-2 text-left"
              aria-expanded={trayExpanded}
            >
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-teal-50 text-teal-700 text-xs font-bold">
                {unscheduledPlaces.length}
              </span>
              <div>
                <p className="text-xs font-bold text-slate-900">
                  Saved Places Tray
                </p>
                <p className="text-[10px] text-slate-500">
                  Drag to any day/hour or tap +D{activeDay?.dayNumber}
                </p>
              </div>
              <span className="ml-auto text-slate-400 lg:hidden">
                {trayExpanded ? (
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ChevronUp className="h-4 w-4" aria-hidden="true" />
                )}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onOpenAddPlace("places")}
              aria-label="Add new destination"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-teal-700 text-white hover:bg-teal-800"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div
            className={`border-t border-slate-100 p-2.5 space-y-2 ${
              trayExpanded ? "block" : "hidden lg:block"
            }`}
          >
            {(trip.placeLists ?? []).length > 0 && (
              <div className="day-strip-scroller gap-1.5 pb-0.5">
                <button
                  type="button"
                  onClick={() => setTrayListFilter("all")}
                  className={`day-strip-item rounded-full px-2.5 py-1 text-[10px] font-bold transition ${
                    trayListFilter === "all"
                      ? "bg-teal-700 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  All
                </button>
                {(trip.placeLists ?? []).map((list) => (
                  <button
                    key={list.id}
                    type="button"
                    onClick={() => setTrayListFilter(list.id)}
                    className={`day-strip-item inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold transition ${
                      trayListFilter === list.id
                        ? "bg-slate-900 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    <span
                      style={{ backgroundColor: list.color }}
                      className="h-2 w-2 rounded-full"
                      aria-hidden="true"
                    />
                    <span>{list.name}</span>
                  </button>
                ))}
              </div>
            )}
            {trayPlaces.length === 0 ? (
              <div className="py-4 text-center">
                <p className="text-xs text-slate-500">
                  No saved places yet. Search destinations or paste a Klook URL!
                </p>
                <button
                  type="button"
                  onClick={() => onOpenAddPlace("places")}
                  className="mt-2 rounded-xl bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                >
                  + Find Places
                </button>
              </div>
            ) : (
              <div className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:max-h-[60vh] lg:overflow-y-auto">
                {trayPlaces.map((place) => {
                  const effBudget = getEffectiveField(place.budget);
                  const effLoc = getEffectiveField(place.location);
                  const phpPerPax = getBudgetPhpPerPerson(
                    effBudget,
                    travelerCount,
                    rates.toPhp
                  );
                  const alreadyScheduled = scheduledPlaceIds.has(place.id);

                  return (
                    <div
                      key={place.id}
                      draggable
                      onDragStart={(e) => {
                        setIsDraggingAny(true);
                        e.dataTransfer.setData(
                          "application/x-troupe",
                          JSON.stringify({
                            kind: "saved-place",
                            id: place.id,
                          })
                        );
                      }}
                      onDragEnd={() => {
                        setIsDraggingAny(false);
                        setDragOverCell(null);
                      }}
                      className="w-56 shrink-0 cursor-grab rounded-xl border border-slate-200/90 bg-slate-50/70 p-2.5 transition hover:border-teal-400 hover:bg-white active:cursor-grabbing lg:w-full"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1">
                            {place.klookUrl && (
                              <span className="rounded bg-orange-100 px-1 py-0.5 text-[9px] font-bold uppercase text-[#ff5b00]">
                                Klook
                              </span>
                            )}
                            <span className="text-[10px] font-medium text-slate-500">
                              {effLoc?.city ?? "Trip"}
                            </span>
                            {alreadyScheduled && (
                              <span className="rounded bg-teal-100 px-1 py-0.5 text-[9px] font-bold text-teal-800">
                                On Calendar
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 truncate text-xs font-bold text-slate-900">
                            {place.name}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            activeDay &&
                            onScheduleSavedPlace(place, activeDay.id)
                          }
                          aria-label={`Schedule ${place.name} on Day ${activeDay?.dayNumber}`}
                          className="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-lg bg-teal-700 px-2 text-[11px] font-bold text-white hover:bg-teal-800"
                        >
                          <Plus className="h-3 w-3" aria-hidden="true" />
                          <span>D{activeDay?.dayNumber}</span>
                        </button>
                      </div>

                      <div className="mt-1.5 flex items-center justify-between text-[11px] tabular-nums">
                        <span className="text-slate-500">
                          {formatDuration(place.defaultDurationMinutes)}
                        </span>
                        {effBudget && effBudget.amount > 0 ? (
                          <span className="font-semibold text-teal-800">
                            {formatCurrency(
                              effBudget.amount,
                              effBudget.currency
                            )}{" "}
                            <span className="text-slate-400">
                              (≈{formatPhp(phpPerPax)})
                            </span>
                          </span>
                        ) : (
                          <span className="text-slate-400">Free / TBD</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </aside>

      {activeDay && (
        <RunningLateSheet
          open={runningLateOpen}
          onClose={() => setRunningLateOpen(false)}
          trip={trip}
          day={activeDay}
          onApply={onDelayDay}
        />
      )}

      {/* DAY CITY / TRANSFER / NOTES MODAL */}
      <ModalSheet
        open={Boolean(editingDayTarget)}
        onClose={() => setEditingDayTarget(null)}
        title={`Edit Day ${editingDayTarget?.dayNumber ?? 1} Location`}
        subtitle="Set the city for this day, or add a transfer city for multi-city travel days"
      >
        <form onSubmit={handleSaveDayMeta} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Primary City / Location
            </label>
            <input
              type="text"
              required
              value={dayCity}
              onChange={(e) => setDayCity(e.target.value)}
              placeholder="e.g., Tokyo"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-teal-600 focus:bg-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Transfer To City (optional, for travel days)
            </label>
            <input
              type="text"
              value={dayTransfer}
              onChange={(e) => setDayTransfer(e.target.value)}
              placeholder="e.g., Kyoto (displays as Tokyo → Kyoto)"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-teal-600 focus:bg-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Day Notes
            </label>
            <textarea
              rows={3}
              value={dayNotes}
              onChange={(e) => setDayNotes(e.target.value)}
              placeholder="Luggage forwarding, check-out time, rail pass activation..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-teal-600 focus:bg-white"
            />
          </div>
          <fieldset>
            <legend className="mb-1 text-xs font-semibold text-slate-700">
              Last Train Home (optional)
            </legend>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="time"
                aria-label="Last train departs"
                value={lastTrainTime}
                onChange={(e) => setLastTrainTime(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-teal-600 focus:bg-white"
              />
              <select
                aria-label="Time needed to reach the station"
                value={lastTrainWalk}
                onChange={(e) => setLastTrainWalk(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-teal-600 focus:bg-white"
              >
                {[5, 10, 15, 20, 30, 45, 60, 90].map((m) => (
                  <option key={m} value={m}>
                    {m} min away
                  </option>
                ))}
              </select>
              <input
                type="text"
                aria-label="Station the last train leaves from"
                value={lastTrainFrom}
                onChange={(e) => setLastTrainFrom(e.target.value)}
                placeholder="From, e.g., Kintetsu-Nara Station"
                className="col-span-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-teal-600 focus:bg-white"
              />
            </div>
          </fieldset>
          <button
            type="submit"
            className="w-full rounded-xl bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
          >
            Update Day
          </button>
        </form>
      </ModalSheet>
    </div>
  );
}
