import transitRoutesJson from "../../data/transit-routes.json";
import {
  normalizeDestinationToken,
  resolveCityMeta,
} from "@/lib/city-catalog";
import type {
  CurrencyCode,
  LocationValue,
  TransportMode,
  TravelTimeValue,
} from "@/types/trip";

export interface CuratedRouteEndpoint {
  label: string;
  lat: number;
  lng: number;
  /** Coordinate proximity radius in km to consider a LocationValue at this endpoint */
  radiusKm: number;
  /** Optional normalized city/hub name keywords matched against city/address */
  tokens?: string[];
}

export interface CuratedTransitRoute {
  id: string;
  from: CuratedRouteEndpoint;
  to: CuratedRouteEndpoint;
  bidirectional: boolean;
  /** Transport modes this route applies to (e.g. ["transit"], ["transit", "bus"]) */
  modes: TransportMode[];
  /** Primary transport mode returned when caller didn't specify preferredMode */
  defaultMode: TransportMode;
  minutes: number;
  distanceKm: number;
  fare: {
    amount: number;
    currency: CurrencyCode;
  };
  summary: string;
}

export const CURATED_TRANSIT_ROUTES: CuratedTransitRoute[] =
  transitRoutesJson as CuratedTransitRoute[];

/** Haversine distance in km between two lat/lng coordinates */
export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function hasNormalizedToken(haystack: string, rawToken: string): boolean {
  const token = normalizeDestinationToken(rawToken);
  if (!haystack || !token) return false;
  if (haystack === token) return true;
  return (
    ` ${haystack} `.includes(` ${token} `) || haystack.includes(token)
  );
}

function matchesEndpoint(loc: LocationValue, ep: CuratedRouteEndpoint): boolean {
  const dist = haversineKm(loc.lat, loc.lng, ep.lat, ep.lng);
  if (dist <= ep.radiusKm) return true;
  if (!ep.tokens || ep.tokens.length === 0) return false;

  const normCity = normalizeDestinationToken(loc.city);
  const normCombined = normalizeDestinationToken(`${loc.city} ${loc.address}`);

  if (ep.radiusKm <= 1.5) {
    // Specific station / landmark endpoint: avoid falsely matching nearby places
    return (
      dist <= 3 &&
      ep.tokens.some((token) => hasNormalizedToken(normCombined, token))
    );
  }

  return (
    dist <= 35 &&
    ep.tokens.some((token) => hasNormalizedToken(normCity, token))
  );
}

/**
 * Matches two locations against curated intercity & regional transit routes.
 * More specific station/sub-area routes are ordered ahead of city-wide rules.
 */
export function matchCuratedRoute(
  from: LocationValue,
  to: LocationValue,
  preferredMode?: TransportMode
): CuratedTransitRoute | null {
  const straightKm = haversineKm(from.lat, from.lng, to.lat, to.lng);
  if (straightKm < 1.0) return null;

  for (const route of CURATED_TRANSIT_ROUTES) {
    const modeMatches = preferredMode
      ? route.modes.includes(preferredMode)
      : route.modes.includes("transit") ||
        route.modes.includes("bus") ||
        route.modes.includes("shinkansen");
    if (!modeMatches) continue;

    const forwardMatch =
      matchesEndpoint(from, route.from) && matchesEndpoint(to, route.to);
    const reverseMatch =
      route.bidirectional &&
      matchesEndpoint(from, route.to) &&
      matchesEndpoint(to, route.from);

    if (forwardMatch || reverseMatch) {
      return route;
    }
  }

  return null;
}

