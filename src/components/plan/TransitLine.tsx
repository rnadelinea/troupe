import { AlertTriangle } from "lucide-react";
import { TrainFront } from "@/components/icons";
import { railwayLogo } from "@/lib/brands";
import { formatDuration, formatMinutesToTime } from "@/lib/travel";
import type { ItineraryItem } from "@/types/trip";
import { RideMark } from "./TransitSheet";

export function isTransit(item: ItineraryItem) {
  return item.category === "transit" && !item.flightPart;
}

/** A scheduled ride keeps its own times even when the adjacent stops change. */
export function TransitLine({ item, minutes = item.durationMinutes, warning }: {
  item: ItineraryItem;
  minutes?: number;
  warning?: string;
}) {
  const { ride, title, startMinutes } = item;
  const logo = !ride && railwayLogo(title, true);
  const route = ride ? ride.from + " → " + ride.to : title;
  const times = formatMinutesToTime(startMinutes) + "–" + formatMinutesToTime(startMinutes + minutes);
  const detail = [title, ride && route, times, warning].filter(Boolean).join(" · ");
  return (
    <span className="transit-line" title={detail}>
      <span className="sr-only">{detail}</span>
      <span className="transit-symbol" aria-hidden="true">
        {ride ? <RideMark ride={ride} /> : logo ? <img alt="" src={logo} /> : <TrainFront />}
      </span>
      <span className="transit-duration" aria-hidden="true">{formatDuration(minutes)}</span>
      <span className="transit-route" aria-hidden="true">{ride?.line && <strong>{ride.line} · </strong>}{route}</span>
      <time aria-hidden="true">{times}</time>
      {warning && <AlertTriangle className="transit-alert" size={14} aria-hidden="true" />}
    </span>
  );
}
