import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { dayLine, passesFor, stayOn } from "@/lib/passes";
import { rebase } from "@/lib/sync/cells";
import { readTripFile } from "@/lib/trip-import";
import type { ImageAttachment, SavedPassCode, Trip } from "@/types/trip";

function makeTrip(overrides: Partial<Trip> = {}): Trip {
  return {
    id: "trip-test",
    title: "Japan Winter",
    startDate: "2027-01-31",
    endDate: "2027-02-04",
    summaryCurrency: "PHP",
    inviteCode: "TEST1234",
    members: [
      {
        id: "u-1",
        name: "Alex",
        initials: "AL",
        color: "#243a5e",
        role: "owner",
        email: "alex@example.com",
        joinedAt: "2026-12-01T00:00:00.000Z",
      },
    ],
    days: [
      { id: "d-1", dayNumber: 1, date: "2027-01-31", city: "Kyoto" },
      { id: "d-2", dayNumber: 2, date: "2027-02-01", city: "Kyoto" },
      { id: "d-3", dayNumber: 3, date: "2027-02-02", city: "Kyoto" },
      { id: "d-4", dayNumber: 4, date: "2027-02-03", city: "Osaka" },
    ],
    placeLists: [],
    savedPlaces: [],
    items: [],
    travelSegments: {},
    details: {
      flights: [],
      links: [],
      generalNotes: "",
      checklist: [],
      bookingScreenshots: [],
      savedCodes: [],
    },
    activityLog: [],
    ...overrides,
  };
}

const sampleCode = (extra: Partial<SavedPassCode> = {}): SavedPassCode => ({
  id: "code-1",
  label: "USJ Entry",
  format: "QRCode",
  data: "VGVzdA==",
  modules: "////////",
  width: 21,
  height: 21,
  addedBy: "u-1",
  addedAt: "2026-12-29T00:00:00.000Z",
  ...extra,
});

const samplePhoto = (extra: Partial<ImageAttachment> = {}): ImageAttachment => ({
  id: "img-1",
  label: "Shinkansen Ticket",
  mimeType: "image/webp",
  width: 800,
  height: 600,
  sizeBytes: 12000,
  uploadedBy: "u-1",
  uploadedAt: "2026-12-29T00:00:00.000Z",
  ...extra,
});

test("flights without a valid boarding pass stay out of Passes; flights with one appear", () => {
  const baseFlight = {
    id: "flt-0",
    label: "Outbound",
    airline: "JAL",
    flightNumber: "JL 78",
    fromCode: "MNL",
    toCode: "NGO",
    date: "2027-01-30",
    departTime: "23:40",
    arriveTime: "04:40",
    bookingRef: "ABC123",
    addedBy: "u-1",
    addedAt: "2026-12-01T00:00:00.000Z",
  };
  const noPass = makeTrip({
    details: { flights: [baseFlight], links: [], generalNotes: "", checklist: [] },
  });
  const emptyRes = passesFor(noPass, new Date("2027-01-25T06:00:00Z"));
  assert.equal(emptyRes.focus, null);
  assert.equal(emptyRes.isEmpty, true);

  const flaggedOnly = makeTrip({
    details: {
      flights: [{ ...baseFlight, attachments: [samplePhoto({ notBoardingPass: true })] }],
      links: [],
      generalNotes: "",
      checklist: [],
    },
  });
  assert.equal(passesFor(flaggedOnly, new Date("2027-01-25T06:00:00Z")).isEmpty, true);

  const withCode = makeTrip({
    details: {
      flights: [baseFlight],
      links: [],
      generalNotes: "",
      checklist: [],
      savedCodes: [sampleCode({ flightId: "flt-0" })],
    },
  });
  const res = passesFor(withCode, new Date("2027-01-25T06:00:00Z"));
  assert.equal(res.focus?.date, "2027-01-30");
  assert.equal(res.focus?.flights.length, 1);
  assert.equal(res.focus?.flights[0].flight.id, "flt-0");
});

test("00:30 departure with a boarding pass shows under Today the evening before (within 24h)", () => {
  const trip = makeTrip({
    details: {
      flights: [
        {
          id: "flt-red-eye",
          label: "Outbound",
          airline: "Cebu Pacific",
          flightNumber: "5J 5038",
          fromCode: "MNL",
          toCode: "NGO",
          date: "2027-01-31",
          departTime: "00:30",
          arriveTime: "05:30",
          attachments: [samplePhoto({ id: "bp-1", label: "Boarding pass" })],
          addedBy: "u-1",
          addedAt: "2026-12-01T00:00:00.000Z",
        },
      ],
      links: [],
      generalNotes: "",
      checklist: [],
    },
  });
  // 2027-01-30 20:00 in Asia/Tokyo (UTC+9) = 19:00 MNL (UTC+8), 5.5 hours before departure
  const res = passesFor(trip, new Date("2027-01-30T11:00:00Z"));
  assert.equal(res.focus?.isToday, true);
  assert.equal(res.focus?.label, "Today");
  assert.equal(res.focus?.flights.length, 1);
  assert.equal(res.focus?.flights[0].flight.id, "flt-red-eye");
  assert.equal(res.later.length, 0);
});

