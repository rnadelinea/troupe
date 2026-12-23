import assert from "node:assert/strict";
import { test } from "node:test";
import type { FlightDetail } from "@/types/trip";
import { linkIn, parseReel } from "@/lib/reels";
import { fillBlanks, isSureRef, layoutText, mergeFlights, missingFrom, pickFlight, readPass, readPrint, readTicket, updateFromPass } from "@/lib/ticket";

const near = "2026-11-12";
const leg = (pnr: string, route: string, carrier: string, number: string, day: string, extra = "") =>
  `${pnr.padEnd(7)}${route}${carrier.padEnd(3)}${number.padEnd(5)}${day}Y012A0001 1${extra.length.toString(16).padStart(2, "0").toUpperCase()}${extra}`;
const pass = (...legs: string[]) => `M${legs.length}${"SAMPLE/PASSENGER".padEnd(20)}E${legs.join("")}`;

test("a boarding pass barcode gives route, flight, day and booking code", () => {
  assert.deepEqual(readPass(pass(leg("8K4M9P", "MNLNRT", "PR", "0428", "316")), near), [
    { flightNumber: "PR 428", airline: "Philippine Airlines", fromCode: "MNL", toCode: "NRT", date: "2026-11-12", bookingRef: "8K4M9P" },
  ]);
  // Two legs, the first with airline extras after it, and a day in the new year
  const two = readPass(pass(leg("ABC123", "MNLKIX", "5J", "0828", "365", ">5180extra data"), leg("ABC123", "KIXCTS", "MM", "0107", "002")), "2026-12-30");
  assert.deepEqual(two.map((f) => [f.flightNumber, f.toCode, f.date]), [["5J 828", "KIX", "2026-12-31"], ["MM 107", "CTS", "2027-01-02"]]);
  assert.deepEqual(readPass("https://example.com/checkin", near), []);
  assert.deepEqual(readPass("M1", near), []);
});

test("a booking email with two flights", () => {
  const email = `Booking Reference: K7QX2M
    Booking date: 03 Aug 2026 14:22
    5J 5054
    Manila (MNL) to Osaka-Kansai (KIX)
    Thu, 12 Nov 2026
    Departure 0655H   Arrival 1140H
    5J 5055
    Osaka-Kansai (KIX) to Manila (MNL)
    Sun, 15 Nov 2026
    Departure 1225H   Arrival 1545H
    Total PHP 18,432.50`;
  assert.deepEqual(readTicket(email, near), [
    { flightNumber: "5J 5054", airline: "Cebu Pacific", fromCode: "MNL", toCode: "KIX", date: "2026-11-12", departTime: "06:55", arriveTime: "11:40", bookingRef: "K7QX2M" },
    { flightNumber: "5J 5055", airline: "Cebu Pacific", fromCode: "KIX", toCode: "MNL", date: "2026-11-15", departTime: "12:25", arriveTime: "15:45", bookingRef: "K7QX2M" },
  ]);
});

test("the flight number can come after the route, with AM and PM", () => {
  const [out, back] = readTicket(`Nov 12, 2026  MNL 6:50 AM - NRT 12:15 PM  PR428
    Nov 15, 2026  KIX 3:25 PM - MNL 6:55 PM  PR407`, near);
  assert.deepEqual([out.date, out.departTime, out.arriveTime], ["2026-11-12", "06:50", "12:15"]);
  assert.deepEqual([back.flightNumber, back.fromCode, back.departTime], ["PR 407", "KIX", "15:25"]);
});

test("boarding and gate times are never taken for the departure", () => {
  const read = (text: string) => { const { departTime, arriveTime } = readTicket(text, near)[0]; return [departTime, arriveTime]; };
  assert.deepEqual(read("PR 428 MNL NRT 12NOV\nBOARDING  DEPARTURE\n06:05  06:50"), ["06:50", undefined]);
  assert.deepEqual(read("PR 428 MNL NRT 12NOV\nBoarding time 06:05\nGate closes 06:35"), [undefined, undefined]);
  // Three bare times: no telling which is which
  assert.deepEqual(read("PR 428 MNL NRT 12NOV 06:05 06:50 12:15"), [undefined, undefined]);
});

