import { AlertTriangle, ArrowRightLeft } from "lucide-react";
import { TrainFront } from "@/components/icons";
import { railwayLogo } from "@/lib/brands";
import { LockMark } from "@/components/Lock";
import { rideName } from "@/lib/ride";
import { formatDuration, formatMinutesToTime } from "@/lib/travel";
import type { ItineraryItem, TripDay } from "@/types/trip";
import { RideMark } from "./TransitSheet";

export function isTransit(item: ItineraryItem) {
  return item.category === "transit" && !item.flightPart;
}

/** The longest wait that still reads as changing from one ride to the next */
const CHANGE_WITHIN = 90;

/** Rides that follow straight on from each other, out of a day's stops in order. */
export function transfersOf(stops: ItineraryItem[]) {
  return stops.flatMap((to, i) => {
    const from = stops[i - 1];
    if (!from || !isTransit(from) || !isTransit(to)) return [];
    const wait = to.startMinutes - (from.startMinutes + from.durationMinutes);
    return wait >= 0 && wait <= CHANGE_WITHIN ? [{ from, to, wait }] : [];
  });
}

/** Joins two rides into one journey. A walk is on the way already, so it only gets the line. */
export function Transfer({ from, to, wait, top, height }: ReturnType<typeof transfersOf>[number] & {
  top: number;
  height: number;
}) {
  const walks = from.ride?.mode === "walk" || to.ride?.mode === "walk";
  return (
    <span className="transfer" style={{ top, height }}>
      {!walks && (
        <span role="img" aria-label={wait ? `Transfer, ${formatDuration(wait)}` : "Transfer"}>
          <ArrowRightLeft aria-hidden="true" />
        </span>
      )}
    </span>
  );
}

/** A scheduled ride keeps its own times even when the adjacent stops change. */
export function TransitLine({ item, day, minutes = item.durationMinutes, warning }: {
  item: ItineraryItem;
  day: TripDay;
  minutes?: number;
  warning?: string;
}) {
  const { ride, title, startMinutes } = item;
  const logo = !ride && railwayLogo(title, true);
  const route = ride ? ride.from + " → " + ride.to : title;
  const name = ride?.mode === "bus" ? rideName(ride) : ride?.line;
  const departs = formatMinutesToTime(startMinutes);
  const arrives = "–" + formatMinutesToTime(startMinutes + minutes);
  const detail = [title, ride && route, departs + arrives, formatDuration(minutes), warning].filter(Boolean).join(" · ");
  return (
    <span className="transit-line" title={detail}>
      <span className="sr-only">{detail}</span>
      <span className="transit-symbol" aria-hidden="true">
        {ride ? <RideMark ride={ride} /> : logo ? <img alt="" src={logo} /> : <TrainFront />}
      </span>
      <span className="transit-duration" aria-hidden="true">{formatDuration(minutes)}</span>
      <span className="transit-route" aria-hidden="true">{name && <strong>{name} · </strong>}{route}</span>
      <time aria-hidden="true">{departs}<span>{arrives}</span></time>
      <LockMark item={item} day={day} />
      {warning && <AlertTriangle className="transit-alert" size={14} aria-hidden="true" />}
    </span>
  );
}
