"use client";

import { useState } from "react";
import {
  Check,
  Clapperboard,
  Copy,
  Link2,
  Plus,
  Trash2,
} from "lucide-react";
import {
  ChecklistSection,
  isChecklistEntryComplete,
} from "@/components/ChecklistSection";
import { ImageAttachmentsPanel } from "@/components/ImageAttachmentsPanel";
import { IconButton } from "@/components/Shell";
import { ModalSheet } from "@/components/ModalSheet";
import { parseReel } from "@/lib/reels";
import { formatDayShortDate } from "@/lib/trip-helpers";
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
  onRemoveFlight,
  onUpdateFlightAttachments,
  onUpdateBookingScreenshots,
  onAddLink,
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

  // Flights modal state
  const [flightModalOpen, setFlightModalOpen] = useState(false);
  const [fltLabel, setFltLabel] = useState("Outbound");
  const [fltAirline, setFltAirline] = useState("");
  const [fltNumber, setFltNumber] = useState("");
  const [fltFrom, setFltFrom] = useState("MNL");
  const [fltTo, setFltTo] = useState("");
  const [fltDate, setFltDate] = useState(trip.startDate);
  const [fltDepart, setFltDepart] = useState("08:00");
  const [fltArrive, setFltArrive] = useState("13:00");
  const [fltRef, setFltRef] = useState("");
  const [fltTerminal, setFltTerminal] = useState("");
  const [fltNotes, setFltNotes] = useState("");
  const [copiedRefId, setCopiedRefId] = useState<string | null>(null);

  // Links / Reels dump state
  const [linkUrl, setLinkUrl] = useState("");
  const [linkTitle, setLinkTitle] = useState("");
  const [linkTag, setLinkTag] = useState<SharedLinkTag>("reel");
  const [linkNote, setLinkNote] = useState("");
  const [linkFilter, setLinkFilter] = useState<"all" | SharedLinkTag>("all");

  // Notes state
  const [notesDraft, setNotesDraft] = useState(details.generalNotes);
  const [notesDirty, setNotesDirty] = useState(false);

  const getMember = (id: string) => trip.members.find((m) => m.id === id);

  function handleCopyRef(id: string, ref: string) {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(ref);
    }
    setCopiedRefId(id);
    setTimeout(() => setCopiedRefId(null), 1800);
  }

  function handleFlightSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!fltAirline.trim() || !fltFrom.trim() || !fltTo.trim()) return;

    const flight: FlightDetail = {
      id: `flt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      label: fltLabel.trim() || "Flight",
      airline: fltAirline.trim(),
      flightNumber: fltNumber.trim().toUpperCase(),
      fromCode: fltFrom.trim().toUpperCase(),
      toCode: fltTo.trim().toUpperCase(),
      date: fltDate,
      departTime: fltDepart,
      arriveTime: fltArrive,
      bookingRef: fltRef.trim().toUpperCase() || undefined,
      terminal: fltTerminal.trim() || undefined,
      notes: fltNotes.trim() || undefined,
      addedBy: currentUserId,
      addedAt: new Date().toISOString(),
    };

    onAddFlight(flight);
    setFltAirline("");
    setFltNumber("");
    setFltTo("");
    setFltRef("");
    setFltTerminal("");
    setFltNotes("");
    setFlightModalOpen(false);
  }

  function handleLinkSubmit(e: React.FormEvent) {
    e.preventDefault();
    const raw = linkUrl.trim();
    if (!raw) return;
    const normalizedUrl = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const link: SharedLink = {
      id: `lnk-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      url: normalizedUrl,
      title: linkTitle.trim() || inferTitleFromUrl(normalizedUrl),
      tag: linkTag,
      note: linkNote.trim() || undefined,
      addedBy: currentUserId,
      addedAt: new Date().toISOString(),
    };

    onAddLink(link);
    setLinkUrl("");
    setLinkTitle("");
    setLinkNote("");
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
              onClick={() => setFlightModalOpen(true)}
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
            <div className="space-y-2.5">
              {details.flights.map((flt) => (
                <article
                  key={flt.id}
                  className="space-y-2 border-t border-line pt-4 first:border-t-0 first:pt-0"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-md bg-wash px-2 py-0.5 text-xs font-bold text-accent">
                        {flt.label}
                      </span>
                      <span className="text-xs font-bold text-ink">
                        {flt.airline}{" "}
                        {flt.flightNumber && (
                          <span className="text-accent">{flt.flightNumber}</span>
                        )}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveFlight(flt)}
                      aria-label={`Remove ${flt.airline} ${flt.flightNumber}`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-hint hover:bg-danger/10 hover:text-danger"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  {/* Route + Times */}
                  <div className="flex items-center justify-between gap-2 tabular-nums">
                    <div>
                      <p className="text-base font-bold text-ink">
                        {flt.fromCode} → {flt.toCode}
                      </p>
                      <p className="text-xs font-medium text-muted">
                        {formatDayShortDate(flt.date)} · {flt.departTime} –{" "}
                        {flt.arriveTime}
                      </p>
                    </div>

                    {flt.bookingRef && (
                      <button
                        type="button"
                        onClick={() => handleCopyRef(flt.id, flt.bookingRef!)}
                        className="inline-flex items-center gap-1 rounded-lg border border-line bg-wash px-2.5 py-1.5 text-xs font-bold text-ink hover:bg-selected hover:border-accent"
                        title="Copy booking reference"
                      >
                        <span>{flt.bookingRef}</span>
                        {copiedRefId === flt.id ? (
                          <Check className="h-3 w-3 text-accent" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3 w-3 text-hint" aria-hidden="true" />
                        )}
                      </button>
                    )}
                  </div>

                  {flt.terminal && (
                    <p className="text-xs font-semibold text-muted">
                      {flt.terminal}
                    </p>
                  )}
                  {flt.notes && (
                    <p className="text-xs text-muted">{flt.notes}</p>
                  )}

                  <div className="pt-1">
                    <ImageAttachmentsPanel
                      tripId={trip.id}
                      firebaseUid={firebaseUid}
                      currentUserId={currentUserId}
                      attachments={flt.attachments ?? []}
                      compact
                      uploadButtonLabel="Add pass"
                      onChange={(next, addedLabel) =>
                        onUpdateFlightAttachments(flt.id, next, addedLabel)
                      }
                    />
                  </div>
                </article>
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
              searchCity={trip.days[0]?.city}
              enableWebSearch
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
        <div className="flex items-center gap-2">
          <div>
            <h2 className="text-lg font-bold tracking-tight text-ink">
              Links
            </h2>
          </div>
        </div>

        {/* Quick Dump Form */}
        <form
          onSubmit={handleLinkSubmit}
          className="rounded-lg bg-wash p-3 space-y-2"
        >
          <div className="relative">
            <Link2
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-hint"
              aria-hidden="true"
            />
            <input
              type="text"
              required
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              aria-label="Link"
              placeholder="Paste a link"
              className="w-full rounded-xl border border-line bg-surface py-2 pl-9 pr-3 text-xs outline-none focus:border-accent"
            />
          </div>

          {linkUrl.trim() && (
            <>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <input
              type="text"
              value={linkTitle}
              onChange={(e) => setLinkTitle(e.target.value)}
              placeholder="Title"
              className="rounded-xl border border-line bg-surface px-3 py-2 text-xs outline-none focus:border-accent"
            />
            <select
              aria-label="Link category"
              value={linkTag}
              onChange={(e) => setLinkTag(e.target.value as SharedLinkTag)}
              className="rounded-xl border border-line bg-surface px-2.5 py-2 text-xs font-semibold text-ink outline-none focus:border-accent"
            >
              <option value="reel">Reel</option>
              <option value="food">Food</option>
              <option value="guide">Guide</option>
              <option value="booking">Booking</option>
              <option value="other">Other</option>
            </select>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={linkNote}
              onChange={(e) => setLinkNote(e.target.value)}
              placeholder="Note"
              className="flex-1 rounded-xl border border-line bg-surface px-3 py-2 text-xs outline-none focus:border-accent"
            />
            <button
              type="submit"
              className="rounded-xl bg-accent px-3.5 py-2 text-xs font-bold text-on-accent hover:bg-ink"
            >
              Add
            </button>
          </div>
            </>
          )}
        </form>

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
                  icon={Trash2}
                  label={`Remove ${link.title}`}
                  onClick={() => onRemoveLink(link)}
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

      {/* ADD FLIGHT MODAL */}
      <ModalSheet
        open={flightModalOpen}
        onClose={() => setFlightModalOpen(false)}
        title="Add a flight"
      >
        <form onSubmit={handleFlightSubmit} className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-ink">
                Leg
              </label>
              <select
                value={fltLabel}
                onChange={(e) => setFltLabel(e.target.value)}
                className="w-full rounded-xl border border-line bg-wash px-3 py-2 text-sm outline-none focus:border-accent focus:bg-surface"
              >
                <option value="Outbound">Outbound</option>
                <option value="Return">Return</option>
                <option value="Connecting">Connecting</option>
                <option value="Domestic">Domestic</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-ink">
                Date
              </label>
              <input
                type="date"
                required
                value={fltDate}
                onChange={(e) => setFltDate(e.target.value)}
                className="w-full rounded-xl border border-line bg-wash px-3 py-2 text-sm outline-none focus:border-accent focus:bg-surface"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-ink">
                Airline
              </label>
              <input
                type="text"
                required
                value={fltAirline}
                onChange={(e) => setFltAirline(e.target.value)}
                placeholder="Cebu Pacific"
                className="w-full rounded-xl border border-line bg-wash px-3 py-2 text-sm outline-none focus:border-accent focus:bg-surface"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-ink">
                Number
              </label>
              <input
                type="text"
                value={fltNumber}
                onChange={(e) => setFltNumber(e.target.value)}
                placeholder="5J 5054"
                className="w-full rounded-xl border border-line bg-wash px-3 py-2 text-sm outline-none focus:border-accent focus:bg-surface"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-ink">
                From
              </label>
              <input
                type="text"
                required
                maxLength={5}
                value={fltFrom}
                onChange={(e) => setFltFrom(e.target.value)}
                placeholder="MNL"
                className="w-full rounded-xl border border-line bg-wash px-3 py-2 text-sm outline-none focus:border-accent focus:bg-surface"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-ink">
                To
              </label>
              <input
                type="text"
                required
                maxLength={5}
                value={fltTo}
                onChange={(e) => setFltTo(e.target.value)}
                placeholder="NRT"
                className="w-full rounded-xl border border-line bg-wash px-3 py-2 text-sm outline-none focus:border-accent focus:bg-surface"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-ink">
                Departure
              </label>
              <input
                type="time"
                value={fltDepart}
                onChange={(e) => setFltDepart(e.target.value)}
                className="w-full rounded-xl border border-line bg-wash px-3 py-2 text-sm tabular-nums outline-none focus:border-accent focus:bg-surface"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-ink">
                Arrival
              </label>
              <input
                type="time"
                value={fltArrive}
                onChange={(e) => setFltArrive(e.target.value)}
                className="w-full rounded-xl border border-line bg-wash px-3 py-2 text-sm tabular-nums outline-none focus:border-accent focus:bg-surface"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-ink">
                Booking code
              </label>
              <input
                type="text"
                value={fltRef}
                onChange={(e) => setFltRef(e.target.value)}
                className="w-full rounded-xl border border-line bg-wash px-3 py-2 text-sm outline-none focus:border-accent focus:bg-surface"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-ink">
                Terminal
              </label>
              <input
                type="text"
                value={fltTerminal}
                onChange={(e) => setFltTerminal(e.target.value)}
                placeholder="T3 to T2"
                className="w-full rounded-xl border border-line bg-wash px-3 py-2 text-sm outline-none focus:border-accent focus:bg-surface"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-ink">
              Notes
            </label>
            <textarea
              rows={2}
              value={fltNotes}
              onChange={(e) => setFltNotes(e.target.value)}
              className="w-full rounded-xl border border-line bg-wash px-3 py-2 text-sm outline-none focus:border-accent focus:bg-surface"
            />
          </div>

          <button
            type="submit"
            className="w-full rounded-xl bg-accent py-2.5 text-sm font-semibold text-on-accent hover:bg-ink"
          >
            Save
          </button>
        </form>
      </ModalSheet>
    </div>
  );
}
