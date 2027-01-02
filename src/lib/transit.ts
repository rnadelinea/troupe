import type { BusNet } from "@/lib/buses";
import type { TimedBusNet } from "@/lib/timed-buses";

/** Subway rides worked out from public/transit, which scripts/build-transit.mjs builds from official timetables. */

export interface Network {
  /** The city's buses, where they're measured */
  buses?: BusNet;
  /** Or their timetable, where that's published */
  timed?: TimedBusNet;
  walks?: WalkNet;
  city: string;
  operator: string;
  source: string;
  currency: "KRW" | "JPY" | "TWD";
  /** When the operator last changed what this comes from, and when it's too old to trust */
  updated: string;
  until: string;
  /** `rough` lines have no open timetable. Their times are guesses, so they're never offered */
  lines: Array<{
    name: string; stand: number; rough?: 1;
    /** A railway of its own, and what its train is called when that's the whole ride */
    operator?: string; label?: string;
    /** For times read by hand, when to stop trusting them */
    until?: string;
    /** It charges more than the fare table says */
    extra?: 1;
    /** Its fares aren't in the table at all */
    unpriced?: 1;
    /** What its own signs call a station it shares, by the station's place in the list */
    names?: Record<number, [en: string, ko: string]>;
  }>;
  /** English name, the name on its signs, lat, lng, and 1 when only rough lines stop there */
  stations: Array<[en: string, ko: string, lat: number, lng: number, rough?: 1]>;
  /** Line, from, to, seconds, and the usual wait for a train that goes there */
  legs: Array<[line: number, from: number, to: number, seconds: number, wait: number]>;
  /** Line, from, at, to: no train runs straight through, so it's a change */
  splits: Array<[line: number, from: number, at: number, to: number]>;
  /** Seconds a line we can't time may be quicker by, where that's only an express on a line we offer the stopping trains of. Waits can be this long too, as many trains there are every 15 minutes */
  slack?: number;
  /** Station, line, line, seconds to walk between them */
  changes: Array<[station: number, from: number, to: number, seconds: number]>;
  /** One character a pair, in steps above the base, or which of `tiers`. "." when the official table has none */
  fares: { base: number; step: number; rows: string[]; moved?: boolean; tiers?: number[] };
}

/** Walks between places and the stations near them, which scripts/build-walks.mjs gets from OpenStreetMap's streets */
export interface WalkNet {
  source: string;
  updated: string;
  /** Lat, lng, and each station by the name on its signs, with the seconds to its platform and the quickest exit */
  places: Array<[lat: number, lng: number, walks: Array<[station: string, seconds: number, exit?: string]>]>;
}

/** Between a place and a station or bus stop */
export interface OnFoot {
  seconds: number;
  /** The station's exit, when the way there is known and not an estimate */
  exit?: string;
}

export interface SubwayRide {
  from: string;
  to: string;
  operator: string;
  /** "Line 4 → Line 2" */
  line: string;
  /** Where to change trains */
  changes: string[];
  /** Each train in turn, with how many stops to stay on. `change`: minutes to get to it from the one before */
  legs: Array<{ line: string; stops: number; change?: number }>;
  minutes: number;
  /** Seconds of waiting at the changes, which `minutes` counts */
  waiting: number;
  /** Per adult, with a transit card in Korea. Missing when there's no official one */
  fare?: { amount: number; currency: Network["currency"] };
  /** Who the times and fares come from */
  source: string;
  updated: string;
}

export interface SubwayTrip extends SubwayRide {
  /** Seconds door to door, with the walks and the wait. Only for weighing it up */
  total: number;
  /** To the first station and from the last one */
  walks: [OnFoot, OnFoot];
}

export type Point = { lat: number; lng: number };
interface Edge { to: number; line: number; seconds: number; wait: number }
interface Graph {
  edges: Edge[][];
  split: Set<string>;
  change: Map<string, number>;
  byName: Map<string, number>;
  /** Names more than one station goes by */
  twins: Map<string, number[]>;
}

