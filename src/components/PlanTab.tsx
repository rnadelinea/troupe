"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Trash2 } from "@/components/icons";
import { AllDaysGrid } from "@/components/plan/AllDaysGrid";
import { DateGrid } from "@/components/plan/DateGrid";
import { DayEditorSheet } from "@/components/plan/DayEditorSheet";
import { DayHeader, TransitButton } from "@/components/plan/DayHeader";
import { DayMap } from "@/components/plan/DayMap";
import { DayList } from "@/components/plan/DayList";
import { DaySchedule } from "@/components/plan/DaySchedule";
import { useDaySwipe } from "@/lib/use-day-swipe";
import { calm, ease, useCarriedStop, useDragHost, useLeaving } from "@/components/plan/drag";
import { PlanTiers } from "./plan/PlanTiers";
import { PlaceLibrary } from "@/components/plan/PlaceLibrary";
import { CoverFlag } from "@/components/CoverFlag";
import { useTuck } from "@/components/plan/useTuck";
import { ViewMenu, type PlanView } from "@/components/plan/ViewMenu";
import { RunningLateSheet } from "@/components/RunningLateSheet";
import { WeatherCredit } from "@/components/plan/Weather";
import { useCanEdit } from "@/lib/can-edit";
import { inReach } from "@/lib/weather";
import { steady } from "@/lib/steady";
import { withDayLocks } from "@/lib/stops";
import { shiftFlight, withFlightStops, withoutAirport } from "@/lib/bookings";
import { formatDuration, formatMinutesToTime } from "@/lib/travel";
import { formatDayShortDate } from "@/lib/trip-helpers";
import type { DayPassLine } from "@/lib/passes";
import type { RideSuggestion } from "@/lib/suggest-ride";
import type {
  FlightDetail,
  ItineraryItem,
  SavedPlace,
  Trip,
  TripDay,
  TransitRide,
} from "@/types/trip";

interface PlanTabProps {
  trip: Trip;
  tripCities: string[];
  activeDay: TripDay;
  view: PlanView;
  currentUserId: string;
  /** Buttons that every section shows in its header */
  tools: ReactNode;
  onChangeView: (view: PlanView) => void;
  onSwitchTrip: () => void;
  onSelectDay: (dayId: string) => void;
  onAddDay: () => void;
  onUpdateDay: (day: TripDay) => void;
  /** With where it was dropped, if it was dragged */
  onAddTransit: (at?: { dayId: string; start?: number; exact?: boolean; suggestion?: RideSuggestion }) => void;
  onFindSpot: (item: ItineraryItem) => Promise<boolean>;
  onSelectItem: (item: ItineraryItem) => void;
  onAddPlaceToDay: (place: SavedPlace, dayId: string, startMinutes?: number) => void;
  onMoveItem: (
    itemId: string,
    startMinutes: number,
    dayId?: string,
    pushed?: Map<string, number>
  ) => void;
  onRemoveItem: (item: ItineraryItem) => void;
  onResizeItem: (item: ItineraryItem, minutes: number) => void;
  onDelayDay: (startTimes: Map<string, number>, delayMinutes: number) => void;
  onSwapBackup: (itemId: string) => void;
  onOpenPlace: (place: SavedPlace) => void;
  /** Says why a locked day takes nothing new */
  onDayLocked: (dayId: string) => void;
  /** With the time tapped, if there was one */
  onOpenAddPlace: (startMinutes?: number) => void;
  onOpenFlight: (flightId: string) => void;
  onChangeFlight: (flight: FlightDetail, message: string, pushed?: Map<string, number>) => void;
  onRemoveFlight: (flight: FlightDetail) => void;
  onOpenDayPasses: (line: DayPassLine) => void;
}

