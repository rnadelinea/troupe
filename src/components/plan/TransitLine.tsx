import { AlertTriangle, Plus } from "lucide-react";
import { Footprints, TrainFront } from "@/components/icons";
import { railwayLogo } from "@/lib/brands";
import { BookedBadge } from "@/components/Booked";
import { LockMark } from "@/components/Lock";
import { CHANGE_WITHIN, leaveLabel, walkTo } from "@/lib/day-plan";
import { formatCurrency } from "@/lib/currency";
import { rideName } from "@/lib/ride";
import type { RideSuggestion, Walk as OnFoot } from "@/lib/suggest-ride";
import type { SubwayRide } from "@/lib/transit";
import { formatDuration, formatMinutesToTime } from "@/lib/travel";
import type { ItineraryItem, TransitRide, Trip, TripDay } from "@/types/trip";
import { LineTrail } from "./RideLegs";
import { RideMark } from "./TransitSheet";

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

/** The line that joins two rides into one journey */
export function Transfer({ wait, top, height }: ReturnType<typeof transfersOf>[number] & {
  top: number;
  height: number;
}) {
  return (
    <span className="transfer" style={{ top, height }} role="img" aria-label={wait ? `Transfer, ${formatDuration(wait)}` : "Transfer"} />
  );
}

/** "Walk from Exit 5" */
const walkFrom = (exit: string | undefined, mode?: TransitRide["mode"]) => `Walk from ${exit ? `Exit ${exit}` : mode === "bus" ? "stop" : "station"}`;

/** The walk there above the ride it's for, or the one from it below */
function Walk({ minutes, label, time }: { minutes: number; label: string; time?: string }) {
  return (
    <span className="transit-line" aria-hidden="true">
      <span className="transit-symbol"><Footprints /></span>
      <span className="transit-duration">{formatDuration(minutes)}</span>
      <span className="transit-route">{label}</span>
      {time && <time>{time}</time>}
    </span>
  );
}

/** When to set off for a planned ride */
export function WalkLine({ item }: { item: ItineraryItem }) {
  return <Walk minutes={walkTo(item)} label={`Walk to ${item.ride?.from || "station"}`} time={leaveLabel(item)} />;
}

/** From a planned ride on to the stop after it */
export function LastWalkLine({ item, walk }: { item: ItineraryItem; walk: OnFoot }) {
  return <Walk minutes={walk.minutes} label={walkFrom(walk.exit, item.ride?.mode)} time={formatMinutesToTime(item.startMinutes + item.durationMinutes)} />;
}

/** Where it goes, and from where unless the walk above says so. Short of room, both names are clipped, so neither hides the other */
function Ends({ from, to }: { from?: string; to: string }) {
  return <span className="transit-ends">{from && <span>{from}</span>}→<span>{to}</span></span>;
}

/** The best way to the next stop, before it's planned. Laid out like one that is. A tap opens it, filled in */
export function SuggestedLine({ ride, onAdd }: { ride: RideSuggestion; onAdd?: (ride: RideSuggestion) => void }) {
  const fare = ride.fare && formatCurrency(ride.fare.amount, ride.fare.currency);
  const detail = [
    ride.operator, `${ride.from} → ${ride.to}`, ride.mode === "bus" && `Bus ${ride.line}`, ride.timed && formatMinutesToTime(ride.start), `Est. ${formatDuration(ride.minutes)}`,
    ride.walk > 0 && `${formatDuration(ride.walk)} walk`, fare,
    ride.changes.length > 0 && `Transfer at ${ride.changes.join(" and ")}`, !ride.toTrain && `${walkFrom(ride.after.exit, ride.mode)}, ${formatDuration(ride.after.minutes)}`,
  ].filter(Boolean).join(" · ");
  const lines = <>
    {ride.walk > 0 && <Walk minutes={ride.walk} label={`Walk to ${ride.from}`} />}
    <span className="transit-line" title={detail}>
      <span className="transit-symbol" aria-hidden="true"><RideMark ride={ride} /></span>
      <span className="transit-duration">Est. {formatDuration(ride.minutes)}</span>
      {ride.legs.length > 0 ? <LineTrail ride={ride} operator={ride.operator} /> : ride.line && <strong>{ride.line}</strong>}
      <Ends from={ride.walk > 0 ? undefined : ride.from} to={ride.to} />
      {ride.timed && <time>{formatMinutesToTime(ride.start)}</time>}
      {onAdd && <Plus size={15} aria-hidden="true" />}
    </span>
    {!ride.toTrain && <Walk minutes={ride.after.minutes} label={walkFrom(ride.after.exit, ride.mode)} />}
  </>;
  return onAdd
    ? <button type="button" className="transit-action" aria-haspopup="dialog" aria-label={`Add ${detail}`} onClick={() => onAdd(ride)}>{lines}</button>
    : <div className="transit-action">{lines}</div>;
}

/** A scheduled ride keeps its own times even when the adjacent stops change. */
export function TransitLine({ trip, item, day, minutes = item.durationMinutes, warning, legs, underWalk, after }: {
  trip?: Trip;
  item: ItineraryItem;
  day: TripDay;
  minutes?: number;
  warning?: string;
  /** Its trains, when they're known */
  legs?: SubwayRide;
  /** The walk line above it already says where it leaves from */
  underWalk?: boolean;
  /** The walk line below it, for reading aloud */
  after?: OnFoot;
}) {
  const { ride, title, startMinutes } = item;
  const logo = !ride && railwayLogo(title, true);
  const route = ride ? ride.from + " → " + ride.to : title;
  const name = ride?.mode === "bus" ? rideName(ride) : ride?.line;
  const departs = formatMinutesToTime(startMinutes);
  const arrives = "–" + formatMinutesToTime(startMinutes + minutes);
  const walk = walkTo(item);
  // Added just as it was suggested, so its time is still ours
  const takes = `${item.suggested ? "Est. " : ""}${formatDuration(minutes)}`;
  const detail = [walk > 0 && `Leave ${leaveLabel(item)}, ${formatDuration(walk)} walk`, title, ride && route, legs?.changes.length && `Transfer at ${legs.changes.join(" and ")}`, departs + arrives, takes, after && `${walkFrom(after.exit, ride?.mode)}, ${formatDuration(after.minutes)}`, warning].filter(Boolean).join(" · ");
  return (
    <span className="transit-line" title={detail}>
      <span className="sr-only">{detail}</span>
      {walk > 0 && <span className="transit-walk" aria-hidden="true"><Footprints />{walk}</span>}
      <span className="transit-symbol" aria-hidden="true">
        {ride ? <RideMark ride={ride} /> : logo ? <img alt="" src={logo} /> : <TrainFront />}
      </span>
      <span className="transit-duration" aria-hidden="true">{takes}</span>
      {ride ? <span className="transit-route transit-ride" aria-hidden="true">
        {legs ? <LineTrail ride={legs} operator={ride.operator} /> : name && <strong>{name}</strong>}
        <Ends from={underWalk ? undefined : ride.from} to={ride.to} />
      </span> : <span className="transit-route" aria-hidden="true">{route}</span>}
      <time aria-hidden="true">{departs}<span>{arrives}</span></time>
      <LockMark item={item} day={day} />
      {trip && <BookedBadge trip={trip} item={item} variant="inline" />}
      {warning && <AlertTriangle className="transit-alert" size={14} aria-hidden="true" />}
    </span>
  );
}
