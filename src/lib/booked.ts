import { useSyncExternalStore } from "react";
import { isValidFlightPassPhoto } from "@/lib/passes";
import type { ItineraryItem, Trip } from "@/types/trip";

const SHOWN_KEY = "troupe_booked_shown_v1";
const listeners = new Set<() => void>();
let shown: boolean | undefined;

function subscribe(tell: () => void) {
  listeners.add(tell);
  return () => {
    listeners.delete(tell);
  };
}

function isShown() {
  if (shown === undefined) {
    try {
      shown = localStorage.getItem(SHOWN_KEY) !== "off";
    } catch {
      shown = true;
    }
  }
  return shown;
}

/** On this device only, like dark mode and weather in the plan */
export function showBooked(next: boolean) {
  shown = next;
  listeners.forEach((tell) => tell());
  try {
    localStorage.setItem(SHOWN_KEY, next ? "on" : "off");
  } catch {
    // The choice lasts until the app closes
  }
}

export const useBookedShown = () => useSyncExternalStore(subscribe, isShown, () => true);

function hasLinkedTicket(trip: Trip, stopId: string): boolean {
  const details = trip.details;
  if (!details) return false;
  if (details.bookingScreenshots?.some((photo) => photo.stopId === stopId)) return true;
  if (details.savedCodes?.some((code) => code.stopId === stopId)) return true;
  return false;
}

/** True when a stop is explicitly marked booked, has a linked pass/ticket, or is a booked flight/stay. */
export function isStopBooked(trip: Trip, item: ItineraryItem): boolean {
  if (item.booked) return true;
  if (item.flightId) {
    const flight = trip.details?.flights?.find((f) => f.id === item.flightId);
    if (!flight) return false;
    if (flight.bookingRef?.trim()) return true;
    if (flight.attachments?.some(isValidFlightPassPhoto)) return true;
    if (trip.details?.savedCodes?.some((code) => code.flightId === flight.id)) return true;
    return false;
  }
  if (hasLinkedTicket(trip, item.id)) return true;
  if (item.stayId) {
    return trip.items.some(
      (other) =>
        other.id !== item.id &&
        other.stayId === item.stayId &&
        (Boolean(other.booked) || hasLinkedTicket(trip, other.id))
    );
  }
  return false;
}
