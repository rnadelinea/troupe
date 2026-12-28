import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeStoredTrips, serializeTrip } from "@/lib/trip-storage";
import type { Trip } from "@/types/trip";

function minimalTrip(overrides: Partial<Trip> = {}): Trip {
  return {
    id: "trip-custom-1",
    title: "Test Trip",
    subtitle: "Tokyo",
    startDate: "2026-12-01",
    endDate: "2026-12-03",
    summaryCurrency: "PHP",
    inviteCode: "ABC123",
    members: [
      {
        id: "u-1",
        name: "Sam",
        initials: "SA",
        color: "#0f766e",
        role: "owner",
        email: undefined as unknown as string,
        joinedAt: "2026-01-01T00:00:00.000Z",
      },
    ],
    days: [
      {
        id: "d-1",
        dayNumber: 1,
        date: "2026-12-01",
        city: "Tokyo",
      },
    ],
    placeLists: [],
    savedPlaces: [],
    items: [],
    travelSegments: {},
    details: undefined as unknown as Trip["details"],
    activityLog: [],
    ...overrides,
  };
}

test("normalizeStoredTrips migrates legacy default member on trip-japan-26 and backfills missing fields", () => {
  const seedTrip = minimalTrip({
    id: "trip-japan-26",
    placeLists: [{ id: "list-food", name: "Food", color: "#ea580c", createdBy: "u-you", createdAt: "2026-01-01" }],
    savedPlaces: [
      {
        id: "sp-1",
        name: "Ramen Shop",
        category: "food",
        defaultDurationMinutes: 60,
        location: { auto: null, manual: null, isOverridden: false, source: "manual" },
        budget: { auto: null, manual: null, isOverridden: false, source: "manual" },
        listIds: ["list-food"],
        klookPackages: [{ id: "pkg-1", name: "Standard", price: 1000, currency: "JPY" }],
        addedBy: "u-you",
        addedAt: "2026-01-01",
      },
    ],
    items: [
      {
        id: "it-1",
        dayId: "d-1",
        title: "Ramen Shop",
        category: "food",
        startMinutes: 720,
        durationMinutes: 60,
        location: { auto: null, manual: null, isOverridden: false, source: "manual" },
        budget: { auto: null, manual: null, isOverridden: false, source: "manual" },
        notes: "",
        checklist: [{ id: "c-1", text: "Reserve", done: false, assigneeIds: ["u-you"], checkedByIds: ["u-you"] }],
        savedLinks: [{ id: "lk-1", label: "Menu", url: "https://example.com" }],
        addedBy: "u-you",
        updatedBy: "u-you",
        updatedAt: "2026-01-01",
      },
    ],
    details: {
      flights: [],
      links: [],
      generalNotes: "Seed notes",
      checklist: [{ id: "dc-1", text: "Passport", done: false, assigneeIds: ["u-you"], checkedByIds: [], addedBy: "u-you" }],
    },
  });

  const stored = minimalTrip({
    id: "trip-japan-26",
    members: [
      {
        id: "u-you",
        name: "You (Nad)",
        initials: "YN",
        color: "#0f766e",
        role: "owner",
        email: "nad@troupe.app",
        joinedAt: "2026-01-01",
      },
      {
        id: "u-2",
        name: "Kai",
        initials: "KA",
        color: "#2563eb",
        role: "editor",
        email: undefined as unknown as string,
        joinedAt: "2026-01-01",
      },
    ],
    placeLists: [],
    savedPlaces: [
      {
        id: "sp-1",
        name: "Ramen Shop",
        category: "food",
        defaultDurationMinutes: 60,
        location: { auto: null, manual: null, isOverridden: false, source: "manual" },
        budget: { auto: null, manual: null, isOverridden: false, source: "manual" },
        listIds: undefined as unknown as string[],
        addedBy: "u-you",
        addedAt: "2026-01-01",
      },
    ],
    items: [
      {
        id: "it-1",
        dayId: "d-1",
        title: "Ramen Shop",
        category: "food",
        startMinutes: 720,
        durationMinutes: 60,
        location: { auto: null, manual: null, isOverridden: false, source: "manual" },
        budget: { auto: null, manual: null, isOverridden: false, source: "manual" },
        notes: "",
        checklist: [{ id: "c-1", text: "Reserve", done: false }],
        addedBy: "u-you",
        updatedBy: "u-you",
        updatedAt: "2026-01-01",
      },
    ],
    details: {
      flights: [],
      links: [],
      generalNotes: "My notes",
      checklist: [{ id: "dc-1", text: "Passport", done: false, addedBy: "u-you" }],
    },
  });

  const [normalized] = normalizeStoredTrips([stored], [seedTrip]);
  assert.equal(normalized.members[0].name, "Alex");
  assert.equal(normalized.members[0].initials, "AL");
  assert.equal(normalized.members[0].email, "alex@troupe.app");
  assert.equal(normalized.members[1].email, "");
  assert.deepEqual(normalized.placeLists, seedTrip.placeLists);
  assert.deepEqual(normalized.savedPlaces[0].listIds, ["list-food"]);
  assert.deepEqual(normalized.savedPlaces[0].klookPackages, seedTrip.savedPlaces[0].klookPackages);
  assert.deepEqual(normalized.items[0].checklist?.[0].assigneeIds, ["u-you"]);
  assert.deepEqual(normalized.items[0].checklist?.[0].checkedByIds, ["u-you"]);
  assert.deepEqual(normalized.items[0].savedLinks, seedTrip.items[0].savedLinks);
  assert.equal(normalized.details.generalNotes, "My notes");
  assert.deepEqual(normalized.details.checklist[0].assigneeIds, ["u-you"]);
  assert.deepEqual(normalized.details.checklist[0].checkedByIds, []);
});

