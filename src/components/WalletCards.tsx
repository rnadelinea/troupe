import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Dots } from "@/components/Dots";
import { Lock } from "@/components/icons";
import { CodeHint, PassCode } from "@/components/PassCode";
import { PlaceIcon } from "@/components/PlaceIcon";
import { rememberCard } from "@/lib/card-lift";
import { getTripImageDataUrl } from "@/lib/image-store";
import { bundledLocalName, driverSpecForCity } from "@/lib/local-name";
import { getCachedPassKeys, unsealPassCode } from "@/lib/pass-lock";
import type { ActiveStay, PassTicket } from "@/lib/passes";
import { usePlaceDetails } from "@/lib/place-details";
import { useCardLook } from "@/lib/use-card-look";
import { codeInk, type WalletCard } from "@/lib/wallet";
import type { FlightDetail, SavedPassCode } from "@/types/trip";

export const tintStyle = ({ bg, ink }: { bg: string; ink: string }) =>
  ({ "--card": bg, "--card-ink": ink, "--code-ink": codeInk(bg) }) as CSSProperties;

function CardTop({ card, locked }: { card: WalletCard; locked: boolean }) {
  const { art } = useCardLook()(card.art);
  const count = card.passes.length;
  return (
    <span className="wallet-top">
      <PlaceIcon art={art} />
      <b>{card.title}</b>
      <span>
        {count > 1 && <span className="wallet-count" aria-label={`${count} passes`}>{count}</span>}
        <span className="wallet-when">
          {card.when}
          {card.soon && <small>{card.soon}</small>}
          {card.over && <small>Earlier</small>}
        </span>
        {locked && <Lock role="img" aria-label="Locked" />}
      </span>
    </span>
  );
}

function Photo({ tripId, ticket }: { tripId: string; ticket: Extract<PassTicket, { kind: "photo" }> }) {
  const [url, setUrl] = useState<string | null>();
  const { id, localDataUrl, cloud } = ticket.attachment;
  useEffect(() => {
    let gone = false;
    void getTripImageDataUrl(tripId, id, localDataUrl, cloud)
      .catch(() => null)
      .then((found) => {
        if (!gone) setUrl(found);
      });
    return () => {
      gone = true;
    };
  }, [tripId, id, localDataUrl, cloud]);
  return (
    <span className="wallet-photo">
      {url === undefined ? (
        <Dots />
      ) : url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={ticket.label} />
      ) : (
        <span className="code-hint">Tap to load the photo</span>
      )}
    </span>
  );
}

/** Opens a sealed code with a key this phone already has. It's kept in memory only */
function SealedCode({ code }: { code: SavedPassCode }) {
  const [opened, setOpened] = useState<SavedPassCode | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let gone = false;
    void (async () => {
      const lockId = code.sealed?.lockId ?? "";
      const key = (await getCachedPassKeys([lockId])).get(lockId);
      const result = key ? await unsealPassCode(code, key) : null;
      if (gone) return;
      if (result?.ok) setOpened(result.code);
      else setFailed(true);
    })();
    return () => {
      gone = true;
    };
  }, [code]);
  if (opened) return <PassCode code={opened} />;
  return failed ? <Locked /> : <Dots />;
}

const Locked = () => (
  <span className="wallet-locked">
    <Lock aria-hidden="true" />
    Tap to unlock
  </span>
);

function FlightFace({ flight }: { flight: FlightDetail }) {
  return (
    <span className="wallet-flight">
      <span>
        <b>{flight.departTime}</b>
        {flight.fromCode}
      </span>
      <span>
        <b>{flight.arriveTime}</b>
        {flight.toCode}
      </span>
      {flight.terminal && <span className="wallet-wide">{flight.terminal}</span>}
      {flight.bookingRef && (
        <span className="wallet-wide">
          <b>{flight.bookingRef}</b>
          Booking code
        </span>
      )}
    </span>
  );
}

/** The hotel's name as a driver reads it, when it's known without a lookup */
function HotelFace({ stay }: { stay: ActiveStay }) {
  const city = stay.location?.city ?? "";
  usePlaceDetails(city || undefined);
  const spec = driverSpecForCity(city);
  const name = stay.location?.localName?.trim() || (stay.location && bundledLocalName(city, stay.title)?.localName);
  return (
    <span className="wallet-hotel">
      {name && spec?.phrase && <span lang={spec.lang}>{spec.phrase}</span>}
      <b lang={name ? spec?.lang : undefined}>{name || stay.title}</b>
      {stay.location && <span>Tap to show the driver</span>}
    </span>
  );
}

interface CardProps {
  tripId: string;
  card: WalletCard;
  /** Its ticket is sealed, and this phone hasn't been unlocked */
  locked: boolean;
  onOpen: (card: WalletCard) => void;
}

function CardButton({ card, className, onOpen, children }: Pick<CardProps, "card" | "onOpen"> & { className: string; children: ReactNode }) {
  const { tint } = useCardLook()(card.art);
  return (
    <button
      type="button"
      className={className}
      style={tintStyle(tint)}
      disabled={Boolean(card.hotel && !card.hotel.location)}
      onClick={(e) => {
        if (card.passes.length) rememberCard(e.currentTarget);
        onOpen(card);
      }}
    >
      {children}
    </button>
  );
}

/** A card with its code showing, ready to scan */
export function OpenCard({ tripId, card, locked, onOpen }: CardProps) {
  const [ticket] = card.passes;
  return (
    <CardButton card={card} className="wallet-card wallet-open" onOpen={onOpen}>
      <CardTop card={card} locked={false} />
      <span className="wallet-face">
        {card.hotel ? (
          <HotelFace stay={card.hotel} />
        ) : ticket?.kind === "photo" ? (
          <Photo tripId={tripId} ticket={ticket} />
        ) : ticket ? (
          locked ? (
            <Locked />
          ) : ticket.code.sealed ? (
            <SealedCode code={ticket.code} />
          ) : (
            <>
              <PassCode code={ticket.code} />
              <CodeHint code={ticket.code} />
            </>
          )
        ) : (
          card.flight && <FlightFace flight={card.flight} />
        )}
      </span>
    </CardButton>
  );
}

/** A card in the stack, with only its top showing */
export function StackedCard({ card, locked, onOpen }: CardProps) {
  return (
    <CardButton card={card} className="wallet-card" onOpen={onOpen}>
      <CardTop card={card} locked={locked} />
    </CardButton>
  );
}
