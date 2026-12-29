import { knownAs, type MapEnd } from "@/lib/map-links";
import { resolveCityMeta } from "@/lib/city-catalog";
import { haversineKm } from "@/lib/travel";
import { getSortedDayTimedItems } from "@/lib/trip-helpers";
import { getEffectiveField, type ItineraryItem, type LocationValue, type Trip, type TripDay } from "@/types/trip";

export interface Spot {
  lat: number;
  lng: number;
}

/** Where a place is, or null when only its city is known: the city's center isn't where it is. */
export function spotOf(loc: LocationValue | null | undefined): Spot | null {
  if (!loc?.lat || !loc.lng) return null;
  const center = resolveCityMeta(loc.city);
  if (center && Math.abs(center.lat - loc.lat) < 1e-6 && Math.abs(center.lng - loc.lng) < 1e-6) return null;
  return { lat: loc.lat, lng: loc.lng };
}

/** The airports of the cities in carriers.ts */
export const AIRPORTS: Record<string, [lat: number, lng: number]> = {
  MNL: [14.509, 121.02], CRK: [15.186, 120.56], CEB: [10.307, 123.979], DVO: [7.125, 125.646],
  ILO: [10.833, 122.493], KLO: [11.679, 122.376], MPH: [11.925, 121.954], TAG: [9.57, 123.77],
  PPS: [9.742, 118.759], IAO: [9.859, 126.014],
  NRT: [35.772, 140.393], HND: [35.549, 139.78], NGO: [34.858, 136.805], KIX: [34.432, 135.23],
  ITM: [34.786, 135.438], FUK: [33.586, 130.451], CTS: [42.775, 141.692], OKD: [43.116, 141.38],
  OKA: [26.196, 127.646], UKB: [34.633, 135.224], HIJ: [34.436, 132.92], SDJ: [38.14, 140.917],
  HKD: [41.77, 140.822], KOJ: [31.803, 130.719], KMJ: [32.837, 130.855], NGS: [32.917, 129.914],
  KMQ: [36.395, 136.407], MYJ: [33.827, 132.7], TAK: [34.214, 134.016],
  HAN: [21.219, 105.804], SGN: [10.819, 106.652], DAD: [16.044, 108.199], CXR: [11.998, 109.219],
  PQC: [10.17, 103.993], DLI: [11.75, 108.367], HUI: [16.402, 107.703],
  ICN: [37.469, 126.451], GMP: [37.558, 126.791], PUS: [35.18, 128.938], CJU: [33.511, 126.493],
  TPE: [25.078, 121.233], TSA: [25.069, 121.552], KHH: [22.577, 120.35],
  HKG: [22.308, 113.915], MFM: [22.15, 113.592], SIN: [1.364, 103.991],
  BKK: [13.69, 100.75], DMK: [13.913, 100.607], CNX: [18.767, 98.963], HKT: [8.113, 98.317],
  KUL: [2.746, 101.71], DPS: [-8.748, 115.167],
};
/** Past this, an airport is the one at home and not part of the day */
const NEARBY_KM = 250;

export interface RouteStop {
  item: ItineraryItem;
  spot: Spot | null;
  /** Its number on the map */
  number?: number;
  /** The ride planned just before it */
  ride?: ItineraryItem;
}

/** A day's stops in order, with where each one is. Rides are how you get there, not stops. */
export function dayRoute(trip: Trip, day: TripDay): RouteStop[] {
  const cities = [day.city, day.transferToCity]
    .map((name) => (name ? resolveCityMeta(name) : null))
    .filter((c) => c !== null && c !== undefined);
  const stops: RouteStop[] = [];
  let ride: ItineraryItem | undefined;
  let number = 0;
  for (const item of getSortedDayTimedItems(trip, day.id)) {
    if (item.ride) {
      ride = item;
      continue;
    }
    let spot: Spot | null;
    if (item.flightPart) {
      const flight = trip.details?.flights.find((f) => f.id === item.flightId);
      const at = AIRPORTS[(item.flightPart === "in" ? flight?.fromCode : flight?.toCode) ?? ""];
      if (item.flightPart === "fly" || !at) continue;
      spot = { lat: at[0], lng: at[1] };
      if (!cities.some((c) => haversineKm(c.lat, c.lng, at[0], at[1]) < NEARBY_KM)) continue;
    } else {
      const saved = trip.savedPlaces.find((p) => p.id === item.savedPlaceId);
      // An address typed on the stop means it isn't where the saved place is
      spot = spotOf(getEffectiveField(item.location)) ??
        (item.location.isOverridden ? null : spotOf(saved && getEffectiveField(saved.location)));
    }
    stops.push({ item, spot, ride, ...(spot ? { number: ++number } : {}) });
    ride = undefined;
  }
  return stops;
}

