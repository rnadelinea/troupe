import assert from "node:assert/strict";
import test from "node:test";
import { placeStay, readStay } from "@/lib/stay-reader";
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
