import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { busNear, type BusNet } from "@/lib/buses";
import { priced, type Fares } from "@/lib/fares";
import { doorToDoor, rideKey, savedLegs, suggestRides, transferNote, typedRide, walkFromStation, walkToStation, waysAround } from "@/lib/suggest-ride";
import { isCurrent, onFoot, rideBetween, rideNear, stationNamed, type Network, type WalkNet } from "@/lib/transit";
import type { Trip } from "@/types/trip";

const read = (slug: string): Network => JSON.parse(readFileSync(`public/transit/${slug}.json`, "utf8"));
const load = <T,>(file: string) => read(file) as unknown as T;
/** The fares these were written on. A rise moves them all alike, so with these it can't stop new timetables from going out */
const fares: Fares = {
  checked: { "seoul-subway": "2026-12-29", "seoul-bus": "2026-12-29", "busan-subway": "2026-12-29" },
  subway: { seoul: [{ from: "2025-06-28", base: 1550 }], busan: [{ from: "2024-05-03", base: 1600, far: 1800 }] },
  bus: { seoul: [{ from: "2023-08-12", trunk: 1500, loop: 1400, express: 3000 }] },
};
const then = (net: Network, slug: string) =>
  priced({ ...net, fares: { ...net.fares, base: slug === "seoul" ? 1550 : 1600 } }, slug, fares, "2026-12-29", "2026-12-29");
const whole = then({ ...read("seoul"), buses: load<BusNet>("seoul-buses"), walks: load<WalkNet>("seoul-walks") }, "seoul");
const seoul: Network = { ...whole, buses: undefined };
const busan = then({ ...read("busan"), walks: load<WalkNet>("busan-walks") }, "busan");
const buses = whole.buses!;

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
  assert.deepEqual(far?.changes, ["Seomyeon Station"]);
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
  assert.deepEqual(branch?.changes, ["Gangdong Station"]);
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
  assert.ok(isCurrent(seoul, seoul.until));
  assert.ok(!isCurrent(seoul, "2099-01-01"));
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
  assert.equal(ride?.to, "Jamsil Station");
  assert.ok(ride.walk > 0 && ride.start - ride.walk >= 660);
  assert.ok(ride.start >= 660 && ride.start <= 680 && ride.start % 5 === 0);
  assert.equal(ride.fare?.currency, "KRW");
  assert.equal(suggestRides(trip, day, []).size, 0);
});

test("stations are named in full, once, and still found that way", () => {
  const ride = rideBetween(seoul, "Myeong-dong", "Seoul Station");
  assert.equal(ride?.from, "Myeongdong Station");
  assert.equal(ride?.to, "Seoul Station");
  assert.equal(stationNamed(seoul, "Myeongdong Station"), stationNamed(seoul, "Myeong-dong"));
});

test("transfers say where and to which line", () => {
  assert.equal(transferNote(rideBetween(seoul, "Gyeongbokgung", "Jamsil")!), "Transfer at Euljiro 3-ga Station to Line 2");
  assert.equal(transferNote(rideBetween(seoul, "Hongdae", "Gangnam")!), "");
});

