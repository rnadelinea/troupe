import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { suggestRides, typedRide } from "@/lib/suggest-ride";
import { isCurrent, rideBetween, rideNear, stationNamed, type Network } from "@/lib/transit";
import type { Trip } from "@/types/trip";

const read = (slug: string): Network => JSON.parse(readFileSync(`public/transit/${slug}.json`, "utf8"));
const seoul = read("seoul");
const busan = read("busan");

const near = (minutes: number | undefined, expected: number) =>
  assert.ok(minutes !== undefined && Math.abs(minutes - expected) <= 5, `${minutes} isn't about ${expected}`);

// From Seoul Metro's own route planner, a weekday at noon, read on 28 December 2026
const PLANNER: Array<[from: string, to: string, minutes: number, fare: number]> = [
  ["Bangbae", "City Hall", 28, 1650], ["Jonggak", "Dongguk University", 12, 1550], ["Gyeongbokgung", "Seolleung", 36, 1650],
  ["Seoul Station", "Anguk", 16, 1550], ["Itaewon", "Jamsilsaenae", 40, 1750], ["Jamsil", "Samgakji", 38, 1750],
  ["Jamsil", "Hongik University", 38, 1750], ["City Hall", "Hanam Geomdansan", 58, 1950], ["Sinsa", "Gyeongbokgung", 18, 1650],
  ["Hapjeong", "Hangangjin", 16, 1550], ["Aeogae", "Itaewon", 18, 1550], ["Yaksu", "Chungmuro", 3, 1550],
  ["Euljiro 1-ga", "Dongdaemun", 8, 1550], ["Myeong-dong", "City Hall", 10, 1550],
];

test("Seoul's times and fares agree with the operator's planner", () => {
  for (const [from, to, minutes, fare] of PLANNER) {
    const ride = rideBetween(seoul, from, to);
    near(ride?.minutes, minutes);
    assert.equal(ride?.fare?.amount, fare, `${from} to ${to}`);
  }
});

test("Busan's times come from its timetable, and its fare from how far it is", () => {
  const near10 = rideBetween(busan, "Seomyeon", "Nampo");
  near(near10?.minutes, 15);
  assert.equal(near10?.fare?.amount, 1600);
  assert.equal(near10?.operator, "Busan Metro");
  const far = rideBetween(busan, "Busan Station", "Haeundae");
  assert.deepEqual(far?.changes, ["Seomyeon"]);
  assert.equal(far?.fare?.amount, 1800);
});

test("a fare is for the subway's station, not another one with its name", () => {
  assert.equal(rideBetween(seoul, "Sinchon", "Sinsa")?.fare?.amount, 1650);
});

test("a station is found however it's written, and never guessed at", () => {
  const hongdae = stationNamed(seoul, "Hongik University");
  assert.ok(hongdae !== null);
  for (const name of ["Hongik Univ. Station", "hongik university", "홍대입구역", "홍대입구", "Hongdae"]) {
    assert.equal(stationNamed(seoul, name), hongdae, name);
  }
  for (const name of ["", "Hongik", "Myeong", "Tokyo", "Incheon Airport"]) assert.equal(stationNamed(seoul, name), null, name);
  assert.ok(stationNamed(seoul, "Seoul Station") !== null);
  assert.ok(stationNamed(busan, "Busan Station") !== null);
});

test("the airport train and the Shinbundang Line are railways of their own", () => {
  const airport = rideBetween(seoul, "Hongdae", "Seoul Station");
  assert.equal(airport?.operator, "AREX");
  near(airport?.minutes, 7);
  assert.equal(airport?.fare?.amount, 1550);
  near(rideBetween(seoul, "Seoul Station", "Incheon International Airport Terminal 2")?.minutes, 66);
  assert.equal(rideBetween(seoul, "Seoul Station", "Incheon International Airport Terminal 2")?.fare?.amount, 5350);
  // It charges more than the fare table says, so there's no fare to show, and it isn't picked to save a few minutes
  const south = rideBetween(seoul, "Gangnam", "Pangyo");
  assert.equal(south?.operator, "Shinbundang Line");
  assert.equal(south?.fare, undefined);
  assert.equal(rideBetween(seoul, "Gangnam", "Jongno 3-ga")?.line, "Line 2 → Line 3");
});