/** Straight from one to the other. The way there is a bit longer. */
export const kmBetween = (a: Spot, b: Spot) => haversineKm(a.lat, a.lng, b.lat, b.lng);
/** Up to this far, most people walk */
export const WALK_KM = 1.2;

export function formatKm(km: number): string {
  if (km < 0.95) return `${Math.max(50, Math.round(km * 20) * 50)} m`;
  return km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
}

/** A hotel's steps are named after what you do there, not after the hotel. */
export const stopName = (item: ItineraryItem) =>
  item.stay ? item.title.replace(/^Check (in at|out of) /, "") : item.title;

/** A stop as a map app is told about it */
export function mapEndOf(trip: Trip, { item }: RouteStop, spot: Spot): MapEnd {
  const name = stopName(item);
  if (item.flightPart) {
    const flight = trip.details?.flights.find((f) => f.id === item.flightId);
    const code = item.flightPart === "in" ? flight?.fromCode : flight?.toCode;
    return { name, spot, known: code && `${code} Airport` };
  }
  const saved = trip.savedPlaces.find((p) => p.id === item.savedPlaceId);
  const at = saved && getEffectiveField(saved.location);
  // Moved since, it's no longer where that name is
  return { name, spot, known: at && kmBetween(at, spot) < 0.1 ? knownAs(saved) : undefined };
}

/** Where a ride starts and ends when it's dropped at a time, from the stops around it. */
export function rideEnds(trip: Trip, dayId: string, start: number): { from?: string; to?: string } {
  const stops = getSortedDayTimedItems(trip, dayId);
  const before = stops.filter((s) => s.startMinutes < start).at(-1);
  const after = stops.find((s) => s.startMinutes >= start);
  const name = (item: ItineraryItem | undefined, leaving: boolean) => {
    if (!item) return undefined;
    if (item.ride) return leaving ? item.ride.to : item.ride.from;
    if (!item.flightPart) return stopName(item);
    const flight = trip.details?.flights.find((f) => f.id === item.flightId);
    const landed = item.flightPart === "out" || (item.flightPart === "fly" && leaving);
    return landed ? flight?.toCode : flight?.fromCode;
  };
  const from = name(before, true);
  const to = name(after, false);
  return { from, to: to === from ? undefined : to };
}

const wordsOf = (text: string): string[] =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** The same words, however they're spaced or marked */
export const sameName = (a: string, b: string) => wordsOf(a).join("") === wordsOf(b).join("");

/** The search result a typed address means: one that has all of its first part */
export function matchByAddress<T extends { name: string; address: string }>(typed: string, city: string, results: T[]): T | undefined {
  const cityWords = wordsOf(city);
  // "13, Higashikujo" starts with a number that says nothing by itself
  const part = typed.split(",").find((p) => /\p{L}/u.test(p)) ?? "";
  const asked = wordsOf(part).filter((w) => !cityWords.includes(w));
  return asked.length ? results.find((r) => {
    const found = wordsOf(`${r.name} ${r.address}`);
    return asked.every((w) => found.includes(w));
  }) : undefined;
}

/** Where a stop is once its address is edited: the same spot if only details were added, otherwise unknown until it's looked up */
export function editedSpot(pin: LocationValue | null, address: string, city: string): Spot {
  const [was, now] = [pin?.address ?? "", address].map((text) => wordsOf(text).join(" "));
  if (pin && pin.city === city && (was.includes(now) || now.includes(was))) return { lat: pin.lat, lng: pin.lng };
  const center = resolveCityMeta(city);
  return { lat: center?.lat ?? 0, lng: center?.lng ?? 0 };
}

const STREET = /\b(street|road|avenue|dori|hondori|station|exit)$/i;

/** The search result a name means. Results come nearest first, which says nothing about the name. */
export function matchByName<T extends { name: string }>(name: string, city: string, results: T[]): T | undefined {
  const asked = wordsOf(name);
  const cityWords = wordsOf(city);
  const within = (some: string[], all: string[]) => some.length > 0 && some.every((w) => all.includes(w));
  return (
    results.find((r) => wordsOf(r.name).join("") === asked.join("")) ??
    // "Ichiran" for "Ichiran Shibuya", but never just the city
    results.find((r) => {
      const found = wordsOf(r.name);
      return within(found, asked) && !within(found, cityWords);
    }) ??
    // "Senso-ji Temple" for "Senso-ji"
    results.find((r) => within(asked, wordsOf(r.name)) && wordsOf(r.name).length <= asked.length + 1 && !STREET.test(r.name))
  );
}
