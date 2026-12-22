"use client";

import { useCallback, useRef, useState, type ReactNode } from "react";
import { CalendarPlus, Download } from "lucide-react";
import { AllDaysGrid } from "@/components/plan/AllDaysGrid";
import { DateGrid } from "@/components/plan/DateGrid";
import { DayEditorSheet } from "@/components/plan/DayEditorSheet";
import { DayHero } from "@/components/plan/DayHero";
import { DayList } from "@/components/plan/DayList";
import { DaySchedule } from "@/components/plan/DaySchedule";
import { currentDrag, endDrag, type DropHandler } from "@/components/plan/drag";
import { PlaceLibrary } from "@/components/plan/PlaceLibrary";
import { ViewMenu, type PlanView } from "@/components/plan/ViewMenu";
import { RunningLateSheet } from "@/components/RunningLateSheet";
import type { SceneTheme } from "@/lib/theme";
import { formatDayShortDate } from "@/lib/trip-helpers";
import type {
  ExchangeRatesState,
  ItineraryItem,
  SavedPlace,
  TravelSegment,
  Trip,
  TripDay,
} from "@/types/trip";

interface PlanTabProps {
  trip: Trip;
  tripCities: string[];
  activeDay: TripDay;
  view: PlanView;
  scene: SceneTheme | null;
  currentUserId: string;
  rates: ExchangeRatesState;
  /** Buttons that every section shows in its header */
  tools: ReactNode;
  onChangeView: (view: PlanView) => void;
  onSwitchTrip: () => void;
  onSelectDay: (dayId: string) => void;
  onAddDay: () => void;
  onUpdateDay: (day: TripDay) => void;
  onSelectItem: (item: ItineraryItem) => void;
  onSelectSegment: (
    from: ItineraryItem,
    to: ItineraryItem,
    segment: TravelSegment
  ) => void;
  onAddPlaceToDay: (place: SavedPlace, dayId: string, startMinutes?: number) => void;
  onMoveItem: (itemId: string, startMinutes: number, dayId?: string) => void;
  onResizeItem: (item: ItineraryItem, minutes: number) => void;
  onDelayDay: (startTimes: Map<string, number>, delayMinutes: number) => void;
  onOpenPlace: (place: SavedPlace) => void;
  onOpenAddPlace: () => void;
  onOpenFlights: () => void;
  onExport: () => void;
}

