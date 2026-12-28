import { useState } from "react";
import { Field } from "@/components/Field";
import { nightsUntil } from "@/lib/bookings";
import type { TripDay } from "@/types/trip";

/** When a hotel is left. Before its check-in day is known, only the nights can be said. */
export function CheckOutFields({ days, checkIn, nights, time, optional, disabled, onNights, onTime }: {
  days: TripDay[];
  /** Where the check-in is in `days`, or -1 */
  checkIn: number;
  nights: number;
  time: string;
  /** Leaves room for no check-out */
  optional?: boolean;
  disabled?: boolean;
  onNights: (nights: number) => void;
  onTime: (time: string) => void;
}) {
  // What is in the field while it isn't a day of the trip yet, as when a year is half typed
  const [typed, setTyped] = useState<string | null>(null);
  const first = days[checkIn + 1]?.date;
  const last = days[days.length - 1]?.date;

  if (checkIn < 0 || !first) {
    return (
      <Field label="Check-out">
        <select aria-label="Nights" value={nights} disabled={disabled} onChange={(e) => onNights(Number(e.target.value))}>
          {optional && <option value={0}>Not set</option>}
          {Array.from({ length: Math.max(1, days.length - 1) }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>{`${n} ${n === 1 ? "night" : "nights"}`}</option>
          ))}
        </select>
        {nights > 0 && (
          <input type="time" aria-label="Check-out time" className="cell-second" required disabled={disabled}
            value={time} onChange={(e) => onTime(e.target.value)} />
        )}
      </Field>
    );
  }

  if (nights === 0) {
    return (
      <Field label="Check-out">
        <button type="button" className="cell-value" disabled={disabled} onClick={() => onNights(1)}>Not set</button>
      </Field>
    );
  }

  function put(value: string) {
    const [date, at] = value.split("T");
    if (!date) return;
    onNights(nightsUntil(days, checkIn, date));
    if (at) onTime(at.slice(0, 5));
  }

  return (
    <Field label="Check-out">
      <input
        type="datetime-local"
        required
        disabled={disabled}
        min={`${first}T00:00`}
        max={`${last}T23:59`}
        value={typed ?? `${days[Math.min(checkIn + nights, days.length - 1)].date}T${time}`}
        onChange={(e) => {
          const { value } = e.target;
          const fits = value && value.slice(0, 10) >= first && value.slice(0, 10) <= last;
          setTyped(fits ? null : value);
          if (fits) put(value);
        }}
        // iPhones let you pick past `max`, so a day outside the trip becomes the nearest one in it
        onBlur={() => {
          if (typed) put(typed);
          else if (typed === "" && optional) onNights(0);
          setTyped(null);
        }}
      />
    </Field>
  );
}
