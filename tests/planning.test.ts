import assert from "node:assert/strict";
import { test } from "node:test";
import { getItemIssues, lastTrainTimes, planDelay } from "@/lib/day-plan";
import { buildTripCalendar } from "@/lib/export-calendar";
import { buildReelFeed, parseReel } from "@/lib/reels";
import { placeInOrder } from "@/lib/reorder";
import { wallClock, zonedInstant } from "@/lib/timezones";
import type { ItineraryItem, Trip } from "@/types/trip";

const none = { auto: null, manual: null, isOverridden: false, source: "manual" as const };
const stop = (id: string, dayId: string, startMinutes: number, extra = {}): ItineraryItem => ({
  id, dayId, title: id, category: "sight", startMinutes, durationMinutes: 60,
  notes: "", location: none, budget: none, addedBy: "u", updatedAt: "", ...extra,
});
const flight = (date: string, departTime: string, arriveTime: string, fromCode: string, toCode: string) => ({
  id: date, label: "", airline: "Cebu Pacific", flightNumber: "5J 1", fromCode, toCode,
  date, departTime, arriveTime, addedBy: "u", addedAt: "",
});
const day = (id: string, date: string, extra = {}) => ({ id, dayNumber: 1, date, city: "Kyoto", ...extra });
const trip = (over: Partial<Trip>): Trip => ({
  id: "t", title: "T", startDate: "2027-01-31", endDate: "2027-02-10", summaryCurrency: "PHP",
  inviteCode: "TROUPE-X", members: [], days: [], placeLists: [], savedPlaces: [], items: [],
  travelSegments: {}, activityLog: [],
  details: {
    flights: [
      flight("2027-01-31", "07:35", "12:35", "MNL", "NGO"),
      flight("2027-02-10", "14:05", "17:55", "NGO", "MNL"),
    ],
    links: [], generalNotes: "", checklist: [],
  },
  ...over,
});

test("flights block the hours before landing and after departing", () => {
  const t = trip({});
  const [first, last] = [day("a", "2027-01-31"), day("b", "2027-02-10")];
  assert.deepEqual(getItemIssues(t, first, stop("x", "a", 600)), ["Flight lands at 12:35"]);
  assert.deepEqual(getItemIssues(t, first, stop("x", "a", 840)), []);
  assert.deepEqual(getItemIssues(t, last, stop("x", "b", 540)), []);
  assert.deepEqual(getItemIssues(t, last, stop("x", "b", 800)), ["Flight departs at 14:05"]);
  assert.deepEqual(getItemIssues(t, last, stop("x", "b", 800, { category: "transit" })), []);
});

test("a last train after midnight belongs to the evening before", () => {
  const last = { time: "00:10", walkMinutes: 15 };
  assert.deepEqual(lastTrainTimes(last), { train: 1450, leave: 1435, leaveLabel: "23:55" });
  const d = day("a", "2027-02-03", { lastTrain: last });
  assert.deepEqual(getItemIssues(trip({}), d, stop("x", "a", 1320)), []);
  assert.equal(getItemIssues(trip({}), d, stop("x", "a", 1390)).length, 1);
});

test("running late moves what's ahead, keeps pins and flags clashes", () => {
  const d = day("a", "2027-02-03");
  const t = trip({
    days: [d],
    items: [stop("past", "a", 540), stop("next", "a", 660), stop("pinned", "a", 750), stop("late", "a", 1410)],
  });
  const rows = planDelay(t, d, 45, new Set(["pinned"]), 600);
  assert.deepEqual(rows.map((r) => [r.item.id, r.startMinutes, r.moved]), [
    ["next", 705, true], ["pinned", 750, false], ["late", 1410, false],
  ]);
  assert.match(rows[0].issue, /Overlaps pinned/);
  assert.match(rows[2].issue, /midnight/);
  assert.equal(planDelay(t, d, 15, new Set(), null).length, 4);
});

test("time zones round-trip, daylight saving included", () => {
  assert.equal(zonedInstant("2027-02-03", 540, "Asia/Tokyo").toISOString(), "2027-02-03T00:00:00.000Z");
  for (const date of ["2027-01-10", "2027-07-10"]) {
    const at = zonedInstant(date, 600, "America/New_York");
    assert.deepEqual(wallClock(at, "America/New_York"), { date, minutes: 600 });
  }
});

