import type {
  CurrencyCode,
  LocationValue,
  TransportMode,
  TravelTimeValue,
} from "@/types/trip";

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

/**
 * Computes realistic travel time & suggested mode between two stops.
 * Used as instant client estimate and as server fallback when OSRM/Routes API is unavailable.
 */
export function estimateTravelBetween(
  from: LocationValue,
  to: LocationValue,
  preferredMode?: TransportMode
): {
  travelTime: TravelTimeValue;
  estimatedFare?: { amount: number; currency: CurrencyCode };
} {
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

  // Lightweight rough transit fare estimate
  let estimatedFare: { amount: number; currency: CurrencyCode } | undefined;
  if (mode === "transit" || mode === "shinkansen" || mode === "drive") {
    const cityStr = `${from.city} ${to.city} ${from.address} ${to.address}`.toLowerCase();
    if (
      cityStr.includes("tokyo") ||
      cityStr.includes("kyoto") ||
      cityStr.includes("osaka") ||
      cityStr.includes("japan")
    ) {
      const yen =
        mode === "shinkansen" || routeKm > 100
          ? 14170
          : mode === "drive"
            ? Math.max(600, Math.round((500 + routeKm * 380) / 50) * 50)
            : routeKm > 30
              ? 980
              : Math.min(520, Math.max(180, Math.round((160 + routeKm * 22) / 10) * 10));
      estimatedFare = { amount: yen, currency: "JPY" };
    } else if (cityStr.includes("seoul") || cityStr.includes("busan") || cityStr.includes("korea")) {
      const krw = routeKm > 100 ? 59800 : 1500;
      estimatedFare = { amount: krw, currency: "KRW" };
    } else if (cityStr.includes("singapore")) {
      estimatedFare = { amount: 2.1, currency: "SGD" };
    } else if (cityStr.includes("bangkok") || cityStr.includes("thailand")) {
      estimatedFare = { amount: 45, currency: "THB" };
    } else if (
      cityStr.includes("vietnam") ||
      cityStr.includes("hanoi") ||
      cityStr.includes("da nang") ||
      cityStr.includes("danang") ||
      cityStr.includes("hoi an") ||
      cityStr.includes("ho chi minh") ||
      cityStr.includes("saigon") ||
      cityStr.includes("sapa") ||
      cityStr.includes("ninh binh") ||
      cityStr.includes("phu quoc") ||
      cityStr.includes("hue") ||
      cityStr.includes("da lat")
    ) {
      const vnd =
        mode === "drive"
          ? Math.max(35000, Math.round((25000 + routeKm * 15000) / 5000) * 5000)
          : routeKm > 30
            ? 150000
            : Math.max(15000, Math.round((10000 + routeKm * 8000) / 5000) * 5000);
      estimatedFare = { amount: vnd, currency: "VND" };
    } else {
      estimatedFare = { amount: Math.max(30, Math.round(routeKm * 18)), currency: "PHP" };
    }
  }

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
