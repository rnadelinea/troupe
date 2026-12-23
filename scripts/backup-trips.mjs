// Keeps dated copies of the shared trips, apart from the folder the server works in.
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

const KEEP_DAYS = 14;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const two = (n) => String(n).padStart(2, "0");
const dayOf = (now) => `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;

/** Copied beside the old one first, so a copy cut short never replaces a good one */
function copy(from, to) {
  copyFileSync(from, to + ".new");
  renameSync(to + ".new", to);
}

/** Brings today's copy up to date and drops the oldest days. Any other folder in there is left alone. */
export function backupTrips(dir, into, now = new Date()) {
  const trips = readdirSync(dir).filter((name) => name.endsWith(".json"));
  if (!trips.length) return;
  const today = join(into, dayOf(now));
  mkdirSync(today, { recursive: true });
  for (const name of trips) copy(join(dir, name), join(today, name));

  // Photos don't change from day to day, so all days share one set, and none is removed
  const photos = join(into, "photos");
  mkdirSync(photos, { recursive: true });
  for (const name of readdirSync(join(dir, "photos"))) {
    const from = join(dir, "photos", name);
    const to = join(photos, name);
    if (!existsSync(to) || statSync(to).mtimeMs < statSync(from).mtimeMs) copy(from, to);
  }

  const days = readdirSync(into).filter((name) => DAY.test(name)).sort();
  for (const old of days.slice(0, -KEEP_DAYS)) rmSync(join(into, old), { recursive: true, force: true });
}

/** Now, and every hour for as long as the server runs */
export function backupHourly(dir, into) {
  const run = () => {
    try { backupTrips(dir, into); } catch (error) { console.error("Couldn’t back up the trips:", error.message); }
  };
  run();
  setInterval(run, 60 * 60 * 1000).unref();
}
