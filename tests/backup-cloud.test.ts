import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { readTripFile } from "@/lib/trip-import";
import { outsideGit, photosIn, plainFields, saveBackup, tripFile } from "../scripts/backup-cloud-trips.mjs";

const webp = Buffer.from("RIFF\x04\x00\x00\x00WEBPdata", "latin1");
const photo = (id: string, cloud?: true) => ({
  id, label: "Ticket", mimeType: "image/webp", width: 1, height: 1, sizeBytes: 16, uploadedBy: "m1", uploadedAt: "", ...(cloud && { cloud }),
});
const trip = () => ({
  id: "trip-a", title: "Japan / 冬", startDate: "2027-01-31", endDate: "2027-02-01", summaryCurrency: "PHP",
  ownerUid: "google-1", memberUids: ["google-1"], inviteCode: "SECRET1", updatedByUid: "google-1",
  members: [{ id: "m1", name: "Ana", role: "owner", uid: "google-1", email: "ana@example.com" }],
  days: [{ id: "d1", date: "2027-01-31" }],
  savedPlaces: [{ id: "p1", name: "Shrine", attachments: [photo("img-1", true)] }],
  items: [], placeLists: [], travelSegments: {}, activityLog: [],
  details: { flights: [], links: [], generalNotes: "Bring coats", checklist: [], bookingScreenshots: [photo("img-2")] },
});
async function inFolder(run: (into: string) => Promise<void>) {
  const into = mkdtempSync(join(tmpdir(), "troupe-backup-"));
  try { await run(into); } finally { rmSync(into, { recursive: true, force: true }); }
}

test("what Firestore sends becomes the trip as the app knows it", () => {
  assert.deepEqual(plainFields({
    title: { stringValue: "A" }, n: { integerValue: "5" }, lat: { doubleValue: 34.5 }, done: { booleanValue: false }, none: { nullValue: null },
    list: { arrayValue: { values: [{ mapValue: { fields: { x: { stringValue: "y" } } } }] } }, empty: { arrayValue: {} }, map: { mapValue: {} },
  }), { title: "A", n: 5, lat: 34.5, done: false, none: null, list: [{ x: "y" }], empty: [], map: {} });
});

test("a backed up trip comes back through the app's own import, photos included", () => inFolder(async (into) => {
  const asked: string[] = [];
  const photoOf = async (id: string, p: { id: string }) => { asked.push(`${id}/${p.id}`); return webp; };
  const done = await saveBackup({ trips: [trip()], photoOf, into, now: new Date(2027, 0, 5) });
  assert.deepEqual(done, { day: "2027-01-05", trips: 1, added: 2, problems: [] });
  if (process.platform !== "win32") assert.equal(statSync(join(into, "2027-01-05", "trip-a.json")).mode & 0o077, 0);
  await saveBackup({ trips: [trip()], photoOf, into, now: new Date(2027, 0, 6) });
  assert.equal(asked.length, 2, "photos are only fetched once");

  const file = tripFile(into, "2027-01-05", "trip-a");
  assert.equal(file.missing, 0);
  assert.doesNotMatch(file.text, /google-1|SECRET1/);
  const back = readTripFile(file.text, { uid: "google-1", email: "ana@example.com" });
  assert.notEqual(back.trip.id, "trip-a");
  assert.equal(back.trip.title, trip().title);
  assert.equal(back.trip.details.generalNotes, "Bring coats");
  assert.deepEqual(back.trip.days, trip().days);
  assert.deepEqual(back.photos.map((p) => p.attachment.id).sort(), ["img-1", "img-2"]);
  assert.deepEqual(Buffer.from(back.photos[0].dataUrl.split(",")[1], "base64"), webp);
}));

test("only a complete backup drops old days, and an empty answer saves nothing", () => inFolder(async (into) => {
  for (let day = 1; day <= 14; day++) mkdirSync(join(into, `2027-01-${String(day).padStart(2, "0")}`));
  mkdirSync(join(into, "my own notes"));
  const days = () => readdirSync(into).filter((name) => name.startsWith("2027"));
  await assert.rejects(saveBackup({ trips: [], photoOf: async () => webp, into, now: new Date(2027, 0, 15) }));
  assert.equal(days().length, 14);

  const bad = await saveBackup({ trips: [trip()], photoOf: async () => Buffer.from("<html>"), into, now: new Date(2027, 0, 15) });
  assert.equal(bad.problems.length, 2);
  assert.equal(days().length, 15);
  assert.ok(!existsSync(join(into, "photos", "trip-a", "img-1.webp")));
  assert.equal(tripFile(into, "2027-01-15", "trip-a").missing, 2);

  await saveBackup({ trips: [trip()], photoOf: async () => webp, into, now: new Date(2027, 0, 15) });
  assert.equal(days().length, 14);
  assert.equal(days().sort()[0], "2027-01-02");
  assert.ok(existsSync(join(into, "my own notes")));
}));

test("ids can't lead to another folder, and backups stay out of git", () => inFolder(async (into) => {
  const odd = { ...trip(), id: "../../x" };
  assert.equal((await saveBackup({ trips: [odd], photoOf: async () => webp, into })).problems.length, 1);
  assert.throws(() => tripFile(into, "2027-01-15", "../x"));
  assert.equal(photosIn(trip()).length, 2);
  assert.equal(outsideGit(join(into, "not", "made", "yet")), true);
  assert.equal(outsideGit(fileURLToPath(new URL("../docs", import.meta.url))), false);
  assert.ok(readFileSync(new URL("../.gitignore", import.meta.url), "utf8").includes(".env*.local"));
}));
