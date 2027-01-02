import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { busNear, busStopNamed, type BusNet } from "@/lib/buses";
import { priced, type Fares } from "@/lib/fares";
import { suggestRides, walkFromStation, waysAround } from "@/lib/suggest-ride";
import { timedBusNear, timedStopNamed, type TimedBusNet } from "@/lib/timed-buses";
import { citiesOf } from "@/lib/transit-net";
import { rideBetween, rideNear, stationNamed, stationNames, type Network } from "@/lib/transit";
import type { Trip } from "@/types/trip";
import { trainTimes } from "../scripts/build-japan-subways.mjs";
import { kindsOf, newestDate } from "../scripts/build-kyoto-buses.mjs";

const read = <T,>(file: string): T => JSON.parse(readFileSync(`public/transit/${file}.json`, "utf8"));
const TODAY = "2026-12-29";
/** The fares these were written on, so a rise can't stop new timetables from going out */
const fares: Fares = {
  checked: { "osaka-subway": TODAY, "kyoto-subway": TODAY, "nagoya-subway": TODAY },
  subway: {
    osaka: [{ from: "2025-01-19", tiers: [190, 240, 290, 340, 390, 0, 330, 380, 430, 480] }],
    kyoto: [{ from: "2025-10-01", tiers: [220, 260, 290, 330, 360] }],
    nagoya: [{ from: "2019-10-01", tiers: [210, 240, 270, 310, 340] }],
  },
  bus: {},
};
const city = (slug: string) => priced(read<Network>(slug), slug, fares, TODAY, TODAY);
const [osaka, kyoto, nagoya] = ["osaka", "kyoto", "nagoya"].map(city);
type Planned = [from: string, to: string, minutes: number, fare?: number];

function agrees(net: Network, trips: Planned[], within: number) {
  for (const [from, to, minutes, fare] of trips) {
    const ride = rideBetween(net, from, to);
    assert.ok(ride && Math.abs(ride.minutes - minutes) <= within, `${from} to ${to}: ${ride?.minutes} for ${minutes}`);
    if (fare !== undefined && ride.fare) assert.deepEqual(ride.fare, { amount: fare, currency: "JPY" }, `${from} to ${to}`);
  }
}

test("Osaka's estimates and fares agree with Osaka Metro's planner", () => {
  // A weekday from 14:00, read on 29 December 2026
  agrees(osaka, [
    ["Shin-Osaka", "Namba", 16, 290], ["Umeda", "Tennoji", 17, 290], ["Tennoji", "Tanimachi Yonchome", 7, 240], ["Hommachi", "Cosmosquare", 15, 290],
    ["Higashi-Umeda", "Tennoji", 13, 290], ["Tenjimbashisuji Rokuchome", "Tengachaya", 18, 290], ["Shinsaibashi", "Kyobashi", 12, 240],
    ["Nishi-Umeda", "Suminoekoen", 22, 290],
  ], 2);
  agrees(osaka, [
    ["Shinsaibashi", "Tanimachi Yonchome", 12, 190], ["Umeda", "Ebisucho", 23, 240],
    ["Shinsaibashi", "Osakako", 24, 290],
  ], 5);
  assert.equal(rideBetween(osaka, "Shin-Osaka", "Namba")?.fare?.amount, 290);
  assert.equal(rideBetween(osaka, "Cosmosquare", "Yumeshima")?.fare?.amount, 330);
});

test("Kyoto's and Nagoya's estimates agree with their official times", () => {
  agrees(kyoto, [["Kyoto", "Kokusaikaikan", 20], ["Kyoto", "Karasuma Oike", 6], ["Kyoto", "Imadegawa", 10], ["Yamashina", "Daigo", 9], ["Rokujizo", "Uzumasa Tenjingawa", 34], ["Higashiyama", "Daigo", 16], ["Kokusaikaikan", "Takeda", 27]], 1);
  agrees(nagoya, [["Takabata", "Fujigaoka", 41, 340], ["Nagoya", "Sakae", 5, 210], ["Sakae", "Nagoyajo", 4, 210], ["Kanayama", "Nagoyako", 13, 240]], 2);
  // Trains from the port carry on to Sakae
  assert.deepEqual(rideBetween(nagoya, "Nagoyako", "Sakae")?.changes, []);
});

test("a fare on the edge of two is left out", () => {
  const cells = osaka.fares.rows.join("");
  assert.ok(cells.includes(".") && cells.split(".").length < cells.length * 0.09);
  assert.equal(rideBetween({ ...osaka, fares: { ...osaka.fares, rows: osaka.fares.rows.map((r) => r.replace(/./g, ".")) } }, "Umeda", "Tennoji")?.fare, undefined);
});

