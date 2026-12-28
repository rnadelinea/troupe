import { resolveCityMeta } from "@/lib/city-catalog";
import { AIRPORTS, kmBetween, type Spot } from "@/lib/day-route";
import { formatMinutesToTime } from "@/lib/travel";
import { getEffectiveField, type ItineraryItem, type LocationValue, type Trip, type TripDay } from "@/types/trip";

export type Sky = "sun" | "moon" | "cloud" | "fog" | "rain" | "snow";

/** Hour by hour in the place's own time, from midnight on `start`. Null where nothing is known */
export interface Forecast {
  /** When it was fetched */
  at: number;
  start: string;
  temps: Array<number | null>;
  codes: Array<number | null>;
  light: Array<number | null>;
}

/** How far ahead there is a forecast */
export const FORECAST_DAYS = 16;
/** A stop this near the city's center has the city's weather. Further out, a mountain or coast has its own */
const CITY_KM = 15;
const DAY_MS = 86_400_000;

/** From the WMO's weather codes */
export function skyOf(code: number, light = true): Sky {
  if (code <= 1) return light ? "sun" : "moon";
  if (code <= 3) return "cloud";
  if (code === 45 || code === 48) return "fog";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  return "rain";
}

/** Whether a day could have a forecast. A day either way covers every time zone */
export function inReach(date: string, now = Date.now()): boolean {
  const days = (Date.parse(date) - Math.floor(now / DAY_MS) * DAY_MS) / DAY_MS;
  return days >= -1 && days <= FORECAST_DAYS;
}

/** Places a kilometer apart share a forecast */
export const cellOf = ({ lat, lng }: Spot) => `${lat.toFixed(2)},${lng.toFixed(2)}`;

export const forecastUrl = (cells: string[]) => {
  const [lats, lngs] = [0, 1].map((i) => cells.map((cell) => cell.split(",")[i]).join(","));
  return `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lngs}` +
    `&hourly=temperature_2m,weather_code,is_day&timezone=auto&forecast_days=${FORECAST_DAYS}`;
};

/** One answer for each cell asked about, in order. Null for one that can't be read */
export function readForecasts(body: unknown, at: number): Array<Forecast | null> {
  return (Array.isArray(body) ? body : [body]).map((one) => {
    const hourly = (one as { hourly?: Record<string, unknown> } | null)?.hourly;
    const [time, temps, codes, light] = ["time", "temperature_2m", "weather_code", "is_day"].map((key) => hourly?.[key]);
    if (![time, temps, codes, light].every(Array.isArray)) return null;
    const start = String((time as unknown[])[0] ?? "").slice(0, 10);
    return /^\d{4}-\d\d-\d\d$/.test(start) ? { at, start, temps, codes, light } as Forecast : null;
  });
}

function hoursOf(forecast: Forecast, date: string, from: number, to: number) {
  const first = Math.round((Date.parse(date) - Date.parse(forecast.start)) / 3_600_000);
  const known: Array<{ hour: number; sky: Sky; temp: number }> = [];
  for (let hour = from; hour < to; hour++) {
    const code = forecast.codes[first + hour];
    const temp = forecast.temps[first + hour];
    if (code == null || temp == null) continue;
    known.push({ hour, sky: skyOf(code, forecast.light[first + hour] !== 0), temp });
  }
  return known;
}

const isWet = (sky: Sky) => sky === "rain" || sky === "snow";

/** The one seen most, or the earliest of those */
function usual(skies: Sky[]): Sky | undefined {
  const count = (sky: Sky) => skies.filter((s) => s === sky).length;
  return skies.reduce<Sky | undefined>((best, sky) => (best && count(best) >= count(sky) ? best : sky), undefined);
}

/** Any rain or snow is what you'd plan around, so it comes before what the sky mostly does */
const mainSky = (skies: Sky[]) => {
  const wet = skies.filter(isWet);
  return usual(wet.length ? wet : skies);
};

const whole = (temp: number) => Math.round(temp) || 0;

export interface StopWeather {
  sky: Sky;
  temp: number;
}

/** While you're there */
export function stopWeather(forecast: Forecast, date: string, start: number, minutes: number): StopWeather | null {
  const from = Math.floor(start / 60);
  const hours = hoursOf(forecast, date, from, Math.max(from + 1, Math.ceil((start + minutes) / 60)));
  const sky = mainSky(hours.map((h) => h.sky));
  return sky ? { sky, temp: whole(hours.reduce((sum, h) => sum + h.temp, 0) / hours.length) } : null;
}

