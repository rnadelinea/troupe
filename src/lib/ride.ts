import { resolveCityMeta } from "@/lib/city-catalog";
import { toMinutes } from "@/lib/day-plan";
import { formatDuration, formatMinutesToTime } from "@/lib/travel";
import type { FlightDetail, ItineraryItem, TransitRide } from "@/types/trip";
import { timeInAir } from "@/lib/flights";

export type RideMode = TransitRide["mode"] | "fly";

/** Each way of getting around as solid shapes in two tones, on a 24 grid. */
export const RIDE_ART: Record<RideMode, { soft: string; solid: string; turn?: number }> = {
  rail: {
    soft: "M11 1.5h2A6.5 6.5 0 0 1 19.5 8v8a3 3 0 0 1-3 3h-9a3 3 0 0 1-3-3V8A6.5 6.5 0 0 1 11 1.5z",
    solid: "M9 6h6a2 2 0 0 1 2 2v3.5H7V8a2 2 0 0 1 2-2zM8.5 13.7a1.4 1.4 0 1 1 0 2.8 1.4 1.4 0 0 1 0-2.8zM15.5 13.7a1.4 1.4 0 1 1 0 2.8 1.4 1.4 0 0 1 0-2.8zM7.6 19h2.6l-.6 1h4.8l-.6-1h2.6l2 3.3h-2.7l-.2-.4h-7l-.2.4H5.6z",
  },
  bus: {
    soft: "M6 2h12a2.5 2.500 0 0 1 2.500 2.500V18h-17V4.500A2.500 2.500 0 0 1 6 2z",
    solid: "M6 5h12v6.500H6zM7.300 13.500a1.300 1.300 0 1 1 0 2.600 1.300 1.300 0 0 1 0-2.600zM16.700 13.500a1.300 1.300 0 1 1 0 2.600 1.300 1.300 0 0 1 0-2.600zM3.500 18h17v1.200a1 1 0 0 1-1 1H19v1.300a1 1 0 0 1-1 1h-1.500a1 1 0 0 1-1-1v-1.300h-7v1.300a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-1.300h-.5a1 1 0 0 1-1-1z",
  },
  car: {
    soft: "M5.500 10.500l1.800-4.300A2.500 2.500 0 0 1 9.600 4.700h4.600a2.500 2.500 0 0 1 2 1l3.300 4.800z",
    solid: "M4.500 10.500h15A2.500 2.500 0 0 1 22 13v2.500a1.500 1.500 0 0 1-1.500 1.500h-.6a3 3 0 0 1-5.800 0H9.900a3 3 0 0 1-5.800 0h-.6A1.500 1.500 0 0 1 2 15.500V13a2.500 2.500 0 0 1 2.500-2.500z",
  },
  walk: {
    soft: "M3 17.700h18.300v.8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
    solid: "M3 6.500c2 1.600 4.300 1.300 5.800-.5l4.600 5.400c2.700 1.200 7.900.8 7.900 5.100H3z",
  },
  ferry: {
    soft: "M10 2.500h4V6h3a1 1 0 0 1 1 .8l1 5.200H5l1-5.200A1 1 0 0 1 7 6h3zM3 20.300h18v1.700H3z",
    solid: "M2.500 12h19l-2.300 6.500H4.800zM8 8h2.500v2.200H8zM13.500 8H16v2.200h-2.500z",
  },
  fly: {
    turn: 45,
    soft: "M10 8.5L1.5 14v2.6L10 14.4zM14 8.5l8.5 5.5v2.6L14 14.4zM10.3 17L7 19.6v1.7l4-1zM13.7 17l3.3 2.6v1.7l-4-1z",
    solid: "M12 1c1.5 0 2.3 1.8 2.3 4v11.5L12 22.5l-2.3-6V5c0-2.200.8-4 2.300-4z",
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
      service: [ride.operator, ride.line].filter(Boolean).join(" "),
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
