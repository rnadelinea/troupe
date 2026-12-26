import { AlertTriangle, ArrowRightLeft } from "lucide-react";
import { Footprints, TrainFront } from "@/components/icons";
import { railwayLogo } from "@/lib/brands";
import { LockMark } from "@/components/Lock";
import { CHANGE_WITHIN, leaveLabel, walkTo } from "@/lib/day-plan";
import { rideName } from "@/lib/ride";
import { formatDuration, formatMinutesToTime } from "@/lib/travel";
import type { ItineraryItem } from "@/types/trip";
import { RideMark, walkLabel } from "./TransitSheet";

export function isTransit(item: ItineraryItem) {
  return item.category === "transit" && !item.flightPart;
}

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

/** When to set off, above the ride it's for */
export function WalkLine({ item }: { item: ItineraryItem }) {
  return (
    <span className="transit-line" aria-hidden="true">
      <span className="transit-symbol"><Footprints /></span>
      <span className="transit-duration">{formatDuration(walkTo(item))}</span>
      <span className="transit-route">{walkLabel(item.ride?.mode)}</span>
      <time>{leaveLabel(item)}</time>
    </span>
  );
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
  const name = ride?.mode === "bus" ? rideName(ride) : ride?.line;
  const departs = formatMinutesToTime(startMinutes);
  const arrives = "–" + formatMinutesToTime(startMinutes + minutes);
  const walk = walkTo(item);
  const detail = [walk > 0 && `Leave ${leaveLabel(item)}, ${formatDuration(walk)} walk`, title, ride && route, departs + arrives, formatDuration(minutes), warning].filter(Boolean).join(" · ");
  return (
    <span className="transit-line" title={detail}>
      <span className="sr-only">{detail}</span>
      {walk > 0 && <span className="transit-walk" aria-hidden="true"><Footprints />{walk}</span>}
      <span className="transit-symbol" aria-hidden="true">
        {ride ? <RideMark ride={ride} /> : logo ? <img alt="" src={logo} /> : <TrainFront />}
      </span>
      <span className="transit-duration" aria-hidden="true">{formatDuration(minutes)}</span>
      <span className="transit-route" aria-hidden="true">{name && <strong>{name} · </strong>}{route}</span>
      <LockMark item={item} />
      <time aria-hidden="true">{departs}<span>{arrives}</span></time>
      {warning && <AlertTriangle className="transit-alert" size={14} aria-hidden="true" />}
    </span>
  );
}
