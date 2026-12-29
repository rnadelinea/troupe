"use client";

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { More } from "@/components/More";
import { SleepingCard } from "@/components/PassCode";
import { SectionHeader } from "@/components/Shell";
import { OpenCard, StackedCard, tintStyle } from "@/components/WalletCards";
import { useCanEdit } from "@/lib/can-edit";
import { isCodeLocked, isCryptoAvailable } from "@/lib/pass-lock";
import { passesFor, type ActiveStay, type PassTicket } from "@/lib/passes";
import { seasonAt } from "@/lib/season";
import { useCardLook } from "@/lib/use-card-look";
import { walletFor, type WalletCard } from "@/lib/wallet";
import type { Trip } from "@/types/trip";

interface PassesTabProps {
  trip: Trip;
  tools: ReactNode;
  unlockedLockIds: Set<string>;
  showKeepButton: boolean;
  onKeepInBar: () => void;
  onOpenPasses: (passes: PassTicket[], index: number) => void;
  onOpenFlight: (flightId: string) => void;
  onOpenHotelDriver: (stay: ActiveStay) => void;
  /** With a start, the sheet goes straight to the camera, or to reading a picture already chosen */
  onOpenAddTicket: (stopId?: string, start?: "camera" | File) => void;
  onOpenPassLock: () => void;
}

/** No tickets yet: the friends keep the place, and adding the first takes one tap */
function EmptyWallet({ trip, onAdd }: { trip: Trip; onAdd?: PassesTabProps["onOpenAddTicket"] }) {
  const { tint } = useCardLook()({ names: [], plain: "stay" });
  const fileRef = useRef<HTMLInputElement>(null);
  const [hasCamera, setHasCamera] = useState(false);
  useEffect(() => setHasCamera(Boolean(navigator.mediaDevices?.getUserMedia)), []);
  const first = trip.days[0];
  return (
    <div className="wallet-empty" style={tintStyle(tint)}>
      <SleepingCard season={seasonAt(first?.date ?? "", first?.city)} />
      <h2>No tickets yet</h2>
      <p>
        {onAdd
          ? "Add a ticket or boarding pass. It opens here even with no signal."
          : "Tickets show here once someone in the group adds them."}
      </p>
      {onAdd && (
        <div className="wallet-start">
          {hasCamera && (
            <button type="button" onClick={() => onAdd(undefined, "camera")}>
              Scan a code
            </button>
          )}
          <button type="button" onClick={() => fileRef.current?.click()}>
            Photo or PDF
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*,application/pdf"
            className="sr-only"
            aria-label="Photo or PDF of a ticket"
            tabIndex={-1}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) onAdd(undefined, file);
            }}
          />
        </div>
      )}
    </div>
  );
}

export const PassesTab = memo(function PassesTab({
  trip,
  tools,
  unlockedLockIds,
  showKeepButton,
  onKeepInBar,
  onOpenPasses,
  onOpenFlight,
  onOpenHotelDriver,
  onOpenAddTicket,
  onOpenPassLock,
}: PassesTabProps) {
  const canEdit = useCanEdit();
  // Refresh "Today" every minute and when returning to the app
  const [clockTick, setClockTick] = useState(0);
  useEffect(() => {
    const bump = () => setClockTick((n) => n + 1);
    const timer = setInterval(bump, 60_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") bump();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const { front, coming, earlier, passes, past } = useMemo(() => {
    void clockTick;
    const now = new Date();
    return walletFor(passesFor(trip, now), now);
  }, [trip, clockTick]);

  // Opens on the next one of today's, with those already used a swipe back
  const rowRef = useRef<HTMLDivElement>(null);
  const next = front?.cards.findIndex((c) => !c.over) ?? 0;
  useLayoutEffect(() => {
    const row = rowRef.current;
    const card = row?.children[next] as HTMLElement | undefined;
    if (row && card && next > 0) row.scrollLeft = card.offsetLeft - (row.children[0] as HTMLElement).offsetLeft;
    // Only as the page opens. Later it would move under the finger
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function openCard(card: WalletCard) {
    if (card.hotel) onOpenHotelDriver(card.hotel);
    else if (card.passes.length) {
      const list = passes.includes(card.passes[0]) ? passes : past;
      onOpenPasses(list, list.indexOf(card.passes[0]));
    }
    else if (card.flight) onOpenFlight(card.flight.id);
  }
  const cardProps = (card: WalletCard) => ({
    tripId: trip.id,
    card,
    locked: card.passes.some((p) => p.kind === "code" && isCodeLocked(p.code, unlockedLockIds)),
    onOpen: openCard,
  });

  const hasSavedCodes = (trip.details?.savedCodes?.length ?? 0) > 0;
  const hasSealedCodes = Boolean(trip.details?.savedCodes?.some((c) => c.sealed));
  const lock = trip.passLock;
  const lockStatus = !lock
    ? hasSealedCodes
      ? "Turned off"
      : "Off"
    : unlockedLockIds.has(lock.id)
      ? "Unlocked"
      : "Locked";
  const showPassLockRow = lock || hasSealedCodes
    ? true
    : canEdit && hasSavedCodes && isCryptoAvailable();

  const add = canEdit && (
    <button type="button" className="text-action" onClick={() => onOpenAddTicket()}>
      Add ticket
    </button>
  );

  return (
    <section className="guide" aria-label="Passes">
      <SectionHeader title="Passes" tools={tools} />

      <div className="guide-body wallet winter">
        {!front && !earlier.length && (
          <EmptyWallet trip={trip} onAdd={canEdit ? onOpenAddTicket : undefined} />
        )}

        {!front && earlier.length > 0 && (
          <div className="wallet-head">
            <h2>All done</h2>
            {add}
          </div>
        )}

        {front && (
          <section>
            <div className="wallet-head">
              <h2>{front.label}</h2>
              {add}
            </div>
            <div ref={rowRef} className="wallet-row no-scrollbar" data-one={front.cards.length === 1 ? "" : undefined}>
              {front.cards.map((card) => (
                <OpenCard key={card.id} {...cardProps(card)} />
              ))}
            </div>
          </section>
        )}

        {coming.length > 0 && (
          <section>
            <div className="wallet-head">
              <h2>Coming up</h2>
            </div>
            <div className="wallet-stack">
              {coming.map((card) => (
                <StackedCard key={card.id} {...cardProps(card)} />
              ))}
            </div>
          </section>
        )}

        {(earlier.length > 0 || showPassLockRow || showKeepButton) && (
          <div className="wallet-end">
            {earlier.length > 0 && (
              <More label="Earlier" value={`${earlier.length}`}>
                <div className="wallet-stack">
                  {earlier.map((card) => (
                    <StackedCard key={card.id} {...cardProps(card)} />
                  ))}
                </div>
              </More>
            )}

            {showPassLockRow && (
              <div className="slip">
                <button type="button" className="sheet-row pass-lock-row" onClick={onOpenPassLock}>
                  <span className="flex-1 text-left">Pass lock</span>
                  <span className="text-sm text-muted">{lockStatus}</span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                </button>
              </div>
            )}

            {showKeepButton && (
              <button type="button" className="passes-keep" onClick={onKeepInBar}>
                Keep Passes in the bar
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
});
