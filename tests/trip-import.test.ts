import assert from "node:assert/strict";
import { test } from "node:test";
import { readTripFile, writeTripFile } from "@/lib/trip-import";

const file = JSON.stringify({
  title: "Japan", startDate: "2027-01-01", endDate: "2027-01-02", summaryCurrency: "PHP",
  id: "", inviteCode: "TROUPE-OLD", syncKey: "secret",
  members: [
    { id: "a", name: "Ann", role: "owner", uid: "someone-else" },
    { id: "b", name: "Ben", role: "editor" },
  ],
  days: [{ id: "d1" }],
  items: [{ id: "i", attachments: [{ id: "img-1", cloud: true, localDataUrl: "data:image/jpeg;base64,AA==" }] }],
  activityLog: [{ tripId: "old" }],
});

test("an imported trip belongs to whoever opened the file", () => {
  const { trip, memberId, photos } = readTripFile(file, { uid: "me", email: "ann@example.com" });
  const saved = trip as typeof trip & { ownerUid: string; memberUids: string[]; syncKey?: string };
  assert.equal(saved.ownerUid, "me");
  assert.deepEqual(saved.memberUids, ["me"]);
  assert.equal(memberId, "a");
  assert.equal(trip.members[0].uid, "me");
  assert.equal(trip.members[1].uid, undefined);
  assert.equal(saved.syncKey, undefined);
  assert.notEqual(trip.inviteCode, "TROUPE-OLD");
  assert.equal(trip.activityLog[0].tripId, trip.id);
  assert.equal(photos.length, 1);
  assert.equal(photos[0].attachment, trip.items[0].attachments?.[0]);
  assert.equal(photos[0].attachment.cloud, undefined);
  assert.ok(!JSON.stringify(trip).includes("data:image"));
});

test("a file that isn’t a trip is refused", () => {
  for (const bad of ["{}", "null", "not json"]) {
    assert.throws(() => readTripFile(bad, { uid: null, email: null }));
  }
});

test("a saved trip file opens again, photos and all", async () => {
  const { trip } = readTripFile(file, { uid: "me", email: null });
  trip.items[0].attachments = [{ id: "img-1", mimeType: "image/jpeg", cloud: true } as never];
  const { text, missing } = await writeTripFile(trip, async (photo) => (photo.cloud ? "data:image/jpeg;base64,AA==" : null));
  assert.equal(missing, 0);
  assert.ok(!/ownerUid|memberUids|inviteCode|"uid"/.test(text));
  const again = readTripFile(text, { uid: "you", email: null });
  assert.equal(again.photos.length, 1);
  assert.equal(again.trip.title, trip.title);
  assert.equal(again.trip.members[0].uid, "you");
});
