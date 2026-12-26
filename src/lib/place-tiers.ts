import type { Rank, Trip, TripMember } from "@/types/trip";

export const tiers = [
  ["S", "Must go"],
  ["A", "Love it"],
  ["B", "Interested"],
  ["C", "If nearby"],
  ["D", "Skip"],
] as const satisfies ReadonlyArray<readonly [Rank, string]>;

export type Ranks = Record<string, Rank>;
export interface TierPlace {
  city: string;
  name: string;
  lat: number;
  lng: number;
}
/** Ranks stay under a place's first name, so renaming it in the catalog loses nobody's */
const FIRST_NAMES: Record<string, string> = {
  '["da nang","lady buddha & linh ung pagoda"]': '["da nang","my khe beach & son tra peninsula (lady buddha)"]',
};
const keys = new WeakMap<object, string>();
/** Kept per place, because the tier list asks for each one's many times over. Places are replaced, never changed. */
export function placeKey(item: { city: string; name: string }): string {
  let key = keys.get(item);
  if (key === undefined) {
    key = JSON.stringify([item.city, item.name]).normalize().toLowerCase();
    keys.set(item, (key = FIRST_NAMES[key] ?? key));
  }
  return key;
}

const isRank = (value: unknown): value is Rank => tiers.some(([id]) => id === value);

/** One person's ranks, by place */
export function ranksOf(trip: Trip, memberId: string): Ranks {
  const mine = memberId + " ";
  return Object.fromEntries(
    Object.entries(trip.tiers ?? {})
      .filter(([key, rank]) => key.startsWith(mine) && isRank(rank))
      .map(([key, rank]) => [key.slice(mine.length), rank])
  );
}

export function withRank(trip: Trip, memberId: string, place: string, rank?: Rank): Trip {
  const next = { ...trip.tiers };
  if (rank) next[memberId + " " + place] = rank;
  else delete next[memberId + " " + place];
  return { ...trip, tiers: next };
}

export interface OthersRank {
  member: TripMember;
  rank: Rank;
}

/** What everyone else in the trip ranked, by place */
export function ranksOfOthers(trip: Trip, memberId: string): Map<string, OthersRank[]> {
  const all = new Map<string, OthersRank[]>();
  for (const member of trip.members) {
    if (member.id === memberId) continue;
    for (const [place, rank] of Object.entries(ranksOf(trip, member.id))) {
      all.set(place, [...(all.get(place) ?? []), { member, rank }]);
    }
  }
  return all;
}

export interface GroupRank {
  /** The tier nearest to everyone's average */
  rank: Rank;
  /** From 0 for D to 4 for S */
  average: number;
  given: OthersRank[];
}

/** Where the group as a whole puts each place, going by those who ranked it. */
export function groupRanks(trip: Trip): Map<string, GroupRank> {
  const top = tiers.length - 1;
  const group = new Map<string, GroupRank>();
  // Nobody is left out, so this is everyone
  for (const [place, given] of ranksOfOthers(trip, "")) {
    const worth = given.map(({ rank }) => top - tiers.findIndex(([id]) => id === rank));
    const average = worth.reduce((sum, n) => sum + n, 0) / worth.length;
    group.set(place, { rank: tiers[top - Math.round(average)][0], average, given });
  }
  return group;
}

/** Ranks used to stay on one phone. They join the trip, where companions see them too. */
export function withRanksFromPhone(trip: Trip, memberId: string): Trip {
  const key = "troupe_tiers_v1:" + JSON.stringify([trip.id, memberId]);
  const moved = key + ":moved";
  try {
    const stored = localStorage.getItem(key);
    if (!stored || localStorage.getItem(moved)) return trip;
    localStorage.setItem(moved, "1");
    const old = Object.entries(JSON.parse(stored) as Record<string, unknown>).filter(
      ([place, rank]) => isRank(rank) && !trip.tiers?.[memberId + " " + place]
    );
    return old.reduce((t, [place, rank]) => withRank(t, memberId, place, rank as Rank), trip);
  } catch {
    return trip;
  }
}

/** Hands one member's ranks to another, whose own stay where both ranked a place. */
export function withRanksOf(trip: Trip, from: string, to: string): Trip {
  const theirs = ranksOf(trip, from);
  if (from === to || !Object.keys(theirs).length) return trip;
  const tiers = Object.fromEntries(Object.entries(trip.tiers ?? {}).filter(([key]) => !key.startsWith(from + " ")));
  for (const [place, rank] of Object.entries(theirs)) tiers[to + " " + place] ??= rank;
  return { ...trip, tiers };
}

const plainly = (text = "") => text.trim().toLowerCase();

/** Members from before accounts: nobody is signed in as them, but they ranked places. */
export function unclaimedRankers(trip: Trip, memberId: string): TripMember[] {
  if (!trip.members.find((m) => m.id === memberId)?.uid) return [];
  return trip.members.filter((m) => !m.uid && m.id !== memberId && Object.keys(ranksOf(trip, m.id)).length > 0);
}

/** Signing in made a new member of someone already in the trip. Their ranks follow when the name or email is the same. */
export function withFormerRanks(trip: Trip, memberId: string): Trip {
  const me = trip.members.find((m) => m.id === memberId);
  if (!me) return trip;
  const same = (m: TripMember) =>
    (plainly(m.email) !== "" && plainly(m.email) === plainly(me.email)) || plainly(m.name) === plainly(me.name);
  // Two people with one name: nobody can tell whose they are
  const signedIn = trip.members.filter((m) => m.uid && plainly(m.name) === plainly(me.name));
  if (signedIn.length > 1) return trip;
  return unclaimedRankers(trip, memberId).filter(same).reduce((t, m) => withRanksOf(t, m.id, memberId), trip);
}

const loves = (rank: Rank | undefined) => rank === "S" || rank === "A";

/** Places this person and someone they travel with both put in S or A, with who else did. */
export function sharedLoves(trip: Trip, memberId: string): Map<string, TripMember[]> {
  const mine = ranksOf(trip, memberId);
  const shared = new Map<string, TripMember[]>();
  for (const [place, others] of ranksOfOthers(trip, memberId)) {
    const also = others.filter((o) => loves(o.rank)).map((o) => o.member);
    if (loves(mine[place]) && also.length > 0) shared.set(place, also);
  }
  return shared;
}

export function sayShared(trip: Trip, also: TripMember[]): string {
  if (trip.members.length === 2) return "You both love it";
  return also.length === 1 ? `You and ${also[0].name} love it` : `${also.length + 1} of you love it`;
}