test("a guess is never offered", () => {
  for (const net of [osaka, kyoto, nagoya]) {
    const rough = new Set(net.lines.flatMap((l) => (l.rough ? [l.name] : [])));
    const stops = net.stations.filter((s) => !s[4]).filter((_, i, all) => i % Math.ceil(all.length / 16) === 0);
    for (const a of stops) for (const b of stops) {
      const ride = rideNear(net, { lat: a[2], lng: a[3] }, { lat: b[2], lng: b[3] });
      assert.ok(!ride?.legs.some((l) => rough.has(l.line)));
    }
  }
});

test("JR and the private railways are offered, near their published times and with no fare", () => {
  const near = (net: Network, list: Array<[string, string, number, string]>) => list.forEach(([from, to, minutes, line]) => {
    const ride = rideBetween(net, from, to);
    assert.equal(ride?.line, line, `${from} to ${to}`);
    assert.ok(Math.abs(ride!.minutes - minutes) <= 2, `${from} to ${to}: ${ride!.minutes} for ${minutes}`);
    assert.equal(ride!.fare, undefined);
  });
  near(kyoto, [["Kyoto", "Inari", 5, "JR Nara Line"], ["Kyoto", "Saga-Arashiyama", 17, "JR Sagano Line"], ["Katsura", "Arashiyama", 8, "Hankyu Arashiyama Line"], ["Shijo-Omiya", "Arashiyama", 24, "Randen Arashiyama Line"]]);
  near(osaka, [["Osaka", "Osakajokoen", 10, "Osaka Loop Line"], ["Nishikujo", "Universal City", 5, "JR Yumesaki Line"]]);
  assert.equal(rideBetween(osaka, "Osaka", "Universal City")?.operator, "JR West");
  near(nagoya, [["Nagoya", "Kinjo-futo", 24, "Aonami Line"]]);
});

test("stations go by the name on the railway's own signs, in English", () => {
  assert.equal(rideBetween(osaka, "Osaka", "Osakajokoen")?.from, "Osaka Station");
  assert.ok(["Osaka Station", "Umeda Station"].every((name) => stationNames(osaka).includes(name)));
  assert.equal(new Set(stationNames(osaka)).size, stationNames(osaka).length);
  assert.equal(rideBetween(osaka, "Umeda", "Namba")?.from, "Umeda Station");
  for (const net of [osaka, kyoto, nagoya]) {
    const offered = new Set(net.legs.flatMap(([line, a, b]) => (net.lines[line].rough ? [] : [a, b])));
    assert.deepEqual([...offered].map((i) => net.stations[i][0]).filter((name) => /[^\x20-\x7e]/.test(name)), []);
  }
});

test("of two stations with one name, it's the one that's meant", () => {
  const [jr, keihan] = kyoto.stations.filter(([en]) => en === "Uji");
  for (const [, , lat, lng] of [jr, keihan]) {
    const at = stationNamed(kyoto, "Uji", { lat, lng })!;
    assert.deepEqual(kyoto.stations[at].slice(2, 4), [lat, lng]);
  }
});

test("an hourly bus is worth staying for, if it saves a long walk and makes the next plan", () => {
  const takayama = read<TimedBusNet>("takayama-buses");
  const [town, village] = [{ lat: 36.14087, lng: 137.25966 }, { lat: 36.13149, lng: 137.2357 }];
  const date = "2027-01-18";
  assert.equal(timedBusNear(takayama, town, village, 600, date, false, 670)?.start, 645);
  assert.equal(timedBusNear(takayama, town, village, 600, date, false, 640), null);
});

test("a day uses the trains of the cities its stops are in, whatever it's called", () => {
  const day = { id: "d", date: "2027-02-05", city: "Kyoto", dayNumber: 1 };
  const at = (lat: number, lng: number, city: string) => ({ id: `${lat}`, dayId: "d", startMinutes: 540, durationMinutes: 60, location: { auto: { lat, lng, address: "", city }, manual: null, isOverridden: false } });
  const plan = (...items: object[]) => ({ days: [day], items, savedPlaces: [] }) as unknown as Trip;
  assert.deepEqual(citiesOf(plan(at(34.6873, 135.5262, "Osaka"), at(34.6655, 135.5064, "Osaka")), day), ["kyoto", "osaka"]);
  assert.deepEqual(citiesOf(plan(at(35.0036, 135.7783, "Kyoto")), day), ["kyoto"]);
  assert.deepEqual(citiesOf(plan(at(35.68, 139.76, "Tokyo")), day), ["kyoto"]);
});

