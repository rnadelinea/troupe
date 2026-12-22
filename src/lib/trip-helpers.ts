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
  type ItineraryItem,
  type PlaceCategory,
  type TravelSegment,
  type Trip,
} from "@/types/trip";

export const CATEGORY_STYLE: Record<
  PlaceCategory,
  { label: string; badge: string; cardAccent: string; dot: string }
> = {
  activity: {
    label: "Activity",
    badge: "bg-orange-50 text-orange-700 border-orange-200/70",
    cardAccent: "border-l-orange-500",
    dot: "bg-orange-500",
  },
  food: {
    label: "Food",
    badge: "bg-rose-50 text-rose-700 border-rose-200/70",
    cardAccent: "border-l-rose-500",
    dot: "bg-rose-500",
  },
  sight: {
    label: "Sight",
    badge: "bg-teal-50 text-teal-700 border-teal-200/70",
    cardAccent: "border-l-teal-600",
    dot: "bg-teal-600",
  },
  stay: {
    label: "Stay",
    badge: "bg-indigo-50 text-indigo-700 border-indigo-200/70",
    cardAccent: "border-l-indigo-500",
    dot: "bg-indigo-500",
  },
  transit: {
    label: "Transit",
    badge: "bg-sky-50 text-sky-700 border-sky-200/70",
    cardAccent: "border-l-sky-500",
    dot: "bg-sky-500",
  },
  other: {
    label: "Other",
    badge: "bg-slate-100 text-slate-700 border-slate-200",
    cardAccent: "border-l-slate-400",
    dot: "bg-slate-400",
  },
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
  if (!fromLoc || !toLoc) return null;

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
  totalTravelMinutes: number;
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
  const timed = getSortedDayTimedItems(trip, dayId);

  let phpPerPerson = 0;
  let phpGroupTotal = 0;
  let totalTravelMinutes = 0;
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

  for (let idx = 0; idx < timed.length - 1; idx++) {
    const seg = resolveTravelSegment(trip, timed[idx], timed[idx + 1]);
    if (!seg) continue;
    const tt = getEffectiveField(seg.travelTime);
    if (tt) totalTravelMinutes += tt.minutes;

    const fare = seg.transitFare ? getEffectiveField(seg.transitFare) : null;
    if (fare && fare.amount > 0) {
      phpPerPerson += getBudgetPhpPerPerson(fare, travelerCount, rates);
      phpGroupTotal += getBudgetPhpGroupTotal(fare, travelerCount, rates);
      const perPaxOriginal =
        fare.unit === "group_total" ? fare.amount / travelerCount : fare.amount;
      byCurrencyPerPerson[fare.currency] =
        (byCurrencyPerPerson[fare.currency] ?? 0) + perPaxOriginal;
    }
  }

  return {
    itemCount: dayItems.length,
    totalTravelMinutes,
    phpPerPerson,
    phpGroupTotal,
    byCurrencyPerPerson,
  };
}

export interface TripSummaryMetrics {
  totalStops: number;
  totalTravelMinutes: number;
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
  let totalTravelMinutes = 0;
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
    totalTravelMinutes += dm.totalTravelMinutes;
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

  // Add transit connector fares to transit bucket
  for (const day of trip.days) {
    const timed = getSortedDayTimedItems(trip, day.id);
    for (let i = 0; i < timed.length - 1; i++) {
      const seg = resolveTravelSegment(trip, timed[i], timed[i + 1]);
      const fare = seg?.transitFare ? getEffectiveField(seg.transitFare) : null;
      if (fare && fare.amount > 0) {
        byCategoryPhpPerPerson.transit += getBudgetPhpPerPerson(
          fare,
          travelerCount,
          rates
        );
      }
    }
  }

  return {
    totalStops,
    totalTravelMinutes,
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
  detail?: string;
}): ActivityEvent {
  return {
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    tripId: params.tripId,
    actorId: params.actorId,
    actionType: params.actionType,
    dayId: params.dayId,
    entityTitle: params.entityTitle,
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

export function formatDayShortDate(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function formatDayWeekday(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", { weekday: "short" });
}