test("what can't be read for sure is left out", () => {
  assert.equal(readTicket("PR 428 MNL NRT 05/11/2026", near)[0].date, undefined);
  assert.equal(readTicket("PR 428 MNL NRT 13/11/2026", near)[0].date, "2026-11-13");
  assert.deepEqual(readTicket("Your hotel is booked for 12 Nov 2026, room 428", near), []);
});

test("the barcode wins and the print fills in the times", () => {
  const passes = readPass(pass(leg("8K4M9P", "MNLNRT", "PR", "0428", "316")), near);
  const [flight, ...rest] = mergeFlights([...passes, ...passes], readTicket("PR 428 MNL HND DEPARTURE 06:50 ARRIVAL 12:15", near));
  assert.deepEqual([flight.toCode, flight.departTime, flight.arriveTime, rest.length], ["NRT", "06:50", "12:15", 0]);
});

test("links straight from a Share button", () => {
  const shared = linkIn("Look at this! https://vt.tiktok.com/ZSe4FqkKd/ so good");
  assert.equal(shared, "https://vt.tiktok.com/ZSe4FqkKd/");
  assert.equal(parseReel(shared)?.id, "tt-ZSe4FqkKd");
  assert.equal(linkIn("youtu.be/dQw4w9WgXcQ"), "https://youtu.be/dQw4w9WgXcQ");
});

test("side by side columns: each time goes with the label above it", () => {
  const word = (text: string, x: number, y: number) => ({ text, x, y, width: text.length * 12, height: 20 });
  const read = (...times: string[]) => {
    const text = layoutText([
      word("PR428", 0, 0), word("MNL", 100, 0), word("NRT", 200, 0), word("12NOV", 300, 0),
      word("GATE", 0, 50), word("BOARDING", 100, 50), word("TIME", 200, 50), word("DEPARTURE", 300, 50), word("ARRIVAL", 450, 50),
      word("12", 0, 80), word(times[0], 100, 80), word(times[1], 300, 80), word(times[2], 450, 80),
    ]);
    const { departTime, arriveTime } = readTicket(text, near)[0];
    return [departTime, arriveTime];
  };
  assert.deepEqual(read("06:05", "06:50", "12:15"), ["06:50", "12:15"]);
  assert.deepEqual(read("0605", "0650", "1215"), ["06:50", "12:15"]);
  assert.deepEqual(read("6.05AM", "6.50AM", "12.15PM"), ["06:50", "12:15"]);
});

test("times still count when the printed flight number didn't read", () => {
  const passes = readPass(pass(leg("8K4M9P", "MNLNRT", "PR", "0428", "316")), near);
  const text = "MNL NRT\n6:50 AM 12:15 PM\nBOARDS 6:05 AM";
  const [flight] = mergeFlights(passes, readPrint(text, near, passes));
  assert.deepEqual([flight.flightNumber, flight.departTime, flight.arriveTime], ["PR 428", "06:50", "12:15"]);
});

test("an email app's trip card: two flights, four times, one number hidden", () => {
  const card = `Your Itinerary Receipt for
Booking No. ABCDEF Inbox
Manila to Nagoya
Fri, Mar 19 • 7:35 AM – 12:35 PM
MNL NGO
4h
7:35 AM 12:35 PM
Confirmation Cebu Pacific
ABCDEF 5J5038
Manage booking
Nagoya to Manila
Thu, Mar 25 • 2:05 PM – 5:55 PM
Based on this email Correct?
Cebu Pacific... Oct 8 9:14 AM`;
  const [out, back, ...rest] = readTicket(card, near);
  assert.deepEqual(out, { flightNumber: "5J 5038", airline: "Cebu Pacific", fromCode: "MNL", toCode: "NGO", date: "2027-03-19", departTime: "07:35", arriveTime: "12:35", bookingRef: "ABCDEF" });
  assert.deepEqual(back, { fromCode: "NGO", toCode: "MNL", date: "2027-03-25", departTime: "14:05", arriveTime: "17:55", bookingRef: "ABCDEF" });
  assert.equal(rest.length, 0);
  // The weekday settles the year, even when the trip is nearer to the other one
  assert.equal(readTicket(card, "2026-04-01")[0].date, "2027-03-19");
  // Tokyo has two airports, so it isn't guessed
  assert.equal(readTicket("Manila to Tokyo\nFri, Mar 19\n7:35 AM - 12:35 PM", near)[0].toCode, undefined);
});

