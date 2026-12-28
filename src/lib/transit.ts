/** Subway rides worked out from public/transit, which scripts/build-transit.mjs builds from official timetables. */

export interface Network {
  city: string;
  operator: string;
  source: string;
  currency: "KRW";
  /** When the operator last changed what this comes from, and when it's too old to trust */
  updated: string;
  until: string;
  /** `rough` lines have no open timetable. Their times are guesses, so they're never offered */
  lines: Array<{
    name: string; stand: number; rough?: 1;
    /** A railway of its own, and what its train is called when that's the whole ride */
    operator?: string; label?: string;
    /** It charges more than the fare table says */
    extra?: 1;
  }>;
  /** English name, Korean name, lat, lng, and 1 when only rough lines stop there */
  stations: Array<[en: string, ko: string, lat: number, lng: number, rough?: 1]>;
  /** Line, from, to, seconds, and the usual wait for a train that goes there */
  legs: Array<[line: number, from: number, to: number, seconds: number, wait: number]>;
  /** Line, from, at, to: no train runs straight through, so it's a change */
  splits: Array<[line: number, from: number, at: number, to: number]>;
  /** Station, line, line, seconds to walk between them */
  changes: Array<[station: number, from: number, to: number, seconds: number]>;
  /** One character a pair, in steps above the base. "." when the official table has none */
  fares: { base: number; step: number; rows: string[] };
}

export interface SubwayRide {
  from: string;
  to: string;
  operator: string;
  /** "Line 4 → Line 2" */
  line: string;
  /** Where to change trains */
  changes: string[];
  minutes: number;
  /** Seconds of waiting at the changes, which `minutes` counts */
  waiting: number;
  /** Per adult with a transit card. Missing when there's no official one */
  fare?: { amount: number; currency: "KRW" };
  /** Who the times and fares come from */
  source: string;
  updated: string;
}

export interface SubwayTrip extends SubwayRide {
  /** Straight to the first station and from the last one, in km */
  walkKm: [number, number];
}

type Point = { lat: number; lng: number };
interface Edge { to: number; line: number; seconds: number; wait: number }
interface Graph {
  edges: Edge[][];
  split: Set<string>;
  change: Map<string, number>;
  byName: Map<string, number>;
}

/** A walk between lines nobody timed, and one to another train of the same line */
const CHANGE = 180;
const SAME_LINE = 60;
/** Straight from a stop to its station. Any further and it's another way of getting there */
const NEAR_KM = 1;
/** What a walk costs when two stations are weighed up, in seconds a km. Streets aren't straight */
const WALK = 1000;
/** Another change has to save this much to be worth it. It decides the way, and is never part of the time shown */
const BOTHER = 180;
/** When the quickest way is too fiddly to offer, a simpler one that takes this much longer at most will do */
const SIMPLER = 540;
const SLOWER = 300;
/** A line that charges extra has to save this much. Like the bother, it's never part of the time shown */
const EXTRA = 600;
/** If a line we can't time could be this much faster, what we know isn't the best way */
const MARGIN = 180;

/**
 * Replayed on Seoul's real timetable, rides within these limits took what they say to within 5 minutes
 * 99 times in 100. With more changes or longer waits it's down to 7 or 8 in 10, so those aren't offered.
 */
const MOST_CHANGES = 2;
const MOST_WAITING = 6 * 60;
/** Trains further apart than about a quarter of an hour can't be turned up for */
const MOST_FIRST = 8 * 60;

const graphs = new WeakMap<Network, Graph>();

/** "Hongik Univ. Station" and "hongik university" are the same place */
const spelled = (name: string) =>
  name.normalize("NFD").replace(/\p{M}/gu, "").normalize("NFC").toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/\buniv\b\.?/g, "university")
    .replace(/\bintl\b\.?/g, "international")
    .replace(/&/g, "and")
    .replace(/\b(subway|metro|railway|train)?\s*(station|stn|sta)\b\.?/g, " ")
    .replace(/역\s*$/, "")
    .replace(/[^\p{L}\p{N}]/gu, "");

/** Names people know them by that aren't the ones in the file */
const KNOWN_AS: Record<string, string> = {
  hongdae: "Hongik University", hongikuniversity: "Hongik University", ddp: "Dongdaemun History & Culture Park",
  konkuk: "Konkuk University", ewha: "Ewha Womans University", expressbus: "Express Bus Terminal",
  gimpoairport: "Gimpo International Airport", coex: "Bongeunsa",
};