test("a train someone added is reached from the place before it, and left for the one after", () => {
  const FUSHIMI = { lat: 34.9671, lng: 135.7727 }, NISHIKI = { lat: 35.00503, lng: 135.76471 }, CASTLE = { lat: 34.6873, lng: 135.5262 };
  const day = { id: "d", date: "2027-02-05", city: "Kyoto", dayNumber: 1 };
  const place = (id: string, startMinutes: number, spot: object) => ({ id, dayId: "d", title: id, startMinutes, durationMinutes: 60, location: { auto: { ...spot, address: "", city: "x" }, manual: null, isOverridden: false } });
  const train = (more: object = {}, ride: object = {}) => ({ id: "train", dayId: "d", title: "train", startMinutes: 720, durationMinutes: 30, location: { auto: null, manual: null, isOverridden: false }, ride: { mode: "rail", from: "Kyoto Station", to: "Osaka Station", ...ride }, ...more });
  const rides = (...items: object[]) => suggestRides({ days: [day], items, savedPlaces: [] } as unknown as Trip, day, [kyoto, osaka]);
  const [market, castle] = [place("market", 600, NISHIKI), place("castle", 840, CASTLE)];

  const found = rides(market, train(), castle);
  assert.equal(found.get("market")?.to, "Kyoto Station");
  assert.ok(found.get("market")!.after.minutes >= 5, "time to get through the station");
  assert.deepEqual([found.get("market")!.toTrain, found.get("train")!.toTrain], [true, undefined]);
  assert.equal(found.get("train")?.from, "Osaka Station");
  assert.ok(found.get("train")!.walk >= 5 && found.get("train")!.start >= 755, "once the train is in");
  // The form offers the same ones
  const plan = { days: [day], items: [market, train(), castle], savedPlaces: [] } as unknown as Trip;
  assert.equal(waysAround(plan, day, [kyoto, osaka], found.get("train")!.start)[0]?.to, found.get("train")!.to);

  assert.equal(rides(market, train({ suggested: true }), castle).size, 0, "ours already starts by its place");
  assert.equal(rides(market, train({}, { walkMinutes: 9 })).size, 0, "the walk there is planned");
  assert.equal(rides(market, train({}, { mode: "car" }), castle).size, 0);
  assert.equal(rides(market, train({}, { from: "Somewhere", to: "Elsewhere" }), castle).size, 0);
  assert.equal(rides(market, train({ startMinutes: 675 })).size, 0, "it's gone by then");
  assert.equal(rides(place("shrine", 600, FUSHIMI), train({}, { from: "Inari Station" })).size, 0, "it's a short walk");
});

/** Two stops on a street, with a bus at 9:00 and 9:40 on the first day and none on the second */
const street: TimedBusNet = {
  city: "Takayama", source: "Nohi Bus", updated: TODAY, from: "2027-01-10", until: "2027-04-01", days: ["10"], paces: ["57"],
  stops: [["Center", 36.142, 137.2515], ["Sakae", 36.13, 137.24], ["Folk Village", 36.1315, 137.2357]],
  routes: [{ name: "Sa Sarubobo", use: "132", stops: [0, 1, 2], fares: ["0a", "0l.."], runs: [[0, 0, [540, 580]]] }],
};
const CENTER = { lat: 36.1425, lng: 137.2515 };
const VILLAGE = { lat: 36.1315, lng: 137.236 };

test("a bus with a timetable is the next one that can be caught that day", () => {
  const bus = timedBusNear(street, CENTER, VILLAGE, 538, "2027-01-10");
  assert.deepEqual([bus?.start, bus?.minutes, bus?.line, bus?.from, bus?.to, bus?.fare?.amount], [540, 12, "Sa Sarubobo", "Center", "Folk Village", 210]);
  // Two minutes' walk away, so not the 9:00
  assert.equal(timedBusNear(street, CENTER, VILLAGE, 539, "2027-01-10")?.start, 580);
  assert.equal(timedBusNear(street, CENTER, VILLAGE, 539, "2027-01-10", false, 585), null, "it gets there after the next plan starts");
  assert.equal(timedBusNear(street, CENTER, VILLAGE, 570, "2027-01-10")?.start, 580);
  assert.equal(timedBusNear(street, CENTER, VILLAGE, 580, "2027-01-10", true)?.start, 580);
  for (const [leave, date] of [[570, "2027-01-11"], [570, "2027-01-09"], [570, "2027-03-01"], [600, "2027-01-10"]] as const)
    assert.equal(timedBusNear(street, CENTER, VILLAGE, leave, date), null, `${leave} on ${date}`);
  // The other way there's nowhere to get on
  assert.equal(timedBusNear(street, VILLAGE, CENTER, 538, "2027-01-10"), null);
});