test("a booking code that reads two ways is not trusted", () => {
  assert.equal(isSureRef("TUTHXM", ["Booking No. TUTHXM\nConfirmation TJTHXM 5J5038"]), false);
  assert.equal(isSureRef("TJTHXM", ["Booking TJTHXM", "Booking TIJTHXM"]), false);
  assert.equal(isSureRef("TJTHXM", ["Booking TJTHXM"]), false);
  assert.equal(isSureRef("TJTHXM", ["Booking TJTHXM MANILA", "Booking TJTHXM NAGOYA"]), true);
});

test("one scan fills one flight, and the next scan fills the other", () => {
  const out = { flightNumber: "5J 5038", fromCode: "MNL", toCode: "NGO", date: "2027-03-19" };
  const back = { fromCode: "NGO", toCode: "MNL", date: "2027-03-25" };
  const saved = (f: object, id: string) =>
    ({ id, label: "", airline: "", flightNumber: "", departTime: "", arriveTime: "", addedBy: "", addedAt: "", ...f }) as FlightDetail;
  assert.deepEqual(pickFlight([out, back], []), { flight: out, next: back });
  // The number was typed in after the first scan didn't show it
  const typed = saved({ ...back, flightNumber: "5J5039" }, "b");
  assert.deepEqual(pickFlight([out, back], [saved(out, "a")]), { flight: back, next: undefined });
  assert.deepEqual(pickFlight([out, back], [saved(out, "a"), typed]), { flight: out, next: undefined });
});

test("scanning a ticket for what is missing fills only the blanks", () => {
  const back = { label: "Return", flightNumber: "", fromCode: "NGO", toCode: "MNL", date: "2027-03-25", departTime: "14:05", arriveTime: "17:55", isRefUnclear: true };
  assert.deepEqual(missingFrom(back), ["flight number", "booking code"]);
  const code = readPass(pass(leg("ABCDEF", "NGOMNL", "5J", "5039", "084")), "2027-03-19");
  const filled = fillBlanks(back, code)!;
  assert.deepEqual([filled.flightNumber, filled.bookingRef, filled.departTime, filled.label], ["5J 5039", "ABCDEF", "14:05", "Return"]);
  assert.deepEqual(missingFrom(filled), []);
  assert.equal(fillBlanks(back, readPass(pass(leg("ABCDEF", "MNLNGO", "5J", "5038", "078")), "2027-03-19")), null);
});

test("a boarding pass added to a flight updates it, unless it is for another one", () => {
  const out: FlightDetail = {
    id: "out", label: "Outbound", airline: "Philippine Airlines", flightNumber: "PR428", fromCode: "MNL", toCode: "NRT",
    date: "2026-11-12", departTime: "06:50", arriveTime: "12:15", notes: "Meet at 4", addedBy: "u", addedAt: "",
  };
  const back = { ...out, id: "back", flightNumber: "PR 407", fromCode: "KIX", toCode: "MNL", date: "2026-11-15" };
  const trip = [out, back];
  const [code] = readPass(pass(leg("8K4M9P", "MNLNRT", "PR", "0428", "316")), near);

  const same = updateFromPass(out, [{ ...code, departTime: "07:10" }], trip)!;
  assert.deepEqual(same.changed, ["departs 07:10", "booking code 8K4M9P"]);
  assert.deepEqual(same.flight, { ...out, departTime: "07:10", bookingRef: "8K4M9P" });
  assert.deepEqual(updateFromPass(same.flight, [code], trip)!.changed, []);

  // Moved to another flight on the same route
  const moved = updateFromPass(out, [{ ...code, flightNumber: "5J 5054", airline: "Cebu Pacific", date: "2026-11-13" }], trip)!;
  assert.deepEqual([moved.flight.flightNumber, moved.flight.airline, moved.flight.date], ["5J 5054", "Cebu Pacific", "2026-11-13"]);

  // The return's pass, added to the way out by mistake
  assert.equal(updateFromPass(out, [{ flightNumber: "PR 407", fromCode: "KIX", toCode: "MNL", date: "2026-11-15" }], trip), null);
});