function resolveFareRegion(
  from: LocationValue,
  to: LocationValue
): { currency: CurrencyCode; country: string } {
  const meta =
    resolveCityMeta(from.city) ??
    resolveCityMeta(to.city) ??
    resolveCityMeta(from.address) ??
    resolveCityMeta(to.address);

  if (meta) {
    return { currency: meta.currency, country: meta.country };
  }

  const hay = normalizeDestinationToken(
    `${from.city} ${to.city} ${from.address} ${to.address}`
  );

  if (
    /\b(japan|tokyo|kyoto|osaka|nara|takayama|shirakawa|kanazawa|nagoya|kobe|himeji|sapporo|fukuoka|hakata|okinawa|hiroshima|hakone|nikko|kamakura|gifu|hirayu|shinhotaka|okuhida|yokohama|sendai|nagano|matsumoto|shiga|kinosaki|awaji|wakayama)\b/.test(
      hay
    )
  ) {
    return { currency: "JPY", country: "Japan" };
  }
  if (/\b(korea|seoul|busan|jeju|incheon|gyeongju|daegu|suwon|chuncheon|andong|jeonju|sokcho|yeosu|paju|yangpyeong)\b/.test(hay)) {
    return { currency: "KRW", country: "South Korea" };
  }
  if (/\b(taiwan|taipei|kaohsiung|taichung|tainan|jiufen|hualien)\b/.test(hay)) {
    return { currency: "TWD", country: "Taiwan" };
  }
  if (/\b(hong kong|kowloon|macau|macao|cotai|taipa)\b/.test(hay)) {
    return { currency: "HKD", country: "Hong Kong" };
  }
  if (/\b(malaysia|kuala lumpur|penang|johor|malacca|melaka|langkawi)\b/.test(hay)) {
    return { currency: "SGD", country: "Malaysia" };
  }
  if (/\b(singapore|sentosa|changi)\b/.test(hay)) {
    return { currency: "SGD", country: "Singapore" };
  }
  if (/\b(thailand|bangkok|chiang mai|phuket|krabi|pattaya|ayutthaya|koh samui)\b/.test(hay)) {
    return { currency: "THB", country: "Thailand" };
  }
  if (
    /\b(vietnam|viet nam|hanoi|da nang|danang|hoi an|ho chi minh|saigon|sapa|sa pa|ninh binh|phu quoc|hue|da lat|dalat|nha trang)\b/.test(
      hay
    )
  ) {
    return { currency: "VND", country: "Vietnam" };
  }
  if (/\b(indonesia|bali|ubud|canggu|seminyak|kuta|uluwatu|denpasar|jakarta|yogyakarta)\b/.test(hay)) {
    return { currency: "USD", country: "Indonesia" };
  }
  if (/\b(france|paris|nice|lyon|italy|rome|roma|milan|venice|florence|spain|barcelona|madrid|germany|berlin|munich|netherlands|amsterdam|portugal|lisbon|austria|vienna|europe)\b/.test(hay)) {
    return { currency: "EUR", country: "Europe" };
  }
  if (/\b(united kingdom|uk|london|edinburgh|manchester|oxford|bath|england|scotland)\b/.test(hay)) {
    return { currency: "GBP", country: "United Kingdom" };
  }
  if (/\b(australia|sydney|melbourne|brisbane|perth|adelaide|cairns)\b/.test(hay)) {
    return { currency: "AUD", country: "Australia" };
  }
  if (/\b(united states|usa|new york|nyc|los angeles|san francisco|chicago|seattle|miami|boston|las vegas|hawaii|honolulu)\b/.test(hay)) {
    return { currency: "USD", country: "United States" };
  }

  return { currency: "PHP", country: "Philippines" };
}

