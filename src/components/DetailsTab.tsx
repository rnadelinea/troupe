"use client";

import { useState } from "react";
import {
  Plus,
} from "lucide-react";
import {
  ChecklistSection,
  isChecklistEntryComplete,
} from "@/components/ChecklistSection";
import { ImageAttachmentsPanel } from "@/components/ImageAttachmentsPanel";
import { FlightSheet, FlightTicket } from "@/components/Flights";
import type {
  FlightDetail,
  ImageAttachment,
  ItemChecklistEntry,
  Trip,
} from "@/types/trip";

interface DetailsTabProps {
  trip: Trip;
  firebaseUid: string | null;
  currentUserId: string;
  onAddFlight: (flight: FlightDetail) => void;
  onUpdateFlight: (flight: FlightDetail) => void;
  onRemoveFlight: (flight: FlightDetail) => void;
  onUpdateFlightAttachments: (
    flightId: string,
    attachments: ImageAttachment[],
    addedLabel?: string
  ) => void;
  onUpdateBookingScreenshots: (
    attachments: ImageAttachment[],
    addedLabel?: string
  ) => void;
  onUpdateGeneralNotes: (notes: string) => void;
  onUpdateChecklist: (items: ItemChecklistEntry[]) => void;
}

export function DetailsTab({
  trip,
  firebaseUid,
  currentUserId,
  onAddFlight,
  onUpdateFlight,
  onRemoveFlight,
  onUpdateFlightAttachments,
  onUpdateBookingScreenshots,
  onUpdateGeneralNotes,
  onUpdateChecklist,
}: DetailsTabProps) {
  const details = trip.details ?? {
    flights: [],
    links: [],
    generalNotes: "",
    checklist: [],
  };

  // Which sheet is open: a flight to edit, or "new"
  const [flightSheet, setFlightSheet] = useState<string | null>(null);
  const editedFlight = details.flights.find((f) => f.id === flightSheet) ?? null;

  // Notes state
  const [notesDraft, setNotesDraft] = useState(details.generalNotes);
  const [notesDirty, setNotesDirty] = useState(false);

  return (
    <div className="space-y-10 pb-6 lg:grid lg:grid-cols-2 lg:items-start lg:gap-5 lg:space-y-0">
      {/* FLIGHTS CARD */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div>
              <h2 className="text-lg font-bold tracking-tight text-ink">
                Flights
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setFlightSheet("new")}
            className="inline-flex items-center gap-1 rounded-xl bg-accent px-3 py-1.5 text-xs font-bold text-on-accent hover:bg-ink"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add</span>
          </button>
        </div>

        {details.flights.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line py-6 text-center text-xs text-hint">
            No flights yet
          </div>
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
                onUpdateAttachments={(next, addedLabel) =>
                  onUpdateFlightAttachments(flt.id, next, addedLabel)
                }
              />
            ))}
          </div>
        )}

        {/* Hotel & General Booking Screenshots */}
        <div className="border-t border-line pt-3">
          <ImageAttachmentsPanel
            tripId={trip.id}
            firebaseUid={firebaseUid}
            currentUserId={currentUserId}
            attachments={details.bookingScreenshots ?? []}
            title="Bookings"
            onChange={(next, addedLabel) =>
              onUpdateBookingScreenshots(next, addedLabel)
            }
          />
        </div>
      </section>

      {/* SHARED TRIP NOTES & CHECKLIST CARD */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div>
              <h2 className="text-lg font-bold tracking-tight text-ink">
                Notes
              </h2>
            </div>
          </div>
          {notesDirty && (
            <button
              type="button"
              onClick={() => {
                onUpdateGeneralNotes(notesDraft);
                setNotesDirty(false);
              }}
              className="rounded-xl bg-accent px-3 py-1.5 text-xs font-bold text-on-accent hover:bg-ink"
            >
              Save
            </button>
          )}
        </div>

        <textarea
          rows={4}
          aria-label="General trip notes"
          value={notesDraft}
          onChange={(e) => {
            setNotesDraft(e.target.value);
            setNotesDirty(true);
          }}
          placeholder="For everyone"
          className="w-full rounded-xl border border-line bg-wash p-3 text-xs leading-relaxed text-ink outline-none focus:border-accent focus:bg-surface"
        />

        {/* Pre-Trip Checklist (Multi-Assignee) */}
        <div className="space-y-2 border-t border-line pt-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-ink">
              Checklist {details.checklist.filter(isChecklistEntryComplete).length}/
              {details.checklist.length}
            </p>
          </div>

          <ChecklistSection
            items={details.checklist}
            members={trip.members}
            currentUserId={currentUserId}
            placeholder="Add an item"
            onChange={onUpdateChecklist}
          />
        </div>
      </section>

      <FlightSheet
        open={flightSheet !== null}
        flight={editedFlight}
        trip={trip}
        firebaseUid={firebaseUid}
        currentUserId={currentUserId}
        onClose={() => setFlightSheet(null)}
        onSave={editedFlight ? onUpdateFlight : onAddFlight}
        onRemove={onRemoveFlight}
        onUpdateAttachments={onUpdateFlightAttachments}
      />
    </div>
  );
}
