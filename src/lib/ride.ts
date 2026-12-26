import { resolveCityMeta } from "@/lib/city-catalog";
import { toMinutes } from "@/lib/day-plan";
import { formatDuration, formatMinutesToTime } from "@/lib/travel";
import type { FlightDetail, ItineraryItem, TransitRide } from "@/types/trip";
import { timeInAir } from "@/lib/flights";

/** "JR West Haruka 15", or "205 · Kinkakuji-michi" for a bus */
export const rideName = ({ mode, operator, line, route }: TransitRide) =>
  mode === "bus" ? [line, route].filter(Boolean).join(" · ") : [operator, line].filter(Boolean).join(" ");

export type RideMode = TransitRide["mode"] | "fly";

/** Each way of getting around as one solid shape, its windows cut out (evenodd), on a 24 grid. */
export const RIDE_ART: Record<RideMode, { solid: string; turn?: number }> = {
  rail: {
    solid: "M11 1.5h2A6.5 6.5 0 0 1 19.5 8v6.8a3 3 0 0 1-3 3h-9a3 3 0 0 1-3-3V8A6.5 6.5 0 0 1 11 1.5zM8.6 5.7h6.8a1.6 1.6 0 0 1 1.6 1.6v1.8a1.6 1.6 0 0 1-1.6 1.6h-6.8a1.6 1.6 0 0 1-1.6-1.6v-1.8a1.6 1.6 0 0 1 1.6-1.6zM8.6 12.7a1.3 1.3 0 1 1 0 2.6 1.3 1.3 0 0 1 0-2.6zM15.4 12.7a1.3 1.3 0 1 1 0 2.6 1.3 1.3 0 0 1 0-2.6zM9.04 20.59L7.44 22.59A.95 .95 0 0 1 5.96 21.41L7.56 19.41A.95 .95 0 0 1 9.04 20.59zM16.44 19.41L18.04 21.41A.95 .95 0 0 1 16.56 22.59L14.96 20.59A.95 .95 0 0 1 16.44 19.41z",
  },
  bus: {
    solid: "M6.5 2h11a3 3 0 0 1 3 3v12.5a2 2 0 0 1-1.5 1.9V21a1 1 0 0 1-1 1h-1.5a1 1 0 0 1-1-1v-1.5h-7V21a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-1.6a2 2 0 0 1-1.5-1.9V5a3 3 0 0 1 3-3zM7.3 5h9.4a1.3 1.3 0 0 1 1.3 1.3v3.9a1.3 1.3 0 0 1-1.3 1.3h-9.4a1.3 1.3 0 0 1-1.3-1.3v-3.9a1.3 1.3 0 0 1 1.3-1.3zM7.6 14a1.3 1.3 0 1 1 0 2.6 1.3 1.3 0 0 1 0-2.6zM16.4 14a1.3 1.3 0 1 1 0 2.6 1.3 1.3 0 0 1 0-2.6z",
  },
  car: {
    solid: "M9.2 4.7h5A3 3 0 0 1 16.7 6l2.8 4.2a3 3 0 0 1 2.5 3v2.3a1.5 1.5 0 0 1-1.5 1.5h-.6a3 3 0 0 1-5.8 0H9.9a3 3 0 0 1-5.8 0h-.6A1.5 1.5 0 0 1 2 15.5v-2.3a3 3 0 0 1 2.3-2.9l1.9-3.8A3 3 0 0 1 9.2 4.7zM9.3 6.6a1.1 1.1 0 0 0-1 .7l-1 2.7h4V6.6zM13.1 6.6V10H17l-1.9-2.9a1 1 0 0 0-.9-.5z",
  },
  walk: {
    solid: "M3 6.5c2 1.6 4.3 1.3 5.8-.5l4.6 5.4c2.7 1.2 7.9.8 7.9 5.1H3zM3 18.1h18.3v.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  },
  ferry: {
    solid: "M10.5 2.5h3V6h3.3A1.2 1.2 0 0 1 18 7l.8 4H5.2L6 7a1.2 1.2 0 0 1 1.2-1h3.3zM8 7.7v1.9h2.3V7.7zM13.7 7.7v1.9H16V7.7zM2.5 12.5h19l-2.3 6.2H4.8zM3 20.3h18V22H3z",
  },
  fly: {
    turn: 45,
    solid: "M12 1.5c1.1 0 1.9 1 1.9 2.4V9l7.9 5v2.3l-7.9-2.5v4.6l2.4 1.8V22L12 20.8 7.7 22v-1.8l2.4-1.8v-4.6l-7.9 2.5V14l7.9-5V3.9c0-1.4.8-2.4 1.9-2.4z",
  },
};

const LABELS: Record<RideMode, string> = {
  rail: "Train", bus: "Bus", car: "Car", walk: "Walk", ferry: "Ferry", fly: "Flight",
};

export interface RideFacts {
  mode: RideMode;
  /** "Train" */
  label: string;
  /** "JR Central Nozomi 15", when anything more than the mode is known */
  service: string;
  from: string;
  to: string;
  departs: string;
  arrives: string;
  duration: string;
}

/** What a ride is, from where to where. Older ones only say so in their title. */
export function rideFacts(item: ItineraryItem, flight?: FlightDetail): RideFacts | null {
  const { ride, title, startMinutes, durationMinutes } = item;
  if (item.flightPart === "fly" && flight) {
    const { nextDay, label } = timeInAir(flight);
    return {
      mode: "fly", label: LABELS.fly,
      service: [flight.airline, flight.flightNumber].filter(Boolean).join(" "),
      from: flight.fromCode ?? "", to: flight.toCode ?? "",
      departs: formatMinutesToTime(toMinutes(flight.departTime)),
      arrives: flight.arriveTime ? formatMinutesToTime(toMinutes(flight.arriveTime)) + (nextDay ? " +1" : "") : "",
      duration: label,
    };
  }
  if (item.category !== "transit" || item.flightPart || item.isAllDay) return null;
  const times = {
    departs: formatMinutesToTime(startMinutes),
    arrives: formatMinutesToTime((startMinutes + durationMinutes) % 1440),
    duration: formatDuration(durationMinutes),
  };
  if (ride) {
    return {
      mode: ride.mode, label: LABELS[ride.mode],
      service: rideName(ride),
      from: ride.from, to: ride.to, ...times,
    };
  }
  const mode: RideMode = /\bbus\b/i.test(title) ? "bus"
    : /\b(ferry|boat|cruise)\b/i.test(title) ? "ferry"
    : /\b(taxi|grab|uber|car|drive|transfer)\b/i.test(title) ? "car"
    : /\bwalk\b/i.test(title) ? "walk" : "rail";
  // "Nozomi Shinkansen (Tokyo → Kyoto)"
  const route = title.match(/^(.*?)\s*\(([^()]+?)\s*(?:→|->|–|\bto\b)\s*([^()]+)\)\s*$/);
  return {
    mode, label: LABELS[mode],
    service: route ? route[1] : title,
    from: route?.[2] ?? "", to: route?.[3] ?? "", ...times,
  };
}

/** "Tokyo → Kyoto", or what the ride is called when nobody said where it goes */
export const rideRoute = (ride: RideFacts) =>
  ride.from && ride.to ? `${ride.from} → ${ride.to}` : ride.service || ride.label;

export function rideDirectionsUrl(ride: RideFacts, city: string): string {
  const travelmode = ride.mode === "car" ? "driving" : ride.mode === "walk" ? "walking" : "transit";
  // The country is enough to tell stations apart. The day's city could be wrong for either end
  const country = resolveCityMeta(city)?.country;
  const within = (place: string) => (country ? `${place}, ${country}` : place);
  return `https://www.google.com/maps/dir/?${new URLSearchParams({
    api: "1", hl: "en", origin: within(ride.from), destination: within(ride.to), travelmode,
  })}`;
}
