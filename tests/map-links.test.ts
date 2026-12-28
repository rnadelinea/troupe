import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { appLink, knownAs, mapLinks } from "@/lib/map-links";
import { mapEnds } from "@/lib/suggest-ride";
import type { Network } from "@/lib/transit";
import type { SavedPlace, Trip } from "@/types/trip";

const palace = { name: "Gyeongbokgung Palace", spot: { lat: 37.5796, lng: 126.977 } };
const tower = { name: "Lotte, Tower/Mall", spot: { lat: 37.5126, lng: 127.1025 } };
const apps = (...of: Parameters<typeof mapLinks>) => mapLinks(...of).map((link) => link.app);

test("Korea has a choice of Google and Naver, and everywhere else is Google", () => {
  assert.deepEqual(apps(palace, tower, "rail", "Seoul"), ["Google Maps", "Naver Map"]);
  assert.deepEqual(apps(palace, tower, "walk", "Busan"), ["Google Maps", "Naver Map"]);
  assert.deepEqual(apps(palace, tower, "rail", "Tokyo"), ["Google Maps"]);
  // Google has no roads there
  assert.deepEqual(apps(palace, tower, "car", "Seoul"), ["Naver Map"]);
  // Naver can't be asked by name
  assert.deepEqual(apps({ name: "Seoul" }, tower, "rail", "Seoul"), ["Google Maps"]);
});

test("Google is only asked for what it knows in Korea", () => {
  const mode = (...of: Parameters<typeof mapLinks>) => new URL(mapLinks(...of)[0].href).searchParams.get("travelmode");
  assert.equal(mode(palace, tower, "walk", "Seoul"), "transit");
  assert.equal(mode(palace, tower, "walk", "Tokyo"), "walking");
  assert.equal(mode(palace, tower, "car", "Tokyo"), "driving");
  assert.equal(mode(palace, tower, "bus", "Tokyo"), "transit");
});

test("Naver gets longitude first, and names that can't break its address", () => {
  assert.equal(mapLinks(palace, tower, "bus", "Seoul")[1].href,
    "https://map.naver.com/p/directions/126.977,37.5796,Gyeongbokgung%20Palace,,/127.1025,37.5126,Lotte%20Tower%20Mall,,/-/transit");
});

test("Naver Map opens by itself on phones, and its website everywhere else", () => {
  const [google, naver] = mapLinks(palace, tower, "bus", "Seoul");
  const on = (userAgent: string, maxTouchPoints = 5, link = naver) => appLink(link, { userAgent, maxTouchPoints });
  const iPhone = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X)";
  const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)";
  const apple = on(iPhone)!;
  assert.ok(apple.mayFail && apple.href.startsWith("nmap://route/public?slat=37.5796&slng=126.977&sname=Gyeongbokgung%20Palace&dlat=37.5126&"));
  assert.equal(new URL(apple.href).searchParams.get("dname"), "Lotte, Tower/Mall");
  assert.ok(new URL(apple.href).searchParams.get("appname"));
  const android = on("Mozilla/5.0 (Linux; Android 16; Pixel 9)")!;
  assert.ok(!android.mayFail && android.href.startsWith("intent://route/public?") && android.href.endsWith(";end"));
  assert.equal(decodeURIComponent(android.href.match(/S\.browser_fallback_url=([^;]+)/)![1]), naver.href);
  assert.ok(on(mac, 5)?.mayFail, "an iPad");
  assert.equal(on(mac, 0), null);
  assert.equal(on(iPhone, 5, google), null, "Google's website goes to its app already");
  assert.match(on(iPhone, 5, mapLinks(palace, tower, "walk", "Seoul")[1])!.href, /^nmap:\/\/route\/walk\?/);
});

const seoul: Network = JSON.parse(readFileSync("public/transit/seoul.json", "utf8"));
const day = { id: "a", date: "2027-01-15", city: "Seoul", dayNumber: 1 };
const place = (id: string, startMinutes: number, end: typeof palace) => ({
  id, dayId: "a", title: end.name, category: "activity", startMinutes, durationMinutes: 60, notes: "",
  location: { auto: { address: "", city: "Seoul", ...end.spot }, manual: null, isOverridden: false, source: "maps" },
  budget: { auto: null, manual: null, isOverridden: false, source: "manual" },
});
const ride = { from: "Gyeongbokgung Station", to: "Jamsil Station" };
const tripOf = (...items: unknown[]) => ({ id: "t", days: [day], items, savedPlaces: [], details: { flights: [] } }) as unknown as Trip;