/** A walk between lines nobody timed, and one to another train of the same line */
const CHANGE = 180;
const SAME_LINE = 60;
/** Straight from a stop to its station. Any further and it's another way of getting there */
const NEAR_KM = 1;
/** Seconds a km in a straight line, where nobody worked out the way. It's what real walks came to, as streets aren't straight */
export const WALK = 19 * 60;
/** For a shorter walk, a way may take this much longer. It has to save more walking than that adds */
export const LESS_WALKING = 120;
/** One more transfer is worth it for this much less walking, in seconds, if the whole way is about as quick */
const WORTH_A_CHANGE = 300;
/** Two spots this close are one place, by two maps */
const SAME_PLACE_KM = 0.05;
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
  for (const { names, rough } of net.lines) {
    if (rough || !names) continue;
    for (const [i, both] of Object.entries(names)) for (const name of both) if (!byName.has(spelled(name))) byName.set(spelled(name), Number(i));
  }
  // Only where railways of their own share a name. Seoul's file already tells its stations apart
  const twins = new Map<string, number[]>();
  if (net.lines.some((l) => l.unpriced)) net.stations.forEach(([en, ko, , , rough], i) => {
    if (!rough) for (const name of new Set([spelled(en), spelled(ko)])) twins.set(name, [...(twins.get(name) ?? []), i]);
  });
  for (const [name, station] of Object.entries(KNOWN_AS)) {
    const i = byName.get(spelled(station));
    if (i !== undefined && !byName.has(name)) byName.set(name, i);
  }
  const graph = {
    edges, byName, twins,
    split: new Set(net.splits.map((s) => s.join())),
    change: new Map(net.changes.map(([station, from, to, seconds]) => [`${station},${from},${to}`, seconds])),
  };
  graphs.set(net, graph);
  return graph;
}

/** `unseen`: the part of `seconds` that only decides the way, such as the walk there and the wait for the first train */
interface Reached { seconds: number; unseen: number; turns: number; station: number; line: number; start: number; waited: number; before?: Reached; changed?: boolean }