const trip = (start: number, date: string): Trip => ({
  days: [{ id: "d", date, city: "Takayama", dayNumber: 1 }], savedPlaces: [], activityLog: [],
  items: [["a", CENTER, start], ["b", VILLAGE, start + 90]].map(([id, spot, at]) => ({
    id, dayId: "d", title: id, category: "sightseeing", startMinutes: at, durationMinutes: 30,
    location: { auto: { ...(spot as object), address: "" }, manual: null, isOverridden: false, source: "manual" },
    budget: { auto: null, manual: null, isOverridden: false, source: "manual" },
  })),
}) as unknown as Trip;
const nets: Network[] = [{ city: "Takayama", operator: "", source: "", currency: "JPY", updated: TODAY, until: "2027-04-01", lines: [], stations: [], legs: [], splits: [], changes: [], fares: { base: 0, step: 0, rows: [] }, timed: street }];

test("it's suggested at its own time, and one typed later keeps the time typed", () => {
  const plan = trip(540, "2027-01-10");
  const ride = suggestRides(plan, plan.days[0], nets).get("a");
  assert.deepEqual([ride?.mode, ride?.start, ride?.timed, ride?.walk], ["bus", 580, true, 1]);
  assert.equal(waysAround(plan, plan.days[0], nets, 580)[0]?.start, 580);
  assert.equal(waysAround(plan, plan.days[0], nets, 580, undefined, 575)[0]?.minutes, 12);
  assert.ok(walkFromStation(plan, plan.days[0], nets, { mode: "bus", to: "Folk Village" }, 580)?.minutes);
  assert.equal(suggestRides(trip(540, "2027-01-11"), plan.days[0], nets).size, 1);
});

test("Takayama's, Nagoya's and Kanazawa's own timetables hold together", () => {
  for (const slug of ["takayama", "nagoya", "kanazawa"]) {
    const net = read<TimedBusNet>(`${slug}-buses`);
    for (const r of net.routes) {
      assert.equal(r.use.length, r.stops.length);
      for (const [day, pace] of r.runs) assert.ok(net.days[day] && net.paces[pace].length === r.stops.length - 1, r.name);
    }
  }
  const takayama = read<TimedBusNet>("takayama-buses");
  assert.ok(timedStopNamed(takayama, "Hida no Sato", VILLAGE));
});

test("Kanazawa's Flat Bus network serves English stops, ¥100 fares and rides from Kanazawa Station", () => {
  const kanazawa = read<TimedBusNet>("kanazawa-buses");
  assert.equal(kanazawa.routes.length, 4);
  for (const r of kanazawa.routes) {
    assert.ok(/^[A-Za-z0-9 \-]+$/.test(r.name), `non-ASCII route name: ${r.name}`);
    assert.equal(r.fares, 100);
  }
  const ride = timedBusNear(kanazawa, { lat: 36.5781, lng: 136.6480 }, { lat: 36.5609, lng: 136.6582 }, 600, "2027-01-15");
  assert.ok(ride, "expected a Flat Bus ride from Kanazawa Station to 21st Century Museum");
  assert.deepEqual(ride.fare, { amount: 100, currency: "JPY" });
  const day = { id: "d", date: "2027-01-15", city: "Kanazawa", dayNumber: 1 };
  const plan = { days: [day], items: [], savedPlaces: [] } as unknown as Trip;
  assert.deepEqual(citiesOf(plan, day), ["kanazawa"]);
});

/** A bus every 12 minutes on ordinary days, and none that's known on the third, which has a timetable of its own */
const usual: BusNet = {
  source: "", updated: TODAY, from: "2027-01-01", until: "2027-03-31", hours: [9, 10], days: ["01-0"],
  stops: [["", "Castle", 35.014, 135.748], ["", "Halfway", 35.02, 135.74], ["", "Temple", 35.039, 135.7295], ["", "Castle", 35.2, 135.9]],
  routes: [{ name: "12", yen: 230, cal: 0, wait: 6, first: 360, last: 1379, stops: [0, 1, 2], seconds: [300, 600], pace: [[100, 0], [120, 100]] }],
};

