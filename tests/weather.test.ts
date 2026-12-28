import assert from "node:assert/strict";
import test from "node:test";
import { cellOf, dayWeather, forecastUrl, inReach, readForecasts, skyOf, stopWeather, weatherSpots, type Forecast } from "@/lib/weather";
import { acquireCells, parseCachedForecasts, releaseCells } from "@/lib/use-weather";
import { resolveCityMeta } from "@/lib/city-catalog";
import type { ItineraryItem, Trip, TripDay } from "@/types/trip";

const START = "2027-01-10";
/** Two days, clear and 5° but for the hours given */
function forecast(codes: Record<number, number | null>, temps: Record<number, number | null> = {}): Forecast {
  const hours = [...Array(48).keys()];
  return {
    at: 0, start: START,
    codes: hours.map((h) => (h in codes ? codes[h] : 0)),
    temps: hours.map((h) => (h in temps ? temps[h] : 5)),
    light: hours.map((h) => (h % 24 >= 7 && h % 24 < 17 ? 1 : 0)),
  };
}
const during = (from: number, to: number, code: number | null) =>
  Object.fromEntries([...Array(to - from).keys()].map((i) => [from + i, code]));
const summary = (codes: Record<number, number | null>, date = START) => dayWeather(forecast(codes), date)?.summary;

test("weather codes become one of six skies", () => {
  assert.deepEqual([0, 1, 2, 3, 45, 48, 51, 63, 82, 95].map((c) => skyOf(c)),
    ["sun", "sun", "cloud", "cloud", "fog", "fog", "rain", "rain", "rain", "rain"]);
  assert.deepEqual([71, 77, 85, 86].map((c) => skyOf(c)), ["snow", "snow", "snow", "snow"]);
  assert.equal(skyOf(0, false), "moon");
});

test("a stop has the weather of its own hours", () => {
  const f = forecast(during(13, 22, 61), { 14: 7, 15: 8 });
  assert.deepEqual(stopWeather(f, START, 8 * 60 + 30, 120), { sky: "sun", temp: 5 });
  // Rain for part of it is still what you'd plan around
  assert.equal(stopWeather(f, START, 11 * 60, 180)?.sky, "rain");
  assert.deepEqual(stopWeather(f, START, 14 * 60, 120), { sky: "rain", temp: 8 });
  assert.equal(stopWeather(f, START, 12 * 60, 60)?.sky, "sun");
  assert.equal(stopWeather(f, "2027-01-11", 20 * 60, 0)?.sky, "moon");
  // Past midnight goes on into the next day
  assert.equal(stopWeather(forecast({ 24: 71 }), START, 23 * 60 + 30, 60)?.sky, "snow");
});

test("nothing is shown where nothing is known", () => {
  assert.equal(stopWeather(forecast({}), "2027-01-12", 600, 60), null);
  assert.equal(stopWeather(forecast({}), "2027-01-09", 600, 60), null);
  assert.equal(dayWeather(forecast({}), "2027-01-12"), null);
  assert.equal(dayWeather(forecast({ 44: null }), "2027-01-11"), null);
});

test("a day is summed up in a few words", () => {
  assert.equal(summary({}), "Sunny");
  assert.equal(summary(during(0, 24, 3)), "Cloudy");
  assert.equal(summary(during(13, 24, 61)), "Rain from 13:00");
  assert.equal(summary(during(0, 11, 61)), "Rain until 11:00");
  assert.equal(summary(during(0, 24, 73)), "Snow all day");
  assert.equal(summary(during(14, 17, 61)), "Rain 14:00–17:00");
  assert.equal(summary({ 9: 61, 18: 61 }), "Rain at times");
  assert.equal(summary(during(7, 12, 45)), "Fog, then sun");
  assert.equal(summary(during(13, 24, 3)), "Sun, then clouds");
  // Rain while everyone sleeps isn't the day's
  assert.equal(summary(during(1, 5, 61)), "Sunny");
  const cold = dayWeather(forecast({}, { 4: -0.4, 14: 9.6 }), START);
  assert.deepEqual([cold?.high, cold?.low], [10, 0]);
  assert.ok(!Object.is(cold?.low, -0));
});

test("only days with a forecast are asked about", () => {
  const now = Date.parse("2027-01-10T15:00Z");
  assert.deepEqual(["2027-01-08", "2027-01-09", "2027-01-10", "2027-01-26", "2027-01-27"].map((d) => inReach(d, now)),
    [false, true, true, true, false]);
});