/** The quickest way from any of `starts`, which each cost what the walk there does, to each of `ends`. */
function reach(net: Network, starts: Map<number, number>, ends: number[], rough: boolean, bother = BOTHER, only?: string[]): Map<number, Reached> {
  const { edges, split, change } = graphOf(net);
  const best = new Map<number, Reached>();
  const done = new Set<string>();
  const left = new Set(ends);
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
      if (here.line >= 0 && !best.has(here.station)) {
        best.set(here.station, here);
        // Each is first reached the quickest way, so there's nothing more to find
        if (left.delete(here.station) && !left.size) return best;
      }
      for (const { to, line, seconds, wait } of edges[here.station]) {
        const { stand, rough: guessed, extra: dear } = net.lines[line];
        if ((guessed && !rough) || (only && !only.includes(net.lines[line].name))) continue;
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
  const amount = net.fares.tiers ? net.fares.tiers[step] : net.fares.base + step * net.fares.step;
  return amount ? { amount, currency: net.currency } : undefined;
}

/** "Myeongdong Station". The file has what's on the signs, and some of those already end that way */
export const fullName = (name: string) => `${name.replace(/-dong\b/g, "dong").replace(/ Station$/, "")} Station`;

/** What each station that can be offered is called, once each. Some have another name on another railway's signs */
export const stationNames = (net: Network): string[] => [...new Set([
  ...net.stations.flatMap(([en, , , , rough]) => (rough ? [] : [en])),
  ...net.lines.flatMap(({ names }) => Object.values(names ?? {}).map(([en]) => en)),
].map(fullName))];

const signedOn = (net: Network, line: number, station: number) => fullName(net.lines[line].names?.[station]?.[0] ?? net.stations[station][0]);

function describe(net: Network, end: Reached): SubwayRide | null {
  const lines: Network["lines"] = [];
  const changes: string[] = [];
  const legs: SubwayRide["legs"] = [];
  const steps: Reached[] = [];
  let waiting = 0;
  let first = 0;
  for (let at: Reached | undefined = end; at?.before; at = at.before) steps.unshift(at);
  for (const { line, changed, before, waited, station } of steps) {
    if (changed || !legs.length) {
      const walk = changed && (graphOf(net).change.get(`${before!.station},${before!.line},${line}`) ?? (before!.line === line ? SAME_LINE : CHANGE));
      legs.push({ line: net.lines[line].name, stops: 0, ...(changed && { change: Math.max(1, Math.round(((walk || 0) + waited) / 60)) }) });
    }
    if (station !== before!.station) legs.at(-1)!.stops++;
    if (changed) {
      changes.push(signedOn(net, before!.line, before!.station));
      waiting += waited;
    } else if (changes.length) {
      waiting += waited - before!.waited;
    } else {
      first = waited;
    }
    if (changed || !lines.length) lines.push(net.lines[line]);
  }
  if (changes.length > MOST_CHANGES || waiting > Math.max(MOST_WAITING, net.slack ?? 0) || first > Math.max(MOST_FIRST, net.slack ?? 0)) return null;
  const own = lines.length === 1 ? lines[0] : undefined;
  return {
    from: signedOn(net, steps[0].line, end.start),
    to: signedOn(net, end.line, end.station),
    // The city's own, unless none of its trains are part of it
    operator: lines.every((l) => l.operator) ? lines[0].operator! : net.operator,
    line: own?.label ?? lines.map((l) => l.name).join(" → "),
    changes,
    legs,
    minutes: Math.max(1, Math.round((end.seconds - end.unseen) / 60)),
    waiting,
    fare: lines.some((l) => l.extra || l.unpriced || (net.fares.moved && l.operator)) ? undefined : fareOf(net, end.start, end.station),
    source: net.source,
    updated: net.updated,
  };
}

/** Past its date it could be wrong, and wrong is worse than nothing */
export const isCurrent = (net: { until: string }, today = new Date().toISOString().slice(0, 10)) => today <= net.until;

/** The station a name means, or null. Only whole names count: a near miss would be a wrong ride. `near` picks between two with one name */
export function stationNamed(net: Network, name: string, near?: Point): number | null {
  const away = (i: number) => near ? km(near, { lat: net.stations[i][2], lng: net.stations[i][3] }) : 0;
  return namesakes(net, name).sort((a, b) => away(a) - away(b))[0] ?? null;
}

/** The quickest ride that's simple enough to offer, or null when a line we can't time could be faster */
function choose<T extends { total: number; end: Reached }>(net: Network, find: (rough: boolean, bother: number) => T | undefined) {
  const quick = find(false, BOTHER);
  if (!quick) return null;
  const guess = find(true, BOTHER);
  if (guess && guess.total + (net.slack ?? MARGIN) < quick.total) return null;
  const ride = describe(net, quick.end);
  if (ride) return { ...quick, ride, bother: BOTHER };
  const easy = find(false, SIMPLER);
  if (!easy || easy.total - easy.end.turns * SIMPLER > quick.total - quick.end.turns * BOTHER + SLOWER) return null;
  const simple = describe(net, easy.end);
  return simple && { ...easy, ride: simple, bother: SIMPLER };
}

/** Every station a name could mean. JR and Keihan each have a Uji, and they aren't near each other */
function namesakes(net: Network, name: string): number[] {
  const { byName, twins } = graphOf(net);
  const at = byName.get(spelled(name));
  return at === undefined ? [] : twins.get(spelled(name)) ?? [at];
}

/** The ride between two stations, by name. `only`: by these lines, as when it was picked before and another is as quick */
export function rideBetween(net: Network, from: string, to: string, only?: string[]): SubwayRide | null {
  const [starts, ends] = [namesakes(net, from), namesakes(net, to)];
  if (!starts.length || !ends.length || starts.some((s) => ends.includes(s))) return null;
  return choose(net, (rough, bother) => {
    const reached = reach(net, new Map(starts.map((s) => [s, 0])), ends, rough && !only, bother, only);
    return ends.flatMap((s) => {
      const end = reached.get(s);
      return end ? [{ total: end.seconds, end }] : [];
    }).sort((a, b) => a.total - b.total)[0];
  })?.ride ?? null;
}

const EARTH = 6371;
export function km(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const x = (b.lng - a.lng) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.hypot(x, y) * EARTH;
}

type Walks = WalkNet["places"][number][2];

function walksFrom(net: Network, spot: Point): Walks | undefined {
  let nearest: Walks | undefined;
  let least = SAME_PLACE_KM;
  for (const [lat, lng, walks] of net.walks?.places ?? []) {
    const away = km(spot, { lat, lng });
    if (away <= least) [least, nearest] = [away, walks];
  }
  return nearest;
}

/** The walk between a place and a station. Along the streets for places we know, else an estimate from how far it is */
export function onFoot(net: Network, spot: Point, station: number, walks = walksFrom(net, spot)): OnFoot {
  const [, ko, lat, lng] = net.stations[station];
  const known = walks?.find(([name]) => name === ko);
  if (known) return { seconds: known[1], exit: known[2] };
  return { seconds: Math.round(km(spot, { lat, lng }) * WALK) };
}

function stationsNear(net: Network, spot: Point) {
  const walks = walksFrom(net, spot);
  return net.stations.flatMap(([, , lat, lng], station) =>
    km(spot, { lat, lng }) <= NEAR_KM ? [{ station, foot: onFoot(net, spot, station, walks) }] : []);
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
  const walkTo = new Map(near.map((s) => [s.station, s.foot]));
  /** `times`: how much a minute on foot counts */
  const best = (times: number) => (rough: boolean, bother: number) => {
    const reached = reach(net, new Map(near.map((s) => [s.station, s.foot.seconds * times])), far.map((s) => s.station), rough, bother);
    let pick: { total: number; end: Reached; foot: OnFoot } | undefined;
    for (const { station, foot } of far) {
      const end = reached.get(station);
      const total = end && end.seconds + foot.seconds * times;
      if (end && total !== undefined && (!pick || total < pick.total)) pick = { total, end, foot };
    }
    return pick;
  };
  const known = choose(net, best(1));
  if (!known || known.end.start === known.end.station || known.total > straight * WALK) return null;
  const less = choose(net, best(2));
  const onFootIn = (way: typeof known) => walkTo.get(way.end.start)!.seconds + way.foot.seconds;
  /** Whether the way with less walking is worth taking. A minute on foot counted twice in its total */
  const better = (way: typeof known) => {
    const more = way.ride.changes.length - known.ride.changes.length;
    const total = way.total - onFootIn(way);
    if (more <= 0) return total <= known.total + LESS_WALKING;
    // What a transfer counts for on top of its time is left out, as the walk it saves has to be worth that
    const time = total - way.end.turns * way.bother;
    return more === 1 && onFootIn(known) - onFootIn(way) >= WORTH_A_CHANGE && time <= known.total - known.end.turns * known.bother + LESS_WALKING;
  };
  const pick = less && less.end.start !== less.end.station && better(less) ? less : known;
  return {
    ...pick.ride,
    // The quickest one's, so a bus is still weighed against the best the subway can do
    total: known.total,
    walks: [walkTo.get(pick.end.start)!, pick.foot],
  };
}

/** Seconds door to door by the quickest train, counting lines nobody can time. Another way has to beat this to be the best one */
export function quickestNear(net: Network, from: Point, to: Point): number | null {
  const near = stationsNear(net, from);
  const far = stationsNear(net, to);
  if (!near.length || !far.length) return null;
  const reached = reach(net, new Map(near.map((s) => [s.station, s.foot.seconds])), far.map((s) => s.station), true);
  const totals = far.flatMap((s) => {
    const end = reached.get(s.station);
    return end ? [end.seconds + s.foot.seconds] : [];
  });
  return totals.length ? Math.min(...totals) : null;
}

/** Trains stop overnight, and the last ones don't go all the way */
export const RUNS = { from: 6 * 60, until: 23 * 60 } as const;
