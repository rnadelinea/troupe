import { busNear, busStopNamed } from "@/lib/buses";
import { dayRoute, mapEndOf, type RouteStop, type Spot } from "@/lib/day-route";
import type { MapEnd } from "@/lib/map-links";
import { km, onFoot, quickestNear, rideBetween, rideNear, RUNS, stationNamed, WALK, type Network, type OnFoot, type SubwayRide } from "@/lib/transit";
import { timedBusNear, timedStopNamed } from "@/lib/timed-buses";
import { getSortedDayTimedItems } from "@/lib/trip-helpers";
import type { ItineraryItem, TransitRide, Trip, TripDay } from "@/types/trip";

/** `exit`: the station's, when it's known */
export interface Walk {
  minutes: number;
  exit?: string;
}

/** One way of getting from a stop to the next */
export interface Way extends Omit<SubwayRide, "operator" | "line" | "waiting"> {
  mode: Extract<TransitRide["mode"], "rail" | "bus">;
  operator?: string;
  line?: string;
  /** When to board: after the stop before it and the walk to the station */
  start: number;
  /** Minutes on foot to the first station or bus stop */
  walk: number;
  /** The walk at the other end */
  after: Walk;
  /** Seconds door to door, with the walks and the wait */
  total: number;
  /** `start` is when this very one leaves, so missing it means waiting for the next */
  timed?: true;
}

export interface RideSuggestion extends Way {
  dayId: string;
  /** The stops it's between */
  fromId: string;
  toId: string;
}

/** A hidden suggestion stays hidden for these two stops, and any other pair still gets one */
export const rideKey = ({ fromId, toId }: Pick<RideSuggestion, "fromId" | "toId">) => `${fromId}>${toId}`;

/** People leave on the fives */
const STEP = 5;

/** Any further and they won't be walking there */
const FAR_KM = 2;

/** Minutes from one place to the next, with both walks. Undefined when either isn't known, as part of a total would look like all of it */
export const doorToDoor = (minutes: number, walk: number | undefined, after: Walk | undefined): number | undefined =>
  walk && after ? walk + minutes + after.minutes : undefined;

const walkOf = ({ seconds, exit }: OnFoot): Walk => ({ minutes: Math.max(1, Math.round(seconds / 60)), exit });

/** A bus can get stuck and a train can't, so it has to be this much quicker, in seconds */
const SURER = 3 * 60;

type Placed = RouteStop & { spot: Spot };

/** Every way that's known from one stop to the next, leaving at `leave`, or already at the bus stop then when `waiting`. `best` is the one to suggest, if any is good enough */
function waysBetween(net: Network, day: TripDay, from: Placed, to: Placed, leave: number, waiting = false): { ways: Way[]; best?: Way } {
  const ways: Way[] = [];
  const boardAt = (walk: number) => Math.ceil((leave + walk) / STEP) * STEP;
  const train = rideNear(net, from.spot, to.spot);
  if (train) {
    const { walks, ...ride } = train;
    const walk = walkOf(walks[0]).minutes;
    if (runsAt(boardAt(walk), ride.minutes)) ways.push({ ...ride, mode: "rail", walk, after: walkOf(walks[1]), start: boardAt(walk) });
  }
  const bus = net.buses && busNear(net.buses, from.spot, to.spot, leave, day.date.slice(0, 10));
  if (bus) {
    const walk = walkOf({ seconds: bus.walks[0] }).minutes;
    ways.push({
      mode: "bus", from: bus.from, to: bus.to, line: bus.line, changes: [], legs: [], minutes: bus.minutes, fare: bus.fare,
      walk, after: walkOf({ seconds: bus.walks[1] }), start: boardAt(walk), total: bus.total, source: bus.source, updated: bus.updated,
    });
  }
  const timed = net.timed && timedBusNear(net.timed, from.spot, to.spot, leave, day.date, waiting, to.item.startMinutes);
  if (timed) {
    const { walks, ...ride } = timed;
    ways.push({ ...ride, mode: "bus", changes: [], legs: [], walk: walkOf({ seconds: walks[0] }).minutes, after: walkOf({ seconds: walks[1] }), timed: true });
  }
  const of = (mode: Way["mode"]) => ways.find((way) => way.mode === mode);
  const [rail, ride] = [of("rail"), of("bus")];
  // A line nobody can time could be the quickest. Then there's no telling whether these are any good
  const possible = runsAt(leave, 0) ? quickestNear(net, from.spot, to.spot) ?? Infinity : Infinity;
  const byBus = ride && ride.total + SURER < Math.min(rail?.total ?? Infinity, possible + Math.max(2 * SURER, net.slack ?? 0));
  return { ways, best: byBus ? ride : rail };
}

const runsAt = (start: number, minutes: number) => start >= RUNS.from && start + minutes <= RUNS.until;

const placed = (stop?: RouteStop): stop is Placed => Boolean(stop?.spot);
const endOf = ({ item }: RouteStop) => item.startMinutes + item.durationMinutes;

/** The best way between each two stops with nothing planned between them, by the id of the stop it leaves from. `hidden`: also the ones someone hid */
export function suggestRides(trip: Trip, day: TripDay, nets: Network[], hidden = false): Map<string, RideSuggestion> {
  const found = new Map<string, RideSuggestion>();
  if (!nets.length) return found;
  const order = getSortedDayTimedItems(trip, day.id).map((item) => item.id);
  const stops = dayRoute(trip, day);
  stops.forEach((to, i) => {
    const from = stops[i - 1];
    if (!placed(from) || !placed(to) || to.ride) return;
    // Something that isn't on the map, such as the flight itself, is in between
    if (order.indexOf(to.item.id) !== order.indexOf(from.item.id) + 1) return;
    const ends = { fromId: from.item.id, toId: to.item.id };
    if (!hidden && day.hiddenRides?.includes(rideKey(ends))) return;
    for (const net of nets) {
      const { best } = waysBetween(net, day, from, to, endOf(from));
      if (best) return void found.set(from.item.id, { ...best, dayId: day.id, ...ends });
    }
  });
  return found;
}