test("the calendar file uses local zones, escapes text and folds lines", () => {
  const d = day("a", "2027-02-03", { lastTrain: { time: "21:39", walkMinutes: 15 } });
  const t = trip({
    days: [d],
    items: [stop("Lanterns, 3,000 of them", "a", 1080, { notes: "é".repeat(80) }), stop("Hotel", "a", 0, { isAllDay: true })],
  });
  const ics = buildTripCalendar(t, { includeNotes: true, includeFlights: true }, new Date(0));
  assert.match(ics, /DTSTART:20270203T090000Z/);
  assert.match(ics, /SUMMARY:Lanterns\\, 3\\,000 of them/);
  assert.match(ics, /DTSTART;VALUE=DATE:20270203\r\nDTEND;VALUE=DATE:20270204/);
  assert.match(ics, /DTSTART:20270203T122400Z[\s\S]*TRIGGER:-PT15M/);
  // 07:35 in Manila, landing 12:35 in Nagoya
  assert.match(ics, /DTSTART:20270130T233500Z\r\nDTEND:20270131T033500Z/);
  for (const line of ics.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75);
  assert.doesNotMatch(buildTripCalendar(t, { includeNotes: false, includeFlights: false }), /5J|é/);
});

test("only real video links count as reels", () => {
  assert.equal(parseReel("https://www.instagram.com/reel/DgutbPQh4d3/?igsh=x")?.id, "ig-DgutbPQh4d3");
  assert.equal(parseReel("https://www.tiktok.com/@a/video/7234567890123456789")?.id, "tt-7234567890123456789");
  assert.equal(parseReel("https://youtu.be/zKqlAPLrpx0")?.id, "yt-zKqlAPLrpx0");
  assert.equal(parseReel("https://www.youtube.com/watch?v=zKqlAPLrpx0")?.id, "yt-zKqlAPLrpx0");
  for (const bad of ["javascript:alert(1)", "https://evil.com/instagram.com/p/DgutbPQh4d3", "https://www.instagram.com/reel/japan-autumn-kyoto-hidden-cafes/", "nope"])
    assert.equal(parseReel(bad), null, bad);
});

test("the group's links lead the feed and guide reels follow the route", () => {
  const link = { id: "1", url: "https://www.instagram.com/p/DgutbPQh4d3/", title: "Ours", tag: "reel" as const, addedBy: "u", addedAt: "" };
  const feed = buildReelFeed([link], ["Osaka", "Kyoto"]);
  assert.equal(feed[0].title, "Ours");
  assert.equal(feed[0].guides[0].name, "Ryozen Gokoku Shrine");
  assert.ok(!feed.some((c) => c.guides.some((g) => g.city === "Takayama")));
  assert.equal(new Set(feed.map((c) => c.id)).size, feed.length);
  assert.deepEqual(buildReelFeed([], ["Hanoi"]), []);
});

test("a stop dropped in order follows the one before and only moves what's in the way", () => {
  const t = trip({});
  const others = [
    stop("a", "d", 540),
    stop("b", "d", 600),
    stop("train", "d", 700, { category: "transit" }),
    stop("c", "d", 1000),
  ];
  // First: before the day starts, or in the first stop's place when that is too early
  assert.deepEqual(placeInOrder(t, others, 0, 60), { start: 480, pushed: new Map() });
  assert.equal(placeInOrder(t, others, 0, 180)!.start, 540);
  // Between two that touch: the next moves along, the train never does
  assert.deepEqual(placeInOrder(t, others, 1, 60), { start: 600, pushed: new Map([["b", 660]]) });
  // Before a train there is no waiting for it
  assert.deepEqual(placeInOrder(t, others, 2, 60), { start: 640, pushed: new Map() });
  assert.deepEqual(placeInOrder(t, others, 4, 60), { start: 1065, pushed: new Map() });
  assert.equal(placeInOrder(t, [], 0, 60), null);
});
