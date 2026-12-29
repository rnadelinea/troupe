/** Direct buses from their own timetables, in public/transit/*-buses.json, which scripts/build-timed-buses.mjs builds. */
import { km, LESS_WALKING, WALK, type Point } from "@/lib/transit";

export interface TimedBusNet {
  city: string;
  source: string;
  updated: string;
  /** The first day in `days`, and when it's too old to trust */
  from: string;
  until: string;
  /** "0110…": whether a bus runs on each day since `from`. A shorter one's timetable ends sooner */
  days: string[];
  /** Minutes from each stop to the next, a character each */
  paces: string[];
  stops: Array<[name: string, lat: number, lng: number]>;
  routes: Array<{
    name: string;
    stops: number[];
    /** Whether to get on (1), off (2) or either (3) at each stop */
    use: string;
    /** One fare for any ride, or from the second stop on, what it costs from each one before: two characters a fare, in tens of yen */
    fares?: number | string[];
    /** Which days, how fast, and when each bus sets off, in minutes since midnight */
    runs: Array<[day: number, pace: number, starts: number[]]>;
  }>;
}

export interface TimedBusTrip {
  from: string;
  to: string;
  line: string;
  /** When it leaves the stop */
  start: number;
  minutes: number;
  fare?: { amount: number; currency: "JPY" };
  /** Seconds to the first stop and from the last one */
  walks: [number, number];
  /** Seconds door to door, with the walks and the wait */
  total: number;
  source: string;
  updated: string;
}

/** As far as to a station: in a small town every bus leaves from one place */
const NEAR_KM = 1;
/** Any longer until it comes and it isn't the way there, even if it's the only one */
const MOST_WAIT = 60;
/** Seconds a later bus has to save over walking for staying at the first place until it leaves */
const WORTH_STAYING = 15 * 60;
const DIGITS = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

function fareOf(fares: TimedBusNet["routes"][number]["fares"], on: number, off: number) {
  const cell = typeof fares === "object" ? fares[off - 1]?.slice(on * 2, on * 2 + 2) : undefined;
  const amount = typeof fares === "number" ? fares : cell && cell !== ".." ? (DIGITS.indexOf(cell[0]) * 62 + DIGITS.indexOf(cell[1])) * 10 : undefined;
  return amount === undefined ? undefined : { amount, currency: "JPY" as const };
}

/** The stop with this name that's nearest. Both sides of a road have the same one */
export function timedStopNamed(net: TimedBusNet, name: string, spot: Point): Point | null {
  let nearest: Point | null = null;
  for (const [own, lat, lng] of net.stops) {
    if (own === name && (!nearest || km(spot, { lat, lng }) < km(spot, nearest))) nearest = { lat, lng };
  }
  return nearest;
}

/**
 * The bus that gets there first, or null when walking does. Leaving the first place at `leave`,
 * or already at the bus stop then when `waiting`. `by`: when the next plan starts, so one worth staying for still makes it.
 */
export function timedBusNear(net: TimedBusNet, from: Point, to: Point, leave: number, date: string, waiting = false, by = Infinity): TimedBusTrip | null {
  const day = Math.round((Date.parse(date.slice(0, 10)) - Date.parse(net.from)) / 86_400_000);
  if (!(day >= 0)) return null;
  const near = new Map<number, number>();
  const far = new Map<number, number>();
  net.stops.forEach(([, lat, lng], i) => {
    const a = km(from, { lat, lng });
    const b = km(to, { lat, lng });
    if (a <= NEAR_KM) near.set(i, a * WALK);
    if (b <= NEAR_KM) far.set(i, b * WALK);
  });
  if (!near.size || !far.size) return null;
  const onFoot = km(from, to) * WALK;
  /** `times`: how much a minute on foot counts */
  const best = (times: number) => {
    let pick: TimedBusTrip | null = null;
    let least = Infinity;
    for (const route of net.routes) {
      const ons = route.stops.flatMap((stop, i) => near.has(stop) && Number(route.use[i]) & 1 ? [i] : []);
      const offs = route.stops.flatMap((stop, i) => far.has(stop) && Number(route.use[i]) & 2 ? [i] : []);
      if (!ons.length || !offs.length || ons[0] >= offs.at(-1)!) continue;
      for (const [days, pace, starts] of route.runs) {
        if (net.days[days][day] !== "1") continue;
        const after = [0];
        for (const step of net.paces[pace]) after.push(after.at(-1)! + DIGITS.indexOf(step));
        for (const on of ons) {
          const walk = near.get(route.stops[on])!;
          // Nobody can catch a bus the minute they get to it
          const ready = waiting ? leave : leave + Math.ceil(walk / 60);
          const start = starts.find((s) => s + after[on] >= ready);
          if (start === undefined || start + after[on] - ready > MOST_WAIT) continue;
          const board = start + after[on];
          for (const off of offs) {
            if (off <= on) continue;
            const last = far.get(route.stops[off])!;
            const minutes = Math.max(1, after[off] - after[on]);
            const total = (board + minutes - leave) * 60 + last + (waiting ? walk : 0);
            const cost = total + (times - 1) * (walk + last);
            if (cost >= least) continue;
            least = cost;
            pick = {
              from: net.stops[route.stops[on]][0], to: net.stops[route.stops[off]][0], line: route.name, start: board, minutes,
              fare: fareOf(route.fares, on, off), walks: [walk, last], total, source: net.source, updated: net.updated,
            };
          }
        }
      }
    }
    return pick as TimedBusTrip | null;
  };
  const quick = best(1);
  if (!quick) return null;
  // Where buses are an hour apart, people stay a little longer and don't stand at the stop
  const moving = quick.walks[0] + quick.minutes * 60 + quick.walks[1];
  const worthStaying = onFoot - moving >= WORTH_STAYING && quick.start + quick.minutes + quick.walks[1] / 60 <= by;
  if (quick.total >= onFoot && !worthStaying) return null;
  const less = best(2);
  return less && less.total <= quick.total + LESS_WALKING ? { ...less, total: quick.total } : quick;
}
