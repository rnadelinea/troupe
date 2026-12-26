import type { Trip } from "@/types/trip";

const ARROW = " → ";
const split = (route = "") => route.split(/→|,|\//).map((s) => s.trim()).filter(Boolean);

/** The cities on the plan's days, each once, in the order they come */
function plannedCities(trip: Pick<Trip, "days">): string[] {
  const names = trip.days
    .flatMap((d) => [d.city, d.transferToCity])
    .map((s) => (s ?? "").trim())
    .filter((s) => s && s.toLowerCase() !== "destination");
  return [...new Set(names)];
}

/** "Tokyo → Kyoto", read from the days so it can't fall behind the plan */
export const tripRoute = (trip: Pick<Trip, "days">) => plannedCities(trip).join(ARROW);

/** Brings the saved route in line once an edit changes the cities. One named for the trip but never given a day stays. */
export function withRoute(before: Trip, after: Trip): Trip {
  if (tripRoute(before) === tripRoute(after)) return after;
  const was = plannedCities(before);
  const now = plannedCities(after);
  const unplaced = split(before.subtitle).filter((city) => !was.includes(city) && !now.includes(city));
  return { ...after, subtitle: [...now, ...unplaced].join(ARROW) };
}
