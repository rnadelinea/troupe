"use client";

import { memo, useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { More } from "@/components/More";
import { EmptyMark } from "@/components/Postcards";
import { SectionHeader } from "@/components/Shell";
import { OpenCard, StackedCard } from "@/components/WalletCards";
import { useCanEdit } from "@/lib/can-edit";
import { isCodeLocked, isCryptoAvailable } from "@/lib/pass-lock";
import { passesFor, type ActiveStay, type PassTicket } from "@/lib/passes";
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
  onOpenAddTicket: (stopId?: string) => void;
  onOpenPassLock: () => void;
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

  const { front, coming, earlier, passes } = useMemo(() => {
    void clockTick;
    return walletFor(passesFor(trip, new Date()));
  }, [trip, clockTick]);

  function openCard(card: WalletCard) {
    if (card.hotel) onOpenHotelDriver(card.hotel);
    else if (card.passes.length) onOpenPasses(passes, passes.indexOf(card.passes[0]));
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
          <div className="wallet-empty">
            <p>
              <EmptyMark kind="fly" />
              No passes yet
            </p>
            {canEdit && (
              <button type="button" className="secondary" onClick={() => onOpenAddTicket()}>
                Add a ticket
              </button>
            )}
          </div>
        )}

        {front && (
          <section>
            <div className="wallet-head">
              <h2>{front.label}</h2>
              {add}
            </div>
            <div className="wallet-row no-scrollbar" data-one={front.cards.length === 1 ? "" : undefined}>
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

        {!front && earlier.length > 0 && add}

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
