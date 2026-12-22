"use client";

import { useState } from "react";
import {
  Clapperboard,
  Pencil,
  Plus,
} from "lucide-react";
import {
  ChecklistSection,
  isChecklistEntryComplete,
} from "@/components/ChecklistSection";
import { ImageAttachmentsPanel } from "@/components/ImageAttachmentsPanel";
import { FlightSheet, FlightTicket } from "@/components/Flights";
import { KlookMark } from "@/components/KlookMark";
import { LinkSheet } from "@/components/LinkSheet";
import { IconButton } from "@/components/Shell";
import { parseReel } from "@/lib/reels";
import type {
  FlightDetail,
  ImageAttachment,
  ItemChecklistEntry,
  SharedLink,
  SharedLinkTag,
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
  onAddLink: (link: SharedLink) => void;
  onUpdateLink: (link: SharedLink) => void;
  onRemoveLink: (link: SharedLink) => void;
  onUpdateGeneralNotes: (notes: string) => void;
  onUpdateChecklist: (items: ItemChecklistEntry[]) => void;
  onOpenReels: (url?: string) => void;
}

function detectPlatform(url: string): string {
  const lower = url.toLowerCase();
  if (lower.includes("instagram.com") || lower.includes("instagr.am")) {
    return "Instagram";
  }
  if (lower.includes("tiktok.com")) {
    return "TikTok";
  }
  if (lower.includes("youtube.com") || lower.includes("youtu.be")) {
    return "YouTube";
  }
  if (lower.includes("klook.com")) {
    return "Klook";
  }
  if (lower.includes("reddit.com")) {
    return "Reddit";
  }
  if (lower.includes("google.com/maps") || lower.includes("maps.app.goo.gl")) {
    return "Google Maps";
  }
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    return host;
  } catch {
    return "Web";
  }
}

function inferTitleFromUrl(url: string): string {
  try {
    const u = new URL(url);
    const parts = u.pathname.split("/").filter(Boolean);
    const last = parts[parts.length - 1];
    if (last && last.length > 3 && !/^[a-zA-Z0-9_-]{8,14}$/.test(last)) {
      return last
        .replace(/[-_]+/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase());
    }
    return detectPlatform(url);
  } catch {
    return "Link";
  }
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
  onAddLink,
  onUpdateLink,
  onRemoveLink,
  onUpdateGeneralNotes,
  onUpdateChecklist,
  onOpenReels,
}: DetailsTabProps) {
  const details = trip.details ?? {
    flights: [],
    links: [],
    generalNotes: "",
    checklist: [],
  };

  // Which sheet is open: a flight or link to edit, or "new"
  const [flightSheet, setFlightSheet] = useState<string | null>(null);
  const [linkSheet, setLinkSheet] = useState<string | null>(null);
  const [linkFilter, setLinkFilter] = useState<"all" | SharedLinkTag>("all");
  const editedFlight = details.flights.find((f) => f.id === flightSheet) ?? null;
  const editedLink = details.links.find((l) => l.id === linkSheet) ?? null;

  // Notes state
  const [notesDraft, setNotesDraft] = useState(details.generalNotes);
  const [notesDirty, setNotesDirty] = useState(false);

  const getMember = (id: string) => trip.members.find((m) => m.id === id);

  function handleSaveLink(draft: {
    url: string;
    title: string;
    tag: SharedLinkTag;
    note: string;
  }) {
    const url = /^https?:\/\//i.test(draft.url) ? draft.url : `https://${draft.url}`;
    const link: SharedLink = {
      id: editedLink?.id ?? `lnk-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      url,
      title: draft.title || inferTitleFromUrl(url),
      tag: draft.tag,
      note: draft.note || undefined,
      addedBy: editedLink?.addedBy ?? currentUserId,
      addedAt: editedLink?.addedAt ?? new Date().toISOString(),
    };
    (editedLink ? onUpdateLink : onAddLink)(link);
  }

  const filteredLinks = details.links.filter((l) =>
    linkFilter === "all" ? true : l.tag === linkFilter
  );

  return (
    <div className="space-y-10 pb-6 lg:grid lg:grid-cols-2 lg:items-start lg:gap-5 lg:space-y-0">
      {/* LEFT COLUMN: FLIGHTS + SHARED NOTES & CHECKLIST */}
      <div className="space-y-10">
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
      </div>

      {/* RIGHT COLUMN: SHARED LINKS & REELS DUMP */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold tracking-tight text-ink">Links</h2>
          <button
            type="button"
            onClick={() => setLinkSheet("new")}
            className="inline-flex items-center gap-1 rounded-xl bg-accent px-3 py-1.5 text-xs font-bold text-on-accent hover:bg-ink"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add</span>
          </button>
        </div>

        {/* Filter Pills */}
        {new Set(details.links.map((l) => l.tag)).size > 1 && (
        <div className="day-strip-scroller gap-1.5 pb-0.5">
          {(
            [
              { id: "all", label: "All" },
              { id: "reel", label: "Reels" },
              { id: "food", label: "Food" },
              { id: "guide", label: "Guides" },
              { id: "booking", label: "Bookings" },
            ] as const
          )
            .filter((f) => f.id === "all" || details.links.some((l) => l.tag === f.id))
            .map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setLinkFilter(f.id)}
              className={`day-strip-item rounded-md px-3 py-1 text-xs font-bold transition ${
                linkFilter === f.id
                  ? "bg-accent text-on-accent"
                  : "bg-wash text-muted hover:bg-selected"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        )}

        {/* Shared Links Feed */}
        <div className="space-y-2.5">
          {filteredLinks.map((link) => {
            const actor = getMember(link.addedBy);

            return (
              <article
                key={link.id}
                className="flex items-center gap-2 border-t border-line py-3 first:border-t-0"
              >
                {detectPlatform(link.url) === "Klook" && <KlookMark />}
                <a
                  href={link.url}
                  target="_blank"
                  rel="noreferrer"
                  className="min-w-0 flex-1"
                >
                  <span className="block text-sm font-bold text-ink">{link.title}</span>
                  <span className="mt-0.5 block text-xs text-muted">
                    {[link.note, detectPlatform(link.url), actor?.name]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </a>
                {parseReel(link.url) && (
                  <IconButton
                    icon={Clapperboard}
                    label={`Watch ${link.title}`}
                    onClick={() => onOpenReels(link.url)}
                  />
                )}
                <IconButton
                  icon={Pencil}
                  label={`Edit ${link.title}`}
                  onClick={() => setLinkSheet(link.id)}
                />
              </article>
            );
          })}

          {filteredLinks.length === 0 && (
            <p className="py-8 text-center text-xs text-hint">
              No links yet
            </p>
          )}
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
      <LinkSheet
        open={linkSheet !== null}
        link={editedLink}
        onClose={() => setLinkSheet(null)}
        onSave={handleSaveLink}
        onRemove={onRemoveLink}
      />
    </div>
  );
}
