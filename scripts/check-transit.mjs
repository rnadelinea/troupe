// Compares newly built files in public/transit with the ones before them, in git.
// Usage: node scripts/check-transit.mjs, or with --by-hand to only ask whether the lines read by hand are due.
// Puts back a file with nothing new in it, and ends with an error when one changed more than a timetable does.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { READ_UNTIL } from "./build-transit.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const DAY = 86_400_000;
/** A file as it was is still worth publishing when it runs out this soon */
const RENEW_DAYS = 200;
const WARN_DAYS = 45;

const share = (n, of) => (of ? n / of : 0);
const bare = ({ updated, until, ...rest }) => JSON.stringify(rest);

/** What's wrong with a new subway file, if anything */
export function oddSubway(old, now) {
  const wrong = [];
  const kept = new Set(now.stations.map((s) => s[1]));
  const gone = old.stations.filter((s) => !kept.has(s[1]));
  if (share(gone.length, old.stations.length) > 0.02) wrong.push(`${gone.length} stations are gone`);
  const legs = (net) => new Map(net.legs.map(([l, a, b, s]) => [[net.lines[l].name, net.stations[a][1], net.stations[b][1]].join(), s]));
  const [was, is] = [legs(old), legs(now)];
  const both = [...was].filter(([key]) => is.has(key));
  if (share(was.size - both.length, was.size) > 0.05) wrong.push(`${was.size - both.length} sections are gone`);
  const off = both.filter(([key, s]) => Math.abs(is.get(key) - s) > Math.max(30, s * 0.25));
  if (share(off.length, both.length) > 0.03) wrong.push(`${off.length} sections take a very different time`);
  const blank = (net) => share(net.fares.rows.join("").split(".").length - 1, net.fares.rows.join("").length);
  if (blank(now) > blank(old) + 0.02) wrong.push("many fares are missing");
  return wrong;
}

/** What's wrong with a new bus file, if anything */
export function oddBuses(old, now) {
  const wrong = [];
  const [was, is] = [old, now].map((net) => new Map(net.routes.map((r) => [r.name, r])));
  const both = [...was.keys()].filter((name) => is.has(name));
  if (share(was.size - both.length, was.size) > 0.08) wrong.push(`${was.size - both.length} routes are gone`);
  const length = (r) => r.seconds.reduce((a, b) => a + b, 0) / r.seconds.filter(Boolean).length;
  const off = both.filter((name) => Math.abs(length(is.get(name)) / length(was.get(name)) - 1) > 0.25);
  if (share(off.length, both.length) > 0.05) wrong.push(`${off.length} routes take a very different time`);
  const moved = both.filter((name) => was.get(name).kind !== is.get(name).kind);
  if (moved.length > 5) wrong.push(`${moved.length} routes changed their kind`);
  return wrong;
}

/** Nobody publishes the times of three lines, so someone has to read them again before they run out */
export const mustRead = (now = Date.now()) => (Date.parse(READ_UNTIL) - now) / DAY < WARN_DAYS;
if (process.argv.includes("--by-hand")) {
  if (mustRead()) {
    console.error(`The airport, Shinbundang and Gyeongui–Jungang lines go quiet on ${READ_UNTIL}. Read TIMED in build-transit.mjs again.`);
    process.exitCode = 1;
  }
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 2 ** 27 });
  const wrong = [];
  for (const [file, odd] of [["seoul", oddSubway], ["busan", oddSubway], ["seoul-buses", oddBuses]]) {
    const path = `public/transit/${file}.json`;
    const old = JSON.parse(git("show", `HEAD:${path}`));
    const now = JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
    const found = odd(old, now);
    wrong.push(...found.map((what) => `${file}: ${what}`));
    const same = bare(old) === bare(now) && (Date.parse(old.until) - Date.now()) / DAY > RENEW_DAYS;
    if (same) git("checkout", "--", path);
    console.log(file, found.length ? "ODD" : same ? "nothing new" : "changed");
  }
  if (wrong.length) {
    console.error(`Not published:\n${wrong.join("\n")}`);
    process.exitCode = 1;
  }
}