/** The stops on either side of a ride. Undefined when it's reached by another ride, or leads to one */
function stopsAround(trip: Trip, day: TripDay, start: number, rideId?: string): [from?: RouteStop, to?: RouteStop] {
  const others = getSortedDayTimedItems(trip, day.id).filter((item) => item.id !== rideId);
  const stops = dayRoute(trip, day);
  const stop = (item?: ItineraryItem) => item && !item.ride ? stops.find((s) => s.item.id === item.id) : undefined;
  const before = others.filter((item) => item.startMinutes < start).at(-1);
  const after = others.find((item) => item.startMinutes >= start);
  return [stop(before), stop(after)];
}

/** Where to ask a map for directions: door to door when the stops around the ride are known, else between its stations */
export function mapEnds(trip: Trip, day: TripDay, nets: Network[], ride: Pick<TransitRide, "from" | "to">, start: number, rideId?: string): [MapEnd, MapEnd] {
  const [from, to] = stopsAround(trip, day, start, rideId);
  // Out and back to the same place says nothing about where the ride goes
  const apart = !placed(from) || !placed(to) || km(from.spot, to.spot) > 0.1;
  const end = (stop: RouteStop | undefined, name: string): MapEnd => {
    if (apart && placed(stop)) return mapEndOf(trip, stop, stop.spot);
    for (const net of nets) {
      const at = stationNamed(net, name);
      if (at !== null) return { name, spot: { lat: net.stations[at][2], lng: net.stations[at][3] }, known: `${name}, ${net.city}` };
    }
    return { name };
  };
  return [end(from, ride.from), end(to, ride.to)];
}

/** Every way between the stops on either side of a ride. Leaving after the first one, or at `depart` when that was typed */
export function waysAround(trip: Trip, day: TripDay, nets: Network[], start: number, rideId?: string, depart?: number): Way[] {
  const [from, to] = stopsAround(trip, day, start, rideId);
  if (!placed(from) || !placed(to)) return [];
  for (const net of nets) {
    const { ways } = waysBetween(net, day, from, to, depart ?? endOf(from), depart !== undefined);
    if (ways.length) return ways;
  }
  return [];
}

/** Between a place and a station or bus stop by the name we give it. Undefined when we don't know it, or it's too far to walk */
function walkBetween(nets: Network[], spot: Spot, name: string, byBus = false): Walk | undefined {
  for (const net of nets) {
    // A bus stop can have the same name as the station it's outside
    const own = !byBus ? null : net.timed ? timedStopNamed(net.timed, name, spot) : net.buses ? busStopNamed(net.buses, name, spot) : null;
    const at = own ? null : stationNamed(net, name, spot);
    const stop = own ?? (at === null ? net.buses && busStopNamed(net.buses, name, spot) : { lat: net.stations[at][2], lng: net.stations[at][3] });
    if (!stop) continue;
    const distance = km(spot, stop);
    if (distance > FAR_KM) return undefined;
    return walkOf(at === null ? { seconds: distance * WALK } : onFoot(net, spot, at));
  }
  return undefined;
}

/** The walk to a station from the stop before it. Undefined when that isn't known, or it's reached by another ride */
export function walkToStation(trip: Trip, day: TripDay, nets: Network[], station: string, start: number, rideId?: string): Walk | undefined {
  const last = getSortedDayTimedItems(trip, day.id).filter((item) => item.id !== rideId && item.startMinutes < start).at(-1);
  const stop = last && !last.ride && dayRoute(trip, day).find((s) => s.item.id === last.id);
  return stop && stop.spot ? walkBetween(nets, stop.spot, station) : undefined;
}

/** The walk from where a ride ends to the stop after it. Undefined when that isn't known, or another ride is next */
export function walkFromStation(trip: Trip, day: TripDay, nets: Network[], ride: Pick<TransitRide, "mode" | "to">, start: number, rideId?: string): Walk | undefined {
  if (ride.mode !== "rail" && ride.mode !== "bus") return undefined;
  const next = stopsAround(trip, day, start, rideId)[1];
  return placed(next) ? walkBetween(nets, next.spot, ride.to, ride.mode === "bus") : undefined;
}

/** "Transfer at Euljiro 3-ga Station to Line 2" */
export function transferNote({ changes, line }: Pick<SubwayRide, "changes" | "line">): string {
  const lines = line.split(" → ");
  return changes.map((station, i) => `Transfer at ${station}${lines[i + 1] ? ` to ${lines[i + 1]}` : ""}`).join("\n");
}

/** A saved ride's trains and transfers, or null when it isn't the one we'd find between its stations */
export function savedLegs(nets: Network[], ride: TransitRide | undefined, start: number): SubwayRide | null {
  if (ride?.mode !== "rail" || !ride.line) return null;
  // Another line may be as quick between them, and it's this one that was picked
  const lines = ride.line.split(" → ");
  return [typedRide(nets, ride.from, ride.to, start), typedRide(nets, ride.from, ride.to, start, lines)].find((r) => r?.line === ride.line) ?? null;
}

/** The ride between two stations someone typed, if trains run at that time */
export function typedRide(nets: Network[], from: string, to: string, start: number, only?: string[]): SubwayRide | null {
  for (const net of nets) {
    const ride = rideBetween(net, from, to, only);
    if (ride) return runsAt(start, ride.minutes) ? ride : null;
  }
  return null;
}
