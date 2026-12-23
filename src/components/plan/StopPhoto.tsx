import { PlaceIcon } from "@/components/PlaceIcon";
import { RideMark } from "./TransitSheet";
import { PlacePhoto } from "@/components/PlacePhoto";
import { plainArt } from "@/lib/place-art";
import { getEffectiveField, type ItineraryItem, type Trip, type TripDay } from "@/types/trip";

export function StopPhoto({ trip, day, item }: { trip: Trip; day: TripDay; item: ItineraryItem }) {
  if (item.ride) return <RideMark ride={item.ride} />;
  if (item.flightPart) {
    return (
      <span className="placeholder-photo">
        <PlaceIcon art={plainArt(item.flightPart)} />
      </span>
    );
  }
  const place = trip.savedPlaces.find((p) => p.id === item.savedPlaceId);
  return (
    <PlacePhoto thumbnail="small"
      tripId={trip.id}
      name={item.stay ? (place?.name ?? item.title) : item.title}
      city={getEffectiveField(item.location)?.city ?? day.city}
      category={item.category}
      guideId={item.guideId}
      attachment={item.attachments?.[0] ?? place?.attachments?.[0]}
    />
  );
}
