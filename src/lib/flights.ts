import { toMinutes } from "@/lib/day-plan";
import { zonedInstant, zoneForAirport } from "@/lib/timezones";
import { formatDuration } from "@/lib/travel";
import type { FlightDetail } from "@/types/trip";

/** Shifts a YYYY-MM-DD calendar date by `days`. */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

/** Resolves departure and arrival instants across airport time zones, DST, and up to +2 day arrivals. */
export function flightInstants(flight: FlightDetail): {
  left: Date;
  landed: Date;
  minutes: number;
  dayOffset: number;
  fromZone: string;
  toZone: string;
} | null {
  const fromZone = zoneForAirport(flight.fromCode);
  const toZone = zoneForAirport(flight.toCode);
  if (!fromZone || !toZone || !flight.departTime || !flight.arriveTime || !flight.date) {
    return null;
  }
  if (!Number.isFinite(Date.parse(`${flight.date}T00:00:00Z`))) {
    return null;
  }
  const departMinutes = toMinutes(flight.departTime);
  const arriveMinutes = toMinutes(flight.arriveTime);
  if (!Number.isFinite(departMinutes) || !Number.isFinite(arriveMinutes)) {
    return null;
  }
  const left = zonedInstant(flight.date, departMinutes, fromZone);
  if (!Number.isFinite(left.getTime())) return null;
  for (let dayOffset = 0; dayOffset <= 2; dayOffset++) {
    const landed = zonedInstant(addDays(flight.date, dayOffset), arriveMinutes, toZone);
    if (!Number.isFinite(landed.getTime())) return null;
    const minutes = Math.round((landed.getTime() - left.getTime()) / 60_000);
    if (minutes > 0) {
      return { left, landed, minutes, dayOffset, fromZone, toZone };
    }
  }
  return null;
}

/** Both times are local, so the airports' time zones decide how long the flight is. */
export function timeInAir(flight: FlightDetail): { label: string; nextDay: boolean; dayOffset: number } {
  const instants = flightInstants(flight);
  if (!instants) {
    return { label: "", nextDay: false, dayOffset: 0 };
  }
  return {
    label: formatDuration(instants.minutes),
    nextDay: instants.dayOffset > 0,
    dayOffset: instants.dayOffset,
  };
}
