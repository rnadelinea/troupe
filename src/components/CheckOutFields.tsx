import { Field } from "@/components/Field";
import { formatDayShortDate } from "@/lib/trip-helpers";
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
  return (
    <>
      <Field label="Check-out">
        <select value={nights} disabled={disabled} onChange={(e) => onNights(Number(e.target.value))}>
          {optional && <option value={0}>Not set</option>}
          {Array.from({ length: Math.max(1, days.length - 1 - Math.max(0, checkIn)) }, (_, i) => i + 1).map((n) => {
            const date = checkIn < 0 ? undefined : days[checkIn + n]?.date;
            return (
              <option key={n} value={n}>
                {[date && formatDayShortDate(date), `${n} ${n === 1 ? "night" : "nights"}`].filter(Boolean).join(" · ")}
              </option>
            );
          })}
        </select>
      </Field>
      {nights > 0 && (
        <Field label="Check-out time">
          <input type="time" required disabled={disabled} value={time} onChange={(e) => onTime(e.target.value)} />
        </Field>
      )}
    </>
  );
}
