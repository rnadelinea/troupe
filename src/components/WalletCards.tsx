import { X } from "lucide-react";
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
import type { SavedPassCode } from "@/types/trip";

export const tintStyle = ({ bg, ink }: { bg: string; ink: string }) =>
  ({ "--card": bg, "--card-ink": ink, "--code-ink": codeInk(bg) }) as CSSProperties;

function CardTop({ card, locked, editing }: { card: WalletCard; locked: boolean; editing?: boolean }) {
  const { art } = useCardLook()(card.art);
  const count = card.passes.length;
  return (
    <span className="wallet-top">
      <PlaceIcon art={art} />
      <b>{card.title}</b>
      {!editing && (
        <span>
          {count > 1 && <span className="wallet-count" aria-label={`${count} passes`}>{count}</span>}
          <span className="wallet-when">
            {card.when}
            {card.soon && <small>{card.soon}</small>}
            {card.over && <small>Earlier</small>}
          </span>
          {locked && <Lock role="img" aria-label="Locked" />}
        </span>
      )}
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
  editing?: boolean;
  onRemove?: (card: WalletCard) => void;
  onOpen: (card: WalletCard) => void;
}

function CardButton({
  card,
  className,
  editing,
  onRemove,
  onOpen,
  children,
}: Pick<CardProps, "card" | "editing" | "onRemove" | "onOpen"> & { className: string; children: ReactNode }) {
  const { tint } = useCardLook()(card.art);
  const showRemove = Boolean(editing && onRemove);
  return (
    <div
      className="wallet-item"
      style={tintStyle(tint)}
      data-editing={showRemove ? "true" : undefined}
    >
      <button
        type="button"
        className={className}
        onClick={(e) => {
          if (card.passes.length) rememberCard(e.currentTarget);
          onOpen(card);
        }}
      >
        {children}
      </button>
      {showRemove && (
        <button
          type="button"
          className="wallet-remove"
          aria-label={`Remove ${card.title} from Passes`}
          onClick={() => onRemove!(card)}
        >
          <X aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/** A card with its code showing, ready to scan */
export function OpenCard({ tripId, card, locked, editing, onRemove, onOpen }: CardProps) {
  const [ticket] = card.passes;
  return (
    <CardButton
      card={card}
      className="wallet-card wallet-open"
      editing={editing}
      onRemove={onRemove}
      onOpen={onOpen}
    >
      <CardTop card={card} locked={false} editing={Boolean(editing && onRemove)} />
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
        ) : null}
      </span>
    </CardButton>
  );
}

/** A card in the stack, with only its top showing */
export function StackedCard({ card, locked, editing, onRemove, onOpen }: CardProps) {
  return (
    <CardButton
      card={card}
      className="wallet-card"
      editing={editing}
      onRemove={onRemove}
      onOpen={onOpen}
    >
      <CardTop card={card} locked={locked} editing={Boolean(editing && onRemove)} />
    </CardButton>
  );
}
