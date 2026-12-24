"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { placeKey, ranksOf } from "@/lib/place-tiers";
import { getEffectiveField, type ItineraryItem, type Rank, type SavedPlace, type Trip } from "@/types/trip";

const TierContext = createContext<{
  stops: Map<string, Rank>;
  forPlace: (place: SavedPlace) => Rank | undefined;
} | null>(null);

export function PlanTiers({ trip, userId, children }: {
  trip: Trip;
  userId: string;
  children: ReactNode;
}) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ranks = useMemo(() => ranksOf(trip, userId), [trip.tiers, userId]);
  const value = useMemo(() => {
    const stops = new Map<string, Rank>();
    const saved = new Map(trip.savedPlaces.map(place => [place.id, place]));
    const cities = new Map(trip.days.map(day => [day.id, day.city]));
    function forPlace(place: SavedPlace) {
      const city = getEffectiveField(place.location)?.city;
      return city && place.category !== "transit" ? ranks[placeKey({ city, name: place.name })] : undefined;
    }
    for (const item of trip.items) {
      if (item.flightPart || item.category === "transit" || item.ride) continue;
      const place = item.savedPlaceId && saved.get(item.savedPlaceId);
      const city = getEffectiveField(item.location)?.city || cities.get(item.dayId);
      const rank = (place && forPlace(place)) || (city && ranks[placeKey({ city, name: item.title })]);
      if (rank) stops.set(item.id, rank);
    }
    return { stops, forPlace };
  }, [trip, ranks]);

  return <TierContext.Provider value={value}>{children}</TierContext.Provider>;
}

export function useStopTier(item: ItineraryItem) {
  return useContext(TierContext)?.stops.get(item.id);
}

export function TierMark(props: { item: ItineraryItem } | { place: SavedPlace } | { rank?: Rank }) {
  const tiers = useContext(TierContext);
  const rank = "item" in props ? tiers?.stops.get(props.item.id)
    : "place" in props ? tiers?.forPlace(props.place) : props.rank;
  if (!rank) return null;
  return (
    <span className="plan-tier" data-tier={rank} title={`Tier ${rank}`} role="img" aria-label={`Tier ${rank}`}>
      {rank}
    </span>
  );
}
