"use client";

import { memo, useEffect, useRef, useState } from "react";
import {
  Plus,
} from "lucide-react";
import {
  ChecklistSection,
  isChecklistEntryComplete,
} from "@/components/ChecklistSection";
import { useCanEdit } from "@/lib/can-edit";
import type { PhotoChange } from "@/lib/edits/attachments";
import type { StayBooking } from "@/lib/stay-reader";
import type { ApplyPass } from "@/lib/edits/details";
import { ImageAttachmentsPanel } from "@/components/ImageAttachmentsPanel";
import { FlightSheet, FlightTicket } from "@/components/Flights";
import { EmptyMark } from "@/components/Postcards";
import { IconButton } from "@/components/Shell";
import type {
  FlightDetail,
  ItemChecklistEntry,
  Trip,
} from "@/types/trip";

interface DetailsTabProps {
  trip: Trip;
  firebaseUid: string | null;
  currentUserId: string;
  onAddFlight: (flight: FlightDetail) => void;
  onUpdateFlight: (flight: FlightDetail) => void;
  onReadPass: ApplyPass;
  onRemoveFlight: (flight: FlightDetail) => void;
  onUpdateFlightAttachments: (flightId: string, edit: PhotoChange) => number;
  onUpdateBookingScreenshots: (edit: PhotoChange) => number;
  onStayBooked: (stay: StayBooking, photoIds: string[]) => void;
  onUpdateGeneralNotes: (notes: string) => void;
  onUpdateChecklist: (items: ItemChecklistEntry[]) => void;
}

export const DetailsTab = memo(function DetailsTab({
  trip,
  firebaseUid,
  currentUserId,
  onAddFlight,
  onUpdateFlight,
  onReadPass,
  onRemoveFlight,
  onUpdateFlightAttachments,
  onUpdateBookingScreenshots,
  onStayBooked,
  onUpdateGeneralNotes,
  onUpdateChecklist,
}: DetailsTabProps) {
  const canEdit = useCanEdit();
  const details = trip.details ?? {
    flights: [],
    links: [],
    generalNotes: "",
    checklist: [],
  };

  // Which sheet is open: a flight to edit, or "new"
  const [flightSheet, setFlightSheet] = useState<string | null>(null);
  const editedFlightId = flightSheet === "new" ? null : flightSheet;

  // Notes state
  const [notesDraft, setNotesDraft] = useState(details.generalNotes);
  const [notesDirty, setNotesDirty] = useState(false);
  useEffect(() => {
    if (!notesDirty) setNotesDraft(details.generalNotes);
  }, [details.generalNotes, notesDirty]);

  // Saved by itself once you pause, look away or leave
  const saveNotes = useRef(() => {});
  saveNotes.current = () => {
    if (!notesDirty) return;
    if (notesDraft !== details.generalNotes) onUpdateGeneralNotes(notesDraft);
    setNotesDirty(false);
  };
  useEffect(() => {
    if (!notesDirty) return;
    const timer = setTimeout(() => saveNotes.current(), 1200);
    return () => clearTimeout(timer);
  }, [notesDraft, notesDirty]);
  useEffect(() => {
    const hide = () => saveNotes.current();
    window.addEventListener("pagehide", hide);
    return () => {
      window.removeEventListener("pagehide", hide);
      hide();
    };
  }, []);

  return (
    <div className="space-y-7 pb-6 lg:grid lg:grid-cols-2 lg:items-start lg:gap-5 lg:space-y-0">
      <div className="space-y-7">
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold tracking-tight text-ink">Flights</h2>
          {canEdit && <IconButton icon={Plus} label="Add a flight" onClick={() => setFlightSheet("new")} />}
        </div>

        {details.flights.length === 0 ? (
          <p className="flex items-center gap-3 text-sm text-muted"><EmptyMark kind="fly" />No flights yet</p>
        ) : (
          <div className="winter space-y-2">
            {details.flights.map((flt) => (
              <FlightTicket
                key={flt.id}
                flight={flt}
                trip={trip}
                firebaseUid={firebaseUid}
                currentUserId={currentUserId}
                onEdit={() => setFlightSheet(flt.id)}
                onUpdateAttachments={(edit) => onUpdateFlightAttachments(flt.id, edit)}
              />
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold tracking-tight text-ink">Bookings</h2>
        <ImageAttachmentsPanel
          tripId={trip.id}
          firebaseUid={firebaseUid}
          currentUserId={currentUserId}
          attachments={details.bookingScreenshots ?? []}
          maxImages={40}
          kind="pass"
          acceptPdf
          onStay={onStayBooked}
          onChange={onUpdateBookingScreenshots}
        />
      </section>
      </div>

      <div className="space-y-7">
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold tracking-tight text-ink">Notes</h2>
        </div>

        <textarea
          rows={2}
          aria-label="General trip notes"
          value={notesDraft}
          readOnly={!canEdit}
          onBlur={() => saveNotes.current()}
          onChange={(e) => {
            setNotesDraft(e.target.value);
            setNotesDirty(true);
          }}
          placeholder="For everyone"
          className="field-sizing-content w-full resize-none rounded-lg bg-wash p-3 text-sm leading-relaxed text-ink"
        />
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold tracking-tight text-ink">
          Checklist{" "}
          {details.checklist.length > 0 && (
            <span className="font-normal text-muted">
              {details.checklist.filter(isChecklistEntryComplete).length}/{details.checklist.length}
            </span>
          )}
        </h2>
        <ChecklistSection
          items={details.checklist}
          members={trip.members}
          currentUserId={currentUserId}
          placeholder="Add an item"
          onChange={onUpdateChecklist}
        />
      </section>
      </div>

      <FlightSheet
        open={flightSheet !== null}
        flightId={editedFlightId}
        trip={trip}
        firebaseUid={firebaseUid}
        currentUserId={currentUserId}
        onClose={() => setFlightSheet(null)}
        onSave={editedFlightId ? onUpdateFlight : onAddFlight}
        onReadPass={onReadPass}
        onRemove={onRemoveFlight}
        onUpdateAttachments={onUpdateFlightAttachments}
      />
    </div>
  );
});