test("a bus with usual times goes by the timetable of the trip's own day", () => {
  const [castle, temple] = [{ lat: 35.0141, lng: 135.7481 }, { lat: 35.0391, lng: 135.7296 }];
  const on = (date: string, at = 545) => busNear(usual, castle, temple, at, date);
  const bus = on("2027-01-01");
  assert.deepEqual([bus?.line, bus?.from, bus?.to, bus?.minutes, bus?.wait, bus?.fare], ["12", "Castle", "Temple", 15, 6, { amount: 230, currency: "JPY" }]);
  assert.equal(on("2027-01-02")?.minutes, 18, "slower at weekends");
  assert.equal(on("2027-01-01", 610), null, "too few to say in that hour");
  assert.equal(on("2027-01-03"), null, "a day of its own");
  assert.equal(on("2027-04-10"), null, "spring's timetable isn't out yet");
  assert.equal(on("2026-12-31"), null, "before it begins");
  assert.equal(busStopNamed(usual, "Castle", castle)?.lat, 35.014);
});

test("days are told apart by which buses run, and rare ones are left out", () => {
  const running = new Map([["weekday", "1111100111110000"], ["weekend", "0000011000001110"], ["newyear", "0000000000000001"]]);
  assert.equal(kindsOf(running, 16).days, "000001100000111-");
  assert.equal(newestDate("Kyoto City Bus-20261217 Kyoto City Bus-20270101 Kyoto City Bus-20260320", TODAY), "20261217");
  assert.throws(() => newestDate("<p>maintenance</p>", TODAY));
});

test("a timetable's trains give the time and how many go each way", () => {
  // Leaving times but for the last, so 25 seconds of standing come off. The second turns off, and the third is too early
  const file = "烏丸線\n行先（終着）,始発,竹田,京都,四条\n四条,竹田,9:00,9:07,9:10\n京都,竹田,9:10,9:18,\n四条,竹田,8:00,8:20,8:40";
  assert.deepEqual([...trainTimes([file])], [["竹田|京都", { seconds: Math.round((7 * 60 - 25 + 8 * 60) / 2), trains: 2 }], ["京都|四条", { seconds: 180, trains: 1 }]]);
  assert.throws(() => trainTimes(["メンテナンス中"]), /laid out/);
});

test("Nara's rail network serves Kintetsu fares and unpriced JR rides", () => {
  const realFares = read<Fares>("fares");
  const nara = priced(read<Network>("nara"), "nara", realFares, "2027-01-02", "2027-01-02");
  const toSaidaiji = rideBetween(nara, "Kintetsu-Nara", "Yamato-Saidaiji");
  assert.equal(toSaidaiji?.line, "Kintetsu Nara Line");
  assert.deepEqual(toSaidaiji?.fare, { amount: 240, currency: "JPY" });

  const toNishinokyo = rideBetween(nara, "Kintetsu-Nara", "Nishinokyo");
  assert.deepEqual(toNishinokyo?.changes, ["Yamato-Saidaiji Station"]);
  assert.deepEqual(toNishinokyo?.fare, { amount: 300, currency: "JPY" });

  const toHoryuji = rideBetween(nara, "Nara", "Horyuji");
  assert.equal(toHoryuji?.line, "JR Yamatoji Line");
  assert.equal(toHoryuji?.fare, undefined);

  const day = { id: "d", date: "2027-01-02", city: "Nara", dayNumber: 1 };
  const plan = { days: [day], items: [], savedPlaces: [] } as unknown as Trip;
  assert.deepEqual(citiesOf(plan, day), ["nara"]);
});

test("Takayama's rail network covers JR Takayama Line with unpriced rides and walks", () => {
  const takayama = read<Network>("takayama");
  const ride = rideBetween(takayama, "Takayama", "Hida-Furukawa");
  assert.equal(ride?.line, "JR Takayama Line");
  assert.equal(ride?.operator, "JR Central");
  assert.ok(ride && Math.abs(ride.minutes - 15) <= 2, `got ${ride?.minutes}m`);
  assert.equal(ride?.fare, undefined);
  const walks = read<{ places: unknown[] }>("takayama-walks");
  assert.ok(Array.isArray(walks.places) && walks.places.length > 0);
});

test("Kanazawa's rail network covers IR Ishikawa and Hokutetsu lines with walks", () => {
  const kanazawa = read<Network>("kanazawa");
  assert.ok(stationNamed(kanazawa, "Kanazawa Station") !== null);
  const irRide = rideBetween(kanazawa, "Kanazawa", "Nishi-Kanazawa");
  assert.equal(irRide?.line, "IR Ishikawa Railway");
  assert.equal(irRide?.fare, undefined);
  const hokuRide = rideBetween(kanazawa, "Nomachi", "Tsurugi");
  assert.equal(hokuRide?.line, "Hokutetsu Ishikawa Line");
  assert.equal(hokuRide?.fare, undefined);
  const walks = read<{ places: unknown[] }>("kanazawa-walks");
  assert.ok(Array.isArray(walks.places) && walks.places.length > 0);
});
