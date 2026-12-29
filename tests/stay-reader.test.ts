import assert from "node:assert/strict";
import test from "node:test";
import { cleanBooking } from "@/lib/image-validation";
import { placeStay, readStay, stayNotes, withStayDetails, withStaySpot } from "@/lib/stay-reader";
import type { Word } from "@/lib/ticket";
import type { Trip } from "@/types/trip";

const w = (x: number, y: number, text: string, height = 7, width = text.length * 3.5): Word => ({ x, y, text, width, height });

/** Laid out as Agoda does it: two columns, and the local script again in smaller print */
const page = [
  w(45, 100, "Property :"), w(145, 99, "ホテル京都", 7, 36), w(183, 99, "(Hotel"), w(303, 93, "Room Type :"), w(435, 95, "Standard Double"),
  w(145, 109, "Kyoto Hachijo)"), w(145, 117, "ホテル京都", 6), w(303, 108, "Promotion :"),
  w(45, 135, "Address :"), w(145, 134, "13, Higashikujo,"), w(145, 144, "Kyoto, Japan"), w(145, 162, "南区東九条13", 6),
  w(45, 179, "Property Contact Number :"), w(145, 179, "+8175000000"),
  w(49, 268, "Arrival :"), w(125, 269, "January 31, 2027"), w(232, 268, "Departure :"), w(330, 269, "February 3, 2027"),
];

test("a confirmation's hotel, address and dates are read across two columns", () => {
  assert.deepEqual(readStay(page), {
    name: "Hotel Kyoto Hachijo",
    localName: "ホテル京都",
    address: "13, Higashikujo, Kyoto, Japan",
    localAddress: "南区東九条13",
    phone: "+8175000000",
    room: "Standard Double",
    checkIn: "2027-01-31",
    checkOut: "2027-02-03",
  });
});

test("labels with their value in the same line, and other date orders", () => {
  assert.deepEqual(readStay([w(40, 10, "Hotel: Sea View"), w(40, 30, "Check-in: Sun, 31 Jan 2027"), w(40, 45, "Check-out: 2027-02-02")]),
    { name: "Sea View", checkIn: "2027-01-31", checkOut: "2027-02-02" });
});

test("nothing is read unless the hotel and both dates are clear", () => {
  assert.equal(readStay(page.filter((word) => word.text !== "February 3, 2027")), null);
  assert.equal(readStay(page.filter((word) => word.text !== "Property :")), null);
});

const trip = {
  days: ["2027-01-30", "2027-01-31", "2027-02-01", "2027-02-02"].map((date, i) => ({ id: `d${i}`, date, city: i ? "Kyoto" : "Osaka" })),
  items: [],
} as unknown as Trip;
const stay = { name: "Hotel Kyoto", address: "Minami-ku, Kyoto, Japan", checkIn: "2027-01-31", checkOut: "2027-02-05" };

test("a stay goes on its check-in day, ending with the trip at the latest", () => {
  assert.deepEqual(placeStay(trip, stay), { kind: "new", dayId: "d1", nights: 2, city: "Kyoto" });
  assert.deepEqual(placeStay(trip, { ...stay, checkIn: "2027-02-02" }), { kind: "outside" });
  assert.deepEqual(placeStay(trip, { ...stay, checkIn: "2027-03-01" }), { kind: "outside" });
});

test("a hotel already checking in that day isn't added twice", () => {
  const booked = { ...trip, items: [{ id: "h", dayId: "d1", stay: "in", title: "Check in at Hotel Kyoto" }] } as unknown as Trip;
  assert.deepEqual(placeStay(booked, stay), { kind: "there", itemId: "h" });
});

const full = readStay([
  ...page,
  w(45, 20, "Booking ID :"), w(144, 20, "1234567890"), w(45, 52, "Client :"), w(144, 52, "Sam Reyes"), w(45, 68, "Member ID :"), w(144, 68, "99887766"),
  w(303, 20, "Number of Rooms:"), w(464, 23, "1"), w(303, 36, "Number of Children :"), w(464, 38, "0"), w(303, 52, "Number of Adults :"), w(464, 54, "2"),
  w(45, 216, "Cancellation Policy: Non-Refundable. Failure to arrive is a No-"), w(45, 226, "Show."), w(45, 245, "Benefits Included Coffee, Free WiFi"),
  w(54, 286, "Payment Method : MasterCard"), w(241, 286, "Card No : XXXX-1111"), w(49, 300, "Booked And Payable Through :"), w(60, 314, "Agoda Company Pte, Ltd."),
  w(42, 358, "Remarks :"), w(42, 368, "LargeBed, AdditionalNotes:Luggage storage."), w(42, 398, "City tax information"),
  w(55, 484, "you must present a valid photo ID with your address confirming the same name as the lead guest"),
])!;

test("everything useful is kept, and card and member numbers aren't", () => {
  assert.equal(full.reference, "1234567890");
  assert.equal(full.cancellation, "Non-Refundable. Failure to arrive is a No-Show.");
  assert.equal(full.children, undefined);
  assert.equal(stayNotes(full), [
    "Booking ID: 1234567890 (Agoda)",
    "Name: Sam Reyes",
    "Phone: +8175000000",
    "Room: Standard Double, 1 room, 2 adults",
    "Included: Coffee, Free WiFi",
    "Requested: Large bed, Luggage storage",
    "Bring: Photo ID showing your address, in the lead guest’s name",
    "City tax may be charged at check-in",
    "Non-refundable",
  ].join("\n"));
  assert.doesNotMatch(JSON.stringify(full), /99887766|1111|MasterCard/);
});

const city = { address: "Kyoto", city: "Kyoto", lat: 35.0116, lng: 135.7681 };
const at = (value: object) => ({ auto: null, manual: value, isOverridden: true, source: "manual" });
const planned = (notes: string, value: object = city) => ({
  ...trip,
  savedPlaces: [],
  items: [{ id: "h", stayId: "h", stay: "in", notes, location: at(value) }, { id: "h-out", stayId: "h", stay: "out", notes: "", location: at(value) }],
  details: { bookingScreenshots: [{ id: "p" }] },
}) as unknown as Trip;

test("a stay already planned gets its address at both ends, its notes, its booking and its pin", () => {
  const filled = withStayDetails(planned(""), "h", full, ["p"]);
  assert.deepEqual(filled.items.map((i) => i.location.manual?.address), [full.address, full.address]);
  assert.equal(filled.items[0].notes, stayNotes(full));
  assert.equal(filled.items[1].notes, "");
  assert.equal(filled.details.bookingScreenshots?.[0].stopId, "h");
  const pinned = withStaySpot(filled, "h", { lat: 34.98, lng: 135.76 });
  assert.deepEqual(pinned.items.map((i) => i.location.manual?.lat), [34.98, 34.98]);
});

test("what someone typed or pinned stays", () => {
  const own = planned("Ask for a quiet room", { ...city, address: "My own words", lat: 34.9, lng: 135.7 });
  const filled = withStaySpot(withStayDetails(own, "h", full, ["p"]), "h", { lat: 1, lng: 1 });
  assert.deepEqual(filled.items.map((i) => i.location), own.items.map((i) => i.location));
  assert.equal(filled.items[0].notes, "Ask for a quiet room");
});

test("a booking in a trip file keeps only what is known", () => {
  assert.deepEqual(cleanBooking({ ...full, extra: "x", rooms: "many" }), (({ rooms: _, ...rest }) => rest)(full));
  assert.equal(cleanBooking({ ...full, checkIn: "soon" }), undefined);
});
