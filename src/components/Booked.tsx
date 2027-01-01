"use client";

import { isStopBooked, useBookedShown } from "@/lib/booked";
import type { ItineraryItem, Trip } from "@/types/trip";

/** Diagonal "Booked" stamp shown in Plan when the setting is on and the stop is booked. */
export function BookedBadge({
  trip,
  item,
  variant = "photo",
}: {
  trip: Trip;
  item: ItineraryItem;
  variant?: "photo" | "block" | "inline";
}) {
  const shown = useBookedShown();
  if (!shown || !isStopBooked(trip, item)) return null;
  return (
    <span
      className={`booked-stamp booked-stamp--${variant}`}
      role="img"
      aria-label="Booked"
    >
      Booked
    </span>
  );
}

export function BookedSetting({
  booked,
  onChange,
}: {
  booked: boolean;
  onChange: (booked: boolean) => void;
}) {
  return (
    <label className="sheet-setting">
      Booked
      <input
        type="checkbox"
        role="switch"
        checked={booked}
        onChange={(e) => onChange(e.target.checked)}
        className="sheet-switch"
      />
    </label>
  );
}
