import { resolveCityMeta } from "@/lib/city-catalog";

const COUNTRY_ZONE: Record<string, string> = {
  Vietnam: "Asia/Ho_Chi_Minh",
  Japan: "Asia/Tokyo",
  "South Korea": "Asia/Seoul",
  Taiwan: "Asia/Taipei",
  Thailand: "Asia/Bangkok",
  Singapore: "Asia/Singapore",
  "Hong Kong": "Asia/Hong_Kong",
  Macau: "Asia/Macau",
  Philippines: "Asia/Manila",
  Malaysia: "Asia/Kuala_Lumpur",
  France: "Europe/Paris",
  "United Kingdom": "Europe/London",
  Italy: "Europe/Rome",
  Spain: "Europe/Madrid",
};

// Countries with more than one zone go by city
const CITY_ZONE: Record<string, string> = {
  bali: "Asia/Makassar",
  sydney: "Australia/Sydney",
  melbourne: "Australia/Melbourne",
  "new-york": "America/New_York",
};

const AIRPORT_ZONE: Record<string, string> = Object.fromEntries(
  Object.entries({
    "Asia/Manila": "MNL CRK CEB DVO ILO KLO MPH TAG PPS IAO",
    "Asia/Tokyo": "NRT HND NGO KIX ITM FUK CTS OKD OKA UKB HIJ SDJ HKD KOJ KMJ NGS KMQ MYJ TAK",
    "Asia/Ho_Chi_Minh": "HAN SGN DAD CXR PQC DLI HUI",
    "Asia/Seoul": "ICN GMP PUS CJU",
    "Asia/Taipei": "TPE TSA KHH",
    "Asia/Hong_Kong": "HKG",
    "Asia/Macau": "MFM",
    "Asia/Singapore": "SIN",
    "Asia/Bangkok": "BKK DMK CNX HKT",
    "Asia/Kuala_Lumpur": "KUL",
    "Asia/Makassar": "DPS",
    "Europe/London": "LHR LGW",
    "Europe/Paris": "CDG ORY",
    "Europe/Rome": "FCO",
    "Europe/Madrid": "BCN",
    "Australia/Sydney": "SYD",
    "Australia/Melbourne": "MEL",
    "America/New_York": "JFK EWR LGA",
  }).flatMap(([zone, codes]) => codes.split(" ").map((c) => [c, zone]))
);

export function zoneForCity(city?: string): string | null {
  const meta = resolveCityMeta(city);
  if (!meta) return null;
  return CITY_ZONE[meta.slug] ?? COUNTRY_ZONE[meta.country] ?? null;
}

export function zoneForAirport(code: string): string | null {
  return AIRPORT_ZONE[code.trim().toUpperCase()] ?? null;
}

/** Date and minutes since midnight on the clocks in a time zone. */
export function wallClock(
  at: Date,
  zone: string
): { date: string; minutes: number } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(at)
      .map((x) => [x.type, x.value])
  );
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    minutes: Number(p.hour) * 60 + Number(p.minute),
  };
}

/** The instant a clock in `zone` shows this date and time, daylight saving included. */
export function zonedInstant(date: string, minutes: number, zone: string): Date {
  const wanted = Date.parse(`${date}T00:00:00Z`) + minutes * 60_000;
  let instant = wanted;
  for (let i = 0; i < 2; i++) {
    const shown = wallClock(new Date(instant), zone);
    instant +=
      wanted - (Date.parse(`${shown.date}T00:00:00Z`) + shown.minutes * 60_000);
  }
  return new Date(instant);
}