test("stayOn finds a mid-stay hotel between check-in and check-out", () => {
  const loc = {
    auto: { address: "Kyoto Station", city: "Kyoto", lat: 34.9858, lng: 135.7588 },
    manual: null,
    isOverridden: false,
    source: "manual" as const,
  };
  const budget = { auto: null, manual: null, isOverridden: false, source: "manual" as const };
  const trip = makeTrip({
    items: [
      {
        id: "stay-in",
        dayId: "d-1",
        title: "Check in at Hotel Granvia",
        category: "stay",
        stay: "in",
        stayId: "s-1",
        startMinutes: 900,
        durationMinutes: 30,
        notes: "",
        location: loc,
        budget,
        addedBy: "u-1",
        updatedAt: "2026-12-01T00:00:00.000Z",
      },
      {
        id: "stay-out",
        dayId: "d-4",
        title: "Check out of Hotel Granvia",
        category: "stay",
        stay: "out",
        stayId: "s-1",
        startMinutes: 600,
        durationMinutes: 30,
        notes: "",
        location: loc,
        budget,
        addedBy: "u-1",
        updatedAt: "2026-12-01T00:00:00.000Z",
      },
    ],
  });
  assert.equal(stayOn(trip, "2027-01-31")?.title, "Hotel Granvia");
  assert.equal(stayOn(trip, "2027-02-01")?.title, "Hotel Granvia");
  assert.equal(stayOn(trip, "2027-02-02")?.title, "Hotel Granvia");
  assert.equal(stayOn(trip, "2027-02-03"), null);
});

test("stop-linked tickets follow moved stops and fall back to Whole trip when stop is removed", () => {
  const stop = {
    id: "it-usj",
    dayId: "d-2",
    title: "Universal Studios Japan",
    category: "activity" as const,
    startMinutes: 540,
    durationMinutes: 480,
    notes: "",
    location: { auto: null, manual: null, isOverridden: false, source: "manual" as const },
    budget: { auto: null, manual: null, isOverridden: false, source: "manual" as const },
    addedBy: "u-1",
    updatedAt: "2026-12-01T00:00:00.000Z",
  };
  const trip = makeTrip({
    items: [stop],
    details: {
      flights: [],
      links: [],
      generalNotes: "",
      checklist: [],
      bookingScreenshots: [samplePhoto({ stopId: "it-usj" })],
      savedCodes: [sampleCode({ stopId: "it-usj" })],
    },
  });

  // On day 2 (2027-02-01)
  const before = passesFor(trip, new Date("2027-01-25T00:00:00Z"));
  assert.equal(before.focus?.date, "2027-02-01");
  assert.equal(before.focus?.tickets.length, 2);
  assert.equal(before.wholeTrip.length, 0);

  // Move stop to day 4 (2027-02-03)
  const moved = passesFor(
    { ...trip, items: [{ ...stop, dayId: "d-4" }] },
    new Date("2027-01-25T00:00:00Z")
  );
  assert.equal(moved.focus?.date, "2027-02-03");
  assert.equal(moved.focus?.tickets.length, 2);

  // Remove stop -> both move to Whole trip
  const removed = passesFor({ ...trip, items: [] }, new Date("2027-01-25T00:00:00Z"));
  assert.equal(removed.focus, null);
  assert.equal(removed.wholeTrip.length, 2);
});