export interface DayWeather {
  sky: Sky;
  high: number;
  low: number;
  /** "Rain from 13:00" */
  summary: string;
}

/** The hours most plans are in */
const [MORNING, NOON, NIGHT] = [7, 13, 22];
const ALL_DAY: Partial<Record<Sky, string>> = { sun: "Sunny", cloud: "Cloudy", fog: "Foggy" };
const PART: Partial<Record<Sky, string>> = { sun: "sun", cloud: "clouds", fog: "fog" };
const clock = (hour: number) => formatMinutesToTime(hour * 60);

export function dayWeather(forecast: Forecast, date: string): DayWeather | null {
  const waking = hoursOf(forecast, date, MORNING, NIGHT);
  // The last day of a forecast can stop partway
  if (waking.length < NIGHT - MORNING) return null;
  const temps = hoursOf(forecast, date, 0, 24).map((h) => h.temp);
  const high = whole(Math.max(...temps));
  const low = whole(Math.min(...temps));
  // A clear evening is still a sunny day
  const skies = waking.map(({ hour, sky }) => ({ hour, sky: sky === "moon" ? "sun" as const : sky }));

  const wet = skies.filter((h) => isWet(h.sky));
  if (wet.length) {
    const sky = usual(wet.map((h) => h.sky))!;
    const from = wet[0].hour;
    const to = wet[wet.length - 1].hour + 1;
    const when = wet.length < (to - from) * 0.6 ? "at times"
      : from === MORNING && to === NIGHT ? "all day"
      : to === NIGHT ? `from ${clock(from)}`
      : from === MORNING ? `until ${clock(to)}`
      : `${clock(from)}–${clock(to)}`;
    return { sky, high, low, summary: `${sky === "snow" ? "Snow" : "Rain"} ${when}` };
  }
  const before = usual(skies.filter((h) => h.hour < NOON).map((h) => h.sky))!;
  const after = usual(skies.filter((h) => h.hour >= NOON).map((h) => h.sky))!;
  if (before === after) return { sky: before, high, low, summary: ALL_DAY[before]! };
  const sky = before === "fog" || after === "fog" ? "fog" : usual(skies.map((h) => h.sky))!;
  const first = PART[before]!;
  return { sky, high, low, summary: `${first[0].toUpperCase()}${first.slice(1)}, then ${PART[after]}` };
}

/** Where a stop's own form puts one in a city it doesn't know */
const isGuess = (loc: LocationValue) =>
  Math.abs(loc.lat - 14.5995) < 1e-6 && Math.abs(loc.lng - 120.9842) < 1e-6 && resolveCityMeta(loc.city)?.slug !== "manila";

function placeSpot(trip: Trip, item: ItineraryItem): Spot | null {
  const saved = trip.savedPlaces.find((p) => p.id === item.savedPlaceId);
  for (const loc of [getEffectiveField(item.location), saved && getEffectiveField(saved.location)]) {
    if (loc?.lat && loc.lng && !isGuess(loc)) return { lat: loc.lat, lng: loc.lng };
    const city = loc?.city && resolveCityMeta(loc.city);
    if (city) return { lat: city.lat, lng: city.lng };
  }
  return null;
}

/** Whose forecast a day and its stops go by. A stop with no known place, a ride or time in the air has none */
export function weatherSpots(trip: Trip, day: TripDay): { day: string | null; stops: Map<string, string> } {
  const stops = new Map<string, string>();
  const cities = [day.city, day.transferToCity].flatMap((name) => resolveCityMeta(name) ?? []);
  let first: string | null = null;
  for (const item of trip.items) {
    if (item.dayId !== day.id || item.isAllDay || item.flightPart === "fly" || (item.category === "transit" && !item.flightPart)) continue;
    let spot: Spot | null;
    if (item.flightPart) {
      const flight = trip.details?.flights.find((f) => f.id === item.flightId);
      const at = AIRPORTS[(item.flightPart === "in" ? flight?.fromCode : flight?.toCode) ?? ""];
      spot = at ? { lat: at[0], lng: at[1] } : null;
    } else spot = placeSpot(trip, item) ?? cities[0] ?? null;
    if (!spot) continue;
    const cell = cellOf(cities.find((city) => kmBetween(city, spot) <= CITY_KM) ?? spot);
    stops.set(item.id, cell);
    if (!item.flightPart) first ??= cell;
  }
  return { day: cities[0] ? cellOf(cities[0]) : first, stops };
}
