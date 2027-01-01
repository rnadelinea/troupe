import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isStopBooked } from "@/lib/booked";
import { withSameBooked } from "@/lib/stops";
import type { ItineraryItem, Trip } from "@/types/trip";

const emptyField = { auto: null, manual: null, isOverridden: false, source: "manual" as const };

function makeItem(overrides: Partial<ItineraryItem> = {}): ItineraryItem {
  return {
    id: "stop-1",
    dayId: "day-1",
    title: "TeamLab",
    category: "activity",
    startMinutes: 600,
    durationMinutes: 90,
    notes: "",
    location: emptyField,
    budget: emptyField,
    addedBy: "u1",
    updatedAt: "2027-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeTrip(overrides: Partial<Trip> = {}): Trip {
  return {
    id: "trip-1",
    title: "Japan",
    startDate: "2027-01-31",
    endDate: "2027-02-02",
    summaryCurrency: "PHP",
    inviteCode: "ABC123",
    members: [],
    days: [{ id: "day-1", dayNumber: 1, date: "2027-01-31", city: "Kyoto" }],
    placeLists: [],
    savedPlaces: [],
    items: [],
    travelSegments: {},
    details: { flights: [], links: [], generalNotes: "", checklist: [] },
    activityLog: [],
    ...overrides,
  };
}

describe("isStopBooked", () => {
  it("returns false for unbooked stops", () => {
    const item = makeItem();
    assert.equal(isStopBooked(makeTrip({ items: [item] }), item), false);
  });

  it("returns true when explicitly marked booked", () => {
    const item = makeItem({ booked: true });
    assert.equal(isStopBooked(makeTrip({ items: [item] }), item), true);
  });

  it("returns true when a ticket screenshot or pass code is linked to the stop", () => {
    const item = makeItem({ id: "s-ticket" });
    const withPhoto = makeTrip({
      items: [item],
      details: {
        flights: [],
        links: [],
        generalNotes: "",
        checklist: [],
        bookingScreenshots: [
          {
            id: "att-1",
            label: "QR",
            mimeType: "image/png",
            width: 100,
            height: 100,
            sizeBytes: 1000,
            uploadedBy: "u1",
            uploadedAt: "2027-01-01T00:00:00.000Z",
            stopId: "s-ticket",
          },
        ],
      },
    });
    assert.equal(isStopBooked(withPhoto, item), true);

    const withCode = makeTrip({
      items: [item],
      details: {
        flights: [],
        links: [],
        generalNotes: "",
        checklist: [],
        savedCodes: [
          {
            id: "code-1",
            label: "USJ",
            format: "QRCode",
            data: "abc",
            modules: "1",
            width: 1,
            height: 1,
            stopId: "s-ticket",
            addedBy: "u1",
            addedAt: "2027-01-01T00:00:00.000Z",
          },
        ],
      },
    });
    assert.equal(isStopBooked(withCode, item), true);
  });

  it("shares booked state across paired hotel check-in and check-out", () => {
    const checkIn = makeItem({ id: "stay-in", category: "stay", stay: "in", stayId: "stay-1", booked: true });
    const checkOut = makeItem({ id: "stay-out", category: "stay", stay: "out", stayId: "stay-1" });
    const trip = makeTrip({ items: [checkIn, checkOut] });
    assert.equal(isStopBooked(trip, checkOut), true);
    const synced = withSameBooked(trip.items, "stay-in");
    assert.equal(synced.find((i) => i.id === "stay-out")?.booked, true);
  });

  it("detects booked flights from bookingRef or valid boarding passes", () => {
    const flightStop = makeItem({ id: "fl-1~fly", flightId: "fl-1", flightPart: "fly", category: "transit" });
    const unbookedFlight = makeTrip({
      details: {
        flights: [
          {
            id: "fl-1",
            label: "Outbound",
            airline: "PAL",
            flightNumber: "PR438",
            fromCode: "MNL",
            toCode: "NGO",
            date: "2027-01-31",
            departTime: "07:35",
            arriveTime: "12:35",
            addedBy: "u1",
            addedAt: "2027-01-01T00:00:00.000Z",
          },
        ],
        links: [],
        generalNotes: "",
        checklist: [],
      },
    });
    assert.equal(isStopBooked(unbookedFlight, flightStop), false);

    const bookedFlight = makeTrip({
      details: {
        ...unbookedFlight.details,
        flights: [{ ...unbookedFlight.details.flights[0], bookingRef: "8K4M9P" }],
      },
    });
    assert.equal(isStopBooked(bookedFlight, flightStop), true);
  });
});
