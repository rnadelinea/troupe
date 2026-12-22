"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { DayScene } from "@/components/plan/DayScene";
import { nowThere } from "@/lib/day-plan";
import type { SceneTheme } from "@/lib/theme";
import { formatDayShortDate } from "@/lib/trip-helpers";
import type { Trip, TripDay } from "@/types/trip";

const weekday = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" });

function countdown(day: TripDay): string {
  const today = nowThere(day).date;
  const left = Math.round((Date.parse(day.date) - Date.parse(today)) / 86_400_000);
  if (left < 0) return "";
  return ["Today", "Tomorrow"][left] ?? `in ${left} days`;
}

let opened = false;

/** The day, under the trip's own sky. The sun moves across it as the trip goes on. */
export function DayHero({
  trip,
  day,
  scene,
  onAdd,
}: {
  trip: Trip;
  day: TripDay;
  scene: SceneTheme | null;
  onAdd: () => void;
}) {
  // The scene builds up once, when the app opens
  const [first] = useState(() => !opened && (opened = true));
  const index = trip.days.indexOf(day);
  const share = trip.days.length > 1 ? index / (trip.days.length - 1) : 0.5;

  return (
    <header
      className={`day-hero ${scene ? `art-${scene}` : "hero-plain"}`}
      // The entrance plays once per visit, so the prebuilt page never matches
      suppressHydrationWarning
      data-live={first ? "" : undefined}
      style={{ "--trip": share } as React.CSSProperties}
    >
      {scene && <DayScene theme={scene} />}
      <div className="hero-title">
        <h2>{weekday.format(new Date(`${day.date}T12:00:00Z`))}</h2>
        <p>
          {[
            formatDayShortDate(day.date),
            `Day ${index + 1} of ${trip.days.length}`,
            countdown(day),
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>
      <button type="button" className="add-stop" aria-haspopup="dialog" onClick={onAdd}>
        <Plus aria-hidden="true" />
        Add place
      </button>
    </header>
  );
}
