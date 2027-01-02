import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SEED_TRIPS } from "@/data/seed";
import type { CityMeta } from "@/lib/city-catalog";
import { FALLBACK_RATES_TO_PHP } from "@/lib/currency";
import { estimateTravelBetween, parseDurationMinutes } from "@/lib/travel";
import { computeTripMetrics } from "@/lib/trip-helpers";

test("nothing is charged for travel nobody added", () => {
  for (const trip of SEED_TRIPS) {
    const without = { ...trip, travelSegments: {}, items: trip.items.filter((i) => i.category !== "transit") };
    assert.equal(computeTripMetrics(without, FALLBACK_RATES_TO_PHP).byCategoryPhpPerPerson.transit, 0);
  }
});

test("curated Nara and Takayama intercity routes match fares and times", () => {
  const cases = [
    ["Kyoto → Nara (Todai-ji, Kintetsu)", { city: "Kyoto", address: "Kyoto Station", lat: 34.9858, lng: 135.7588 }, { city: "Nara", address: "406-1 Zoshicho, Nara, Japan", lat: 34.689, lng: 135.8398 }, undefined, "JPY", 760, 45],
    ["Kyoto → JR Nara Station", { city: "Kyoto", address: "Kyoto Station", lat: 34.9858, lng: 135.7588 }, { city: "Nara", address: "1-1 Sanjohonmachi, Nara, Japan", lat: 34.6806, lng: 135.819 }, undefined, "JPY", 720, 45],
    ["Osaka → Nara (Kintetsu)", { city: "Osaka", address: "Namba, Osaka", lat: 34.666, lng: 135.5 }, { city: "Nara", address: "Nara Park", lat: 34.6851, lng: 135.843 }, undefined, "JPY", 680, 40],
    ["Takayama → Shirakawa-go (bus)", { city: "Takayama", address: "Takayama Nohi Bus Center", lat: 36.1414, lng: 137.251 }, { city: "Takayama", address: "Ogimachi, Shirakawa", lat: 36.2578, lng: 136.9062 }, "bus" as const, "JPY", 2900, 50],
    ["Nagoya → Takayama", { city: "Nagoya", address: "Nagoya Station", lat: 35.1709, lng: 136.8815 }, { city: "Takayama", address: "JR Takayama Station", lat: 36.1408, lng: 137.2514 }, undefined, "JPY", 6140, 140],
    ["Kyoto → Takayama", { city: "Kyoto", address: "Kyoto Station", lat: 34.9858, lng: 135.7588 }, { city: "Takayama", address: "Sanmachi Suji", lat: 36.1424, lng: 137.2596 }, undefined, "JPY", 11500, 215],
    ["Tokyo → Takayama", { city: "Tokyo", address: "Tokyo Station", lat: 35.6812, lng: 139.7671 }, { city: "Takayama", address: "JR Takayama Station", lat: 36.1408, lng: 137.2514 }, undefined, "JPY", 16800, 270],
    ["Takayama → Shinhotaka Ropeway", { city: "Takayama", address: "Nohi Bus Center", lat: 36.1414, lng: 137.251 }, { city: "Takayama", address: "Shinhotaka Ropeway", lat: 36.2869, lng: 137.5737 }, undefined, "JPY", 2200, 100],
    ["Tokyo → Kanazawa", { city: "Tokyo", address: "Tokyo Station", lat: 35.6812, lng: 139.7671 }, { city: "Kanazawa", address: "Kanazawa Station", lat: 36.5781, lng: 136.648 }, undefined, "JPY", 14380, 150],
    ["Kyoto → Kanazawa", { city: "Kyoto", address: "Kyoto Station", lat: 34.9858, lng: 135.7588 }, { city: "Kanazawa", address: "Kanazawa Station", lat: 36.5781, lng: 136.648 }, undefined, "JPY", 7810, 130],
    ["Tokyo → Nagoya", { city: "Tokyo", address: "Tokyo Station", lat: 35.6812, lng: 139.7671 }, { city: "Nagoya", address: "Nagoya Station", lat: 35.1709, lng: 136.8815 }, undefined, "JPY", 11300, 100],
    ["Kyoto → Nagoya", { city: "Kyoto", address: "Kyoto Station", lat: 34.9858, lng: 135.7588 }, { city: "Nagoya", address: "Nagoya Station", lat: 35.1709, lng: 136.8815 }, undefined, "JPY", 5910, 35],
    ["Seoul → Busan (KTX)", { city: "Seoul", address: "Seoul Station", lat: 37.5547, lng: 126.9707 }, { city: "Busan", address: "Busan Station", lat: 35.1152, lng: 129.0422 }, undefined, "KRW", 59800, 160],
    ["Da Nang → Hoi An", { city: "Da Nang", address: "Han Market, Da Nang", lat: 16.0678, lng: 108.2242 }, { city: "Hoi An", address: "Ancient Town, Hoi An", lat: 15.8801, lng: 108.338 }, undefined, "VND", 350000, 45],
    ["Da Nang → Ba Na Hills", { city: "Da Nang", address: "Da Nang Center", lat: 16.0544, lng: 108.2022 }, { city: "Da Nang", address: "Ba Na Hills", lat: 15.9977, lng: 107.9881 }, undefined, "VND", 400000, 50],
    ["Taipei → Kaohsiung (THSR)", { city: "Taipei", address: "Taipei Main Station", lat: 25.0478, lng: 121.517 }, { city: "Kaohsiung", address: "Zuoying HSR", lat: 22.6273, lng: 120.3014 }, undefined, "TWD", 1490, 95],
    ["Taipei → Jiufen Old Street", { city: "Taipei", address: "Taipei Main Station", lat: 25.0478, lng: 121.517 }, { city: "Taipei", address: "Jiufen Old Street", lat: 25.1099, lng: 121.8452 }, "bus" as const, "TWD", 90, 65],
  ] as const;

  for (const [label, from, to, mode, currency, amount, minutes] of cases) {
    const res = estimateTravelBetween(from, to, mode);
    assert.equal(res.estimatedFare?.currency, currency, label);
    assert.equal(res.estimatedFare?.amount, amount, label);
    assert.equal(res.travelTime.minutes, minutes, label);
  }
});

