import assert from "node:assert/strict";
import test from "node:test";
import { RAILWAY_NAMES, railwaysOn, usualMode } from "@/lib/railways";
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
  // Another country's only show on a day that goes there
  assert.equal(on(["Seoul", "Tokyo"])[0], "Seoul Subway");
  assert.ok(!on(["Seoul", "Tokyo"]).includes("JR East"));
  assert.ok(on(["Seoul → Tokyo"]).includes("JR East"));
  assert.ok(on(["Seoul", "Busan"]).includes("Busan Metro"));
  assert.ok(!on(["Busan"]).includes("JR Kyushu"));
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

test("the rest of Asia has its railways, and islands without trains have none", () => {
  const first: Record<string, string[]> = {
    Seoul: ["Seoul Subway", "AREX", "KTX", "Korail"], Busan: ["Busan Metro", "KTX", "Korail", "Busan-Gimhae Light Rail"],
    Daegu: ["Daegu Metro", "KTX"], Incheon: ["Incheon Subway", "AREX"], Suwon: ["Shinbundang Line", "Korail"],
    Gyeongju: ["KTX"], Jeonju: ["KTX"], Yeosu: ["KTX"], Gangneung: ["KTX"], Andong: ["KTX"], Chuncheon: ["Korail"],
    Taipei: ["Taipei Metro", "Taoyuan Metro", "Taiwan High Speed Rail", "Taiwan Railway"], Kaohsiung: ["Kaohsiung Metro", "Taiwan High Speed Rail"],
    Taichung: ["Taichung MRT", "Taiwan High Speed Rail"], Hualien: ["Taiwan Railway"], Alishan: ["Alishan Forest Railway"],
    Hanoi: ["Hanoi Metro", "Vietnam Railways"], "Ho Chi Minh City": ["Ho Chi Minh City Metro"], Sapa: ["Vietnam Railways"], "Da Nang": ["Vietnam Railways"],
    Bangkok: ["BTS Skytrain", "Bangkok MRT", "Airport Rail Link", "SRT Red Line"], "Chiang Mai": ["State Railway of Thailand"],
    Singapore: ["Singapore MRT", "Sentosa Express"], "Hong Kong": ["MTR", "Hong Kong Tramways", "Peak Tram"], Macau: ["Macau LRT"],
    "Kuala Lumpur": ["Rapid KL", "KLIA Ekspres", "KTM"], Penang: ["KTM"], Manila: ["LRT-1", "LRT-2", "MRT-3"],
  };
  for (const [city, names] of Object.entries(first)) {
    const top = on([city]);
    for (const name of names) assert.ok(top.includes(name), `${city}: ${name} in ${top}`);
  }
  assert.equal(on(["Taipei"])[0], "Taipei Metro");
  assert.equal(on(["Macau"])[0], "Macau LRT");
  assert.equal(on(["Suwon"]).includes("SRT"), false);
  for (const city of ["Jeju", "Phuket", "Phu Quoc", "Bali", "Cebu", "El Nido", "Siargao", "Boracay", "Bohol", "Baguio"]) assert.deepEqual(on([city]), [], city);
  assert.equal(new Set(RAILWAY_NAMES).size, RAILWAY_NAMES.length);
});

test("a new ride starts as what the city runs on", () => {
  const mode = (city: string, items?: unknown[]) => usualMode(trip([city], items), "d0");
  for (const city of ["Tokyo", "Seoul", "Taipei", "Bangkok", "Singapore", "Hong Kong", "Manila", "Hakone", "Hanoi → Tokyo"]) assert.equal(mode(city), "rail", city);
  for (const city of ["El Nido", "Siargao", "Bali", "Phuket", "Jeju", "Hanoi", "Da Nang / Hoi An"]) assert.equal(mode(city), "car", city);
  // Somewhere unknown: the trip's latest ride, then whether trains run near its stops
  const at = (lat: number, lng: number) => ({ dayId: "d0", location: { auto: { address: "", city: "", lat, lng }, manual: null, isOverridden: false, source: "manual" } });
  const ride = (kind: string, updatedAt: string) => ({ dayId: "d9", updatedAt, ride: { mode: kind, from: "a", to: "b" } });
  assert.equal(mode("Somewhere"), "rail");
  assert.equal(mode("Somewhere", [at(12, 120.2)]), "car");
  assert.equal(mode("Somewhere", [at(34.38, 132.45)]), "rail");
  assert.equal(mode("Somewhere", [ride("ferry", "2027-01-02"), ride("bus", "2027-01-01")]), "ferry");
});
