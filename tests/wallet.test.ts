import assert from "node:assert/strict";
import test from "node:test";
import type { PassesOverview, PassTicket } from "@/lib/passes";
import { cardTint, codeInk, ticketSeason, timing, contrast, passFacts, walletFor } from "@/lib/wallet";
import type { FlightDetail, ItineraryItem, TripDay } from "@/types/trip";

const day = { id: "d1", dayNumber: 1, date: "2027-02-03", city: "Osaka" } as TripDay;
const stop = (id: string, startMinutes: number) =>
  ({ id, dayId: "d1", title: `Stop ${id}`, category: "activity", startMinutes }) as ItineraryItem;
const ticket = (id: string, at?: ItineraryItem): PassTicket =>
  ({ kind: "photo", id, label: `Ticket ${id}`, attachment: { id, label: id }, stop: at, day: at && day }) as unknown as PassTicket;
const flight = {
  id: "f1", flightNumber: "5J 5038", fromCode: "MNL", toCode: "KIX", date: "2027-02-03",
  departTime: "09:15", arriveTime: "14:00", bookingRef: "ABC123", terminal: "",
} as FlightDetail;

const overview = (more: Partial<PassesOverview>): PassesOverview => ({
  todayDate: "2027-02-03", focus: null, wholeTrip: [], later: [], earlier: [], isEmpty: false, ...more,
});
const group = (date: string, tickets: PassTicket[], isToday = false) =>
  ({ date, label: isToday ? "Today" : date, isToday, flights: [], tickets, hotel: null });

test("today's cards are in time order, with each ticket for one stop open on its own", () => {
  const night = stop("b", 19 * 60);
  const wallet = walletFor(overview({
    focus: { ...group("2027-02-03", [ticket("1", night), ticket("2", night)], true), flights: [{ flight, passes: [ticket("bp")] }] },
  }));
  assert.deepEqual(wallet.front?.cards.map((c) => c.id), ["f1", "1", "2"]);
  assert.equal(wallet.front?.cards[0].when, "09:15");
});

test("the stack keeps tickets for one stop on one card, and every pass can be swiped to", () => {
  const usj = stop("a", 540);
  const wallet = walletFor(overview({
    focus: group("2027-02-03", [ticket("0", stop("z", 60))], true),
    later: [group("2027-02-05", [ticket("1", usj), ticket("2", usj)])],
    wholeTrip: [ticket("rail")],
    earlier: [group("2027-02-01", [ticket("old", stop("o", 60))])],
  }));
  assert.deepEqual(wallet.coming.map((c) => [c.title, c.passes.length]), [["Stop a", 2], ["Ticket rail", 1]]);
  assert.deepEqual(wallet.passes.map((p) => p.id), ["0", "1", "2", "rail"]);
  assert.deepEqual(wallet.past.map((p) => p.id), ["old"]);
});

test("whole-trip passes come to the front when no day has any", () => {
  const wallet = walletFor(overview({ wholeTrip: [ticket("rail")] }));
  assert.equal(wallet.front?.label, "Whole trip");
  assert.equal(wallet.coming.length, 0);
  const empty = walletFor(overview({}));
  assert.equal(empty.front, null);
  assert.equal(empty.coming.length, 0);
});

test("facts leave out what isn't known", () => {
  const facts = passFacts({ ...ticket("1"), flight, bookingRef: "ABC123" } as PassTicket);
  assert.deepEqual(facts.map((f) => f.label), ["Leaves", "Lands", "Day", "Flight", "Booking"]);
});

test("words on a card are easy to read on any drawing's colour", () => {
  for (const ground of ["#57417f", "#a6d5e7", "#f7bb45", "#e0705a", "#7a9b6e", "#888888", "#ffffff", "#000000"]) {
    const { bg, ink } = cardTint(ground);
    assert.ok(contrast(bg, ink) >= 4.5, `${ground} became ${bg}`);
    assert.ok(contrast(codeInk(bg), "#ffffff") >= 11 && parseInt(codeInk(bg).slice(1, 3), 16) <= 0x40, codeInk(bg));
  }
});

test("a card says when it's close, by the clock where it happens", () => {
  const at = (iso: string) => timing("2027-02-03", 19 * 60, 90, "Asia/Tokyo", new Date(iso));
  assert.deepEqual(at("2027-02-03T01:00:00Z"), {});
  assert.deepEqual(at("2027-02-03T07:50:00Z"), { soon: "in 2 h 10 min" });
  assert.deepEqual(at("2027-02-03T09:15:00Z"), { soon: "in 45 min" });
  assert.deepEqual(at("2027-02-03T10:30:00Z"), { soon: "Now" });
  assert.deepEqual(at("2027-02-03T11:30:00Z"), { over: true });
});

test("the friends dress for where and when a pass is used", () => {
  const on = (date: string, city: string) => ticketSeason({ ...ticket("1"), day: { ...day, date, city } } as PassTicket);
  assert.equal(on("2027-01-10", "Osaka"), "winter");
  assert.equal(on("2027-04-02", "Kyoto"), "spring");
  assert.equal(on("2027-10-20", "Seoul"), "autumn");
  assert.equal(on("2027-01-10", "Bangkok"), "sunny");
  assert.equal(on("2027-01-10", "Sydney"), "summer");
  assert.equal(ticketSeason(ticket("rail"), { date: "2027-07-01", city: "Tokyo" }), "summer");
});
