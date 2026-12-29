import assert from "node:assert/strict";
import test from "node:test";
import { believable, readBusan, readBuses, readHistory, readTiers, sameTiers, update } from "../scripts/check-fares.mjs";
import { oddSubway, oddTimed } from "../scripts/check-transit.mjs";
import { quickest } from "../scripts/build-walks.mjs";
import { readFileSync } from "node:fs";

// As the city's pages had them on 29 December 2026
const history = (more = "", dates = "", fares = "") => `<h4>① 시내버스 요금 조정(단위 : 원)</h4><td>구분</td><td>일자</td>
  <td>‘12. 2.25</td><td>1,050</td><td>720</td><td>450</td><td></td><td>1,850</td>
  <td>'23.8.12</td><td>1,500</td><td>900</td><td>550</td><td></td><td>3,000</td>${more}
  <h4>② 지하철 요금조정(단위 : 원)</h4><td>구 분</td><td>'15.6.27</td><td>'23.10.7</td><td>'25.6.28.</td>${dates}
  <td>일 반</td><td>1구간</td><td>1,250</td><td>1,400</td><td>1,550</td>${fares}<td>2구간</td><td>3원</td> ③ 수도권 통합환승할인 시행`;
const now = (since = "'23.8.12.", trunk = "1,500") => `◦ 시내·마을버스 요금(${since}~) 구 분 종류 기 존 변 경 교통카드 현금 교통카드 현금 조조할인 (교통카드)
  간지선버스 일 반 1,200원 1,300원 ${trunk}원 1,500원 1,200원 청소년 720원 1,000원 900원 1,000원 720원
  광역버스 일 반 2,300원 2,400원 3,000원 3,000원 2,400원 순환버스 지선버스 (차등요금) 일 반 1,100원 1,200원 1,400원 1,400원 1,120원 주1) 학생`;

test("fares are read off the city's pages, with the day they began", () => {
  assert.deepEqual(readHistory(history()), {
    bus: { from: "2023-08-12", trunk: 1500, express: 3000 }, subway: { from: "2025-06-28", base: 1550 },
  });
  assert.deepEqual(readBuses(now()), { from: "2023-08-12", trunk: 1500, loop: 1400, express: 3000 });
  assert.deepEqual(readBusan("승차권종별,대상,1구간,2구간,비고\r\n교통카드/모바일승차권,어른,1600,1800,\r\nQR승차권,어른,1700,1900,"), { base: 1600, far: 1800 });
});

test("a rise is found, and a page laid out another way is never guessed at", () => {
  assert.deepEqual(readHistory(history("", "<td>'27.7.3</td>", "<td>1,700</td>")).subway, { from: "2027-07-03", base: 1700 });
  assert.throws(() => readHistory(history("", "<td>'27.7.3</td>")), /dates but/);
  assert.throws(() => readHistory("<p>점검 중입니다</p>"), /laid out/);
  assert.throws(() => readBuses(now().replace("기 존 변 경", "변 경 기 존")), /laid out/);
});

test("a new fare goes in only when it's believable and the sources agree", () => {
  const list = [{ from: "2023-08-12", trunk: 1500 }];
  const next = { from: "2027-07-03", trunk: 1700 };
  assert.deepEqual(update(list, list[0], true), { list, ok: true });
  assert.deepEqual(update(list, next, true), { list: [...list, next], ok: true });
  const held = update(list, next, false);
  assert.deepEqual(held, { list: [...list, { from: "2027-07-03", hold: true }], ok: false });
  // Once they agree, it takes the place of what was held
  assert.deepEqual(update(held.list, next, true), { list: [...list, next], ok: true });
  for (const trunk of [150, 1510, 15000, 1200]) {
    assert.equal(believable(list[0], { from: "2027-07-03", trunk }), false, `${trunk}`);
    assert.equal(update(list, { from: "2027-07-03", trunk }, true).ok, false);
  }
});

test("a rebuilt file that lost its stations or its times isn't published", () => {
  const net = JSON.parse(readFileSync("public/transit/busan.json", "utf8"));
  assert.deepEqual(oddSubway(net, net), []);
  assert.ok(oddSubway(net, { ...net, legs: net.legs.map(([l, a, b, s, w]: number[]) => [l, a, b, s * 2, w]) }).length);
  assert.ok(oddSubway(net, { ...net, legs: net.legs.slice(40) }).length);
  assert.ok(oddSubway(net, { ...net, fares: { ...net.fares, rows: net.fares.rows.map((r: string) => r.replace(/./g, ".")) } }).length);
});

test("a station's walk is by its quickest exit", () => {
  const exits = [["경복궁", "4", 0, 0], ["경복궁", "5", 0, 0], ["안국", "", 0, 0], ["종각", "1", 0, 0]];
  assert.deepEqual(quickest([700, 600, 900, null], exits), [["경복궁", 720, "5"], ["안국", 1020]]);
  assert.deepEqual(quickest([600, 700, null, null], exits), [["경복궁", 720, "4"]]);
});

test("Japan's fares are the same only while every tier and distance is", () => {
  const page = (second = "240", far = "7") => `<th>1区</th><td>3キロまで</td><td>190円</td><th>2区</th><td>3キロをこえ${far}キロまで</td><td>${second}円</td>
    <th>3区</th><td>7キロをこえ13キロまで</td><td>290円</td><th>4区</th><td>13キロをこえ19キロまで</td><td>340円</td>`;
  const where = { from: 0, edges: [3, 7, 13, 19] };
  const tiers = [190, 240, 290, 340, 390];
  assert.ok(sameTiers(readTiers(page()), tiers, where));
  assert.ok(!sameTiers(readTiers(page("250")), tiers, where));
  assert.ok(!sameTiers(readTiers(page("240", "8")), tiers, where));
  assert.throws(() => readTiers("<p>メンテナンス中</p>"), /laid out/);
});

test("a bus timetable that lost its stops, buses or fares isn't published", () => {
  const net = JSON.parse(readFileSync("public/transit/takayama-buses.json", "utf8"));
  assert.deepEqual(oddTimed(net, net), []);
  assert.ok(oddTimed(net, { ...net, stops: net.stops.slice(300) }).length);
  assert.ok(oddTimed(net, { ...net, routes: net.routes.slice(80) }).length);
  assert.ok(oddTimed(net, { ...net, routes: net.routes.map(({ fares, ...r }: { fares?: unknown }) => r) }).length);
});