function estimateTransitFare(
  from: LocationValue,
  to: LocationValue,
  mode: TransportMode,
  routeKm: number
): { amount: number; currency: CurrencyCode } | undefined {
  if (
    mode !== "transit" &&
    mode !== "bus" &&
    mode !== "shinkansen" &&
    mode !== "drive"
  ) {
    return undefined;
  }

  const { currency, country } = resolveFareRegion(from, to);

  switch (currency) {
    case "JPY": {
      const amount =
        mode === "shinkansen" || (mode === "transit" && routeKm > 100)
          ? Math.min(18000, Math.max(4500, Math.round((2500 + routeKm * 25) / 100) * 100))
          : mode === "drive"
            ? Math.max(600, Math.round((500 + routeKm * 380) / 50) * 50)
            : mode === "bus"
              ? routeKm > 60
                ? Math.min(5500, Math.max(1800, Math.round((600 + routeKm * 35) / 100) * 100))
                : routeKm > 15
                  ? Math.min(2400, Math.max(500, Math.round((250 + routeKm * 40) / 50) * 50))
                  : Math.min(350, Math.max(210, Math.round((190 + routeKm * 18) / 10) * 10))
              : routeKm > 30
                ? Math.min(2800, Math.max(680, Math.round((300 + routeKm * 20) / 10) * 10))
                : Math.min(520, Math.max(180, Math.round((160 + routeKm * 22) / 10) * 10));
      return { amount, currency };
    }
    case "KRW": {
      const amount =
        mode === "drive"
          ? Math.max(4800, Math.round((4800 + routeKm * 1200) / 100) * 100)
          : mode === "bus"
            ? routeKm > 100
              ? 28000
              : routeKm > 30
                ? 3000
                : 1500
            : routeKm > 100
              ? 59800
              : routeKm > 30
                ? 4500
                : Math.min(2400, Math.max(1400, Math.round((1400 + routeKm * 50) / 100) * 100));
      return { amount, currency };
    }
    case "TWD": {
      const amount =
        mode === "drive"
          ? Math.max(85, Math.round((85 + routeKm * 25) / 5) * 5)
          : mode === "bus"
            ? routeKm > 100
              ? 550
              : routeKm > 30
                ? 130
                : 15
            : routeKm > 100
              ? 1490
              : routeKm > 30
                ? 200
                : Math.min(65, Math.max(20, Math.round((20 + routeKm * 2.5) / 5) * 5));
      return { amount, currency };
    }
    case "HKD": {
      const amount =
        mode === "drive"
          ? Math.max(29, Math.round(29 + routeKm * 10))
          : mode === "bus"
            ? routeKm > 25
              ? 42
              : Math.min(18, Math.max(6, Math.round(5 + routeKm * 0.8)))
            : routeKm > 25
              ? 110
              : Math.min(30, Math.max(6, Math.round(6 + routeKm * 1.4)));
      return { amount, currency };
    }
    case "SGD": {
      if (country === "Malaysia") {
        const amount =
          mode === "drive"
            ? Math.max(4, Math.round((3 + routeKm * 0.7) * 2) / 2)
            : routeKm > 30
              ? 12
              : 1.5;
        return { amount, currency };
      }
      const amount =
        mode === "drive"
          ? Math.max(8, Math.round((5 + routeKm * 1.2) * 2) / 2)
          : Math.min(2.6, Math.max(1.5, Math.round((1.3 + routeKm * 0.08) * 10) / 10));
      return { amount, currency };
    }
    case "THB": {
      const amount =
        mode === "drive"
          ? Math.max(80, Math.round((45 + routeKm * 14) / 5) * 5)
          : mode === "bus"
            ? routeKm > 30
              ? 180
              : 30
            : routeKm > 30
              ? 250
              : Math.min(65, Math.max(30, Math.round((25 + routeKm * 3) / 5) * 5));
      return { amount, currency };
    }
    case "VND": {
      const amount =
        mode === "drive"
          ? Math.max(35000, Math.round((25000 + routeKm * 15000) / 5000) * 5000)
          : mode === "bus"
            ? routeKm > 30
              ? 120000
              : 15000
            : routeKm > 30
              ? 150000
              : Math.max(15000, Math.round((10000 + routeKm * 8000) / 5000) * 5000);
      return { amount, currency };
    }
    case "EUR": {
      const amount =
        mode === "drive"
          ? Math.max(10, Math.round(6 + routeKm * 2.2))
          : routeKm > 100
            ? mode === "bus" ? 28 : 55
            : routeKm > 30
              ? mode === "bus" ? 12 : 18
              : 2.5;
      return { amount, currency };
    }
    case "GBP": {
      const amount =
        mode === "drive"
          ? Math.max(10, Math.round(5 + routeKm * 2.8))
          : mode === "bus"
            ? routeKm > 30 ? 15 : 1.75
            : routeKm > 100
              ? 55
              : routeKm > 30
                ? 22
                : Math.min(6, Math.max(2.9, Math.round((2.5 + routeKm * 0.2) * 10) / 10));
      return { amount, currency };
    }
    case "AUD": {
      const amount =
        mode === "drive"
          ? Math.max(12, Math.round(6 + routeKm * 2.5))
          : routeKm > 30
            ? 16
            : Math.min(8.5, Math.max(4.5, Math.round((4 + routeKm * 0.25) * 2) / 2));
      return { amount, currency };
    }
    case "USD": {
      if (country === "Indonesia") {
        const amount =
          mode === "drive"
            ? Math.max(5, Math.round(3 + routeKm * 0.6))
            : routeKm > 30
              ? 25
              : Math.max(4, Math.round(2 + routeKm * 0.45));
        return { amount, currency };
      }
      const amount =
        mode === "drive"
          ? Math.max(12, Math.round(6 + routeKm * 2.4))
          : mode === "bus"
            ? routeKm > 100 ? 35 : routeKm > 30 ? 10 : 2.9
            : routeKm > 100
              ? 65
              : routeKm > 30
                ? 14
                : 2.9;
      return { amount, currency };
    }
    case "PHP":
    default: {
      const amount =
        mode === "drive"
          ? Math.max(120, Math.round((65 + routeKm * 24) / 10) * 10)
          : mode === "bus"
            ? routeKm > 30
              ? 200
              : Math.max(20, Math.round((15 + routeKm * 4) / 5) * 5)
            : routeKm > 30
              ? 250
              : Math.max(25, Math.round((15 + routeKm * 6) / 5) * 5);
      return { amount, currency: "PHP" };
    }
  }
}

