import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { buildTripCalendar } from "@/lib/export-calendar";
import { MAX_CANVAS_AREA, renderTripPages, safeCanvasScale, wrap } from "@/lib/export-image";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@/lib/brands") {
      return {
        url: "data:text/javascript," + encodeURIComponent("export const railwayLogo = () => undefined;"),
        shortCircuit: true,
      };
    }
    return next(specifier, context);
  },
});
import { flightInstants, timeInAir } from "@/lib/flights";
import {
  buildKmlForPlaces,
  buildMultiStopMapsUrl,
  buildSinglePlaceMapsUrl,
} from "@/lib/google-maps";
import type { ExchangeRatesState, FlightDetail, SavedPlace, Trip } from "@/types/trip";

const RATES = {
  home: "PHP",
  base: "PHP",
  source: "manual",
  toPhp: { PHP: 1, JPY: 0.38, KRW: 0.042, USD: 56 },
  updatedAt: "2027-01-01T00:00:00Z",
} as unknown as ExchangeRatesState;

function makeFlight(overrides: Partial<FlightDetail>): FlightDetail {
  return {
    id: "f1",
    label: "Flight",
    airline: "ANA",
    flightNumber: "NH110",
    fromCode: "HND",
    toCode: "JFK",
    date: "2027-01-10",
    departTime: "17:00",
    arriveTime: "16:30",
    addedBy: "Ana",
    addedAt: "2027-01-01T00:00:00Z",
    ...overrides,
  };
}

function makeTrip(flights: FlightDetail[]): Trip {
  return {
    id: "t1",
    title: "Test Trip",
    startDate: "2027-01-10",
    endDate: "2027-01-12",
    members: [{ id: "m1", name: "Ana" }],
    days: [],
    items: [],
    savedPlaces: [],
    placeLists: [],
    travelSegments: {},
    details: { flights, hotels: [], generalNotes: "" },
  } as unknown as Trip;
}

function makePlace(id: string, name: string, lat: number, lng: number, extra: Partial<SavedPlace> = {}): SavedPlace {
  return {
    id,
    name,
    category: "sight",
    budget: {
      auto: null,
      manual: null,
      isOverridden: false,
      source: "manual",
      sourceLabel: "Manual",
      fetchedAt: "2027-01-01T00:00:00Z",
    },
    location: {
      auto: { address: "1-1 Test", city: "Kyoto", lat, lng },
      manual: null,
      isOverridden: false,
      source: "guide",
      sourceLabel: "Guide",
      fetchedAt: "2027-01-01T00:00:00Z",
    },
    ...extra,
  } as unknown as SavedPlace;
}

