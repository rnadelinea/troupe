import { PlaceIcon } from "@/components/PlaceIcon";
import { plainArt, type PlaceArt } from "@/lib/plain-art";
import type { FlightPart, PlaceCategory } from "@/types/trip";

/** A few drawings held like a hand of cards. They fan out once, when they come into view */
export function Postcards({ art, small = false }: { art: Array<PlaceArt | null>; small?: boolean }) {
  return (
    <div className="postcards" data-small={small ? "" : undefined} aria-hidden="true">
      {art.map((one, i) => one && <span key={i}><PlaceIcon art={one} /></span>)}
    </div>
  );
}

const KINDS = [plainArt("food"), plainArt("sight"), plainArt("stay")];
/** Where places will be, once there are some */
export const PlacesToCome = () => <Postcards small art={KINDS} />;

/** One small drawing beside a line that says there's nothing here */
export const EmptyMark = ({ kind }: { kind: PlaceCategory | FlightPart }) => (
  <span className="empty-mark performs" aria-hidden="true"><PlaceIcon art={plainArt(kind)} /></span>
);
