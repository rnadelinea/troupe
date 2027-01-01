// Runs in the user's tab. Only these projected values cross the local connection.
const rows = (value) => Array.isArray(value) ? value.filter((x) => x && typeof x === "object" && !Array.isArray(x)) : [];
const label = (value, size = 120) => typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, size) : "";
const date = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;
const time = (value) => typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : undefined;
const minutes = (value) => Number.isSafeInteger(value) && value >= 0 && value <= 10080 ? value : undefined;
const effective = (field) => field?.isOverridden ? field.manual ?? field.auto : field?.auto ?? field?.manual;
const category = (item) => ["activity", "food", "sight", "stay", "transit"].includes(item.category) ? item.category : "other";
const clock = (n) => [Math.floor(n / 60) % 24, n % 60].map((v) => String(v).padStart(2, "0")).join(":");

const MOST_TEXT = 40_000;
const MOST_CONFLICTS = 50;
const inOrder = (trip) => rows(trip.days).slice().sort((a, b) => a.dayNumber - b.dayNumber);

export function summary(trip, handle) {
  const cities = inOrder(trip).flatMap((day) => [label(day.city, 60), label(day.transferToCity, 60)])
    .filter((city) => city && city.toLowerCase() !== "destination");
  return { trip_id: handle, title: label(trip.title), start: date(trip.startDate), end: date(trip.endDate), cities: [...new Set(cities)] };
}

function bookedSet(trip, items) {
  const bookedStops = new Set();
  const bookedStays = new Set();
  const details = trip.details && typeof trip.details === "object" ? trip.details : {};
  for (const photo of rows(details.bookingScreenshots)) {
    if (typeof photo.stopId === "string" && photo.stopId) bookedStops.add(photo.stopId);
  }
  for (const code of rows(details.savedCodes)) {
    if (typeof code.stopId === "string" && code.stopId) bookedStops.add(code.stopId);
  }
  for (const item of items) {
    if (item.booked === true || (typeof item.id === "string" && bookedStops.has(item.id))) {
      if (typeof item.id === "string") bookedStops.add(item.id);
      if (typeof item.stayId === "string" && item.stayId) bookedStays.add(item.stayId);
    }
  }
  return (item) =>
    item.booked === true ||
    (typeof item.id === "string" && bookedStops.has(item.id)) ||
    (typeof item.stayId === "string" && bookedStays.has(item.stayId));
}

function stop(item, isBooked) {
  const start = minutes(item.startMinutes);
  const duration = minutes(item.durationMinutes);
  const result = { title: label(item.title), category: category(item), all_day: item.isAllDay === true, booked: isBooked(item) };
  if (item.stay === "in" || item.stay === "out") result.hotel = item.stay === "in" ? "check in" : "check out";
  if (item.locked === true) result.locked = true;
  const backup = label(item.backup?.title);
  if (backup) result.rainy_day_backup = backup;
  if (item.ride && typeof item.ride === "object") {
    const { mode, line, from, to, walkMinutes } = item.ride;
    result.ride = {
      mode: ["rail", "bus", "car", "walk", "ferry"].includes(mode) ? mode : undefined,
      line: label(line, 60) || undefined, from: label(from), to: label(to), walk_minutes: minutes(walkMinutes),
    };
  }
  if (result.all_day) return result;
  if (start !== undefined && start < 1440) {
    result.start = clock(start);
    if (duration !== undefined) {
      result.end = clock(start + duration);
      result.end_day_offset = Math.floor((start + duration) / 1440);
    }
  }
  result.duration_minutes = duration;
  return result;
}

function flight(f, savedCodes) {
  const code = (v) => typeof v === "string" && /^[A-Z]{3}$/.test(v) ? v : undefined;
  const booked = Boolean(
    label(f.bookingRef) ||
    rows(f.attachments).some((a) => a.notBoardingPass !== true) ||
    (typeof f.id === "string" && savedCodes.some((c) => c.flightId === f.id))
  );
  return { date: date(f.date), from: code(f.fromCode), to: code(f.toCode), depart: time(f.departTime), arrive: time(f.arriveTime), booked };
}

function plan(trip) {
  const days = inOrder(trip);
  const items = rows(trip.items);
  const isBooked = bookedSet(trip, items);
  const savedCodes = rows(trip.details?.savedCodes);
  const flights = rows(trip.details?.flights).map((f) => flight(f, savedCodes));
  return days.map((day, i) => {
    const stops = items.filter((item) => item.dayId === day.id)
      .sort((a, b) => Number(b.isAllDay === true) - Number(a.isAllDay === true) || a.startMinutes - b.startMinutes);
    return {
      day: i + 1, date: date(day.date), city: label(day.city, 60),
      moves_to: label(day.transferToCity, 60) || undefined, last_train: time(day.lastTrain?.time),
      stops: stops.map((item) => stop(item, isBooked)), flights: flights.filter((f) => f.date && f.date === day.date),
    };
  });
}