function graphOf(net: Network): Graph {
  const known = graphs.get(net);
  if (known) return known;
  const edges: Edge[][] = net.stations.map(() => []);
  for (const [line, from, to, seconds, wait] of net.legs) edges[from].push({ to, line, seconds, wait });
  const byName = new Map<string, number>();
  net.stations.forEach(([en, ko, , , rough], i) => {
    if (!rough) for (const name of [en, ko]) byName.set(spelled(name), i);
  });
  for (const [name, station] of Object.entries(KNOWN_AS)) {
    const i = byName.get(spelled(station));
    if (i !== undefined && !byName.has(name)) byName.set(name, i);
  }
  const graph = {
    edges, byName,
    split: new Set(net.splits.map((s) => s.join())),
    change: new Map(net.changes.map(([station, from, to, seconds]) => [`${station},${from},${to}`, seconds])),
  };
  graphs.set(net, graph);
  return graph;
}

/** `unseen`: the part of `seconds` that only decides the way, such as the walk there and the wait for the first train */
interface Reached { seconds: number; unseen: number; turns: number; station: number; line: number; start: number; waited: number; before?: Reached; changed?: boolean }

/** The quickest way from any of `starts`, which each cost what the walk there does, to each station. */
function reach(net: Network, starts: Map<number, number>, rough: boolean, bother = BOTHER): Map<number, Reached> {
  const { edges, split, change } = graphOf(net);
  const best = new Map<number, Reached>();
  const done = new Set<string>();
  // Sorted into minutes, which is quicker than keeping one long list in order
  const queue: Reached[][] = [];
  const put = (r: Reached) => (queue[Math.floor(r.seconds / 60)] ??= []).push(r);
  for (const [station, seconds] of starts) put({ seconds, unseen: seconds, turns: 0, station, line: -1, start: station, waited: 0 });
  for (let minute = 0; minute < queue.length; minute++) {
    const bucket = queue[minute];
    while (bucket?.length) {
      let least = 0;
      for (let i = 1; i < bucket.length; i++) if (bucket[i].seconds < bucket[least].seconds) least = i;
      const [here] = bucket.splice(least, 1);
      // Which way it came in matters where a line splits
      const key = `${here.station},${here.line},${here.before?.station}`;
      if (done.has(key)) continue;
      done.add(key);
      if (here.line >= 0 && !best.has(here.station)) best.set(here.station, here);
      for (const { to, line, seconds, wait } of edges[here.station]) {
        const { stand, rough: guessed, extra: dear } = net.lines[line];
        if (guessed && !rough) continue;
        const on = here.line === line;
        // Staying on past a stop and coming back isn't how a train goes
        if (on && to === here.before?.station) continue;
        const changed = here.line >= 0 &&
          (!on || split.has(`${line},${here.before?.station},${here.station},${to}`));
        // Further out there are fewer trains, and the one to wait for is one that goes that far
        const waited = changed ? wait : Math.max(here.waited, wait);
        const extra = changed
          ? (change.get(`${here.station},${here.line},${line}`) ?? (on ? SAME_LINE : CHANGE)) + wait + bother
          // The wait for the first train counts when choosing, so a line that seldom runs isn't picked for its speed
          : on ? stand + waited - here.waited : wait;
        const unseen = here.unseen + (changed ? bother : 0) + (dear && !on ? EXTRA : 0) + (changed || here.turns ? 0 : waited - here.waited);
        put({ seconds: here.seconds + extra + seconds + (dear && !on ? EXTRA : 0), unseen, turns: here.turns + (changed ? 1 : 0), station: to, line, start: here.start, waited, before: here, changed });
      }
    }
  }
  return best;
}

const STEPS = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

function fareOf(net: Network, a: number, b: number): SubwayRide["fare"] {
  const step = STEPS.indexOf(net.fares.rows[Math.max(a, b)]?.[Math.min(a, b)] || ".");
  if (step < 0) return undefined;
  return { amount: net.fares.base + step * net.fares.step, currency: net.currency };
}

