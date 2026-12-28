import assert from "node:assert/strict";
import { test } from "node:test";
import { flightStops, shiftFlight, withoutAirport, nextStart, nightsOf, nightsUntil, usualCheckIn, withDates, withNights, withTimedStays } from "@/lib/bookings";
import { formatMinutesToTime as clock } from "@/lib/travel";
import { getItemIssues, lastTrainTimes, planDelay, changeWait, leaveAt, leaveLabel, nextRideStart, tightTransfer, walkTo } from "@/lib/day-plan";
import { buildTripCalendar } from "@/lib/export-calendar";
import { buildReelFeed, parseReel, plainReelTitle, reelApp, titleFromCaption } from "@/lib/reels";
import { dayRoute, formatKm, matchByName, rideEnds, spotOf } from "@/lib/day-route";
import { sharedLoves, withRank } from "@/lib/place-tiers";
import { cityFirst, resolveCityMeta } from "@/lib/city-catalog";
import { SEED_TRIPS, isUntouchedSample, sampleTrips } from "@/data/seed";
import { withFlightStops } from "@/lib/bookings";
import { rideFacts, rideRoute } from "@/lib/ride";
import { placeInOrder } from "@/lib/reorder";
import { computeTripMetrics } from "@/lib/trip-helpers";
import { tripRoute, withRoute } from "@/lib/trip-route";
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
  assert.deepEqual(getItemIssues(t, last, stop("x", "b", 800)), ["Be at NGO by 11:05"]);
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
  const links = {
    "https://www.facebook.com/reel/3786848554824562?mibextid=x": "fb-3786848554824562",
    "https://m.facebook.com/watch/?v=10153231379946729": "fb-10153231379946729",
    "https://www.facebook.com/facebook/videos/10153231379946729/": "fb-10153231379946729",
    "https://www.facebook.com/facebook/videos/a-title/10153231379946729/": "fb-10153231379946729",
    "https://www.facebook.com/share/r/1ABCdefGhi/?mibextid=x": "fb-1ABCdefGhi",
    "https://www.facebook.com/share/v/1ABCdefGhi/": "fb-1ABCdefGhi",
    "https://www.facebook.com/share/1ABCdefGhi/": "fb-1ABCdefGhi",
    "https://fb.watch/abcDEF1234/": "fb-abcDEF1234",
    "https://www.instagram.com/share/reel/BAabcdEFG12": "ig-BAabcdEFG12",
  };
  for (const [url, id] of Object.entries(links)) assert.equal(parseReel(url)?.id, id, url);
  for (const bad of ["https://www.facebook.com/visitkyoto/", "https://www.facebook.com/share/p/1ABCdefGhi/", "https://www.facebook.com/watch/", "https://evil.com/facebook.com/reel/3786848554824562"])
    assert.equal(parseReel(bad), null, bad);
  for (const bad of ["javascript:alert(1)", "https://evil.com/instagram.com/p/DgutbPQh4d3", "https://www.instagram.com/reel/japan-autumn-kyoto-hidden-cafes/", "nope"])
    assert.equal(parseReel(bad), null, bad);
});

test("a caption's first real line becomes the title", () => {
  const titles: Array<[string, string]> = [
    ["The Best ¥300 in Kyoto — \n\n¥300. One gate.", "The Best ¥300 in Kyoto"],
    ["📍 Location:\nHozenji Yokocho, Osaka #osaka", "Hozenji Yokocho, Osaka"],
    ["#japan #京都\n.\n京都の雪景色", "京都の雪景色"],
    ["The difference 1 hour makes. Finally getting to walk through the famous Shinto Shrine in Kyoto.", "The difference 1 hour makes."],
    ["Kyoto by the sea snowy edition with many more words than will ever fit in a title", "Kyoto by the sea snowy edition with many more words than will ever…"],
    ["#fyp #japan", ""],
    ["", ""],
  ];
  for (const [caption, title] of titles) assert.equal(titleFromCaption(caption), title);
  assert.ok(titleFromCaption("🍁".repeat(3) + "あ".repeat(200)).length <= 75);
});

