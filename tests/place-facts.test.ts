/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { getItemIssues } from "@/lib/day-plan";
import { placeDateIssue, placeFacts } from "@/lib/place-facts";
import { appFacts } from "../scripts/place-facts.mjs";
import "./all-details.mjs";

test("confirmed facts show only on the days they were confirmed for", () => {
  const feb = placeFacts("Tofuku-ji", "Kyoto", ["2027-02-03"]);
  assert.equal(feb?.hours, "9:00–16:00");
  assert.equal(feb?.lastEntry, "15:30");
  assert.deepEqual(feb?.prices[0], { amount: 600, currency: "JPY", covers: "Adult, Tsutenkyo bridge" });
  assert.equal(placeFacts("Tofuku-ji", "Kyoto", ["2027-07-03"])?.hours, undefined);
  assert.equal(placeFacts("Tofuku-ji", "Osaka", ["2027-02-03"]), null);
  assert.equal(placeFacts("Nowhere at all", undefined, ["2027-02-03"]), null);
});
test("a weekly closing day warns on that weekday only", () => {
  assert.match(placeDateIssue(null, "Nintendo Museum", "Kyoto", "2027-02-02"), /closed on Tuesdays/);
  assert.equal(placeDateIssue(null, "Nintendo Museum", "Kyoto", "2027-02-03"), "");
});
test("the app's copy is up to date and leaves the evidence out", () => {
  const file = readFileSync("data/place-facts.app.json", "utf8");
  assert.equal(file.replace(/\r\n/g, "\n"), appFacts());
  assert.doesNotMatch(file, /"quote"|researched_by|checked_by/);
});

test("a stop warns about closing days and last entry", () => {
  const trip = { savedPlaces: [], days: [], members: [] } as any;
  const stop = (title: string, startMinutes: number) =>
    ({ id: "x", title, category: "sight", startMinutes, durationMinutes: 60, location: { auto: { address: "", city: "Kyoto", lat: 0, lng: 0 } } }) as any;
  const day = (date: string) => ({ id: "d", date, city: "Kyoto" }) as any;
  assert.ok(getItemIssues(trip, day("2027-02-02"), stop("Nintendo Museum", 660)).some((i) => /closed on Tuesdays/.test(i)));
  assert.ok(getItemIssues(trip, day("2027-02-03"), stop("Tofuku-ji", 945)).some((i) => /Last entry/.test(i)));
  assert.deepEqual(getItemIssues(trip, day("2027-02-03"), stop("Tofuku-ji", 600)), []);
  assert.ok(getItemIssues(trip, day("2027-02-13"), stop("Nijo Castle", 1260)).some((i) => /Last entry is 16:00/.test(i)));
  assert.ok(getItemIssues(trip, day("2027-02-13"), stop("Nijo Castle", 420)).some((i) => /Opens at/.test(i)));
});