/**
 * Computes realistic travel time & suggested mode between two stops.
 * Checks curated intercity/regional routes first, then falls back to city-aware heuristics.
 */
export function estimateTravelBetween(
  from: LocationValue,
  to: LocationValue,
  preferredMode?: TransportMode
): {
  travelTime: TravelTimeValue;
  estimatedFare?: { amount: number; currency: CurrencyCode };
} {
  const curated = matchCuratedRoute(from, to, preferredMode);
  if (curated) {
    return {
      travelTime: {
        minutes: curated.minutes,
        distanceKm: curated.distanceKm,
        mode: preferredMode ?? curated.defaultMode,
        summary: curated.summary,
      },
      estimatedFare: {
        amount: curated.fare.amount,
        currency: curated.fare.currency,
      },
    };
  }

  const straightKm = haversineKm(from.lat, from.lng, to.lat, to.lng);
  // Urban road/rail detour factor (~1.28x straight line)
  const routeKm = Math.max(0.2, Math.round(straightKm * 1.28 * 10) / 10);

  const mode: TransportMode =
    preferredMode ?? (routeKm <= 1.2 ? "walk" : "transit");

  let minutes: number;
  let summary: string;

  if (mode === "walk") {
    minutes = Math.max(4, Math.round((routeKm / 4.6) * 60));
    summary = `${routeKm.toFixed(1)} km walk`;
  } else if (mode === "drive") {
    const speedKmh = routeKm > 60 ? 78 : routeKm > 15 ? 36 : 22;
    minutes = Math.max(6, Math.round((routeKm / speedKmh) * 60) + 4);
    summary = `${routeKm.toFixed(1)} km taxi / drive`;
  } else if (mode === "bus") {
    const speedKmh = routeKm > 60 ? 65 : routeKm > 15 ? 30 : 16;
    minutes = Math.round((routeKm / speedKmh) * 60) + 7;
    summary = `${routeKm.toFixed(1)} km bus`;
  } else if (mode === "shinkansen") {
    minutes = Math.max(25, Math.round((routeKm / 210) * 60) + 15);
    summary = `Shinkansen (${Math.round(routeKm)} km)`;
  } else if (mode === "flight") {
    minutes = Math.max(60, Math.round((routeKm / 650) * 60) + 55);
    summary = `Flight (${Math.round(routeKm)} km)`;
  } else {
    // Public transit (handles express rail vs metro)
    if (routeKm > 100) {
      minutes = Math.round((routeKm / 190) * 60) + 20;
      summary = `Express / Shinkansen (${Math.round(routeKm)} km)`;
    } else if (routeKm > 20) {
      minutes = Math.round((routeKm / 45) * 60) + 12;
      summary = `Regional train (${routeKm.toFixed(1)} km)`;
    } else {
      minutes = Math.max(8, Math.round((routeKm / 24) * 60) + 7);
      summary = `Metro / bus (${routeKm.toFixed(1)} km)`;
    }
  }

  const estimatedFare = estimateTransitFare(from, to, mode, routeKm);

  return {
    travelTime: {
      minutes,
      distanceKm: routeKm,
      mode,
      summary,
    },
    estimatedFare,
  };
}

/** Always 24-hour, as on tickets and timetables. */
export function formatMinutesToTime(minutes: number): string {
  const clamped = ((minutes % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}`;
}

export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** Parses user-typed durations like "45", "28m", "1h", "1h 30m", or "1h30". */
export function parseDurationMinutes(raw: string): number | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  const minsOnly = s.match(/^(\d+)\s*(?:m|min|mins)?$/);
  if (minsOnly) {
    const mins = Number(minsOnly[1]);
    return mins > 0 ? mins : null;
  }
  const hm = s.match(/^(\d+)\s*h(?:ours?|rs?)?(?:\s*(\d+)\s*(?:m|min|mins)?)?$/);
  if (hm) {
    const total = Number(hm[1]) * 60 + Number(hm[2] ?? 0);
    return total > 0 ? total : null;
  }
  return null;
}
