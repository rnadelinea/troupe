import assert from "node:assert/strict";
import { test } from "node:test";
import { SEED_TRIPS } from "@/data/seed";
import { hasAccess, newInviteCode, nextOwner, withoutMember, withOwner, withRole } from "@/lib/members";
import { unclaimedRankers, withFormerRanks } from "@/lib/place-tiers";
import type { Trip, TripMember } from "@/types/trip";

const person = (id: string, role: TripMember["role"], uid?: string): TripMember =>
  ({ id, role, uid, name: id, initials: "X", color: "#000", email: "", joinedAt: "" });
const entry = (assigneeIds: string[], checkedByIds: string[]) =>
  ({ id: "c", text: "Pack", done: false, assigneeIds, checkedByIds, addedBy: "a" });
const trip = {
  ...SEED_TRIPS[0],
  ownerUid: "ua",
  memberUids: ["ua", "ub", "uc"],
  members: [person("a", "owner", "ua"), person("v", "viewer", "uc"), person("b", "editor", "ub"), person("ghost", "editor")],
  tiers: { "b [x]": "S", "a [x]": "A", "bb [x]": "B" },
  details: { ...SEED_TRIPS[0].details, checklist: [entry(["a", "b"], ["a"])] },
} as Trip & { ownerUid: string; memberUids: string[] };

test("removing someone takes their access, ranks and to-dos, and nothing else", () => {
  const next = withoutMember(trip, "b") as typeof trip;
  assert.deepEqual(next.members.map((m) => m.id), ["a", "v", "ghost"]);
  assert.deepEqual(next.memberUids, ["ua", "uc"]);
  assert.deepEqual(next.tiers, { "a [x]": "A", "bb [x]": "B" });
  assert.deepEqual(next.details.checklist[0].assigneeIds, ["a"]);
  assert.equal(next.details.checklist[0].done, true);
  assert.equal(next.items.length, trip.items.length);
  assert.equal(withoutMember(trip, "nobody"), trip);
});

test("a to-do that was only theirs keeps whether it was done", () => {
  for (const checked of [[], ["b"]]) {
    const one = { ...trip, details: { ...trip.details, checklist: [entry(["b"], checked)] } };
    const left = withoutMember(one, "b").details.checklist[0];
    assert.deepEqual([left.assigneeIds, left.done], [[], checked.length > 0]);
  }
});

test("a handover leaves exactly one owner", () => {
  const next = withOwner(trip, "b") as typeof trip;
  assert.deepEqual(next.members.filter((m) => m.role === "owner").map((m) => m.id), ["b"]);
  assert.equal(next.members[0].role, "editor");
  assert.equal(next.ownerUid, "ub");
  assert.equal(withRole(trip, "a", "viewer").members[0].role, "owner");
});

test("only someone who can open the trip takes it over, editors first", () => {
  assert.equal(nextOwner(trip, "a")?.id, "b");
  assert.equal(nextOwner(withoutMember(trip, "b"), "a")?.id, "v");
  assert.equal(nextOwner(withoutMember(withoutMember(trip, "b"), "v"), "a"), null);
  assert.equal(hasAccess(trip, trip.members[3]), false);
});

test("invite codes fit the database's limits and don't repeat", () => {
  assert.match(newInviteCode(), /^TROUPE-[A-Z2-7]{12}$/);
  assert.notEqual(newInviteCode(), newInviteCode());
});

test("ranks from before signing in follow the same person, and nobody else", () => {
  const named = (id: string, name: string, uid?: string) => ({ ...person(id, "editor", uid), name });
  const before = {
    ...trip,
    members: [named("new", "Dee", "u1"), named("old", " dee "), named("bo", "Bo")],
    tiers: { "old [x]": "S", "old [y]": "A", "new [y]": "D", "bo [x]": "C" },
  } as Trip;
  assert.deepEqual(withFormerRanks(before, "new").tiers, { "new [x]": "S", "new [y]": "D", "bo [x]": "C" });
  // Under another name they're offered, not taken
  assert.deepEqual(unclaimedRankers(before, "new").map((m) => m.id), ["old", "bo"]);
  // Two people signed in with that name, or not signed in at all: left alone
  const two = { ...before, members: [...before.members, named("other", "Dee", "u2")] };
  assert.equal(withFormerRanks(two, "new"), two);
  assert.equal(withFormerRanks(before, "bo"), before);
  // Once moved, opening the trip again changes nothing
  const after = withFormerRanks(before, "new");
  assert.equal(withFormerRanks(after, "new"), after);
});
