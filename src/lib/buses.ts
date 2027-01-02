/**
 * Direct buses from usual times and waits, in public/transit/*-buses.json. scripts/build-buses.mjs builds Seoul's from
 * measured times, and scripts/build-kyoto-buses.mjs Kyoto's from its timetable, which can't be published itself.
 */
import { km, LESS_WALKING, WALK, type Point } from "@/lib/transit";

/** What decides its fare: the usual blue and green ones, the yellow loops, and the red expresses */
export type BusKind = "trunk" | "loop" | "express";

export interface BusNet {
  /** Left out when nobody has checked lately */
  fares?: Record<BusKind, number>;
  source: string;
  updated: string;
  until: string;
  /** The first and last hour in each route's pace */
  hours: [number, number];
  /**
   * For cities with more kinds of day than weekdays and weekends: which of a route's paces each day since `from` has, or
   * "-" when it has a timetable of its own, as at New Year. Past the end, the timetable isn't out yet
   */
  from?: string;
  days?: string[];
  /** The number on its sign if it has one, English name if it has one, lat, lng */
  stops: Array<[sign: string, en: string, lat: number, lng: number]>;
  routes: Array<{
    name: string;
    kind?: BusKind;
    /** What any ride costs, where that's one amount and the timetable has it */
    yen?: number;
    /** Which of `days` it goes by */
    cal?: number;
    /** Usual minutes until one comes */
    wait: number;
    /** When the first and last ones set off, in minutes since midnight */
    first: number;
    last: number;
    stops: number[];
    /** Seconds to the next stop. 0 when nobody timed it */
    seconds: number[];
    /** Each hour against that, in percent: on weekdays, then at weekends, or as `days` says. 0 when too few come */
    pace: number[][];
  }>;
}

export interface BusTrip {
  from: string;
  to: string;
  line: string;
  /** How many stops to ride */
  stops: number;
  minutes: number;
  wait: number;
  fare?: { amount: number; currency: "KRW" | "JPY" | "TWD" };
  /** Seconds to the first stop and from the last one */
  walks: [number, number];
  /** Seconds door to door, with the walks and the wait */
  total: number;
  source: string;
  updated: string;
}

/** Straight to a bus stop. There's nearly always one closer than a station */
const NEAR_KM = 0.6;
/** On a week they weren't built from, times up to here were within 5 minutes 96 times in 100. Longer ones only 78 */
const MOST_MINUTES = 45;

/** "Gwanghwamun (01-009)". The number is on the sign, which is how to tell two sides of a road apart */
const stopName = ([sign, en]: BusNet["stops"][number]) => {
  if (!sign) return en;
  const number = `${sign.slice(0, 2)}-${sign.slice(2)}`;
  return en ? `${en} (${number})` : `Bus stop ${number}`;
};

/** The stop with a name of ours, by the number on its sign, or the nearest with that name where signs have none */
export function busStopNamed(net: BusNet, name: string, spot?: Point): Point | null {
  const sign = name.match(/\b(\d\d)-(\d{3})\b/);
  const away = ([, , lat, lng]: BusNet["stops"][number]) => (spot ? km(spot, { lat, lng }) : 0);
  const stop = sign ? net.stops.find(([number]) => number === sign[1] + sign[2])
    : net.stops.filter(([number, en]) => !number && en === name).sort((a, b) => away(a) - away(b))[0];
  return stop ? { lat: stop[2], lng: stop[3] } : null;
}

/** Which of a route's paces a date has. Undefined when nobody can say */
function paceOn(net: BusNet, route: BusNet["routes"][number], date: string): number[] | undefined {
  if (!net.days) return route.pace[[0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay()) ? 1 : 0];
  const kind = net.days[route.cal ?? 0]?.[Math.round((Date.parse(date) - Date.parse(net.from!)) / 86_400_000)];
  return kind === undefined || kind === "-" ? undefined : route.pace[Number(kind)];
}

/** The quickest bus that goes all the way, or null when there isn't one at that time or walking is as quick */
export function busNear(net: BusNet, from: Point, to: Point, start: number, date: string): BusTrip | null {
  const near = new Map<number, number>();
  const far = new Map<number, number>();
  net.stops.forEach(([, , lat, lng], i) => {
    const a = km(from, { lat, lng });
    const b = km(to, { lat, lng });
    if (a <= NEAR_KM) near.set(i, a);
    if (b <= NEAR_KM) far.set(i, b);
  });
  if (!near.size || !far.size) return null;
  const hour = Math.floor(start / 60) - net.hours[0];
  const quick = bestOf(net, near, far, start, hour, date, 1);
  if (!quick || quick.total >= km(from, to) * WALK || quick.minutes > MOST_MINUTES) return null;
  const less = bestOf(net, near, far, start, hour, date, 2);
  // Weighed against the subway by the quickest one's time
  return less && less.total <= quick.total + LESS_WALKING && less.minutes <= MOST_MINUTES ? { ...less, total: quick.total } : quick;
}

/** The best bus when a minute on foot counts `times` as much. `near` and `far` are the stops at either end, and how far each is */
function bestOf(net: BusNet, near: Map<number, number>, far: Map<number, number>, start: number, hour: number, date: string, times: number): BusTrip | null {
  const walkCost = WALK * times;
  let best: BusTrip | null = null;
  let least = Infinity;
  for (const route of net.routes) {
    const pace = paceOn(net, route, date)?.[hour];
    if (!pace || start < route.first || start > route.last) continue;
    let on = -1;
    /** What boarding at `on` costs, less the ride up to there */
    let cost = Infinity;
    let ridden = 0;
    route.stops.forEach((stop, i) => {
      if (i > 0) {
        const took = route.seconds[i - 1];
        // Nobody timed this part, so nothing can be said about riding through it
        if (!took) cost = Infinity;
        ridden += (took * pace) / 100;
      }
      const off = far.get(stop);
      if (off !== undefined && cost + ridden + off * walkCost < least) {
        least = cost + ridden + off * walkCost;
        const onFoot = near.get(route.stops[on])! + off;
        const ride = least - onFoot * walkCost - route.wait * 60;
        best = {
          from: stopName(net.stops[route.stops[on]]), to: stopName(net.stops[stop]), line: route.name, stops: i - on,
          minutes: Math.max(1, Math.round(ride / 60)), wait: route.wait,
          fare: route.yen ? { amount: route.yen, currency: "JPY" } : net.fares && route.kind && { amount: net.fares[route.kind], currency: "KRW" }, walks: [near.get(route.stops[on])! * WALK, off * WALK], total: least - onFoot * (walkCost - WALK),
          source: net.source, updated: net.updated,
        };
      }
      const walk = near.get(stop);
      if (walk !== undefined && walk * walkCost + route.wait * 60 - ridden < cost) {
        cost = walk * walkCost + route.wait * 60 - ridden;
        on = i;
      }
    });
  }
  return best;
}
