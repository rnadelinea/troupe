import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_DATA_URL_CHARS } from "@/lib/image-validation";
import { safeUrl } from "@/lib/safe-url";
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
  activityLog: [{ tripId: "old", code: "TROUPE-LIVE1234" }],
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
  assert.equal(trip.activityLog[0].code, undefined);
  assert.equal(photos.length, 1);
  assert.equal(photos[0].attachment, trip.items[0].attachments?.[0]);
  assert.equal(photos[0].attachment.cloud, undefined);
  assert.equal(photos[0].attachment.mimeType, "image/jpeg");
  assert.equal(photos[0].attachment.sizeBytes, 1);
  assert.equal(photos[0].attachment.width, 1);
  assert.equal(photos[0].attachment.height, 1);
  assert.equal(photos[0].attachment.label, "Photo");
  assert.ok(!JSON.stringify(trip).includes("data:image"));
});

test("a file that isn’t a trip is refused", () => {
  const trip = JSON.parse(file);
  const odd = [{ items: "x" }, { items: [null] }, { savedPlaces: {} }, { details: { links: "x" } }, { details: [] }];
  for (const bad of ["{}", "null", "not json", ...odd.map((part) => JSON.stringify({ ...trip, ...part }))]) {
    assert.throws(() => readTripFile(bad, { uid: null, email: null }));
  }
});

test("an imported trip has a link nobody can guess, and none that run code", () => {
  const { trip } = readTripFile(JSON.stringify({
    ...JSON.parse(file),
    items: [
      { id: "i", klookUrl: " JavaScript:alert(1)" },
      { id: "j", klookUrl: "https://www.klook.com/activity/1/" },
      { id: "k", klookUrl: "java\nscript:alert(1)" },
      { id: "l", klookUrl: "file:///etc/passwd" },
      { id: "m", klookUrl: "vbscript:msgbox(1)" },
    ],
  }), { uid: "me", email: null });
  assert.match(trip.inviteCode, /^TROUPE-[A-Z2-7]{12}$/);
  assert.equal(trip.items[0].klookUrl, undefined);
  assert.equal(trip.items[1].klookUrl, "https://www.klook.com/activity/1/");
  assert.equal(trip.items[2].klookUrl, undefined);
  assert.equal(trip.items[3].klookUrl, undefined);
  assert.equal(trip.items[4].klookUrl, undefined);
});

test("invalid imported photos are rejected and localDataUrl is always stripped", () => {
  const huge = `data:image/jpeg;base64,${"A".repeat(MAX_DATA_URL_CHARS + 1)}`;
  const { trip, photos } = readTripFile(JSON.stringify({
    ...JSON.parse(file),
    items: [{
      id: "i",
      attachments: [
        { id: "svg-1", localDataUrl: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" },
        { id: "big-1", localDataUrl: huge },
        { id: "../bad-id", localDataUrl: "data:image/jpeg;base64,AA==" },
        { localDataUrl: "data:image/png;base64,AA==", id: "ok-order", label: "  Ticket  ", width: 99999, height: -5 },
      ],
    }],
  }), { uid: "me", email: null });
  assert.equal(photos.length, 1);
  assert.equal(photos[0].attachment.id, "ok-order");
  assert.equal(photos[0].attachment.mimeType, "image/png");
  assert.equal(photos[0].attachment.label, "Ticket");
  assert.equal(photos[0].attachment.width, 4096);
  assert.equal(photos[0].attachment.height, 1);
  assert.equal(photos[0].attachment.uploadedBy, "Imported");
  assert.ok(Date.parse(photos[0].attachment.uploadedAt) > 0);
  assert.equal(photos[0].attachment, trip.items[0].attachments?.[3]);
  assert.ok(!JSON.stringify(trip).includes("localDataUrl"));
  assert.ok(!JSON.stringify(trip).includes("data:image"));
});

test("imported photos reject uppercase data URLs, malformed base64 padding, and extended-year dates", () => {
  const { photos } = readTripFile(JSON.stringify({
    ...JSON.parse(file),
    items: [{
      id: "i",
      attachments: [
        { id: "upper-scheme", localDataUrl: "DATA:image/jpeg;base64,AA==" },
        { id: "upper-mime", localDataUrl: "data:IMAGE/JPEG;base64,AA==" },
        { id: "upper-b64", localDataUrl: "data:image/jpeg;BASE64,AA==" },
        { id: "bad-pad-1", localDataUrl: "data:image/jpeg;base64,AA=" },
        { id: "bad-pad-2", localDataUrl: "data:image/jpeg;base64,AAAA==" },
        { id: "neg-year", localDataUrl: "data:image/jpeg;base64,AA==", uploadedAt: "-002027-01-01" },
        { id: "pos-year", localDataUrl: "data:image/jpeg;base64,AA==", uploadedAt: "+010000-01-01" },
      ],
    }],
  }), { uid: "me", email: null });
  assert.deepEqual(photos.map((p) => p.attachment.id), ["neg-year", "pos-year"]);
  for (const photo of photos) {
    assert.match(photo.attachment.uploadedAt, /^\d{4}-\d{2}-\d{2}T/);
    assert.ok(!photo.attachment.uploadedAt.includes("002027"));
    assert.ok(!photo.attachment.uploadedAt.includes("010000"));
  }
});

test("only web links are opened", () => {
  assert.equal(safeUrl(" https://a.test/x "), "https://a.test/x");
  for (const bad of ["javascript:alert(1)", "java\nscript:alert(1)", "javascript://instagram.com/p/ABCdef12345", "data:text/html,x", "a.test", "", undefined]) {
    assert.equal(safeUrl(bad), undefined);
  }
});

test("a saved trip file opens again, photos and all, without leaking invite codes", async () => {
  const { trip } = readTripFile(file, { uid: "me", email: null });
  trip.items[0].attachments = [{ id: "img-1", mimeType: "image/jpeg", cloud: true } as never];
  trip.activityLog = [{ id: "ev-1", tripId: trip.id, actorId: "a", actionType: "member_invited", code: "TROUPE-SECRET1234", summary: "Joined", createdAt: "2027-01-01T00:00:00.000Z" }];
  const { text, missing } = await writeTripFile(trip, async (photo) => (photo.cloud ? "data:image/jpeg;base64,AA==" : null));
  assert.equal(missing, 0);
  assert.ok(!/ownerUid|memberUids|inviteCode|"uid"|"code"|TROUPE-SECRET1234/.test(text));
  const again = readTripFile(text, { uid: "you", email: null });
  assert.equal(again.photos.length, 1);
  assert.equal(again.trip.title, trip.title);
  assert.equal(again.trip.members[0].uid, "you");
  assert.equal(again.trip.activityLog[0].code, undefined);
});