function parseIcsInstant(ics: string, field: "DTSTART" | "DTEND"): Date {
  const m = ics.replace(/\r\n /g, "").match(new RegExp(`${field}:(\\d{4})(\\d{2})(\\d{2})T(\\d{2})(\\d{2})(\\d{2})Z`));
  assert.ok(m, `Missing ${field} UTC timestamp in:\n${ics}`);
  return new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`);
}

test("westbound cross-timezone same-day flight keeps dayOffset 0", () => {
  const f = makeFlight({ fromCode: "HND", toCode: "JFK", date: "2027-01-10", departTime: "17:00", arriveTime: "16:30" });
  const instants = flightInstants(f);
  assert.ok(instants);
  assert.equal(instants.dayOffset, 0);
  assert.equal(instants.minutes, 810); // 13h 30m
  const air = timeInAir(f);
  assert.equal(air.nextDay, false);
  assert.equal(air.dayOffset, 0);
  assert.equal(air.label, "13h 30m");
});

test("eastbound next-day flight uses dayOffset 1", () => {
  const f = makeFlight({ fromCode: "JFK", toCode: "NRT", date: "2027-01-10", departTime: "13:00", arriveTime: "17:00" });
  const instants = flightInstants(f);
  assert.ok(instants);
  assert.equal(instants.dayOffset, 1);
  assert.equal(instants.minutes, 840); // 14h 0m
  const air = timeInAir(f);
  assert.equal(air.nextDay, true);
  assert.equal(air.dayOffset, 1);
  assert.equal(air.label, "14h");
});

test("+2 day flight steps forward until arrival is after departure", () => {
  const f = makeFlight({ fromCode: "JFK", toCode: "NRT", date: "2027-01-10", departTime: "22:00", arriveTime: "02:00" });
  const instants = flightInstants(f);
  assert.ok(instants);
  assert.equal(instants.dayOffset, 2);
  assert.equal(instants.minutes, 840); // 14h 0m
  assert.equal(instants.landed.toISOString(), "2027-01-11T17:00:00.000Z");
  const air = timeInAir(f);
  assert.equal(air.nextDay, true);
  assert.equal(air.dayOffset, 2);
});

test("DST transition flight computes exact UTC duration", () => {
  // 2027-03-14 is US spring forward (EST UTC-5 -> EDT UTC-4 at 02:00 local).
  // London is still GMT (UTC+0). JFK 22:00 EDT (2027-03-15T02:00Z) -> LHR 10:00 GMT (2027-03-15T10:00Z) = 8h.
  const f = makeFlight({ fromCode: "JFK", toCode: "LHR", date: "2027-03-14", departTime: "22:00", arriveTime: "10:00" });
  const instants = flightInstants(f);
  assert.ok(instants);
  assert.equal(instants.dayOffset, 1);
  assert.equal(instants.minutes, 480);
  assert.equal(timeInAir(f).label, "8h");

  // On 2027-03-13 (before US spring forward), JFK 22:00 EST (2027-03-14T03:00Z) -> LHR 10:00 GMT (2027-03-14T10:00Z) = 7h.
  const beforeDst = makeFlight({ fromCode: "JFK", toCode: "LHR", date: "2027-03-13", departTime: "22:00", arriveTime: "10:00" });
  assert.equal(flightInstants(beforeDst)?.minutes, 420);
});

test("invalid flight date or time returns null safely", () => {
  assert.equal(flightInstants(makeFlight({ date: "not-a-date" })), null);
  assert.equal(flightInstants(makeFlight({ departTime: "bad" })), null);
  assert.deepEqual(timeInAir(makeFlight({ date: "" })), { label: "", nextDay: false, dayOffset: 0 });
});

test("ICS flight event guarantees DTEND > DTSTART and omits orphan comma for blank airline", () => {
  const ics = buildTripCalendar(
    makeTrip([
      makeFlight({
        id: "f-west",
        airline: "",
        flightNumber: "",
        fromCode: "HND",
        toCode: "JFK",
        date: "2027-01-10",
        departTime: "17:00",
        arriveTime: "16:30",
      }),
      makeFlight({
        id: "f-plus2",
        airline: "JAL",
        flightNumber: "JL3",
        fromCode: "JFK",
        toCode: "NRT",
        date: "2027-01-12",
        departTime: "22:00",
        arriveTime: "02:00",
      }),
    ]),
    { includeNotes: false, includeFlights: true },
    new Date("2027-01-01T00:00:00Z")
  );
  const events = ics.split("BEGIN:VEVENT").slice(1);
  assert.equal(events.length, 2);

  const west = events[0];
  assert.ok(parseIcsInstant(west, "DTEND").getTime() > parseIcsInstant(west, "DTSTART").getTime());
  assert.ok(west.includes("SUMMARY:HND to JFK\r\n"));
  assert.ok(!west.includes("SUMMARY:,"));

  const plus2 = events[1];
  const diffMin = (parseIcsInstant(plus2, "DTEND").getTime() - parseIcsInstant(plus2, "DTSTART").getTime()) / 60_000;
  assert.equal(diffMin, 840);
  assert.ok(plus2.includes("SUMMARY:JAL JL3\\, JFK to NRT\r\n"));
});

test("KML and multi-stop Maps URLs filter (0,0)/NaN coordinates and strip illegal XML control chars", () => {
  const good1 = makePlace("p1", "Kiyomizu\x00-\x08dera\x0B\x0C\x1F", 34.9949, 135.785, { notes: "Line1\nLine2\x07" });
  const good2 = makePlace("p2", "Fushimi Inari", 34.9671, 135.7727);
  const zero = makePlace("p3", "Zero Island", 0, 0);
  const nan = makePlace("p4", "NaN Place", Number.NaN, 135.7);

  const kml = buildKmlForPlaces({
    documentName: "My\x02Trip",
    lists: [],
    places: [good1, zero, nan, good2],
    travelerCount: 1,
    rates: RATES,
  });
  assert.ok(kml.includes("Kiyomizu-dera"));
  assert.ok(kml.includes("Line1\nLine2"));
  assert.ok(!/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(kml));
  assert.ok(!kml.includes("Zero Island"));
  assert.ok(!kml.includes("NaN Place"));
  assert.ok(kml.includes("Fushimi Inari"));

  const url = buildMultiStopMapsUrl([zero, nan, good1, good2]);
  assert.ok(url && url.includes("Kiyomizu") && url.includes("Fushimi"));
  assert.ok(!url.includes("Zero") && !url.includes("NaN"));
  assert.equal(buildMultiStopMapsUrl([zero, nan]), null);

  const single = buildSinglePlaceMapsUrl("Tokyo Tower", { address: "", city: "", lat: 35.6586, lng: 139.7454 });
  assert.equal(new URL(single).searchParams.get("query"), "Tokyo Tower");
});

test("wrap() terminates on zero/narrow width and handles surrogate pairs safely", () => {
  const fakeCtx = {
    font: "",
    measureText: (s: string) => ({ width: [...s].length * 10 }),
  };
  assert.deepEqual(wrap(fakeCtx, "abc", 0, 20, 400), ["a", "b", "c"]);
  assert.deepEqual(wrap(fakeCtx, "abc", -50, 20, 400), ["a", "b", "c"]);
  assert.deepEqual(wrap(fakeCtx, "🗼", 0, 20, 400), ["🗼"]);
  assert.deepEqual(wrap(fakeCtx, "a🗼b c", 20, 20, 400, 1), ["a…"]);
  assert.deepEqual(wrap(fakeCtx, "🗼🗼🗼", 20, 20, 400, 1), ["🗼…"]);
});

test("safeCanvasScale caps canvas pixel area under iOS Safari's limit", () => {
  assert.equal(safeCanvasScale(1080, 5000, 1), 1);
  const capped = safeCanvasScale(1080, 30_000, 1);
  assert.ok(capped < 1);
  assert.ok(Math.floor(1080 * capped) * Math.floor(30_000 * capped) <= MAX_CANVAS_AREA);

  const scaledCap = safeCanvasScale(1700, 12_000, 1.5);
  assert.ok(scaledCap < 1.5);
  assert.ok(Math.floor(1700 * scaledCap) * Math.floor(12_000 * scaledCap) <= MAX_CANVAS_AREA);
});

test("renderTripPages shows +2 for a +2 day flight", async () => {
  const originalDocument = globalThis.document;
  const noop = () => {};
  const makeCtx = () => ({
    font: "",
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    textAlign: "left",
    scale: noop,
    fillRect: noop,
    fillText: noop,
    beginPath: noop,
    moveTo: noop,
    lineTo: noop,
    stroke: noop,
    setLineDash: noop,
    measureText: (s: string) => ({ width: s.length * 10 }),
  });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    writable: true,
    value: {
      fonts: { load: async () => [] },
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => makeCtx(),
      }),
    },
  });
  try {
    const pages = await renderTripPages(
      makeTrip([
        makeFlight({
          id: "f-plus2",
          fromCode: "JFK",
          toCode: "NRT",
          date: "2027-01-10",
          departTime: "22:00",
          arriveTime: "02:00",
        }),
      ]),
      RATES,
      { includeBudget: false, includeNotes: false, includeFlights: true, includeChecklist: false }
    );
    assert.ok(
      pages.some((p) => p.texts.some((t) => t.text.includes("02:00 +2"))),
      "expected +2 arrival label in rendered flight line"
    );
  } finally {
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      writable: true,
      value: originalDocument,
    });
  }
});

test("buildTripCalendar skips flights with malformed departTime or date instead of throwing", () => {
  const ics = buildTripCalendar(
    makeTrip([
      makeFlight({ id: "bad-time", departTime: "not-a-time", arriveTime: "" }),
      makeFlight({ id: "bad-date", date: "bad-date", departTime: "10:00", arriveTime: "" }),
      makeFlight({ id: "ok", fromCode: "HND", toCode: "KIX", date: "2027-01-10", departTime: "10:00", arriveTime: "" }),
    ]),
    { includeNotes: false, includeFlights: true },
    new Date("2027-01-01T00:00:00Z")
  );
  const events = ics.split("BEGIN:VEVENT").slice(1);
  assert.equal(events.length, 1);
  assert.ok(events[0].includes("UID:t1-ok@troupe"));
});