function describe(net: Network, end: Reached): SubwayRide | null {
  const lines: Network["lines"] = [];
  const changes: string[] = [];
  const steps: Reached[] = [];
  let waiting = 0;
  let first = 0;
  for (let at: Reached | undefined = end; at?.before; at = at.before) steps.unshift(at);
  for (const { line, changed, before, waited } of steps) {
    if (changed) {
      changes.push(net.stations[before!.station][0]);
      waiting += waited;
    } else if (changes.length) {
      waiting += waited - before!.waited;
    } else {
      first = waited;
    }
    if (changed || !lines.length) lines.push(net.lines[line]);
  }
  if (changes.length > MOST_CHANGES || waiting > MOST_WAITING || first > MOST_FIRST) return null;
  const own = lines.length === 1 ? lines[0] : undefined;
  return {
    from: net.stations[end.start][0],
    to: net.stations[end.station][0],
    operator: own?.operator ?? net.operator,
    line: own?.label ?? lines.map((l) => l.name).join(" → "),
    changes,
    minutes: Math.max(1, Math.round((end.seconds - end.unseen) / 60)),
    waiting,
    fare: lines.some((l) => l.extra) ? undefined : fareOf(net, end.start, end.station),
    source: net.source,
    updated: net.updated,
  };
}

/** Past its date it could be wrong, and wrong is worse than nothing */
export const isCurrent = (net: Network, today = new Date().toISOString().slice(0, 10)) => today <= net.until;

/** The station a name means, or null. Only whole names count: a near miss would be a wrong ride. */
export const stationNamed = (net: Network, name: string): number | null =>
  graphOf(net).byName.get(spelled(name)) ?? null;

/** The quickest ride that's simple enough to offer, or null when a line we can't time could be faster */
function choose<T extends { total: number; end: Reached }>(net: Network, find: (rough: boolean, bother: number) => T | undefined) {
  const quick = find(false, BOTHER);
  if (!quick) return null;
  const guess = find(true, BOTHER);
  if (guess && guess.total + MARGIN < quick.total) return null;
  const ride = describe(net, quick.end);
  if (ride) return { ...quick, ride };
  const easy = find(false, SIMPLER);
  if (!easy || easy.total - easy.end.turns * SIMPLER > quick.total - quick.end.turns * BOTHER + SLOWER) return null;
  const simple = describe(net, easy.end);
  return simple && { ...easy, ride: simple };
}

/** The ride between two stations, by name */
export function rideBetween(net: Network, from: string, to: string): SubwayRide | null {
  const [a, b] = [stationNamed(net, from), stationNamed(net, to)];
  if (a === null || b === null || a === b) return null;
  return choose(net, (rough, bother) => {
    const end = reach(net, new Map([[a, 0]]), rough, bother).get(b);
    return end && { total: end.seconds, end };
  })?.ride ?? null;
}

const EARTH = 6371;
function km(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const x = (b.lng - a.lng) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.hypot(x, y) * EARTH;
}

function stationsNear(net: Network, spot: Point) {
  return net.stations
    .map(([, , lat, lng], station) => ({ station, km: km(spot, { lat, lng }) }))
    .filter((s) => s.km <= NEAR_KM);
}

/**
 * The ride between two places, or null when the subway isn't a good way there:
 * no station close by, about as quick to walk, or a line we can't time could be faster.
 */
export function rideNear(net: Network, from: Point, to: Point): SubwayTrip | null {
  const straight = km(from, to);
  const near = stationsNear(net, from);
  const far = stationsNear(net, to);
  if (!near.length || !far.length) return null;
  const starts = new Map(near.map((s) => [s.station, Math.round(s.km * WALK)]));
  const best = (rough: boolean, bother: number) => {
    const reached = reach(net, starts, rough, bother);
    let pick: { total: number; end: Reached; km: number } | undefined;
    for (const { station, km: walk } of far) {
      const end = reached.get(station);
      const total = end && end.seconds + walk * WALK;
      if (end && total !== undefined && (!pick || total < pick.total)) pick = { total, end, km: walk };
    }
    return pick;
  };
  const known = choose(net, best);
  if (!known || known.end.start === known.end.station || known.total > straight * WALK) return null;
  return {
    ...known.ride,
    walkKm: [near.find((s) => s.station === known.end.start)!.km, known.km],
  };
}

/** Trains stop overnight, and the last ones don't go all the way */
export const RUNS = { from: 6 * 60, until: 23 * 60 } as const;