test("a reel without a title of its own says where it's from", () => {
  assert.equal(plainReelTitle("https://www.tiktok.com/@kayg.fit/video/7498855915282615582"), "TikTok by @kayg.fit");
  assert.equal(plainReelTitle("https://www.tiktok.com/@/video/7498855915282615582"), "TikTok");
  assert.equal(reelApp("https://www.facebook.com/reel/1037759189031367"), "Facebook video");
  assert.equal(reelApp("https://example.com/"), "Reel");
  assert.equal(plainReelTitle("https://www.instagram.com/reel/DgutbPQh4d3/"), "Instagram reel");
  assert.equal(plainReelTitle("https://fb.watch/abcDEF1234/"), "Facebook video");
});

test("a reel's cover comes from the app it's on", () => {
  assert.equal(parseReel("https://youtu.be/zKqlAPLrpx0")?.coverUrl, "https://i.ytimg.com/vi/zKqlAPLrpx0/hqdefault.jpg");
  assert.equal(parseReel("https://www.instagram.com/reel/DgutbPQh4d3/?igsh=x")?.embedUrl, "https://www.instagram.com/p/DgutbPQh4d3/embed/");
  assert.match(parseReel("https://www.tiktok.com/@a/video/7234567890123456789")?.embedUrl ?? "", /^https:\/\/www\.tiktok\.com\/player\/v1\/7234567890123456789\?/);
  assert.equal(
    parseReel("https://www.facebook.com/reel/3786848554824562?mibextid=x")?.embedUrl,
    "https://www.facebook.com/plugins/video.php?href=https%3A%2F%2Fwww.facebook.com%2Freel%2F3786848554824562&show_text=false"
  );
  // Instagram has only an error for this one
  assert.equal(parseReel("https://www.instagram.com/p/Dg9zymbvg5u/")?.embedUrl, undefined);
  // A shortened link doesn't say which video it is
  assert.equal(parseReel("https://vm.tiktok.com/ZMabc1234/")?.embedUrl, undefined);
  assert.equal(parseReel("https://www.facebook.com/share/r/1ABCdefGhi/")?.embedUrl, undefined);
});

