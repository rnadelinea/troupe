import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { dayRoute, editedSpot, matchByAddress, spotOf } from "@/lib/day-route";
import { placeInOrder, roomAfterRide, roomForRide } from "@/lib/reorder";
import { lostRide, withRidesFollowing } from "@/lib/ride-ends";
import { withBackupIn } from "@/lib/stops";
import { undoEdit } from "@/lib/sync/cells";
import type { Network } from "@/lib/transit";
import type { ItineraryItem, Trip } from "@/types/trip";

const seoul: Network = JSON.parse(readFileSync("public/transit/seoul.json", "utf8"));
const palace = { lat: 37.5796, lng: 126.977 };
const tower = { lat: 37.5126, lng: 127.1026 };
const hongdae = { lat: 37.5563, lng: 126.9236 };

const field = (auto: unknown) => ({ auto, manual: null, isOverridden: false, source: "maps" });
const stop = (id: string, startMinutes: number, at?: object, more: object = {}) => ({
  id, dayId: "d1", title: id, category: "sight", startMinutes, durationMinutes: 60, notes: "", updatedAt: "",
  location: field(at ? { ...at, address: id, city: "Seoul" } : null), budget: field(null), ...more,
}) as unknown as ItineraryItem;
const train = { mode: "rail", from: "Gyeongbokgung Station", to: "Jamsil Station", walkMinutes: 10 };
const ride = (more: object = {}) => stop("ride", 670, undefined, { category: "transit", durationMinutes: 34, ride: train, suggested: true, ...more });
const tripOf = (items: ItineraryItem[], more: object = {}) => ({
  id: "t", startDate: "2027-01-15", endDate: "2027-01-16", travelSegments: {}, savedPlaces: [], activityLog: [], details: { flights: [] },
  days: [{ id: "d1", date: "2027-01-15", city: "Seoul" }, { id: "d2", date: "2027-01-16", city: "Seoul" }], items, ...more,
}) as unknown as Trip;

const [a, b] = [stop("a", 600, palace), stop("b", 780, tower)];
const edit = (trip: Trip, items: ItineraryItem[], nets = [seoul]) => withRidesFollowing(trip, { ...trip, items }, () => nets);
const rideIn = (trip: Trip) => trip.items.find((i) => i.id === "ride");
const change = (trip: Trip, id: string, more: object) => trip.items.map((i) => (i.id === id ? { ...i, ...more } as ItineraryItem : i));

test("a suggested ride goes when either of its places does", () => {
  const trip = tripOf([a, ride(), b]);
  assert.equal(rideIn(edit(trip, [ride(), b])), undefined);
  assert.equal(rideIn(edit(trip, [a, ride()])), undefined);
  assert.equal(rideIn(edit(trip, change(trip, "b", { dayId: "d2" }))), undefined);
  assert.equal(rideIn(edit(trip, change(trip, "b", { isAllDay: true }))), undefined);
  assert.equal(rideIn(edit(trip, change(trip, "b", { startMinutes: 480 }))), undefined, "now before the first");
  assert.ok(lostRide(trip, edit(trip, [a, ride()])));
});

test("a suggested ride goes when its place is swapped, moved on the map, or another comes between", () => {
  const trip = tripOf([a, ride(), { ...b, backup: { title: "Hongdae", category: "sight", notes: "", location: field({ ...hongdae, address: "", city: "Seoul" }), budget: field(null) } } as unknown as ItineraryItem]);
  assert.equal(rideIn(edit(trip, trip.items.map(withBackupIn))), undefined);
  assert.equal(rideIn(edit(trip, change(trip, "b", { location: field({ ...hongdae, address: "", city: "Seoul" }) }))), undefined);
  assert.ok(rideIn(edit(trip, change(trip, "b", { location: field({ lat: tower.lat + 0.0002, lng: tower.lng, address: "", city: "Seoul" }) }))), "a nudge");
  for (const start of [640, 720]) assert.equal(rideIn(edit(trip, [...trip.items, stop("c", start, hongdae)])), undefined);
  assert.ok(rideIn(edit(trip, [...trip.items, stop("nap", 720)])), "nowhere on the map");
  assert.ok(rideIn(edit(trip, [...trip.items, stop("dinner", 1100, hongdae)])), "after both");
});

test("a changed or typed ride stays, without the walk from a place that's gone", () => {
  const trip = tripOf([a, ride({ suggested: undefined }), b]);
  assert.equal(rideIn(edit(trip, [a, rideIn(trip)!]))?.ride?.walkMinutes, 10, "the walk to it is still right");
  const alone = rideIn(edit(trip, [rideIn(trip)!, b]))!;
  assert.equal(alone.ride?.to, "Jamsil Station");
  assert.equal(alone.ride?.walkMinutes, undefined);
  // From a place that can't be found on the map, too
  const typed = tripOf([stop("x", 600), ride({ suggested: undefined }), b]);
  assert.equal(rideIn(edit(typed, [rideIn(typed)!, b]))?.ride?.walkMinutes, undefined);
});