test("directions go door to door, or between stations when the stops aren't known", () => {
  const whole = tripOf(place("p", 600, palace), place("t", 780, tower));
  assert.deepEqual(mapEnds(whole, whole.days[0], [seoul], ride, 690).map(({ name, spot }) => ({ name, spot })), [palace, tower]);
  const [from, to] = mapEnds(tripOf(), whole.days[0], [seoul], ride, 690);
  assert.equal(from.name, "Gyeongbokgung Station");
  assert.equal(from.known, "Gyeongbokgung Station, Seoul");
  assert.ok(Math.abs(to.spot!.lat - 37.513) < 0.01);
  // A round trip to the same place falls back too
  const back = tripOf(place("p", 600, palace), place("q", 780, palace));
  assert.equal(mapEnds(back, back.days[0], [seoul], ride, 690)[1].name, "Jamsil Station");
});

const saved = (name: string, address: string, source = "estimate", more: object = {}) => ({
  id: "s", name, location: { auto: { address, city: "Seoul", ...palace.spot }, manual: null, isOverridden: false, source, ...more },
}) as unknown as SavedPlace;

test("a place is looked up by name only when that name is really its own", () => {
  assert.equal(knownAs(saved("Osulloc Tea House", "45 Bukchon-ro, Seoul")), "Osulloc Tea House, 45 Bukchon-ro, Seoul");
  assert.equal(knownAs(saved("Naksan Park", "Naksan Park, Seoul, South Korea")), "Naksan Park, Seoul, South Korea");
  assert.equal(knownAs(saved("Dinner with Ana", "Seoul", "manual")), undefined);
  assert.equal(knownAs(saved("Han River Dinner Cruise", "Seoul")), undefined);
  assert.equal(knownAs(saved("Hanbok Experience", "Seoul", "klook")), undefined);
  assert.equal(knownAs(saved("Naksan Park", "Seoul", "estimate", { manual: { address: "x", city: "Seoul", ...tower.spot }, isOverridden: true })), undefined);
  assert.equal(knownAs(undefined), undefined);
});

test("Google is asked for a place by name, and by its spot when the name might not be found", () => {
  const link = new URL(mapLinks({ ...palace, known: "Gyeongbokgung Palace, Seoul" }, tower, "rail", "Seoul")[0].href);
  // The app opens only Google's documented link: anything else shows no route
  assert.equal(`${link.origin}${link.pathname}`, "https://www.google.com/maps/dir/");
  assert.equal(link.searchParams.get("api"), "1");
  assert.equal(link.searchParams.get("origin"), "Gyeongbokgung Palace, Seoul");
  assert.equal(link.searchParams.get("destination"), "37.5126,127.1025");
  const food = (address: string, more = {}) => knownAs({ ...saved("Ramen", address, "estimate", more), category: "food" });
  assert.equal(food("Ramen, Kyoto, Japan"), undefined);
  assert.equal(food("41 Van Cao, Hanoi", { sourceLabel: "OpenStreetMap" }), undefined);
  assert.equal(food("45 Bukchon-ro, Seoul"), "Ramen, 45 Bukchon-ro, Seoul");
});

test("a stop keeps its name for the map until it's moved away from the place it was", () => {
  const trip = tripOf({ ...place("p", 600, palace), savedPlaceId: "s" }, place("t", 780, tower));
  trip.savedPlaces = [saved("Gyeongbokgung Palace", "161 Sajik-ro, Seoul")];
  const [from, to] = mapEnds(trip, trip.days[0], [seoul], ride, 690);
  assert.equal(from.known, "Gyeongbokgung Palace, 161 Sajik-ro, Seoul");
  assert.equal(to.known, undefined);
  trip.savedPlaces[0].location.auto = { address: "161 Sajik-ro, Seoul", city: "Seoul", ...tower.spot };
  assert.equal(mapEnds(trip, trip.days[0], [seoul], ride, 690)[0].known, undefined);
});