test("the group's links lead the feed and guide reels follow the route", () => {
  const link = { id: "1", url: "https://www.instagram.com/p/DgutbPQh4d3/", title: "Ours", tag: "reel" as const, addedBy: "u", addedAt: "" };
  const feed = buildReelFeed([link], ["Osaka", "Kyoto"]);
  assert.equal(feed[0].title, "Ours");
  assert.equal(feed[0].guides[0].name, "Ryozen Gokoku Shrine");
  const [old] = buildReelFeed([{ ...link, title: "Shared reel" }], [], () => "Maya");
  assert.equal(old.title, "Instagram reel");
  assert.equal(old.sharedBy, "Maya");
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

test("a locked stop keeps its time when others move", () => {
  const others = [stop("a", "d", 540), stop("b", "d", 600, { locked: true }), stop("c", "d", 660)];
  assert.deepEqual(placeInOrder(trip({}), others, 1, 60), { start: 555, pushed: new Map() });
  const d = day("d", "2027-02-03");
  const rows = planDelay(trip({ days: [d], items: others }), d, 30, new Set(), null);
  assert.deepEqual(rows.map((r) => [r.item.id, r.moved]), [["a", true], ["b", false], ["c", true]]);
});

test("flights take their airport time, on the right day", () => {
  const days = [day("z", "2027-01-30"), day("a", "2027-01-31"), day("b", "2027-02-10")];
  const t = trip({ days });
  const titles = (i: number, of = t) => flightStops(of, days[i]).map((e) => `${e.title} ${clock(e.startMinutes)}–${clock((e.startMinutes + e.durationMinutes) % 1440)}`);
  assert.deepEqual(titles(1), [
    "Check in at MNL 04:35–07:35", "Fly MNL to NGO 07:35–12:35", "Immigration and bags at NGO 12:35–13:35",
  ]);
  // Landing back home isn't part of the plan
  assert.deepEqual(titles(2), ["Check in at NGO 11:05–14:05", "Fly NGO to MNL 14:05–17:55"]);
  // A 01:00 flight means being at the airport the evening before
  const early = trip({ days, details: { ...t.details, flights: [flight("2027-01-31", "01:00", "06:00", "MNL", "NGO")] } });
  assert.deepEqual(titles(0, early), ["Check in at MNL 22:00–01:00"]);
  assert.equal(nextStart(t, days[1], null), 855);
  // With only dinner planned, the rest of the day comes before it
  const dinner = stop("d", "z", 1170, { durationMinutes: 90 });
  const planned = trip({ days, items: [dinner], details: { ...t.details, flights: [] } });
  assert.equal(nextStart(planned, days[0], null), 540);
  const more = { ...planned, items: [dinner, stop("m", "z", 540, { durationMinutes: 90 })] };
  assert.equal(nextStart(more, days[0], null), 660);
});

test("a hotel is a check-in and a check-out that move together", () => {
  const days = [day("a", "2027-02-01"), day("b", "2027-02-02"), day("c", "2027-02-03", { transferToCity: "Osaka" }), day("d", "2027-02-04")];
  const hotel = stop("h", "a", 900, { title: "Granbell Hotel (Check-in)", category: "stay", isAllDay: true });
  const t = withTimedStays(trip({ days, items: [hotel, stop("x", "a", 870), stop("train", "c", 570)] }));
  const [checkIn, out] = [t.items.find((i) => i.id === "h")!, t.items.find((i) => i.stay === "out")!];
  assert.deepEqual([checkIn.title, checkIn.startMinutes, checkIn.isAllDay], ["Check in at Granbell Hotel", 930, false]);
  assert.deepEqual([out.title, out.dayId, out.startMinutes], ["Check out of Granbell Hotel", "c", 510]);
  assert.equal(nightsOf(t, checkIn), 2);
  const longer = withNights(t, "h", 3);
  assert.equal(longer.items.filter((i) => i.stay === "out").length, 1);
  assert.equal(nightsOf(longer, checkIn), 3);
  assert.equal(withTimedStays(t), t);
  // The form offers the time the app would pick, and a chosen one is kept
  const busy = trip({ days, items: [stop("x", "a", 870)], details: { ...t.details, flights: [] } });
  assert.equal(usualCheckIn(busy, days[0]), 930);
  const early = withNights({ ...busy, items: [...busy.items, stop("e", "a", 780, { category: "stay" })] }, "e", 1);
  assert.equal(early.items.find((i) => i.id === "e")!.startMinutes, 780);
  // A chosen check-out time stays when only the nights change
  const outOf = (of: Trip) => of.items.find((i) => i.stay === "out")!;
  const chosen = withNights(t, "h", 2, 690);
  assert.deepEqual([outOf(chosen).dayId, outOf(chosen).startMinutes], ["c", 690]);
  assert.deepEqual([outOf(withNights(chosen, "h", 3)).dayId, outOf(withNights(chosen, "h", 3)).startMinutes], ["d", 690]);
});

test("a check-out date becomes nights within the trip", () => {
  const days = [day("a", "2027-01-30"), day("b", "2027-01-31"), day("c", "2027-02-01")];
  assert.deepEqual(["2027-01-31", "2027-02-01"].map((date) => nightsUntil(days, 0, date)), [1, 2]);
  assert.deepEqual(["2027-01-29", "2027-03-01"].map((date) => nightsUntil(days, 0, date)), [1, 2]);
  assert.equal(nightsUntil(days, 1, "2027-01-30"), 1);
});

test("flight stops move, stretch and go like any other", () => {
  const days = [day("z", "2027-01-30"), day("a", "2027-01-31")];
  const t = trip({ days });
  const [checkIn, fly, out] = flightStops(t, days[1]);
  const put = (f: ReturnType<typeof shiftFlight>) =>
    trip({ days, details: { ...t.details, flights: [f!] } });
  const times = (of: Trip, i = 1) => flightStops(of, days[i]).map((s) => [s.startMinutes, s.durationMinutes]);

  assert.deepEqual(times(put(shiftFlight(t, checkIn, { move: -30, stretch: -60 })))[0], [245, 120]);
  assert.deepEqual(times(put(shiftFlight(t, out, { stretch: 30 })))[2], [755, 90]);
  // Its airport time follows the flight
  assert.deepEqual(times(put(shiftFlight(t, fly, { move: 60 }))), [[335, 180], [515, 300], [815, 60]]);
  const earlier = shiftFlight(t, fly, { move: -1440 })!;
  assert.deepEqual([earlier.date, earlier.departTime, earlier.arriveTime], ["2027-01-30", "07:35", "12:35"]);
  assert.equal(times(put(withoutAirport(t.details.flights[0], "in"))).length, 2);
});

test("a trip can get longer, shorter, and start another day", () => {
  const days = ["2027-02-01", "2027-02-02", "2027-02-03", "2027-02-04"].map((date, i) => day("d" + i, date));
  const base = trip({ startDate: "2027-02-01", endDate: "2027-02-04", days });
  const t = withNights({ ...base, items: [stop("h", "d0", 900, { category: "stay" }), stop("last", "d3", 600)] }, "h", 3);

  const longer = withDates(t, "2027-02-01", 6);
  assert.equal(longer.endDate, "2027-02-06");
  assert.deepEqual(longer.days.slice(4).map((d) => [d.date, d.city]), [["2027-02-05", "Kyoto"], ["2027-02-06", "Kyoto"]]);
  assert.equal(longer.items, t.items);

  // The hotel now checks out on the new last day, and what was planned after it goes
  const shorter = withDates(t, "2027-02-01", 2);
  assert.equal(shorter.endDate, "2027-02-02");
  assert.deepEqual(shorter.items.map((i) => [i.stay ?? i.id, i.dayId]), [["in", "d0"], ["out", "d1"]]);
  assert.deepEqual(withDates(t, "2027-02-01", 1).items.map((i) => i.stay), ["in"]);

  const later = withDates(t, "2027-02-27", 4);
  assert.deepEqual(later.days.map((d) => d.date), ["2027-02-27", "2027-02-28", "2027-03-01", "2027-03-02"]);
  assert.deepEqual(later.days.map((d) => d.id), days.map((d) => d.id));
});

test("a flight's fare counts toward the trip", () => {
  const rates = { PHP: 1, JPY: 0.4 } as Parameters<typeof computeTripMetrics>[1];
  const t = trip({ members: [{ id: "a" }, { id: "b" }] as Trip["members"] });
  t.details.flights[0] = { ...t.details.flights[0], fare: { amount: 5000, currency: "PHP" } };
  t.details.flights[1] = { ...t.details.flights[1], fare: { amount: 10000, currency: "JPY" } };
  const total = computeTripMetrics(t, rates);
  assert.equal(total.phpPerPerson, 9000);
  assert.equal(total.phpGroupTotal, 18000);
  assert.equal(total.byCategoryPhpPerPerson.transit, 9000);
  assert.deepEqual(total.byCurrencyPerPerson, { PHP: 5000, JPY: 10000 });
});

const at = (lat: number, lng: number, city = "Kyoto") => ({
  location: { ...none, auto: { address: "", city, lat, lng } },
});

test("a day's map numbers the stops it can place, in order", () => {
  const kyoto = resolveCityMeta("Kyoto")!;
  const day1 = day("a", "2027-01-31");
  const t = withFlightStops(trip({
    days: [day1],
    items: [
      stop("late", "a", 1200, at(35.01, 135.77)),
      stop("first", "a", 900, at(34.967, 135.773)),
      stop("typed", "a", 1000, at(kyoto.lat, kyoto.lng)),
      stop("train", "a", 1100, { category: "transit", ride: { mode: "rail", from: "Inari", to: "Kyoto" } }),
    ],
  }));
  const route = dayRoute(t, day1);
  // The home airport and the flight stay off it, the arrival airport doesn't
  assert.deepEqual(route.map((s) => [s.item.flightPart ?? s.item.title, s.number]), [
    ["out", 1], ["first", 2], ["typed", undefined], ["late", 3],
  ]);
  assert.equal(route[3].ride?.title, "train");
  assert.equal(spotOf({ address: "", city: "Kyoto", lat: 0, lng: 0 }), null);
});

test("distances read the way people say them", () => {
  assert.deepEqual([0.02, 0.56, 0.97, 5.56, 42.4].map(formatKm), ["50 m", "550 m", "1.0 km", "5.6 km", "42 km"]);
});

test("a ride dropped between two stops knows both ends", () => {
  const t = withFlightStops(trip({
    days: [day("a", "2027-01-31")],
    items: [stop("Fushimi Inari", "a", 900), stop("Check in at Hotel M", "a", 1000, { category: "stay", stay: "in" })],
  }));
  assert.deepEqual(rideEnds(t, "a", 960), { from: "Fushimi Inari", to: "Hotel M" });
  assert.deepEqual(rideEnds(t, "a", 890), { from: "NGO", to: "Fushimi Inari" });
  assert.deepEqual(rideEnds(t, "a", 1300), { from: "Hotel M", to: undefined });
});

test("only places two people both love count as shared", () => {
  const member = (id: string) => ({ id, name: id, avatarColor: "#000" });
  let t = trip({ members: [member("me"), member("her")] as unknown as Trip["members"] });
  for (const [who, place, rank] of [
    ["me", "a", "S"], ["her", "a", "A"], ["me", "b", "S"], ["her", "b", "B"], ["her", "c", "S"],
  ] as const) t = withRank(t, who, place, rank);
  assert.deepEqual([...sharedLoves(t, "me").keys()], ["a"]);
  assert.deepEqual([...sharedLoves(t, "her").keys()], ["a"]);
});

test("a looked-up place has to match by name", () => {
  const pick = (name: string, ...found: string[]) => matchByName(name, "Tokyo", found.map((n) => ({ name: n })))?.name;
  assert.equal(pick("Tokyo Tower", "NTT Docomo Yoyogi Building", "Tokyo Tower Street", "Tokyo Tower"), "Tokyo Tower");
  assert.equal(pick("Tsutenkaku", "Tsutenkaku-hondori", "Ts\u016btenkaku"), "Ts\u016btenkaku");
  assert.equal(pick("Ichiran Shibuya", "Cafe Shibuya East", "Ichiran"), "Ichiran");
  assert.equal(pick("Senso-ji", "Sens\u014d-ji Temple"), "Sens\u014d-ji Temple");
  assert.equal(pick("Dinner in Tokyo", "Tokyo", "Tokyo Dome"), undefined);
});

test("a ride leaves the app as a ride", () => {
  const ride = { mode: "rail" as const, operator: "JR West", line: "Haruka 15", from: "Kyoto", to: "Kansai Airport" };
  const items = [
    stop("JR West", "a", 600, { category: "transit", ride, durationMinutes: 75 }),
    stop("Nozomi Shinkansen (Tokyo \u2192 Kyoto)", "a", 570, { category: "transit", durationMinutes: 135 }),
    stop("Night bus", "a", 1380, { category: "transit", durationMinutes: 120 }),
    stop("Bus 205", "a", 700, { category: "transit", ride: { mode: "bus", line: "205", route: "Kinkakuji-michi", from: "Kyoto Station", to: "Kinkaku-ji" } }),
  ];
  const facts = items.map((i) => rideFacts(i)!);
  assert.deepEqual(facts.map((f) => [f.label, f.service, rideRoute(f), f.departs, f.arrives]), [
    ["Train", "JR West Haruka 15", "Kyoto \u2192 Kansai Airport", "10:00", "11:15"],
    ["Train", "Nozomi Shinkansen", "Tokyo \u2192 Kyoto", "09:30", "11:45"],
    ["Bus", "Night bus", "Night bus", "23:00", "01:00"],
    ["Bus", "205 \u00b7 Kinkakuji-michi", "Kyoto Station \u2192 Kinkaku-ji", "11:40", "12:40"],
  ]);
  assert.equal(rideFacts(stop("Kinkaku-ji", "a", 600)), null);
  const ics = buildTripCalendar(trip({ days: [day("a", "2027-02-03")], items }), { includeNotes: true, includeFlights: true })
    .replace(/\r\n /g, "");
  assert.match(ics, /SUMMARY:Train: Kyoto \u2192 Kansai Airport\r\nLOCATION:Kyoto\r\nDESCRIPTION:JR West Haruka 15/);
  assert.match(ics, /maps\/dir\/\?api=1&hl=en&origin=Kyoto%2C\+Japan&destination=Kansai\+Airport%2C\+Japan&travelmode=transit/);
  assert.match(ics, /SUMMARY:Bus: Night bus/);
});

test("Explore starts with the open day's city and keeps the rest in order", () => {
  assert.deepEqual(cityFirst(["Kyoto", "Osaka", "Tokyo", "Nara"], "tokyo"), ["Tokyo", "Kyoto", "Osaka", "Nara"]);
  assert.deepEqual(cityFirst(["Kyoto", "Osaka"], "Destination"), ["Kyoto", "Osaka"]);
});

test("the sample trip is always two to three weeks away, on the same weekdays", () => {
  for (const now of [new Date(2026, 9, 1), new Date(2026, 11, 25, 23, 30), new Date(2028, 1, 29)]) {
    const [trip] = sampleTrips(now);
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const wait = (Date.parse(trip.startDate) - today) / 86_400_000;
    assert.ok(wait >= 14 && wait < 21, `${wait} days`);
    assert.equal(new Date(trip.startDate).getUTCDay(), new Date(SEED_TRIPS[0].startDate).getUTCDay());
    assert.equal(trip.days[0].date, trip.startDate);
    assert.equal(trip.days.at(-1)!.date, trip.endDate);
    assert.deepEqual(trip.details!.flights!.map((f) => f.date), [trip.startDate, trip.endDate]);
    assert.equal((today - Date.parse(trip.activityLog.at(-1)!.createdAt.slice(0, 10))) / 86_400_000, 1);
    assert.ok(isUntouchedSample(trip));
    assert.ok(!isUntouchedSample({ ...trip, activityLog: [{ ...trip.activityLog[0], id: "new" }, ...trip.activityLog] }));
  }
});

test("a walk to the train or bus says when to leave", () => {
  const ride = (mode: "rail" | "bus" | "car", walkMinutes?: number) =>
    ({ category: "transit" as const, ride: { mode, walkMinutes, from: "Kyoto", to: "Himeji" } });
  const train = stop("train", "a", 556, ride("rail", 10));
  assert.deepEqual([walkTo(train), leaveAt(train), leaveLabel(train)], [10, 546, "09:06"]);
  assert.equal(leaveLabel(stop("late", "a", 5, ride("rail", 10))), "23:55");
  assert.equal(leaveAt(stop("bus", "a", 556, ride("bus"))), 556);
  assert.equal(leaveAt(stop("car", "a", 556, ride("car", 10))), 556);

  const d = day("a", "2027-02-03");
  const pinned = { ...train, startMinutes: 665, locked: true };
  const t = trip({ days: [d], items: [stop("breakfast", "a", 555), pinned] });
  assert.equal(planDelay(t, d, 40, new Set(), null)[0].issue, "");
  assert.equal(planDelay(t, d, 45, new Set(), null)[0].issue, "Overlaps train");
  assert.match(buildTripCalendar(t, { includeNotes: true, includeFlights: false }).replace(/\r\n /g, ""), /Leave 10:55\\, 10 min walk/);
});

test("a ride from where the last one ended is a change", () => {
  const ride = (from: string, to: string, startMinutes: number, mode: "rail" | "walk" = "rail") =>
    stop("r", "a", startMinutes, { category: "transit", durationMinutes: 24, ride: { mode, from, to } });
  const first = ride("Kyoto", "Shin-Osaka", 556);
  assert.equal(changeWait(first, ride("shin-osaka ", "Himeji", 595)), 15);
  assert.equal(changeWait(first, ride("Shin-Osaka", "Himeji", 580)), 0);
  assert.equal(changeWait(first, ride("Shin-Osaka", "Himeji", 575)), null);
  assert.equal(changeWait(first, ride("Shin-Osaka", "Himeji", 700)), null);
  assert.equal(changeWait(first, ride("Umeda", "Himeji", 595)), null);
  assert.equal(changeWait(first, ride("Shin-Osaka", "Hotel", 595, "walk")), null);
  assert.equal(changeWait(undefined, first), null);
  // Only one that's easy to miss is worth saying
  assert.deepEqual([580, 584, 585].map((at) => tightTransfer(first, ride("Shin-Osaka", "Himeji", at))), [0, 4, null]);
  assert.deepEqual([nextRideStart(580), nextRideStart(1435)], [590, 1439]);
});

test("the route follows the cities on the days", () => {
  const before = trip({
    subtitle: "Tokyo → Kyoto → Nara",
    days: [day("a", "2027-01-31", { city: "Tokyo", transferToCity: "Kyoto" }), day("b", "2027-02-01")],
  });
  const change = (id: string, extra: object) =>
    withRoute(before, { ...before, days: before.days.map((d) => (d.id === id ? { ...d, ...extra } : d)) });

  assert.equal(tripRoute(before), "Tokyo → Kyoto");
  const added = change("b", { transferToCity: "Osaka" });
  assert.equal(tripRoute(added), "Tokyo → Kyoto → Osaka");
  assert.equal(added.subtitle, "Tokyo → Kyoto → Osaka → Nara", "a city with no day yet stays");
  assert.equal(change("a", { city: "Osaka" }).subtitle, "Osaka → Kyoto → Nara", "a replaced city goes");
  assert.equal(change("b", { notes: "Pack" }).subtitle, before.subtitle);
  assert.equal(tripRoute(trip({ days: [day("a", "2027-01-31", { city: "Destination" })] })), "");
});
