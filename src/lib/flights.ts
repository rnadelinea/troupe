import { toMinutes } from "@/lib/day-plan";
import { zonedInstant, zoneForAirport } from "@/lib/timezones";
import { formatDuration } from "@/lib/travel";
import type { FlightDetail } from "@/types/trip";

/** Both times are local, so the airports' time zones decide how long the flight is. */
export function timeInAir(flight: FlightDetail): { label: string; nextDay: boolean } {
  const from = zoneForAirport(flight.fromCode);
  const to = zoneForAirport(flight.toCode);
  if (!from || !to || !flight.departTime || !flight.arriveTime) {
    return { label: "", nextDay: false };
  }
  const left = zonedInstant(flight.date, toMinutes(flight.departTime), from);
  const landed = zonedInstant(flight.date, toMinutes(flight.arriveTime), to);
  let minutes = Math.round((landed.getTime() - left.getTime()) / 60_000);
  const nextDay = minutes <= 0;
  if (nextDay) minutes += 1440;
  return { label: formatDuration(minutes), nextDay };
}