test("normalizeStoredTrips preserves existing assigneeIds and creates default details when missing", () => {
  const raw = minimalTrip({
    details: undefined as unknown as Trip["details"],
    items: [
      {
        id: "it-2",
        dayId: "d-1",
        title: "Cafe",
        category: "food",
        startMinutes: 600,
        durationMinutes: 45,
        location: { auto: null, manual: null, isOverridden: false, source: "manual" },
        budget: { auto: null, manual: null, isOverridden: false, source: "manual" },
        notes: "",
        checklist: [{ id: "c-2", text: "Pay cash", done: true, assigneeIds: ["u-1"], checkedByIds: [] }],
        addedBy: "u-1",
        updatedBy: "u-1",
        updatedAt: "2026-01-01",
      },
    ],
  });

  const [normalized] = normalizeStoredTrips([raw], []);
  assert.equal(normalized.members[0].email, "");
  assert.deepEqual(normalized.placeLists, []);
  assert.deepEqual(normalized.details, {
    flights: [],
    links: [],
    generalNotes: "",
    checklist: [],
  });
  assert.deepEqual(normalized.items[0].checklist?.[0].assigneeIds, ["u-1"]);
  assert.deepEqual(normalized.items[0].checklist?.[0].checkedByIds, []);
});

test("serializeTrip strips localDataUrl and caches output per trip object reference", () => {
  const trip = minimalTrip({
    items: [
      {
        id: "it-photo",
        dayId: "d-1",
        title: "Shrine",
        category: "sight",
        startMinutes: 540,
        durationMinutes: 90,
        location: { auto: null, manual: null, isOverridden: false, source: "manual" },
        budget: { auto: null, manual: null, isOverridden: false, source: "manual" },
        notes: "",
        attachments: [
          {
            id: "img-1",
            label: "Gate",
            mimeType: "image/jpeg",
            width: 800,
            height: 600,
            sizeBytes: 12345,
            uploadedBy: "u-1",
            uploadedAt: "2026-01-01",
            localDataUrl: "data:image/jpeg;base64,AAAA",
          },
        ],
        addedBy: "u-1",
        updatedBy: "u-1",
        updatedAt: "2026-01-01",
      },
    ],
  });

  const first = serializeTrip(trip);
  const second = serializeTrip(trip);
  assert.equal(first, second);
  assert.equal(first.includes("localDataUrl"), false);
  const parsed = JSON.parse(first) as Trip;
  assert.equal(parsed.items[0].attachments?.[0].id, "img-1");
  assert.equal(parsed.items[0].attachments?.[0].localDataUrl, undefined);

  const mutatedCopy: Trip = { ...trip, title: "Updated Title" };
  const third = serializeTrip(mutatedCopy);
  assert.notEqual(third, first);
  assert.equal((JSON.parse(third) as Trip).title, "Updated Title");
});
