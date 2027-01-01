import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { test, type TestContext } from "node:test";
import { openSession } from "../mcp/trips/session.mjs";
import { project, summary } from "../mcp/trips/view.mjs";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

const SETTINGS = {
  NEXT_PUBLIC_FIREBASE_API_KEY: "test-key",
  NEXT_PUBLIC_FIREBASE_APP_ID: "test-app",
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: "troupe-trip-planner",
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "troupe-trip-planner.firebaseapp.com",
};
Object.assign(process.env, SETTINGS);

const priced = (amount: number, unit = "per_person") => ({ auto: null, manual: { amount, currency: "JPY", unit }, isOverridden: true });
const stop = (title: string, dayId: string, startMinutes: number, durationMinutes: number, more: Json = {}) =>
  ({ id: title, title, dayId, startMinutes, durationMinutes, category: "sight", notes: "SECRET note", ...more });
const trip: Json = {
  title: "Winter", startDate: "2027-02-01", endDate: "2027-02-03", inviteCode: "SECRET", memberUids: ["SECRET"],
  members: [{ name: "SECRET", email: "SECRET" }, { name: "SECRET" }],
  // Saved out of order
  days: [
    { id: "b", dayNumber: 2, date: "2027-02-02", city: "Kyoto" },
    { id: "a", dayNumber: 1, date: "2027-02-01", city: "Tokyo", transferToCity: "Kyoto", notes: "SECRET", lastTrain: { time: "23:40" } },
    { id: "c", dayNumber: 3, date: "2027-02-03", city: "Kyoto" },
  ],
  items: [
    stop("Shrine", "a", 540, 120, { savedPlaceId: "p1", budget: priced(1000), backup: { title: "Museum", notes: "SECRET" } }),
    stop("Market", "a", 600, 30, { category: "food", budget: priced(3000, "group_total") }),
    stop("Train", "a", 900, 140, { category: "transit", budget: priced(0), ride: { mode: "rail", line: "Nozomi", from: "Tokyo", to: "Kyoto", operator: "SECRET" } }),
    stop("Hotel", "a", 1080, 0, { category: "stay", stay: "in", locked: true, booked: true }),
    stop("Late lunch", "b", 780, 90),
  ],
  savedPlaces: [
    { id: "p1", name: "Shrine", category: "sight", defaultDurationMinutes: 60, location: { auto: { city: "Tokyo", address: "SECRET" } } },
    { id: "p2", name: "Tea", category: "food", defaultDurationMinutes: 45, location: { auto: { city: "Kyoto" } } },
  ],
  details: {
    generalNotes: "SECRET",
    flights: [{ date: "2027-02-02", fromCode: "KIX", toCode: "MNL", departTime: "14:00", arriveTime: "17:30", bookingRef: "SECRET", fare: { amount: 20000, currency: "JPY" } }],
    checklist: [{ text: "Passport", done: true }, { text: "Adapter", done: false, assigneeIds: ["SECRET"], checkedByIds: [] }],
  },
};
const ID = "12345678-1234-1234-1234-123456789abc";
const read = (name: string, args: Json = {}, grants: Json = { budget: true, checklist: true }): Json =>
  JSON.parse(JSON.stringify(project(trip, name, { trip_id: ID, ...args }, grants)));

test("a trip's days say what the plan does, and nothing private", () => {
  const { days } = read("get_trip_plan");
  assert.deepEqual(days.map((d: Json) => d.date), ["2027-02-01", "2027-02-02", "2027-02-03"]);
  assert.equal(days[0].moves_to, "Kyoto");
  assert.equal(days[0].last_train, "23:40");
  const [shrine, , train, hotel] = days[0].stops;
  assert.equal(shrine.rainy_day_backup, "Museum");
  assert.deepEqual(train.ride, { mode: "rail", line: "Nozomi", from: "Tokyo", to: "Kyoto" });
  assert.equal(shrine.booked, false);
  assert.equal(hotel.hotel, "check in");
  assert.equal(hotel.locked, true);
  assert.equal(hotel.booked, true);
  assert.equal(days[1].flights[0].booked, true);
  assert.deepEqual(summary(trip, ID).cities, ["Tokyo", "Kyoto"]);
  const everything = ["get_trip_plan", "get_saved_places", "analyze_itinerary", "get_trip_budget", "get_trip_checklist"].map((name) => read(name));
  assert.doesNotMatch(JSON.stringify([everything, summary(trip, ID)]), /SECRET/);
});

test("the analysis finds overlaps, stops that miss a flight, and empty days", () => {
  const found = read("analyze_itinerary");
  assert.deepEqual(found.overlaps, [{ day: 1, stop: "Market", conflicts_with: "Shrine", other_day: 1, minutes: 30 }]);
  assert.deepEqual(found.flight_conflicts, [{ day: 2, stop: "Late lunch", departs: "14:00", from: "KIX", minutes: 30 }]);
  assert.deepEqual(found.empty_days, [3]);
});

test("a crowded trip comes in smaller pages, with nothing skipped", () => {
  const items = Array.from({ length: 700 }, (_, i) => stop("x".repeat(110) + i, "abc"[i % 3], 540, 60));
  const seen: number[] = [];
  let offset: number | undefined = 0;
  while (offset !== undefined) {
    const page: Json = project({ ...trip, items }, "get_trip_plan", { offset }, {});
    seen.push(...page.days.map((d: Json) => d.day));
    offset = page.next_offset;
  }
  assert.deepEqual(seen, [1, 2, 3]);
  const found: Json = project({ ...trip, items }, "analyze_itinerary", {}, {});
  assert.equal(found.overlaps.length, 50);
  assert.ok(found.overlaps_total > 600);
});