test("another place before a ride has its own walk to it", () => {
  const near = { lat: 37.5745, lng: 126.9738 };
  const trip = tripOf([a, ride({ suggested: undefined }), b]);
  const next = rideIn(edit(trip, [stop("c", 600, near), rideIn(trip)!, b]))!;
  assert.ok(next.ride!.walkMinutes! > 0 && next.ride!.walkMinutes !== 10, String(next.ride!.walkMinutes));
  assert.equal(rideIn(edit(trip, [stop("c", 600, hongdae), rideIn(trip)!, b]))?.ride?.walkMinutes, undefined, "too far");
  // A walk typed in the same edit is what they meant
  const typed = { ...rideIn(trip)!, ride: { ...train, walkMinutes: 20 } } as ItineraryItem;
  assert.equal(rideIn(edit(trip, [typed, b]))?.ride?.walkMinutes, 20);
});

test("a suggested ride moves with the end of the place it leaves from", () => {
  const trip = tripOf([a, ride(), b]);
  assert.equal(rideIn(edit(trip, change(trip, "a", { durationMinutes: 90 })))?.startMinutes, 700);
  assert.equal(rideIn(edit(trip, change(trip, "a", { startMinutes: 570 })))?.startMinutes, 640);
  assert.equal(rideIn(edit(trip, change(trip, "a", { durationMinutes: 180 }))), undefined, "no longer before the next");
  // Moved along with everything else
  assert.equal(rideIn(edit(trip, trip.items.map((i) => ({ ...i, startMinutes: i.startMinutes + 30 }))))?.startMinutes, 700);
});

test("a ride that's part of a longer journey stays", () => {
  const next = stop("ride2", 720, undefined, { category: "transit", durationMinutes: 20, ride: { ...train, from: "Jamsil Station", to: "Moran Station" } });
  const trip = tripOf([a, ride(), b]);
  const both = edit(trip, [...trip.items, next]);
  assert.ok(rideIn(both));
  assert.ok(rideIn(edit(both, both.items.filter((i) => i.id !== "b"))));
});

test("a suggested ride to or from a train someone added goes when the train or the place does", () => {
  const ktx = (more: object = {}, way: object = {}) => stop("ktx", 780, undefined, { category: "transit", durationMinutes: 120, ride: { mode: "rail", from: "Seoul Station", to: "Busan Station", ...way }, ...more });
  const to = tripOf([a, ride(), ktx()]);
  assert.ok(rideIn(edit(to, change(to, "ktx", { notes: "x" }))));
  assert.ok(rideIn(edit(to, [...to.items, stop("c", 1000, hongdae)])), "after both");
  assert.equal(rideIn(edit(to, [a, ride()])), undefined);
  assert.equal(rideIn(edit(to, [ride(), ktx()])), undefined);
  assert.equal(rideIn(edit(to, [a, ride(), ktx({}, { from: "Yongsan Station" })])), undefined, "another station");
  assert.equal(rideIn(edit(to, change(to, "ktx", { startMinutes: 690 }))), undefined, "it would miss the train");
  assert.equal(rideIn(edit(to, change(to, "a", { durationMinutes: 90 })))?.startMinutes, 700);
  const from = tripOf([ktx({ startMinutes: 540 }), ride(), b]);
  assert.equal(rideIn(edit(from, change(from, "ktx", { startMinutes: 560 })))?.startMinutes, 690, "the train is later");
  assert.equal(rideIn(edit(from, [ktx({ startMinutes: 540 }), ride()])), undefined);
});

test("a locked day is left alone, and so is an edit to something else", () => {
  const trip = tripOf([a, ride(), b]);
  const locked = { ...trip, days: trip.days.map((d) => ({ ...d, locked: true })) };
  assert.ok(rideIn(edit(locked, [a, ride()])));
  const renamed = { ...trip, title: "x" };
  assert.equal(withRidesFollowing(trip, renamed, () => [seoul]), renamed);
  const items = change(trip, "b", { notes: "x" });
  assert.equal(edit(trip, items).items, items);
});

test("a flight's airport counts as a place", () => {
  const flight = { id: "f", airline: "", flightNumber: "", fromCode: "MNL", toCode: "ICN", date: "2027-01-15", departTime: "02:00", arriveTime: "08:00", addedBy: "", addedAt: "" };
  const trip = tripOf([ride({ startMinutes: 550 }), b], { details: { flights: [flight] } });
  assert.ok(rideIn(edit(trip, change(trip, "b", { notes: "x" }))));
  const cancelled = withRidesFollowing(trip, { ...trip, details: { ...trip.details!, flights: [] } }, () => [seoul]);
  assert.equal(rideIn(cancelled), undefined);
});

test("undo brings the place and its ride back together, and the history says it went", () => {
  const log = [{ id: "e", summary: "removed b" }] as unknown as Trip["activityLog"];
  const trip = tripOf([a, ride(), b]);
  const after = withRidesFollowing(trip, { ...trip, items: [a, ride()], activityLog: log }, () => []);
  assert.equal(after.activityLog[0].detail, "removed its transit");
  const undone = undoEdit({ ...after }, trip, after);
  const back = withRidesFollowing(after, undone, () => []);
  assert.deepEqual(back.items.map((i) => i.id).sort(), ["a", "b", "ride"]);
  assert.equal(rideIn(back)?.suggested, true);
});