export const PlanTab = memo(function PlanTab({
  trip,
  tripCities,
  activeDay,
  view,
  currentUserId,
  tools,
  onChangeView,
  onSwitchTrip,
  onSelectDay,
  onAddDay,
  onUpdateDay,
  onDayLocked,
  onAddTransit,
  onFindSpot,
  onSelectItem,
  onAddPlaceToDay,
  onMoveItem,
  onRemoveItem,
  onResizeItem,
  onDelayDay,
  onSwapBackup,
  onOpenPlace,
  onOpenAddPlace,
  onOpenFlight,
  onChangeFlight,
  onRemoveFlight,
  onOpenDayPasses,
}: PlanTabProps) {
  const columnRef = useRef<HTMLElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const stackRef = useRef<HTMLDivElement>(null);
  const [editingDay, setEditingDay] = useState<TripDay | null>(null);
  const [late, setLate] = useState(false);
  const canEdit = useCanEdit();
  const closeEditor = useCallback(() => setEditingDay(null), []);
  const closeLate = useCallback(() => setLate(false), []);
  const single = view !== "agenda" && view !== "grid";
  // All days scrolls inside itself and the map moves, so their page never does
  useTuck(headerRef, view !== "grid" && view !== "map");

  function show(dayId: string, next: PlanView) {
    onSelectDay(dayId);
    onChangeView(next);
    columnRef.current?.scrollTo(0, 0);
    window.scrollTo(0, 0);
  }


  // Flights stand among the stops and handle the same, but change the flight
  const planned = useMemo(() => withDayLocks(withFlightStops(trip)), [trip]);
  const flightOf = (item: ItineraryItem) =>
    trip.details?.flights.find((f) => f.id === item.flightId);

  // A later day comes in from the right, an earlier one from the left
  const shownRef = useRef({ tripId: trip.id, index: -1, view });
  const index = trip.days.findIndex((d) => d.id === activeDay.id);
  useLayoutEffect(() => {
    const was = shownRef.current;
    shownRef.current = { tripId: trip.id, index, view };
    const way = Math.sign(index - was.index);
    if (was.index < 0 || was.tripId !== trip.id || calm()) return;
    const switched = was.view !== view;
    if (!switched && (!single || !way)) return;
    const animation = stackRef.current?.animate(
      [{ opacity: 0.65, transform: switched ? "translateY(5px)" : `translateX(${way * 14}px)` },
       { opacity: 1, transform: "none" }],
      { duration: 180, easing: ease }
    );
    // Its stops follow one another in, each from a little further away
    const rows = switched ? [] : [...(stackRef.current?.querySelectorAll(".timeline > *") ?? [])].slice(0, 8);
    const following = rows.map((row, i) =>
      row.animate([{ translate: `${way * (i + 1) * 7}px` }, { translate: "0" }], { duration: 380, easing: ease })
    );
    return () => [animation, ...following].forEach((a) => a?.cancel());
  }, [trip.id, index, view, single]);

  // One added from the form may land further down the schedule than the screen shows
  const knownRef = useRef<{ tripId: string; dayId: string; ids: Set<string> } | null>(null);
  useEffect(() => {
    const was = knownRef.current;
    knownRef.current = { tripId: trip.id, dayId: activeDay.id, ids: new Set(trip.items.map((i) => i.id)) };
    if (view !== "schedule" || was?.tripId !== trip.id || was.dayId !== activeDay.id) return;
    const fresh = trip.items.filter((i) => !was.ids.has(i.id) && i.dayId === activeDay.id && i.addedBy === currentUserId);
    if (fresh.length !== 1) return;
    const block = stackRef.current?.querySelector<HTMLElement>(`[data-stop="${CSS.escape(fresh[0].id)}"]`);
    const at = block?.getBoundingClientRect();
    const foot = document.querySelector(".place-library")?.getBoundingClientRect().top ?? innerHeight;
    if (at && (at.top < 130 || at.bottom > Math.min(innerHeight, foot) - 10)) {
      block!.scrollIntoView({ block: "center", behavior: calm() ? "auto" : "smooth" });
    }
  }, [trip.id, trip.items, activeDay.id, view, currentUserId]);

  // A place added with a tap drops into the day
  const beforeAddRef = useRef<{ ids: Set<string>; at: number } | null>(null);
  useLayoutEffect(() => {
    const before = beforeAddRef.current;
    beforeAddRef.current = null;
    if (!before || Date.now() - before.at > 500) return;
    const added = trip.items.find((i) => !before.ids.has(i.id));
    if (!added || calm()) return;
    stackRef.current?.querySelector(`[data-stop="${CSS.escape(added.id)}"]`)?.animate(
      [
        { opacity: 0, transform: "translateY(-14px) scale(0.94)" },
        { opacity: 1, transform: "translateY(2px) scale(1.01)", offset: 0.6 },
        { transform: "none" },
      ],
      { duration: 340, easing: "ease-out" }
    );
  }, [trip.items]);

  function selectItem(item: ItineraryItem) {
    if (item.flightId) onOpenFlight(item.flightId);
    else onSelectItem(item);
  }

  function moveItem(item: ItineraryItem, start: number, dayId: string, pushed?: Map<string, number>) {
    if (!item.flightPart) {
      onMoveItem(item.id, start, dayId, pushed);
      return;
    }
    if (trip.days.find((d) => d.id === dayId)?.locked) return onDayLocked(dayId);
    const dateOf = (id: string) => Date.parse(trip.days.find((d) => d.id === id)?.date ?? "");
    const days = (dateOf(dayId) - dateOf(item.dayId)) / 86_400_000;
    const flight = shiftFlight(trip, item, { move: days * 1440 + start - item.startMinutes });
    if (flight) {
      onChangeFlight(flight, `Moved ${item.title} to ${formatMinutesToTime(start)}`, pushed);
    }
  }

  function resizeItem(item: ItineraryItem, minutes: number) {
    if (!item.flightPart) {
      onResizeItem(item, minutes);
      return;
    }
    const flight = shiftFlight(trip, item, { stretch: minutes - item.durationMinutes });
    if (flight) onChangeFlight(flight, `Changed ${item.title} to ${formatDuration(minutes)}`);
  }

  function removeItem(item: ItineraryItem) {
    const flight = flightOf(item);
    if (!item.flightPart || !flight) onRemoveItem(item);
    else if (item.flightPart === "fly") onRemoveFlight(flight);
    else onChangeFlight(withoutAirport(flight, item.flightPart), `Removed ${item.title}`);
  }

  useDragHost({
    onDrop: (payload, { dayId, start, exact, pushed }) => {
      if (payload.kind === "place") {
        onAddPlaceToDay(payload.place, dayId, start);
        return;
      }
      if (payload.kind === "ride") {
        onAddTransit({ dayId, start, exact });
        return;
      }
      const item = planned.items.find((i) => i.id === payload.id);
      if (item) moveItem(item, start ?? item.startMinutes, dayId, pushed);
    },
    onRemove: (id) => {
      const item = planned.items.find((i) => i.id === id);
      if (item) removeItem(item);
    },
  });

  function addAt(start?: number) {
    if (activeDay.locked) onDayLocked(activeDay.id);
    else onOpenAddPlace(start);
  }

  // The views below only draw again when the trip or the day changes, not when a sheet opens
  const act = steady(useRef(null), {
    add: () => addAt(),
    addAt,
    addPlace: (place: SavedPlace, dayId: string) => {
      if (canEdit && !trip.days.find((d) => d.id === dayId)?.locked) {
        beforeAddRef.current = { ids: new Set(trip.items.map((i) => i.id)), at: Date.now() };
      }
      onAddPlaceToDay(place, dayId);
    },
    addTransit: () => (activeDay.locked ? onDayLocked(activeDay.id) : onAddTransit()),
    addRide: (suggestion: RideSuggestion) => onAddTransit({ dayId: suggestion.dayId, start: suggestion.start, suggestion }),
    openDay: () => onChangeView("day"),
    pickDay: (id: string) => show(id, single ? view : "day"),
    removeStop: (id: string) => {
      const item = trip.items.find((i) => i.id === id);
      if (item) onRemoveItem(item);
    },
    resizeItem,
    runningLate: () => setLate(true),
    selectItem,
  });
  const agenda = steady(useRef(null), {
    onOpen: (dayId: string) => show(dayId, "day"),
    onAdd: (dayId: string) => {
      onSelectDay(dayId);
      onOpenAddPlace();
    },
  });
  const dayActions = {
    onEditDay: setEditingDay,
    onSelectItem: act.selectItem,
    onRunningLate: act.runningLate,
    onAddRide: act.addRide,
    onSwapBackup,
    onOpenDayPasses,
  };
  useDaySwipe(stackRef, {
    enabled: view === "day" || view === "schedule",
    first: index <= 0,
    last: index >= trip.days.length - 1,
    onStep: (way) => {
      const next = trip.days[index + way];
      if (next) show(next.id, view);
    },
  });
  const first = trip.days[0];
  const last = trip.days[trip.days.length - 1];
  const [from, to] = [formatDayShortDate(first.date), formatDayShortDate(last.date)];
  const [fromYear, toYear] = [first.date.slice(0, 4), last.date.slice(0, 4)];
  // Says a shared month once, so the dates fit on one line
  const until = first.date.slice(0, 7) === last.date.slice(0, 7) ? Number(last.date.slice(8)) : to;
  const range = first.date === last.date ? from : `${from}–${until}`;
  // The year can be hidden on screen, so the button's name always has it
  const dates = fromYear === toYear ? `${range}, ${toYear}` : `${from}, ${fromYear}–${to}, ${toYear}`;
  const switchLabel = `${dates}. ${trip.title}. Switch or create a trip`;

  return (
    <PlanTiers trip={planned} userId={currentUserId}>
      <div className={`planning-layout mode-${view}`}>
        <section className="plan-column" ref={columnRef} aria-label="Itinerary">
          <div className="calendar-top cover-band winter" ref={headerRef}>
            <div className="page-title">
              <h1>
                <button
                  type="button"
                  aria-haspopup="dialog"
                  aria-label={switchLabel}
                  title={switchLabel}
                  onClick={onSwitchTrip}
                >
                  {range} <span>{toYear}</span>
                </button>
              </h1>
              <CoverFlag />
              <div className="tools">
                <ViewMenu value={view} onChange={(next) => show(activeDay.id, next)} />
                {canEdit && view !== "day" && <TransitButton onAdd={act.addTransit} />}
                {tools}
              </div>
            </div>
            <DateGrid
              trip={planned}
              activeDayId={single ? activeDay.id : null}
              onSelect={act.pickDay}
            />
          </div>

          <div className="day-stack" ref={stackRef}>
            {view === "day" && (
              <>
                <DayHeader trip={planned} day={activeDay} onEdit={() => setEditingDay(activeDay)} onAdd={() => onOpenAddPlace()} onAddTransit={() => onAddTransit()} />
                <DayList trip={planned} day={activeDay} {...dayActions} />
              </>
            )}
            {view === "schedule" && (
              <DaySchedule
                key={activeDay.id}
                trip={planned}
                day={activeDay}
                onSelectItem={act.selectItem}
                onResizeItem={act.resizeItem}
                onAdd={act.addAt}
              />
            )}
            {view === "map" && (
              <DayMap
                trip={planned}
                day={activeDay}
                onSelectItem={act.selectItem}
                onFindSpot={onFindSpot}
                onAdd={act.add}
              />
            )}
            {view === "agenda" && (
              <>
                {trip.days.map((day) => (
                  <DayList
                    key={day.id}
                    trip={planned}
                    day={day}
                    agenda={agenda}
                    {...dayActions}
                  />
                ))}
                {canEdit && (
                  <div className="winter result-more">
                    <button type="button" className="secondary" onClick={onAddDay}>
                      Add day
                    </button>
                  </div>
                )}
                {trip.days.some((d) => inReach(d.date)) && <WeatherCredit />}
              </>
            )}
            {view === "grid" && (
              <AllDaysGrid
                trip={planned}
                activeDay={activeDay}
                onSelectDay={onSelectDay}
                onOpenDay={act.openDay}
                onSelectItem={act.selectItem}
                onResizeItem={act.resizeItem}
              />
            )}
          </div>
        </section>

        <PlaceLibrary
          trip={trip}
          tripCities={tripCities}
          day={activeDay}
          shelf={view === "schedule"}
          currentUserId={currentUserId}
          onOpenPlace={onOpenPlace}
          onAddPlace={act.addPlace}
          onRemoveStop={act.removeStop}
          onAddOwn={act.add}
        />
      </div>

      <RemoveBar />
      <DayEditorSheet
        day={trip.days.find((d) => d.id === editingDay?.id) ?? editingDay}
        removed={Boolean(editingDay && !trip.days.some((d) => d.id === editingDay.id))}
        onClose={closeEditor}
        onSave={onUpdateDay}
      />
      <RunningLateSheet
        open={late}
        onClose={closeLate}
        trip={trip}
        day={activeDay}
        onApply={onDelayDay}
      />
    </PlanTiers>
  );
});

/** Shown while a stop is carried. Anywhere outside the itinerary removes it too. */
function RemoveBar() {
  const carried = useCarriedStop();
  const leaving = useLeaving();
  if (!carried) return null;
  return (
    <div className="remove-bar winter" data-over={leaving ? "" : undefined} aria-hidden="true">
      <Trash2 />
      {leaving ? "Let go to remove" : "Drag out to remove"}
    </div>
  );
}