test("costs add up by kind, and stops with none are counted", () => {
  const cost = read("get_trip_budget");
  assert.deepEqual(cost.totals, [{ currency: "JPY", group: 45000, per_person: 22500 }]);
  assert.deepEqual(cost.by_category.map((c: Json) => [c.category, c.group]), [["sight", 2000], ["food", 3000], ["flight", 40000]]);
  assert.equal(cost.stops_without_cost, 2);
});

test("saved places and tasks can be narrowed, and need their permission", () => {
  assert.deepEqual(read("get_saved_places").places.map((p: Json) => p.planned), [true, false]);
  const left = read("get_saved_places", { unplanned_only: true });
  assert.deepEqual([left.total, left.places[0].name], [1, "Tea"]);
  assert.deepEqual(read("get_trip_checklist", { pending_only: true }).tasks.map((t: Json) => t.text), ["Adapter"]);
  for (const name of ["get_trip_budget", "get_trip_checklist"]) assert.match(read(name, {}, {}).error, /didn’t share/);
});

async function open(t: TestContext) {
  const session = await openSession();
  t.after(() => session.close());
  const url = new URL((session.status() as Json).url);
  const post = (path: string, token: string, body: Json = {}, origin = url.origin) => fetch(url.origin + "/" + path, {
    method: "POST", headers: { "Content-Type": "application/json", "X-Trip-Session": token, Origin: origin }, body: JSON.stringify(body),
  });
  return { session, url, post, invite: url.hash.slice(1) };
}
const never = () => new AbortController().signal;

test("the page and everything it links to is served", async (t) => {
  const { url } = await open(t);
  const html = await (await fetch(url.origin)).text();
  const links = [...html.matchAll(/(?:href|src)="(\/[^"]+)"/g)].map((m) => m[1]);
  assert.ok(links.includes("/styles/base.css"));
  let css = "";
  for (const link of links) {
    const reply = await fetch(url.origin + link);
    assert.equal(reply.status, 200, link);
    if (link.endsWith(".css")) css += await reply.text();
    else await reply.arrayBuffer();
  }
  for (const [, file] of css.matchAll(/url\("\.\/(fonts\/[^"]+)"\)/g)) {
    const reply = await fetch(url.origin + "/styles/" + file);
    assert.equal(reply.headers.get("content-type"), "font/woff2", file);
    await reply.arrayBuffer();
  }
  // A class renamed in the app would leave this page plain
  for (const name of new Set([...html.matchAll(/class="([^"]+)"/g)].flatMap((m) => m[1].split(" ")))) {
    assert.match(css, new RegExp("\\." + name + "\\b"), name);
  }
  assert.equal((await fetch(url.origin + "/.env.trips.local")).status, 403);
});

test("a link opens once, and reads wait for approval", async (t) => {
  const { session, post, invite } = await open(t);
  assert.equal((await post("claim", invite, {}, "http://evil.example")).status, 403);
  const { key, until } = await (await post("claim", invite)).json();
  assert.ok(until > Date.now());
  assert.equal((await post("claim", invite)).status, 403);
  assert.match((session.request("list_my_trips", {}, never()) as Json).error, /approve/);

  const approved = session.wait(never());
  await post("approve", key);
  await approved;
  assert.equal((session.status() as Json).connected, true);

  const answer = session.request("list_my_trips", {}, never());
  const job = await (await post("next", key)).json();
  assert.equal(job.name, "list_my_trips");
  await post("answer", key, { id: job.id, result: { trips: [] } });
  assert.deepEqual(await answer, { trips: [] });
});

test("waiting ends when the user cancels, or when the time is up", async (t) => {
  const { session, post, invite } = await open(t);
  await session.wait(never(), 5);
  assert.ok((session.status() as Json).url);
  const { key } = await (await post("claim", invite)).json();
  const waited = session.wait(never());
  await post("disconnect", key);
  await waited;
  assert.equal(session.closed, true);
  assert.equal((session.status() as Json).connected, false);
});

function start(t: TestContext, env: Json) {
  const child = spawn(process.execPath, ["mcp/trips/server.mjs"], { env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "inherit"] });
  t.after(() => child.kill());
  const replies = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let id = 0;
  return async (method: string, params: Json = {}) => {
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) + "\n");
    const { result, error } = JSON.parse((await replies.next()).value);
    return result ?? error;
  };
}

test("the server gives a link first, even when asked to wait", async (t) => {
  const ask = start(t, SETTINGS);
  const { tools } = await ask("tools/list");
  const documented = readFileSync("docs/TRIP-MCP.md", "utf8");
  for (const { name } of tools) assert.ok(documented.includes("`" + name + "`"), name);
  assert.equal((await ask("tools/call", { name: "get_trip" })).code, -32602);
  const reply = await ask("tools/call", { name: "connect_trips", arguments: { wait: true } });
  assert.match(JSON.parse(reply.content[0].text).url, /^http:\/\/localhost:\d+\/#[a-f0-9]{64}$/);
});

test("a missing setting is named, never shown", async (t) => {
  const ask = start(t, { ...SETTINGS, NEXT_PUBLIC_FIREBASE_PROJECT_ID: "wrong-project" });
  const reply = await ask("tools/call", { name: "connect_trips", arguments: {} });
  assert.equal(reply.isError, true);
  assert.match(reply.content[0].text, /NEXT_PUBLIC_FIREBASE_PROJECT_ID/);
  assert.doesNotMatch(reply.content[0].text, /wrong-project|test-key/);
});