test("one request asks about several places, and any answer is read safely", () => {
  const url = new URL(forecastUrl(["35.01,135.77", "34.69,135.50"]));
  assert.equal(url.searchParams.get("latitude"), "35.01,34.69");
  assert.equal(url.searchParams.get("longitude"), "135.77,135.50");
  const hourly = { time: ["2027-01-10T00:00"], temperature_2m: [3], weather_code: [0], is_day: [0] };
  assert.equal(readForecasts({ hourly }, 1)[0]?.start, START);
  assert.equal(readForecasts([{ hourly }, { hourly }], 1).length, 2);
  assert.deepEqual(readForecasts([{ error: true }, null, { hourly: { ...hourly, time: ["soon"] } }], 1), [null, null, null]);
});

test("each stop goes by where it is", () => {
  const kyoto = resolveCityMeta("Kyoto")!;
  const at = (id: string, city: string, lat?: number, lng?: number, more = {}) => ({
    id, dayId: "d1", category: "sight", startMinutes: 600, durationMinutes: 60, title: id,
    location: { auto: lat ? { address: "", city, lat, lng } : null, manual: null, isOverridden: false }, ...more,
  }) as unknown as ItineraryItem;
  const day = { id: "d1", city: "Kyoto", date: START } as TripDay;
  const trip = {
    days: [day], savedPlaces: [], details: { flights: [{ id: "f", fromCode: "MNL", toCode: "KIX" }] },
    items: [
      at("near", "Kyoto", 35.03, 135.75), at("far", "Kyoto", 35.68, 135.29), at("unknown", ""),
      at("guessed", "Nowhere", 14.5995, 120.9842), at("ride", "Kyoto", 35, 135.7, { category: "transit" }),
      at("leave", "", undefined, undefined, { flightPart: "in", flightId: "f", category: "transit" }),
      at("air", "", undefined, undefined, { flightPart: "fly", flightId: "f", category: "transit" }),
    ],
  } as unknown as Trip;
  const { day: cell, stops } = weatherSpots(trip, day);
  assert.equal(cell, cellOf(kyoto));
  assert.equal(stops.get("near"), cell);
  assert.equal(stops.get("far"), "35.68,135.29");
  assert.equal(stops.get("unknown"), cell);
  assert.equal(stops.get("guessed"), cell);
  assert.equal(stops.has("ride"), false);
  assert.equal(stops.get("leave"), "14.51,121.02");
  assert.equal(stops.has("air"), false);
});

test("wanted cells are ref-counted so releasing one consumer keeps shared cells", () => {
  const counts = new Map<string, number>();
  acquireCells(["35.01,135.77", "34.69,135.50"], counts);
  acquireCells(["35.01,135.77"], counts);
  assert.equal(counts.get("35.01,135.77"), 2);
  assert.equal(counts.get("34.69,135.50"), 1);

  releaseCells(["35.01,135.77", "34.69,135.50"], counts);
  assert.equal(counts.get("35.01,135.77"), 1);
  assert.equal(counts.has("34.69,135.50"), false);

  releaseCells(["35.01,135.77", "missing"], counts);
  assert.equal(counts.size, 0);
});

test("malformed cached weather entries are skipped without throwing", () => {
  const now = 1_700_000_000_000;
  const good: Forecast = { at: now - 1000, start: START, temps: [5], codes: [0], light: [1] };
  const raw = JSON.stringify({
    good,
    nullEntry: null,
    missingAt: { start: START, temps: [5], codes: [0], light: [1] },
    badAtType: { at: "yesterday", start: START, temps: [5], codes: [0], light: [1] },
    missingStart: { at: now - 1000, temps: [5], codes: [0], light: [1] },
    badArrays: { at: now - 1000, start: START, temps: null, codes: [0], light: [1] },
    stale: { at: now - 25 * 3_600_000, start: START, temps: [5], codes: [0], light: [1] },
  });
  const parsed = parseCachedForecasts(raw, now);
  assert.deepEqual([...parsed.keys()], ["good"]);
  assert.deepEqual(parsed.get("good"), good);
  assert.equal(parseCachedForecasts("not json", now).size, 0);
  assert.equal(parseCachedForecasts("[]", now).size, 0);
  assert.equal(parseCachedForecasts(null, now).size, 0);
});
