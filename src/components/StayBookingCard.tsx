import { BookingCode } from "@/components/BookingCode";
import { stayDates, stayGuests, stayNights, stayRoom } from "@/lib/stay-reader";
import type { StayBooking } from "@/types/trip";

const phoneLink = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;

/** A hotel booking read from its PDF, drawn as a ticket. All of it opens the rest */
export function StayBookingCard({ stay, onOpen }: { stay: StayBooking; onOpen: () => void }) {
  return (
    <article className="booking booking-flight" aria-label={stay.name}>
      <button type="button" className="ticket-open" aria-haspopup="dialog" aria-label={`View ${stay.name}`} onClick={onOpen} />
      <header><h4>{stay.name}</h4></header>
      <p className="booking-stay">
        <b>{stayDates(stay)}</b>
        <span>{[stayNights(stay), stayGuests(stay)].filter(Boolean).join(" · ")}</span>
      </p>
      {stay.address && <p className="booking-note">{stay.address}</p>}
      {(stay.phone || stay.reference) && (
        <footer>
          {stay.phone ? <a className="ticket-gate" href={phoneLink(stay.phone)}>{stay.phone}</a> : <span className="ticket-gate" />}
          {stay.reference && <BookingCode key={stay.reference} value={stay.reference} />}
        </footer>
      )}
    </article>
  );
}

/** Everything the booking says */
export function StayBookingFacts({ stay }: { stay: StayBooking }) {
  const facts: Array<[string, React.ReactNode]> = [
    ["Booking ID", stay.reference && <BookingCode value={stay.reference} />],
    ["Booked with", stay.bookedWith],
    ["Dates", `${stayDates(stay)}, ${stayNights(stay)}`],
    ["Guest name", stay.guest],
    ["Room", stayRoom(stay)],
    ["Guests", stayGuests(stay)],
    ["Phone", stay.phone && <a href={phoneLink(stay.phone)}>{stay.phone}</a>],
    ["Address", stay.address && <>{stay.address}{stay.localAddress && <small>{stay.localAddress}</small>}</>],
    ["Included", stay.included],
    ["Requested", stay.requests],
    ["Bring", stay.bring],
    ["City tax", stay.cityTax && "May be charged at check-in"],
    ["Cancelling", stay.cancellation],
  ];
  return (
    <dl className="slip stay-facts">
      {facts.filter(([, value]) => value).map(([label, value]) => (
        <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
      ))}
    </dl>
  );
}
