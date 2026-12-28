"use client";

import { Plus } from "lucide-react";
import { TrainFront } from "@/components/icons";
import { DayLockMark } from "@/components/Lock";
import { IconButton } from "@/components/Shell";
import { routeOf } from "@/components/plan/DayList";
import { startPress } from "@/components/plan/drag";
import { DaySky } from "@/components/plan/Weather";
import { useCanEdit } from "@/lib/can-edit";
import { useWeather } from "@/lib/use-weather";
import type { Trip, TripDay } from "@/types/trip";

const weekday = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" });

/** The name opens the day's city, note and last train. */
export function DayHeader({
  trip,
  day,
  onEdit,
  onAdd,
  onAddTransit,
}: {
  trip: Trip;
  day: TripDay;
  onEdit: () => void;
  onAdd: () => void;
  onAddTransit: () => void;
}) {
  const name = weekday.format(new Date(`${day.date}T12:00:00Z`));
  const weather = useWeather(trip, day).day;
  const canEdit = useCanEdit();
  return (
    <header className="day-header winter">
      <h2>
        <button
          type="button"
          aria-haspopup="dialog"
          title="Edit day"
          onClick={onEdit}
        >
          {name}<DayLockMark day={day} />{" "}
          <small>{routeOf(day)}{weather && ` · ${weather.summary}`}</small>
        </button>
      </h2>
      {weather && <DaySky weather={weather} />}
      {canEdit && !day.locked && <TransitButton onAdd={onAddTransit} />}
      {canEdit && !day.locked && <IconButton icon={Plus} label="Add place" onClick={onAdd} />}
    </header>
  );
}

/** Tap it, or drag it to where the ride goes. */
export function TransitButton({ onAdd }: { onAdd: () => void }) {
  return (
    <button
      type="button"
      className="ride-add"
      aria-label="Add transit"
      aria-haspopup="dialog"
      title="Tap, or drag into the day"
      onPointerDown={(e) => startPress(e, { kind: "ride", minutes: 30 })}
      onClick={onAdd}
    >
      <TrainFront aria-hidden="true" /><span>Transit</span>
    </button>
  );
}