function analyze(days) {
  const overlaps = [];
  const flights = [];
  let incomplete = 0;
  const timed = [];
  for (const day of days) {
    for (const item of day.stops) {
      if (item.all_day) continue;
      const start = Date.parse(day.date + "T" + item.start + ":00Z") / 60000;
      if (!Number.isFinite(start) || item.duration_minutes === undefined) {
        incomplete++;
        continue;
      }
      if (item.duration_minutes) timed.push({ start, end: start + item.duration_minutes, day: day.day, title: item.title });
    }
  }
  timed.sort((a, b) => a.start - b.start);
  // A departure is in the time of the city being left, so only stops begun before it can be compared
  for (const day of days) {
    for (const f of day.flights) {
      const leaves = f.depart && Date.parse(f.date + "T" + f.depart + ":00Z") / 60000;
      if (!leaves) continue;
      for (const item of timed) {
        if (item.start <= leaves && item.end > leaves) flights.push({ day: item.day, stop: item.title, departs: f.depart, from: f.from, minutes: item.end - leaves });
      }
    }
  }
  let latest;
  for (const item of timed) {
    if (latest && item.start < latest.end) {
      overlaps.push({ day: item.day, stop: item.title, conflicts_with: latest.title, other_day: latest.day,
        minutes: Math.min(latest.end, item.end) - item.start });
    }
    if (!latest || item.end > latest.end) latest = item;
  }
  return { scope: "One conflict per overlapping timed stop, and stops still going when a flight departs, in local schedule time. Excludes all-day entries, airport time and travel between stops.",
    incomplete, overlaps_total: overlaps.length, overlaps: overlaps.slice(0, MOST_CONFLICTS),
    flight_conflicts_total: flights.length, flight_conflicts: flights.slice(0, MOST_CONFLICTS),
    empty_days: days.filter((day) => !day.stops.length && !day.flights.length).map((day) => day.day) };
}

function budget(trip) {
  const travelers = Math.max(1, rows(trip.members).length);
  const totals = new Map();
  const kinds = new Map();
  let unpriced = 0;
  function add(value, perPerson, kind) {
    if (!value || !Number.isFinite(value.amount) || value.amount <= 0 || value.amount > 1e12) return;
    if (!["PHP","JPY","KRW","USD","SGD","THB","TWD","HKD","EUR","GBP","AUD","VND"].includes(value.currency)) return;
    const amount = value.amount * (perPerson ? travelers : 1);
    totals.set(value.currency, (totals.get(value.currency) ?? 0) + amount);
    const key = kind + " " + value.currency;
    kinds.set(key, (kinds.get(key) ?? 0) + amount);
  }
  for (const item of rows(trip.items)) {
    const value = effective(item.budget);
    if (value?.unit === "per_person" || value?.unit === "group_total") add(value, value.unit === "per_person", category(item));
    // Zero is a price: it's free
    if (!Number.isFinite(value?.amount)) unpriced++;
  }
  for (const f of rows(trip.details?.flights)) add(f.fare, true, "flight");
  const round = (v) => Math.round(v * 100) / 100;
  return { travelers, scope: "Positive stop estimates and flight fares in original currencies.",
    totals: [...totals].map(([currency, total]) => ({ currency, group: round(total), per_person: round(total / travelers) })),
    by_category: [...kinds].map(([key, total]) => {
      const [kind, currency] = key.split(" ");
      return { category: kind, currency, group: round(total), per_person: round(total / travelers) };
    }),
    stops_without_cost: unpriced };
}

function checklist(trip) {
  const tasks = [];
  function append(entries, context) {
    for (const entry of rows(entries)) {
      const assigned = Array.isArray(entry.assigneeIds) ? entry.assigneeIds : [];
      const checked = new Set(Array.isArray(entry.checkedByIds) ? entry.checkedByIds : []);
      const done = assigned.length ? assigned.every((id) => checked.has(id)) : entry.done === true;
      const text = label(entry.text, 240);
      if (text) tasks.push({ text, done, context });
    }
  }
  append(trip.details?.checklist);
  for (const item of rows(trip.items)) append(item.checklist, label(item.title));
  return tasks;
}

export function project(trip, name, args, grants) {
  const info = summary(trip, args.trip_id);
  const page = (field, all, limit) => {
    const start = args.offset ?? 0;
    // A crowded page ends early, so one reply can't flood the assistant. It always holds at least one
    let end = start;
    for (let size = 0; end < all.length && end < start + limit; end++) {
      size += JSON.stringify(all[end]).length;
      if (size > MOST_TEXT && end > start) break;
    }
    return { ...info, total: all.length, [field]: all.slice(start, end), ...(end < all.length ? { next_offset: end } : {}) };
  };
  switch (name) {
    case "get_trip_plan": return page("days", plan(trip), 7);
    case "get_day_plan": {
      const day = plan(trip)[args.day - 1];
      return day ? { ...info, ...day } : { error: "Day outside the trip." };
    }
    case "get_saved_places": {
      const planned = new Set(rows(trip.items).map((item) => item.savedPlaceId).filter(Boolean));
      return page("places", rows(trip.savedPlaces).filter((p) => !args.unplanned_only || !planned.has(p.id)).map((p) => ({
        name: label(p.name), city: label(effective(p.location)?.city, 60), category: category(p),
        duration_minutes: minutes(p.defaultDurationMinutes), planned: planned.has(p.id),
      })), 50);
    }
    case "get_trip_checklist":
      if (grants.checklist) return page("tasks", checklist(trip).filter((task) => !args.pending_only || !task.done), 50);
      break;
    case "get_trip_budget":
      if (grants.budget) return { ...info, ...budget(trip) };
      break;
    case "analyze_itinerary": return { ...info, ...analyze(plan(trip)) };
  }
  return { error: "The user didn’t share that. To add it, call disconnect_trips, then connect_trips for a new link." };
}