test("a suggested ride doesn't squeeze a stop dropped beside it", () => {
  const others = [a, ride(), b];
  assert.equal(placeInOrder(tripOf(others), others, 1, 60, stop("c", 0))!.start, 660);
  assert.equal(placeInOrder(tripOf(others), others, 2, 60, stop("c", 0))!.start, 660);
});

test("a stop with another address isn't where it used to be", () => {
  const pin = { address: "300 Olympic-ro, Seoul", city: "Seoul", ...tower };
  assert.deepEqual(editedSpot(pin, "300 Olympic-ro, Seoul, 5F", "Seoul"), tower);
  assert.equal(spotOf({ ...pin, ...editedSpot(pin, "Hongdae Street", "Seoul") }), null);
  assert.equal(spotOf({ ...pin, city: "Nowhereville", ...editedSpot(pin, "Main Street", "Nowhereville") }), null);
  // Nor where the saved place it came from is
  const moved = { ...b, savedPlaceId: "s", location: { ...b.location, isOverridden: true, manual: { ...pin, ...editedSpot(pin, "Hongdae Street", "Seoul") } } } as ItineraryItem;
  const trip = tripOf([moved], { savedPlaces: [{ id: "s", location: b.location }] });
  assert.equal(dayRoute(trip, trip.days[0])[0].spot, null);
});

test("a typed address only matches a result that has all of it", () => {
  const results = [{ name: "Cafe", address: "12 Wausan-ro, Seoul" }, { name: "Hongik University Street", address: "Mapo-gu, Seoul" }];
  assert.equal(matchByAddress("Hongik University Street, Mapo-gu", "Seoul", results), results[1]);
  assert.equal(matchByAddress("12 Wausan-ro", "Seoul", results), results[0]);
  assert.equal(matchByAddress("99 Wausan-ro", "Seoul", results), undefined);
  // The number is on its own, so the street decides
  assert.equal(matchByAddress("12, Nowhere-ro", "Seoul", results), undefined);
  assert.equal(matchByAddress("Seoul", "Seoul", results), undefined);
});

test("the next place moves back when a ride doesn't fit before it", () => {
  const next = stop("b", 660, tower);
  const room = (stops: ItineraryItem[], start = 670, ready = 709) => [...roomForRide(tripOf(stops), stops, "a", { start }, ready)];
  assert.deepEqual(room([a, next]), [["b", 710]]);
  assert.deepEqual(room([a, b]), [], "it fits");
  assert.deepEqual(room([a, { ...next, locked: true }]), []);
  assert.deepEqual(room([a, next, stop("c", 720)]), [["b", 710], ["c", 770]], "and whatever that runs into");
  assert.deepEqual(room([a, next, stop("c", 900)]), [["b", 710]]);
  // Never past a booked train, or midnight
  assert.deepEqual(room([a, next, ride({ id: "booked", suggested: undefined, startMinutes: 700 })]), []);
  assert.deepEqual(room([a, next], 670, 1435), []);
  assert.deepEqual(room([a, next], 730, 770), [], "set to leave after it");
});

test("a bus with a timetable doesn't move along with the place it leaves from", () => {
  const trip = tripOf([a, ride({ ride: { ...train, mode: "bus" } }), b]);
  const later = change(trip, "a", { startMinutes: 620 });
  const timed = { ...seoul, timed: {} } as unknown as Network;
  assert.equal(rideIn(edit(trip, later))?.startMinutes, 690);
  assert.equal(rideIn(edit(trip, later, [timed])), undefined);
});

test("roomAfterRide shifts overlapping stops starting at or after the ride without touching earlier or fixed stops", () => {
  const trainEdit = stop("tx", 630, undefined, { category: "transit", durationMinutes: 28, ride: train });
  const sky = stop("sky", 630, tower, { durationMinutes: 90 });
  const lunch = stop("lunch", 720, undefined, { durationMinutes: 60 });
  const later = stop("later", 900, palace, { durationMinutes: 60 });
  const room = (stops: ItineraryItem[], start = 630, ready = 658) => [...roomAfterRide(tripOf(stops), stops, "tx", start, ready)];

  assert.deepEqual(room([a, trainEdit, sky, lunch, later]), [["sky", 660], ["lunch", 750]]);
  // Stops that started before the ride are never pushed
  assert.deepEqual(room([a, trainEdit, b]), [], "fits before b");
  assert.deepEqual(room([a, { ...sky, startMinutes: 615 }, trainEdit], 630, 658), []);
  // Locked and transit stops never move
  assert.deepEqual(room([a, trainEdit, { ...sky, locked: true }, lunch]), []);
  assert.deepEqual(room([a, trainEdit, ride({ id: "fixed-ride", suggested: undefined, startMinutes: 640 })]), []);
});
