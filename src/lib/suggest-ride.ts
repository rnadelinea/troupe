import { dayRoute } from "@/lib/day-route";
import { rideBetween, rideNear, RUNS, type Network, type SubwayRide, type SubwayTrip } from "@/lib/transit";
import { getSortedDayTimedItems } from "@/lib/trip-helpers";
import type { Trip, TripDay } from "@/types/trip";

export interface RideSuggestion extends SubwayTrip {
  dayId: string;
  /** When to board: after the stop before it and the walk to the station */
  start: number;
}

/** People leave on the fives, and a kilometer takes about a quarter of an hour on foot */
const STEP = 5;
const WALK_MINUTES_KM = 16;

const runsAt = (start: number, minutes: number) => start >= RUNS.from && start + minutes <= RUNS.until;

/** The subway between each two stops with nothing planned between them, by the id of the stop it leaves from */
export function suggestRides(trip: Trip, day: TripDay, nets: Network[]): Map<string, RideSuggestion> {
  const found = new Map<string, RideSuggestion>();
  if (!nets.length) return found;
  const order = getSortedDayTimedItems(trip, day.id).map((item) => item.id);
  const stops = dayRoute(trip, day);
  stops.forEach((to, i) => {
    const from = stops[i - 1];
    if (!from?.spot || !to.spot || to.ride) return;
    // Something that isn't on the map, such as the flight itself, is in between
    if (order.indexOf(to.item.id) !== order.indexOf(from.item.id) + 1) return;
    for (const net of nets) {
      const ride = rideNear(net, from.spot, to.spot);
      if (!ride) continue;
      const end = from.item.startMinutes + from.item.durationMinutes;
      const start = Math.ceil((end + ride.walkKm[0] * WALK_MINUTES_KM) / STEP) * STEP;
      if (runsAt(start, ride.minutes)) found.set(from.item.id, { ...ride, dayId: day.id, start });
      return;
    }
  });
  return found;
}

/** The ride between two stations someone typed, if trains run at that time */
export function typedRide(nets: Network[], from: string, to: string, start: number): SubwayRide | null {
  for (const net of nets) {
    const ride = rideBetween(net, from, to);
    if (ride) return runsAt(start, ride.minutes) ? ride : null;
  }
  return null;
}
