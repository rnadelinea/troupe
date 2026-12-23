import type { ItemChecklistEntry, MemberRole, Trip, TripMember } from "@/types/trip";

/** In builds with accounts, the ones let into the trip */
type Shared = Trip & { ownerUid?: string; memberUids?: string[] };

/** New invite links are long enough that nobody guesses one. */
export const newInviteCode = () =>
  "TROUPE-" + Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[n & 31]).join("");

function unassign<T extends ItemChecklistEntry>(list: T[], id: string): T[] {
  if (!list.some((c) => c.assigneeIds?.includes(id) || c.checkedByIds?.includes(id))) return list;
  return list.map((entry) => {
    const was = entry.assigneeIds ?? [];
    if (!was.includes(id) && !entry.checkedByIds?.includes(id)) return entry;
    const checked = entry.checkedByIds ?? [];
    const assigneeIds = was.filter((x) => x !== id);
    const checkedByIds = checked.filter((x) => x !== id);
    // Theirs alone, it stays as they left it, for anyone to pick up
    const done = assigneeIds.length
      ? assigneeIds.every((x) => checkedByIds.includes(x))
      : was.length ? was.every((x) => checked.includes(x)) : entry.done;
    return { ...entry, assigneeIds, checkedByIds, done };
  });
}

function unassignIn<T extends { checklist?: ItemChecklistEntry[] }>(things: T[], id: string): T[] {
  let changed = false;
  const next = things.map((thing) => {
    const checklist = thing.checklist && unassign(thing.checklist, id);
    if (checklist === thing.checklist) return thing;
    changed = true;
    return { ...thing, checklist };
  });
  return changed ? next : things;
}

/** The trip without them, their ranks and their to-dos. What they added to the plan stays. */
export function withoutMember(trip: Trip, id: string): Trip {
  const member = trip.members.find((m) => m.id === id);
  if (!member) return trip;
  const { memberUids } = trip as Shared;
  const theirs = Object.keys(trip.tiers ?? {}).filter((key) => key.startsWith(id + " "));
  const checklist = unassign(trip.details?.checklist ?? [], id);
  return {
    ...trip,
    members: trip.members.filter((m) => m.id !== id),
    items: unassignIn(trip.items, id),
    savedPlaces: unassignIn(trip.savedPlaces, id),
    ...(trip.details && checklist !== trip.details.checklist ? { details: { ...trip.details, checklist } } : {}),
    ...(theirs.length
      ? { tiers: Object.fromEntries(Object.entries(trip.tiers!).filter(([key]) => !theirs.includes(key))) }
      : {}),
    ...(memberUids && member.uid ? { memberUids: memberUids.filter((uid) => uid !== member.uid) } : {}),
  } as Trip;
}

export function withRole(trip: Trip, id: string, role: Exclude<MemberRole, "owner">): Trip {
  return { ...trip, members: trip.members.map((m) => (m.id === id && m.role !== "owner" ? { ...m, role } : m)) };
}

/** Whether their account can open the trip, rather than only being named in it */
export function hasAccess(trip: Trip, member: TripMember): boolean {
  const { memberUids } = trip as Shared;
  return memberUids ? Boolean(member.uid && memberUids.includes(member.uid)) : Boolean(trip.syncKey);
}

/** Hands the trip over. Whoever had it stays on as an editor. */
export function withOwner(trip: Trip, id: string): Trip {
  const next = trip.members.find((m) => m.id === id);
  if (!next) return trip;
  return {
    ...trip,
    members: trip.members.map((m) =>
      m.id === id ? { ...m, role: "owner" } : m.role === "owner" ? { ...m, role: "editor" } : m
    ),
    ...((trip as Shared).ownerUid && next.uid ? { ownerUid: next.uid } : {}),
  } as Trip;
}

/** Who takes over when the owner leaves: an editor if there is one. Null if nobody else can open the trip. */
export function nextOwner(trip: Trip, leavingId: string): TripMember | null {
  const { memberUids } = trip as Shared;
  const others = trip.members.filter((m) => m.id !== leavingId && (!memberUids || hasAccess(trip, m)));
  return others.find((m) => m.role === "editor") ?? others[0] ?? null;
}