test("popular trips have a suggestion", () => {
  for (const [from, to] of [["Myeong-dong", "Hongdae"], ["Myeong-dong", "Gangnam"], ["Gangnam", "Jongno 3-ga"], ["Hongdae", "Yongsan"]]) {
    assert.ok(rideBetween(seoul, from, to)?.fare, `${from} to ${to}`);
    assert.ok(rideBetween(seoul, to, from)?.fare, `${to} to ${from}`);
  }
});

test("a branch is a change of train, and Line 2's loop isn't", () => {
  const branch = rideBetween(seoul, "Gil-dong", "Dunchon-dong");
  assert.deepEqual(branch?.changes, ["Gangdong"]);
  assert.deepEqual(rideBetween(seoul, "Ttukseom", "Konkuk University")?.changes, []);
  // Line 6's loop only goes one way round
  const [round, back] = [rideBetween(seoul, "Eungam", "Gusan"), rideBetween(seoul, "Gusan", "Eungam")];
  assert.ok((back?.minutes ?? 99) < (round?.minutes ?? 99));
});

test("nothing is offered when it couldn't be right", () => {
  // The Suin–Bundang Line is likely faster, and nothing says by how much
  assert.equal(rideBetween(seoul, "Wangsimni", "Seolleung"), null);
  assert.equal(rideBetween(seoul, "Myeong-dong", "Myeong-dong"), null);
  // Two sights a short walk apart, and one with no station near it
  assert.equal(rideNear(seoul, { lat: 37.5796, lng: 126.977 }, { lat: 37.5826, lng: 126.983 }), null);
  assert.equal(rideNear(seoul, { lat: 37.5796, lng: 126.977 }, { lat: 37.4692, lng: 126.4505 }), null);
  assert.ok(isCurrent(seoul, "2027-01-15"));
  assert.ok(!isCurrent(seoul, "2028-01-15"));
});

const palace = { lat: 37.5796, lng: 126.977 };
const tower = { lat: 37.5126, lng: 127.1026 };
function plan(items: Array<{ id: string; start: number; minutes?: number; at?: { lat: number; lng: number }; ride?: object }>) {
  const day = { id: "d1", dayNumber: 1, date: "2027-01-15", city: "Seoul" };
  const field = (auto: unknown) => ({ auto, manual: null, isOverridden: false, source: "maps" });
  return {
    day,
    trip: {
      days: [day], savedPlaces: [], items: items.map(({ id, start, minutes = 60, at, ride }) => ({
        id, dayId: "d1", title: id, category: ride ? "transit" : "sight", startMinutes: start, durationMinutes: minutes, ride,
        location: field(at ? { ...at, name: id, city: "Seoul" } : null), budget: field(null),
      })),
    } as unknown as Trip,
  } as { day: Trip["days"][number]; trip: Trip };
}

test("the subway is suggested between two stops with nothing planned between them", () => {
  const { trip, day } = plan([{ id: "palace", start: 600, at: palace }, { id: "tower", start: 840, at: tower }]);
  const ride = suggestRides(trip, day, [seoul]).get("palace");
  assert.equal(ride?.to, "Jamsil");
  assert.ok(ride.start >= 660 && ride.start <= 680 && ride.start % 5 === 0);
  assert.equal(ride.fare?.currency, "KRW");
  assert.equal(suggestRides(trip, day, []).size, 0);
});

test("a ride already planned, or a stop with no place, leaves nothing to suggest", () => {
  const ends = [{ id: "palace", start: 600, at: palace }, { id: "tower", start: 840, at: tower }];
  for (const between of [{ id: "taxi", start: 700, ride: { mode: "car", from: "a", to: "b" } }, { id: "lunch", start: 700 }]) {
    const { trip, day } = plan([ends[0], between, ends[1]]);
    assert.equal(suggestRides(trip, day, [seoul]).size, 0, between.id);
  }
});

test("no train is suggested at night", () => {
  const { trip, day } = plan([{ id: "palace", start: 1330, at: palace }, { id: "tower", start: 1420, at: tower }]);
  assert.equal(suggestRides(trip, day, [seoul]).size, 0);
  assert.equal(typedRide([seoul], "Myeong-dong", "Jamsil", 180), null);
  assert.ok(typedRide([busan, seoul], "Myeong-dong", "Jamsil", 600));
});