test("every city in data/cities.json gets fares in its own currency across transit, bus, and drive", () => {
  const cities = JSON.parse(readFileSync("data/cities.json", "utf8")) as CityMeta[];
  for (const c of cities) {
    const from = { city: c.city, address: `${c.city}, ${c.country}`, lat: c.lat, lng: c.lng };
    const to = { city: c.city, address: `Stop B, ${c.city}, ${c.country}`, lat: c.lat + 0.03, lng: c.lng + 0.03 };
    for (const mode of ["transit", "bus", "drive"] as const) {
      const res = estimateTravelBetween(from, to, mode);
      assert.equal(res.estimatedFare?.currency, c.currency, `${c.city} (${mode})`);
      assert.ok((res.estimatedFare?.amount ?? 0) > 0, `${c.city} (${mode}) amount > 0`);
    }
  }
});

test("parseDurationMinutes parses minutes and hour+minute strings", () => {
  assert.equal(parseDurationMinutes("45"), 45);
  assert.equal(parseDurationMinutes("28m"), 28);
  assert.equal(parseDurationMinutes(" 15 min "), 15);
  assert.equal(parseDurationMinutes("1h"), 60);
  assert.equal(parseDurationMinutes("1h 30m"), 90);
  assert.equal(parseDurationMinutes("1h30"), 90);
  assert.equal(parseDurationMinutes("2 hrs 5 mins"), 125);
  assert.equal(parseDurationMinutes("0"), null);
  assert.equal(parseDurationMinutes("0h 0m"), null);
  assert.equal(parseDurationMinutes(""), null);
  assert.equal(parseDurationMinutes("abc"), null);
});
