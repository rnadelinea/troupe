"use client";

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { More } from "@/components/More";
import { SleepingCard } from "@/components/PassCode";
import { SectionHeader } from "@/components/Shell";
import { OpenCard, StackedCard, tintStyle } from "@/components/WalletCards";
import { useCanEdit } from "@/lib/can-edit";
import { isCodeLocked, isCryptoAvailable } from "@/lib/pass-lock";
import { passesFor, stayKey, stayOn, tripTodayDate, type ActiveStay, type PassTicket } from "@/lib/passes";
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
  onOpenHotelDriver: (stay: ActiveStay) => void;
  /** With a start, the sheet goes straight to the camera, or to reading a picture already chosen */
  onOpenAddTicket: (stopId?: string, start?: "camera" | File) => void;
  onOpenPassLock: () => void;
  hiddenStayIds: ReadonlySet<string>;
  onHideHotel: (stay: ActiveStay) => void;
  onRestoreHotel: (stay: ActiveStay) => void;
  onRemoveCode: (codeId: string) => void;
  onRemovePhoto: (photoId: string) => void;
  onRemoveFlightPhoto: (flightId: string, photoId: string) => void;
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
  onOpenHotelDriver,
  onOpenAddTicket,
  onOpenPassLock,
  hiddenStayIds,
  onHideHotel,
  onRestoreHotel,
  onRemoveCode,
  onRemovePhoto,
  onRemoveFlightPhoto,
}: PassesTabProps) {
  const canEdit = useCanEdit();
  const [editing, setEditing] = useState(false);
  const [confirmRemoveCard, setConfirmRemoveCard] = useState<WalletCard | null>(null);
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

  const { front, coming, earlier, passes, past, hiddenTodayStay } = useMemo(() => {
    void clockTick;
    const now = new Date();
    const todayDate = tripTodayDate(trip, now);
    const rawStay = stayOn(trip, todayDate);
    const hiddenStay =
      rawStay && rawStay.location && hiddenStayIds.has(stayKey(rawStay)) ? rawStay : null;
    const wallet = walletFor(passesFor(trip, now, { hiddenStayIds }), now);
    return { ...wallet, hiddenTodayStay: hiddenStay };
  }, [trip, clockTick, hiddenStayIds]);

  const canRemoveCard = (card: WalletCard) => Boolean(card.hotel) || canEdit;
  const allCards = [...(front?.cards ?? []), ...coming, ...earlier];
  const hasRemovableCards = allCards.some(canRemoveCard);

  useEffect(() => {
    if (!hasRemovableCards) {
      setEditing(false);
      setConfirmRemoveCard(null);
    }
  }, [hasRemovableCards]);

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
  }

  function removePassesOnCard(card: WalletCard) {
    for (const pass of card.passes) {
      if (pass.kind === "code") onRemoveCode(pass.code.id);
      else if (pass.flight) onRemoveFlightPhoto(pass.flight.id, pass.attachment.id);
      else onRemovePhoto(pass.attachment.id);
    }
    setConfirmRemoveCard(null);
  }

  function handleRemoveCard(card: WalletCard) {
    if (card.hotel) {
      onHideHotel(card.hotel);
      return;
    }
    if (card.passes.length === 1 && card.passes[0].kind === "code") {
      onRemoveCode(card.passes[0].code.id);
      return;
    }
    setConfirmRemoveCard(card);
  }

  const cardProps = (card: WalletCard) => ({
    tripId: trip.id,
    card,
    locked: card.passes.some((p) => p.kind === "code" && isCodeLocked(p.code, unlockedLockIds)),
    editing,
    onRemove: editing && canRemoveCard(card) ? handleRemoveCard : undefined,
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

  const actions = (hasRemovableCards || canEdit) && (
    <div className="wallet-actions">
      {hasRemovableCards && (
        <button
          type="button"
          className="text-action"
          onClick={() => {
            setEditing((e) => !e);
            setConfirmRemoveCard(null);
          }}
        >
          {editing ? "Done" : "Edit"}
        </button>
      )}
      {canEdit && !editing && (
        <button type="button" className="text-action" onClick={() => onOpenAddTicket()}>
          Add ticket
        </button>
      )}
    </div>
  );

  return (
    <section className="guide" aria-label="Passes">
      <SectionHeader title="Passes" tools={tools} />

      <div className="guide-body wallet winter">
        {confirmRemoveCard && (
          <div className="slip wallet-confirm" role="alertdialog" aria-label="Remove from Passes">
            <p className="text-sm text-muted">
              {confirmRemoveCard.passes.length > 1
                ? `Remove all ${confirmRemoveCard.passes.length} tickets for “${confirmRemoveCard.title}”?`
                : `Remove “${confirmRemoveCard.title}”? Photos can’t be undone.`}
            </p>
            <div className="flex gap-3">
              <button
                type="button"
                className="text-action text-danger"
                onClick={() => removePassesOnCard(confirmRemoveCard)}
              >
                Remove
              </button>
              <button
                type="button"
                className="text-action"
                onClick={() => setConfirmRemoveCard(null)}
              >
                Keep
              </button>
            </div>
          </div>
        )}

        {!front && !earlier.length && (
          <EmptyWallet trip={trip} onAdd={canEdit ? onOpenAddTicket : undefined} />
        )}

        {!front && earlier.length > 0 && (
          <div className="wallet-head">
            <h2>All done</h2>
            {actions}
          </div>
        )}

        {front && (
          <section>
            <div className="wallet-head">
              <h2>{front.label}</h2>
              {actions}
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
            <div className="wallet-stack" data-editing={editing ? "true" : undefined}>
              {coming.map((card) => (
                <StackedCard key={card.id} {...cardProps(card)} />
              ))}
            </div>
          </section>
        )}

        {(earlier.length > 0 || showPassLockRow || hiddenTodayStay || showKeepButton) && (
          <div className="wallet-end">
            {earlier.length > 0 && (
              <More label="Earlier" value={`${earlier.length}`}>
                <div className="wallet-stack" data-editing={editing ? "true" : undefined}>
                  {earlier.map((card) => (
                    <StackedCard key={card.id} {...cardProps(card)} />
                  ))}
                </div>
              </More>
            )}

            {hiddenTodayStay && (
              <button
                type="button"
                className="passes-keep"
                onClick={() => onRestoreHotel(hiddenTodayStay)}
              >
                Show {hiddenTodayStay.title} card
              </button>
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
