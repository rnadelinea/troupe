import {
  getBudgetPhpGroupTotal,
  getBudgetPhpPerPerson,
} from "@/lib/currency";
import { estimateTravelBetween } from "@/lib/travel";
import {
  getEffectiveField,
  type ActivityActionType,
  type ActivityEvent,
  type CurrencyCode,
  type FlightDetail,
  type ItineraryItem,
  type PlaceCategory,
  type TravelSegment,
  type Trip,
} from "@/types/trip";

export const CATEGORY_STYLE: Record<PlaceCategory, { label: string }> = {
  activity: { label: "Activity" },
  food: { label: "Food" },
  sight: { label: "Sight" },
  stay: { label: "Stay" },
  transit: { label: "Transit" },
  other: { label: "Other" },
};

export function getSegmentKey(fromId: string, toId: string): string {
  return `${fromId}__${toId}`;
}

export function getSortedDayTimedItems(
  trip: Trip,
  dayId: string
): ItineraryItem[] {
  return trip.items
    .filter((i) => i.dayId === dayId && !i.isAllDay)
    .sort((a, b) => a.startMinutes - b.startMinutes);
}

export function getDayAllDayItems(trip: Trip, dayId: string): ItineraryItem[] {
  return trip.items.filter((i) => i.dayId === dayId && i.isAllDay);
}

/**
 * Returns the persisted TravelSegment between two items, or computes a clean auto-segment
 * on the fly using their effective locations.
 */
export function resolveTravelSegment(
  trip: Trip,
  fromItem: ItineraryItem,
  toItem: ItineraryItem
): TravelSegment | null {
  const key = getSegmentKey(fromItem.id, toItem.id);
  const existing = trip.travelSegments[key];
  if (existing) return existing;

  const fromLoc = getEffectiveField(fromItem.location);
  const toLoc = getEffectiveField(toItem.location);
  if (!fromLoc?.lat || !toLoc?.lat) return null;

  const est = estimateTravelBetween(fromLoc, toLoc);
  return {
    id: key,
    fromItemId: fromItem.id,
    toItemId: toItem.id,
    travelTime: {
      auto: est.travelTime,
      manual: null,
      isOverridden: false,
      source: "maps",
      sourceLabel: "Auto Route",
      fetchedAt: new Date().toISOString(),
    },
    transitFare: est.estimatedFare
      ? {
          auto: {
            amount: est.estimatedFare.amount,
            currency: est.estimatedFare.currency,
            unit: "per_person",
          },
          manual: null,
          isOverridden: false,
          source: "maps",
          sourceLabel: "Transit Est.",
          fetchedAt: new Date().toISOString(),
        }
      : undefined,
  };
}

export interface DaySummaryMetrics {
  itemCount: number;
  phpPerPerson: number;
  phpGroupTotal: number;
  byCurrencyPerPerson: Partial<Record<CurrencyCode, number>>;
}

export function computeDayMetrics(
  trip: Trip,
  dayId: string,
  rates: Record<CurrencyCode, number>
): DaySummaryMetrics {
  const travelerCount = Math.max(1, trip.members.length);
  const dayItems = trip.items.filter((i) => i.dayId === dayId);

  let phpPerPerson = 0;
  let phpGroupTotal = 0;
  const byCurrencyPerPerson: Partial<Record<CurrencyCode, number>> = {};

  for (const item of dayItems) {
    const budget = getEffectiveField(item.budget);
    if (budget && budget.amount > 0) {
      phpPerPerson += getBudgetPhpPerPerson(budget, travelerCount, rates);
      phpGroupTotal += getBudgetPhpGroupTotal(budget, travelerCount, rates);
      const perPaxOriginal =
        budget.unit === "group_total"
          ? budget.amount / travelerCount
          : budget.amount;
      byCurrencyPerPerson[budget.currency] =
        (byCurrencyPerPerson[budget.currency] ?? 0) + perPaxOriginal;
    }
  }

  return {
    itemCount: dayItems.length,
    phpPerPerson,
    phpGroupTotal,
    byCurrencyPerPerson,
  };
}

/** What a flight costs each person, in pesos. */
export const flightPhp = (f: FlightDetail, rates: Record<CurrencyCode, number>) =>
  f.fare ? getBudgetPhpPerPerson({ ...f.fare, unit: "per_person" }, 1, rates) : 0;

export interface TripSummaryMetrics {
  totalStops: number;
  phpPerPerson: number;
  phpGroupTotal: number;
  byCurrencyPerPerson: Partial<Record<CurrencyCode, number>>;
  byCategoryPhpPerPerson: Record<PlaceCategory, number>;
}

export function computeTripMetrics(
  trip: Trip,
  rates: Record<CurrencyCode, number>
): TripSummaryMetrics {
  const travelerCount = Math.max(1, trip.members.length);
  let totalStops = 0;
  let phpPerPerson = 0;
  let phpGroupTotal = 0;
  const byCurrencyPerPerson: Partial<Record<CurrencyCode, number>> = {};
  const byCategoryPhpPerPerson: Record<PlaceCategory, number> = {
    activity: 0,
    food: 0,
    sight: 0,
    stay: 0,
    transit: 0,
    other: 0,
  };

  for (const day of trip.days) {
    const dm = computeDayMetrics(trip, day.id, rates);
    totalStops += dm.itemCount;
    phpPerPerson += dm.phpPerPerson;
    phpGroupTotal += dm.phpGroupTotal;
    for (const [curr, amt] of Object.entries(dm.byCurrencyPerPerson)) {
      const c = curr as CurrencyCode;
      byCurrencyPerPerson[c] = (byCurrencyPerPerson[c] ?? 0) + (amt ?? 0);
    }
  }

  for (const item of trip.items) {
    const budget = getEffectiveField(item.budget);
    if (budget && budget.amount > 0) {
      byCategoryPhpPerPerson[item.category] += getBudgetPhpPerPerson(
        budget,
        travelerCount,
        rates
      );
    }
  }

  for (const f of trip.details?.flights ?? []) {
    const php = flightPhp(f, rates);
    if (!f.fare || php === 0) continue;
    phpPerPerson += php;
    phpGroupTotal += php * travelerCount;
    byCategoryPhpPerPerson.transit += php;
    byCurrencyPerPerson[f.fare.currency] =
      (byCurrencyPerPerson[f.fare.currency] ?? 0) + f.fare.amount;
  }

  return {
    totalStops,
    phpPerPerson,
    phpGroupTotal,
    byCurrencyPerPerson,
    byCategoryPhpPerPerson,
  };
}

export function createActivityEvent(params: {
  tripId: string;
  actorId: string;
  actionType: ActivityActionType;
  summary: string;
  dayId?: string;
  entityTitle?: string;
  memberId?: string;
  detail?: string;
}): ActivityEvent {
  return {
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    tripId: params.tripId,
    actorId: params.actorId,
    actionType: params.actionType,
    dayId: params.dayId,
    entityTitle: params.entityTitle,
    ...(params.memberId ? { memberId: params.memberId } : {}),
    summary: params.summary,
    detail: params.detail,
    createdAt: new Date().toISOString(),
  };
}

export function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 45) return "Just now";
  const mins = Math.round(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  return `${days}d ago`;
}

// Made once: each new one is slow to make, and lists ask for a date per row
const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const shortWeekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });

export function formatDayShortDate(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return shortDate.format(d);
}

export function formatDayWeekday(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  return shortWeekday.format(d);
}
