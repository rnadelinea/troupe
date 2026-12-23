import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { backupTrips } from "../scripts/backup-trips.mjs";

test("shared trips are copied by day, and only old days are dropped", () => {
  const base = mkdtempSync(join(tmpdir(), "troupe-backup-"));
  const dir = join(base, "live");
  const into = join(base, "copies");
  try {
    mkdirSync(join(dir, "photos"), { recursive: true });
    backupTrips(dir, into);
    assert.throws(() => readdirSync(into), "nothing to copy, nothing made");

    writeFileSync(join(dir, "photos", "one"), "photo");
    for (let day = 1; day <= 20; day++) {
      writeFileSync(join(dir, "a.json"), `trip on day ${day}`);
      backupTrips(dir, into, new Date(2027, 0, day, 9));
      if (day === 1) mkdirSync(join(into, "2027-01-01_0900-before-update"));
    }
    const days = readdirSync(into).filter((name) => /^\d{4}-\d{2}-\d{2}$/.test(name));
    assert.deepEqual([days.length, days[0], days.at(-1)], [14, "2027-01-07", "2027-01-20"]);
    assert.ok(readdirSync(into).includes("2027-01-01_0900-before-update"));
    assert.equal(readFileSync(join(into, "2027-01-19", "a.json"), "utf8"), "trip on day 19");
    assert.equal(readFileSync(join(into, "photos", "one"), "utf8"), "photo");

    // Later the same day, today's copy catches up. A trip deleted since then stays in it
    writeFileSync(join(dir, "b.json"), "another trip");
    rmSync(join(dir, "a.json"));
    backupTrips(dir, into, new Date(2027, 0, 20, 18));
    assert.deepEqual(readdirSync(join(into, "2027-01-20")).sort(), ["a.json", "b.json"]);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