test("the walk is from the stop before, unless that isn't known", () => {
  const { trip, day } = plan([{ id: "palace", start: 600, at: palace }, { id: "tower", start: 840, at: tower }]);
  const walk = walkToStation(trip, day, [seoul], "Gyeongbokgung Station", 700);
  assert.ok(walk && walk.minutes >= 8 && walk.minutes <= 14 && walk.exit, JSON.stringify(walk));
  assert.equal(walkToStation(trip, day, [seoul], "Jamsil", 700), undefined, "too far to walk");
  assert.equal(walkToStation(trip, day, [seoul], "Gyeongbokgung", 500), undefined, "nothing before it");
  const ridden = plan([{ id: "palace", start: 600, at: palace }, { id: "bus", start: 680, minutes: 10, ride: { mode: "bus", from: "a", to: "b" } }]);
  assert.equal(walkToStation(ridden.trip, ridden.day, [seoul], "Gyeongbokgung", 700), undefined, "comes off a bus");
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

test("a ride's trains and stops add up, with each transfer between them", () => {
  const ride = rideBetween(seoul, "Gyeongbokgung", "Jamsil")!;
  assert.deepEqual(ride.legs.map((l) => [l.line, l.stops]), [["Line 3", 3], ["Line 2", 13]]);
  assert.equal(ride.legs[0].change, undefined);
  assert.ok(ride.legs[1].change! >= 2 && ride.legs[1].change! <= 8, `${ride.legs[1].change}`);
  assert.equal(rideBetween(seoul, "Hongdae", "Gangnam")!.legs.length, 1);
});

test("a saved ride shows its transfers only while it's still the ride we'd find", () => {
  const saved = { mode: "rail" as const, from: "Gyeongbokgung Station", to: "Jamsil Station", line: "Line 3 → Line 2" };
  assert.deepEqual(savedLegs([seoul], saved, 700)?.changes, ["Euljiro 3-ga Station"]);
  assert.equal(savedLegs([seoul], { ...saved, line: "Line 5" }, 700), null);
  assert.equal(savedLegs([], saved, 700), null);
});

const itaewon = { lat: 37.5345, lng: 126.9946 };
const gangnam = { lat: 37.4979, lng: 127.0276 };

test("a bus goes all the way, at its own times and fare", () => {
  const bus = busNear(buses, gangnam, itaewon, 840, "2027-01-15");
  assert.equal(bus?.line, "421");
  assert.equal(bus.fare?.amount, 1500);
  assert.ok(bus.minutes >= 15 && bus.minutes <= 32, `${bus.minutes}`);
  assert.match(bus.from, /\(\d\d-\d{3}\)$|^Bus stop \d\d-\d{3}$/);
  assert.equal(busNear(buses, gangnam, itaewon, 180, "2027-01-15"), null, "asleep");
});

test("the subway and a bus are weighed up, and one is suggested", () => {
  const one = (from: object, to: object, start = 600) => {
    const { trip, day } = plan([{ id: "a", start, at: from as typeof palace }, { id: "b", start: start + 240, at: to as typeof palace }]);
    return { best: suggestRides(trip, day, [whole]).get("a"), ways: waysAround(trip, day, [whole], start + 60) };
  };
  assert.equal(one(palace, tower).best?.mode, "rail");
  const both = one(gangnam, itaewon);
  assert.equal(both.best?.mode, "bus");
  assert.ok(both.best!.walk > 0 && both.best!.after.minutes > 0);
  assert.equal(one(palace, tower, 1360).best, undefined, "nothing runs at night");
});

test("walks follow the streets for places we know, and are estimated for others", () => {
  const { trip, day } = plan([{ id: "palace", start: 600, at: palace }, { id: "tower", start: 840, at: tower }]);
  const ride = suggestRides(trip, day, [whole]).get("palace")!;
  assert.ok(ride.after.minutes >= 3 && ride.after.exit);
  const at = stationNamed(seoul, "Gyeongbokgung")!;
  const known = whole.walks!.places.find(([, , walks]) => walks.some(([ko]) => ko === "경복궁"))!;
  assert.equal(onFoot(whole, { lat: known[0], lng: known[1] }, at).seconds, known[2].find(([ko]) => ko === "경복궁")![1]);
  // Somewhere that isn't in Explore
  const [, , lat, lng] = whole.stations[at];
  const guess = onFoot({ ...whole, walks: undefined }, { lat: lat + 0.004, lng }, at);
  assert.ok(guess.seconds > 400 && guess.seconds < 600 && !guess.exit, `${guess.seconds}`);
});

test("the last walk is from where the ride ends to the stop after it", () => {
  const bus = { id: "ride", start: 700, minutes: 20, ride: { mode: "bus", from: "a", to: "Itaewon station, Bogwang-dong (03-284)" } };
  const { trip, day } = plan([{ id: "a", start: 600, at: gangnam }, bus, { id: "b", start: 800, at: itaewon }]);
  const walk = walkFromStation(trip, day, [whole], { mode: "bus", to: bus.ride.to }, 700, "ride");
  assert.ok(walk && walk.minutes <= 10 && !walk.exit, JSON.stringify(walk));
  assert.equal(walkFromStation(trip, day, [whole], { mode: "rail", to: "Itaewon Station" }, 700, "ride")?.minutes !== undefined, true);
  assert.equal(walkFromStation(trip, day, [whole], { mode: "car", to: "Itaewon Station" }, 700, "ride"), undefined);
  assert.equal(walkFromStation(trip, day, [whole], { mode: "rail", to: "Jamsil" }, 700, "ride"), undefined, "too far to walk");
});

test("a fare is the one for that day, and isn't shown when nobody can say", () => {
  const next: Fares = {
    checked: { "seoul-subway": "2027-06-20", "seoul-bus": "2027-06-20" },
    subway: { seoul: [...fares.subway.seoul, { from: "2027-07-01", base: 1700 }] },
    bus: { seoul: [...fares.bus.seoul, { from: "2027-07-01", hold: true }] },
  };
  const on = (date: string, today = "2027-06-25") => priced(whole, "seoul", next, date, today);
  const cost = (net: Network, from = "Gyeongbokgung", to = "Jamsil") => rideBetween(net, from, to)?.fare?.amount;
  assert.equal(cost(on("2027-06-30"))! + 150, cost(on("2027-07-01")));
  assert.equal(cost(on("2027-07-01"), "Hongdae", "Seoul Station"), undefined, "the airport train sets its own");
  assert.equal(on("2027-06-30").buses?.fares?.trunk, 1500);
  assert.equal(busNear(on("2027-07-01").buses!, gangnam, itaewon, 840, "2027-01-15")?.fare, undefined, "held back");
  const stale = on("2027-06-30", "2027-09-01");
  assert.equal(cost(stale), undefined);
  assert.equal(rideBetween(stale, "Gyeongbokgung", "Jamsil")?.minutes, rideBetween(whole, "Gyeongbokgung", "Jamsil")?.minutes);
});

test("of two ways about as quick, the one with the shorter walk is suggested", () => {
  const ride = rideNear(whole, palace, tower)!;
  assert.equal(ride.from, "Gyeongbokgung Station", "not Gwanghwamun, seconds quicker but 4 minutes further on foot");
  const spots = whole.walks!.places.slice(0, 40).map(([lat, lng]) => ({ lat, lng }));
  const plain: Network = { ...whole, walks: undefined };
  for (const spot of spots) {
    const bus = busNear(buses, spot, itaewon, 840, "2027-01-15");
    if (bus) assert.ok(bus.minutes * 60 + bus.wait * 60 + bus.walks[0] + bus.walks[1] <= bus.total + 120 + 60);
    const train = rideNear(plain, spot, itaewon);
    if (train) assert.ok(train.minutes * 60 + train.walks[0].seconds + train.walks[1].seconds <= train.total + 120 + 60);
  }
});

test("one more transfer is worth it when it saves a good part of the walk", () => {
  const market = { lat: 37.5636, lng: 126.9827 };
  const ride = rideNear(seoul, palace, market)!;
  // Myeongdong or Euljiro 1-ga: which is closer changes when the walks are refreshed
  assert.notEqual(ride.to, "Euljiro 3-ga Station", "as quick but 5 minutes further on foot");
  assert.equal(ride.changes.length, 1);
  const cathedral = rideNear(seoul, palace, { lat: 37.56333, lng: 126.98722 })!;
  assert.deepEqual(cathedral.changes, [], "no transfer when the walk is no shorter");
});

test("a door-to-door time needs both walks", () => {
  assert.equal(doorToDoor(10, 10, { minutes: 9 }), 29);
  assert.equal(doorToDoor(10, 0, { minutes: 9 }), undefined);
  assert.equal(doorToDoor(10, 10, undefined), undefined);
});

test("a hidden suggestion stays away for those two stops only", () => {
  const { trip, day } = plan([{ id: "palace", start: 600, at: palace }, { id: "tower", start: 840, at: tower }]);
  const ride = suggestRides(trip, day, [seoul]).get("palace")!;
  assert.equal(rideKey(ride), "palace>tower");
  const hidden = { ...day, hiddenRides: [rideKey(ride)] };
  assert.equal(suggestRides(trip, hidden, [seoul]).size, 0);
  assert.equal(suggestRides(trip, hidden, [seoul], true).size, 1, "transit dragged in still fills itself in");
  const other = plan([{ id: "palace", start: 600, at: palace }, { id: "mall", start: 840, at: tower }]);
  assert.equal(suggestRides(other.trip, { ...other.day, hiddenRides: hidden.hiddenRides }, [seoul]).size, 1);
});
