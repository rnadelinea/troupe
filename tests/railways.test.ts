import assert from "node:assert/strict";
import test from "node:test";
import { railwaysOn } from "@/lib/railways";
import type { Trip } from "@/types/trip";

const trip = (cities: string[], items: unknown[] = []) =>
  ({ days: cities.map((city, i) => ({ id: `d${i}`, dayNumber: i + 1, date: `2027-01-0${i + 1}`, city })), items }) as unknown as Trip;
const on = (cities: string[], day = 0, items?: unknown[]) => railwaysOn(trip(cities, items), `d${day}`);

test("each day offers its own city's railways first", () => {
  const cities = ["Tokyo", "Kyoto", "Takayama"];
  assert.deepEqual(on(cities).slice(0, 4), ["JR East", "JR Central", "Tokyo Metro", "Toei Subway"]);
  assert.deepEqual(on(cities, 1).slice(0, 3), ["JR West", "JR Central", "Kyoto Subway"]);
  assert.equal(on(cities, 2)[0], "JR Central");
  // The rest of the trip's follow, each once
  const kyoto = on(cities, 1);
  assert.ok(kyoto.indexOf("Tokyo Metro") > kyoto.indexOf("Osaka Metro"));
  assert.equal(new Set(kyoto).size, kyoto.length);
});

test("a trip isn't offered railways it goes nowhere near", () => {
  for (const name of ["Osaka Metro", "Yui Rail", "Sapporo Subway"]) assert.ok(!on(["Tokyo"]).includes(name), name);
  for (const name of ["Tokyo Metro", "Hiroden"]) assert.ok(!on(["Osaka"]).includes(name), name);
  for (const name of ["Hakone Tozan Railway", "Tobu", "Enoden"]) assert.ok(on(["Tokyo"]).includes(name), name);
  assert.deepEqual(on(["Seoul", "Tokyo"]), []);
  assert.deepEqual(on(["Busan"]), []);
});

test("every part of Japan has its railways", () => {
  const first: Record<string, string[]> = {
    Sapporo: ["JR Hokkaido", "Sapporo Subway"], Hakodate: ["JR Hokkaido", "Hakodate Tram"], Sendai: ["JR East", "Sendai Subway"],
    Kanazawa: ["JR West", "Hokuriku Railroad"], Nagano: ["JR East", "Nagano Electric Railway"], Nagoya: ["JR Central", "Nagoya Subway"],
    Osaka: ["JR West", "Osaka Metro"], Kobe: ["JR West", "Kobe Subway"], Nara: ["JR West", "Kintetsu"], Himeji: ["JR West", "Sanyo Electric Railway"],
    Wakayama: ["JR West", "Nankai"], Kinosaki: ["JR West", "Kyoto Tango Railway"], Shiga: ["JR West", "Keihan"],
    Hiroshima: ["JR West", "Hiroden"], Takamatsu: ["JR Shikoku", "Kotoden"], Fukuoka: ["JR Kyushu", "Fukuoka Subway"],
    Kagoshima: ["JR Kyushu", "Kagoshima Tram"], Naha: ["Yui Rail"], Hakone: ["JR East", "Hakone Tozan Railway"], "Kyoto / Osaka": ["Kyoto Subway", "Osaka Metro"],
  };
  for (const [city, names] of Object.entries(first)) {
    const top = on([city]).slice(0, 14);
    for (const name of names) assert.ok(top.includes(name), `${city}: ${name} in ${top}`);
  }
});

test("a town nobody listed goes by its stops, or by the rest of the trip", () => {
  const stop = { dayId: "d0", location: { auto: null, manual: { address: "", city: "", lat: 34.38, lng: 132.45 }, isOverridden: true, source: "manual" } };
  assert.ok(on(["Somewhere"], 0, [stop]).includes("Hiroden"));
  assert.equal(on(["Somewhere", "Kyoto"])[0], "JR West");
});