export function PlanTab({
  trip,
  tripCities,
  activeDay,
  view,
  scene,
  currentUserId,
  rates,
  tools,
  onChangeView,
  onSwitchTrip,
  onSelectDay,
  onAddDay,
  onUpdateDay,
  onSelectItem,
  onSelectSegment,
  onAddPlaceToDay,
  onMoveItem,
  onResizeItem,
  onDelayDay,
  onOpenPlace,
  onOpenAddPlace,
  onOpenFlights,
  onExport,
}: PlanTabProps) {
  const columnRef = useRef<HTMLElement>(null);
  const [editingDay, setEditingDay] = useState<TripDay | null>(null);
  const [late, setLate] = useState(false);
  const closeEditor = useCallback(() => setEditingDay(null), []);
  const closeLate = useCallback(() => setLate(false), []);
  const single = view === "day" || view === "schedule";

  function show(dayId: string, next: PlanView) {
    onSelectDay(dayId);
    onChangeView(next);
    columnRef.current?.scrollTo(0, 0);
    window.scrollTo(0, 0);
  }

  const handleDrop: DropHandler = (e, dayId, startAt) => {
    const drag = currentDrag();
    if (!drag) return;
    e.preventDefault();
    e.stopPropagation();
    endDrag();
    const start = startAt?.(drag.grabOffsetPx);
    if (drag.kind === "place") {
      onAddPlaceToDay(drag.place, dayId, start);
      return;
    }
    const item = trip.items.find((i) => i.id === drag.id);
    if (!item || (item.dayId === dayId && (start ?? item.startMinutes) === item.startMinutes)) {
      return;
    }
    onMoveItem(item.id, start ?? item.startMinutes, dayId);
  };

  const dayActions = {
    onEditDay: setEditingDay,
    onSelectItem,
    onSelectSegment,
    onOpenFlights,
    onRunningLate: () => setLate(true),
    onDrop: handleDrop,
  };
  const first = trip.days[0];
  const last = trip.days[trip.days.length - 1];

  return (
    <>
      <div className={`planning-layout mode-${view}`}>
        <section className="plan-column" ref={columnRef} aria-label="Itinerary">
          <div className="calendar-top cover-band winter">
            <div className="page-title">
              <h1>
                <button
                  type="button"
                  aria-haspopup="dialog"
                  title={`${trip.title}. Switch or create a trip`}
                  onClick={onSwitchTrip}
                >
                  {formatDayShortDate(first.date)} – {formatDayShortDate(last.date)}{" "}
                  <span>{last.date.slice(0, 4)}</span>
                </button>
              </h1>
              <div className="tools">
                <ViewMenu value={view} onChange={(next) => show(activeDay.id, next)} />
                {tools}
              </div>
            </div>
            <DateGrid
              trip={trip}
              activeDayId={single ? activeDay.id : null}
              onSelect={(id) => show(id, single ? view : "day")}
              onDrop={handleDrop}
            />
          </div>

          <div className="day-stack">
            {view === "day" && (
              <>
                <div className="winter">
                  <DayHero trip={trip} day={activeDay} scene={scene} onAdd={onOpenAddPlace} />
                </div>
                <DayList trip={trip} day={activeDay} rates={rates} {...dayActions} />
              </>
            )}
            {view === "schedule" && (
              <DaySchedule
                key={activeDay.id}
                trip={trip}
                day={activeDay}
                onSelectItem={onSelectItem}
                onResizeItem={onResizeItem}
                onAdd={onOpenAddPlace}
                onDrop={handleDrop}
              />
            )}
            {view === "agenda" && (
              <>
                <div className="agenda-heading winter">
                  <strong>All days</strong>
                  <button type="button" className="export" onClick={onAddDay}>
                    <CalendarPlus aria-hidden="true" />
                    Add day
                  </button>
                  <button type="button" className="export ml-3" onClick={onExport}>
                    <Download aria-hidden="true" />
                    Export
                  </button>
                </div>
                {trip.days.map((day) => (
                  <DayList
                    key={day.id}
                    trip={trip}
                    day={day}
                    rates={rates}
                    agenda={{
                      onOpen: () => show(day.id, "day"),
                      onAdd: () => {
                        onSelectDay(day.id);
                        onOpenAddPlace();
                      },
                    }}
                    {...dayActions}
                  />
                ))}
              </>
            )}
            {view === "grid" && (
              <AllDaysGrid
                trip={trip}
                activeDay={activeDay}
                rates={rates}
                onSelectDay={onSelectDay}
                onOpenDay={() => onChangeView("day")}
                onEditDay={setEditingDay}
                onSelectItem={onSelectItem}
                onSelectSegment={onSelectSegment}
                onResizeItem={onResizeItem}
                onDrop={handleDrop}
              />
            )}
          </div>
        </section>

        <PlaceLibrary
          trip={trip}
          tripCities={tripCities}
          day={activeDay}
          currentUserId={currentUserId}
          onOpenPlace={onOpenPlace}
          onAddPlace={onAddPlaceToDay}
          onOpenStop={(id) => {
            const item = trip.items.find((i) => i.id === id);
            if (item) onSelectItem(item);
          }}
          onAddOwn={onOpenAddPlace}
        />
      </div>

      <DayEditorSheet day={editingDay} onClose={closeEditor} onSave={onUpdateDay} />
      <RunningLateSheet
        open={late}
        onClose={closeLate}
        trip={trip}
        day={activeDay}
        onApply={onDelayDay}
      />
    </>
  );
}
