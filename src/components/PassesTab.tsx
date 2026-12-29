"use client";

import { memo, useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { FlightTicket } from "@/components/Flights";
import { BedDouble, Lock, QrCode } from "@/components/icons";
import { More } from "@/components/More";
import { EmptyMark } from "@/components/Postcards";
import { SectionHeader } from "@/components/Shell";
import { useCanEdit } from "@/lib/can-edit";
import type { PhotoChange } from "@/lib/edits/attachments";
import { getTripImageDataUrl } from "@/lib/image-store";
import { isCodeLocked, isCryptoAvailable } from "@/lib/pass-lock";
import {
  passesFor,
  ticketStopMeta,
  type ActiveStay,
  type FlightPassGroup,
  type PassDateGroup,
  type PassTicket,
} from "@/lib/passes";
import type { Trip } from "@/types/trip";

interface PassesTabProps {
  trip: Trip;
  tools: ReactNode;
  firebaseUid: string | null;
  currentUserId: string;
  unlockedLockIds: Set<string>;
  showKeepButton: boolean;
  onKeepInBar: () => void;
  onOpenPasses: (passes: PassTicket[], index: number) => void;
  onOpenFlight: (flightId: string) => void;
  onOpenHotelDriver: (stay: ActiveStay) => void;
  onOpenAddTicket: (stopId?: string) => void;
  onOpenPassLock: () => void;
  onUpdateFlightAttachments: (flightId: string, edit: PhotoChange) => number;
}

function TicketThumb({
  tripId,
  ticket,
}: {
  tripId: string;
  ticket: PassTicket;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const photoId = ticket.kind === "photo" ? ticket.attachment.id : null;
  const localUrl = ticket.kind === "photo" ? ticket.attachment.localDataUrl : undefined;
  const cloud = ticket.kind === "photo" ? ticket.attachment.cloud : undefined;

  useEffect(() => {
    if (!photoId) return;
    let cancelled = false;
    void getTripImageDataUrl(tripId, photoId, localUrl, cloud)
      .catch(() => null)
      .then((found) => {
        if (!cancelled) setUrl(found);
      });
    return () => {
      cancelled = true;
    };
  }, [tripId, photoId, localUrl, cloud]);

  if (ticket.kind === "code") {
    return (
      <span className="pass-tile-icon" aria-hidden="true">
        <QrCode />
      </span>
    );
  }

  return (
    <span className="pass-thumb" aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url && <img src={url} alt="" />}
    </span>
  );
}

function TicketRow({
  tripId,
  ticket,
  locked,
  onClick,
}: {
  tripId: string;
  ticket: PassTicket;
  locked: boolean;
  onClick: () => void;
}) {
  const meta = ticketStopMeta(ticket);
  return (
    <button type="button" className="pass-row" onClick={onClick}>
      <TicketThumb tripId={tripId} ticket={ticket} />
      <span className="pass-row-body">
        <span className="pass-row-title">{ticket.label}</span>
        {meta && <span className="pass-row-meta">{meta}</span>}
      </span>
      {locked ? (
        <Lock className="h-4 w-4 shrink-0 text-muted" role="img" aria-label="Locked" />
      ) : (
        <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
      )}
    </button>
  );
}

function HotelRow({
  stay,
  isToday,
  onOpenHotelDriver,
}: {
  stay: ActiveStay;
  isToday: boolean;
  onOpenHotelDriver: (stay: ActiveStay) => void;
}) {
  const loc = stay.location;
  const label = isToday ? "Tonight" : "Hotel";
  return (
    <div className="slip">
      <button
        type="button"
        className="pass-row"
        disabled={!loc}
        onClick={() => {
          if (loc) onOpenHotelDriver(stay);
        }}
      >
        <span className="pass-tile-icon" aria-hidden="true">
          <BedDouble />
        </span>
        <span className="pass-row-body">
          <span className="pass-row-title">{stay.title}</span>
          <span className="pass-row-meta">
            {label}
            {loc ? " · Show driver" : ""}
          </span>
        </span>
        {loc && <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />}
      </button>
    </div>
  );
}

function DateGroupBlock({
  group,
  trip,
  firebaseUid,
  currentUserId,
  unlockedLockIds,
  onOpenPasses,
  onOpenFlight,
  onOpenHotelDriver,
  onUpdateFlightAttachments,
}: {
  group: PassDateGroup;
  trip: Trip;
  firebaseUid: string | null;
  currentUserId: string;
  unlockedLockIds: Set<string>;
  onOpenPasses: (passes: PassTicket[], index: number) => void;
  onOpenFlight: (flightId: string) => void;
  onOpenHotelDriver: (stay: ActiveStay) => void;
  onUpdateFlightAttachments: (flightId: string, edit: PhotoChange) => number;
}) {
  const openFlightCard = (fg: FlightPassGroup) => {
    if (fg.passes.length > 0) onOpenPasses(fg.passes, 0);
    else onOpenFlight(fg.flight.id);
  };

  return (
    <section className="passes-group">
      <div className="passes-group-head">
        <h2>{group.label}</h2>
      </div>

      {group.flights.length > 0 && (
        <div className="winter space-y-2">
          {group.flights.map((fg) => (
            <FlightTicket
              key={fg.flight.id}
              flight={fg.flight}
              trip={trip}
              firebaseUid={firebaseUid}
              currentUserId={currentUserId}
              onEdit={() => openFlightCard(fg)}
              onUpdateAttachments={(edit) => onUpdateFlightAttachments(fg.flight.id, edit)}
            />
          ))}
        </div>
      )}

      {group.tickets.length > 0 && (
        <div className="slip">
          {group.tickets.map((ticket, i) => (
            <TicketRow
              key={ticket.id}
              tripId={trip.id}
              ticket={ticket}
              locked={ticket.kind === "code" && isCodeLocked(ticket.code, unlockedLockIds)}
              onClick={() => onOpenPasses(group.tickets, i)}
            />
          ))}
        </div>
      )}

      {group.hotel && (
        <HotelRow
          stay={group.hotel}
          isToday={group.isToday}
          onOpenHotelDriver={onOpenHotelDriver}
        />
      )}
    </section>
  );
}

export const PassesTab = memo(function PassesTab({
  trip,
  tools,
  firebaseUid,
  currentUserId,
  unlockedLockIds,
  showKeepButton,
  onKeepInBar,
  onOpenPasses,
  onOpenFlight,
  onOpenHotelDriver,
  onOpenAddTicket,
  onOpenPassLock,
  onUpdateFlightAttachments,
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

  const overview = useMemo(() => {
    void clockTick;
    return passesFor(trip, new Date());
  }, [trip, clockTick]);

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

  return (
    <section className="guide" aria-label="Passes">
      <SectionHeader title="Passes" tools={tools} />

      <div className="guide-body passes-page">
        {overview.isEmpty ? (
          <div className="passes-empty">
            <p className="passes-empty-line">
              <EmptyMark kind="fly" />
              No passes yet
            </p>
            {canEdit && (
              <button
                type="button"
                className="secondary"
                onClick={() => onOpenAddTicket()}
              >
                Add a ticket
              </button>
            )}
          </div>
        ) : (
          <>
            {overview.focus && (
              <DateGroupBlock
                group={overview.focus}
                trip={trip}
                firebaseUid={firebaseUid}
                currentUserId={currentUserId}
                unlockedLockIds={unlockedLockIds}
                onOpenPasses={onOpenPasses}
                onOpenFlight={onOpenFlight}
                onOpenHotelDriver={onOpenHotelDriver}
                onUpdateFlightAttachments={onUpdateFlightAttachments}
              />
            )}

            {(overview.wholeTrip.length > 0 || canEdit) && (
              <section className="passes-group">
                <div className="passes-group-head">
                  <h2>Whole trip</h2>
                  {canEdit && (
                    <button
                      type="button"
                      className="text-action"
                      onClick={() => onOpenAddTicket()}
                    >
                      Add ticket
                    </button>
                  )}
                </div>
                {overview.wholeTrip.length > 0 && (
                  <div className="slip">
                    {overview.wholeTrip.map((ticket, i) => (
                      <TicketRow
                        key={ticket.id}
                        tripId={trip.id}
                        ticket={ticket}
                        locked={ticket.kind === "code" && isCodeLocked(ticket.code, unlockedLockIds)}
                        onClick={() => onOpenPasses(overview.wholeTrip, i)}
                      />
                    ))}
                  </div>
                )}
              </section>
            )}

            {overview.later.map((group) => (
              <DateGroupBlock
                key={group.date}
                group={group}
                trip={trip}
                firebaseUid={firebaseUid}
                currentUserId={currentUserId}
                unlockedLockIds={unlockedLockIds}
                onOpenPasses={onOpenPasses}
                onOpenFlight={onOpenFlight}
                onOpenHotelDriver={onOpenHotelDriver}
                onUpdateFlightAttachments={onUpdateFlightAttachments}
              />
            ))}

            {overview.earlier.length > 0 && (
              <More label="Earlier" value={`${overview.earlier.length}`}>
                <div className="space-y-5 pt-2">
                  {overview.earlier.map((group) => (
                    <DateGroupBlock
                      key={group.date}
                      group={group}
                      trip={trip}
                      firebaseUid={firebaseUid}
                      currentUserId={currentUserId}
                      unlockedLockIds={unlockedLockIds}
                      onOpenPasses={onOpenPasses}
                      onOpenFlight={onOpenFlight}
                      onOpenHotelDriver={onOpenHotelDriver}
                      onUpdateFlightAttachments={onUpdateFlightAttachments}
                    />
                  ))}
                </div>
              </More>
            )}
          </>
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
    </section>
  );
});