test("dayLine shows hotel only on today and opens single pass directly", () => {
  const stop = {
    id: "it-1",
    dayId: "d-2",
    title: "USJ",
    category: "activity" as const,
    startMinutes: 540,
    durationMinutes: 480,
    notes: "",
    location: { auto: null, manual: null, isOverridden: false, source: "manual" as const },
    budget: { auto: null, manual: null, isOverridden: false, source: "manual" as const },
    addedBy: "u-1",
    updatedAt: "2026-12-01T00:00:00.000Z",
  };
  const stay = {
    id: "stay-1",
    dayId: "d-1",
    title: "Check in at Park Hyatt",
    category: "stay" as const,
    stay: "in" as const,
    stayId: "s-1",
    startMinutes: 900,
    durationMinutes: 30,
    notes: "",
    location: {
      auto: { address: "Kyoto", city: "Kyoto", lat: 35.0, lng: 135.78 },
      manual: null,
      isOverridden: false,
      source: "manual" as const,
    },
    budget: { auto: null, manual: null, isOverridden: false, source: "manual" as const },
    addedBy: "u-1",
    updatedAt: "2026-12-01T00:00:00.000Z",
  };
  const trip = makeTrip({
    items: [stay, stop],
    details: {
      flights: [],
      links: [],
      generalNotes: "",
      checklist: [],
      savedCodes: [sampleCode({ stopId: "it-1" })],
    },
  });

  // Not today: day 1 has no hotel line; day 2 has single ticket
  assert.equal(dayLine(trip, trip.days[0], new Date("2027-01-20T00:00:00Z")), null);
  const d2 = dayLine(trip, trip.days[1], new Date("2027-01-20T00:00:00Z"));
  assert.equal(d2?.text, "Ticket");
  assert.equal(d2?.single?.id, "code-1");

  // On today (2027-01-31 in Kyoto): day 1 shows hotel
  const d1Today = dayLine(trip, trip.days[0], new Date("2027-01-31T03:00:00Z"));
  assert.equal(d1Today?.text, "Hotel");
  assert.equal(d1Today?.hotelOnly?.title, "Park Hyatt");
});

test("hotels appear in Passes only on Today with a location and when not hidden", () => {
  const loc = {
    auto: { address: "Kyoto Station", city: "Kyoto", lat: 34.9858, lng: 135.7588 },
    manual: null,
    isOverridden: false,
    source: "manual" as const,
  };
  const budget = { auto: null, manual: null, isOverridden: false, source: "manual" as const };
  const stay = {
    id: "stay-in",
    dayId: "d-1",
    title: "Check in at Hotel Granvia",
    category: "stay" as const,
    stay: "in" as const,
    stayId: "s-1",
    startMinutes: 900,
    durationMinutes: 30,
    notes: "",
    location: loc,
    budget,
    addedBy: "u-1",
    updatedAt: "2026-12-01T00:00:00.000Z",
  };
  const futureTicket = sampleCode({ id: "c-future", stopId: "stop-1" });
  const stop = {
    id: "stop-1",
    dayId: "d-1",
    title: "USJ",
    category: "activity" as const,
    startMinutes: 540,
    durationMinutes: 360,
    notes: "",
    location: loc,
    budget,
    addedBy: "u-1",
    updatedAt: "2026-12-01T00:00:00.000Z",
  };
  const trip = makeTrip({
    items: [stay, stop],
    details: { flights: [], links: [], generalNotes: "", checklist: [], savedCodes: [futureTicket] },
  });

  // Before the trip starts, hotel never attaches to a future focus date
  const before = passesFor(trip, new Date("2027-01-20T00:00:00Z"));
  assert.equal(before.focus?.isToday, false);
  assert.equal(before.focus?.hotel, null);

  // On Today (2027-01-31 in Kyoto), hotel shows unless hidden
  const today = passesFor(trip, new Date("2027-01-31T03:00:00Z"));
  assert.equal(today.focus?.hotel?.title, "Hotel Granvia");
  const hidden = passesFor(trip, new Date("2027-01-31T03:00:00Z"), {
    hiddenStayIds: new Set(["s-1"]),
  });
  assert.equal(hidden.focus?.hotel, null);
});

test("stopId, notBoardingPass, and savedCodes survive trip import and CRDT rebase, and firestore.rules allows savedCodes", () => {
  const trip = makeTrip({
    details: {
      flights: [],
      links: [],
      generalNotes: "",
      checklist: [],
      bookingScreenshots: [
        {
          ...samplePhoto({ stopId: "it-99", notBoardingPass: true }),
          localDataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        },
      ],
      savedCodes: [sampleCode({ stopId: "it-99" })],
    },
  });

  const imported = readTripFile(JSON.stringify(trip), { uid: "uid-1", email: "alex@example.com" });
  assert.equal(imported.trip.details.bookingScreenshots?.[0]?.stopId, "it-99");
  assert.equal(imported.trip.details.bookingScreenshots?.[0]?.notBoardingPass, true);
  assert.equal(imported.trip.details.savedCodes?.[0]?.stopId, "it-99");
  assert.equal(imported.trip.details.savedCodes?.[0]?.data, "VGVzdA==");

  const base = makeTrip();
  const mine = makeTrip({
    details: { ...base.details, savedCodes: [sampleCode({ id: "c-mine", stopId: "it-1" })] },
  });
  const theirs = makeTrip({
    details: { ...base.details, savedCodes: [sampleCode({ id: "c-theirs", label: "Klook" })] },
  });
  const merged = rebase(theirs, base, mine);
  assert.equal(merged.details.savedCodes?.length, 2);

  const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
  assert.match(rules, /'savedCodes'/);
});
