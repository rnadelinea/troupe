"use client";

import { useState } from "react";
import {
  Check,
  Clapperboard,
  Copy,
  ExternalLink,
  Film,
  Link2,
  Plane,
  Plus,
  StickyNote,
  Trash2,
} from "lucide-react";
import {
  ChecklistSection,
  isChecklistEntryComplete,
} from "@/components/ChecklistSection";
import { ImageAttachmentsPanel } from "@/components/ImageAttachmentsPanel";
import { ModalSheet } from "@/components/ModalSheet";
import { toEmbed } from "@/lib/reels";
import { formatDayShortDate, formatRelativeTime } from "@/lib/trip-helpers";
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

const LINK_TAG_META: Record<
  SharedLinkTag,
  { label: string; style: string }
> = {
  reel: {
    label: "Reel / Video",
    style: "bg-pink-50 text-pink-700 border-pink-200/70",
  },
  food: {
    label: "Food Inspo",
    style: "bg-rose-50 text-rose-700 border-rose-200/70",
  },
  guide: {
    label: "Guide / Info",
    style: "bg-teal-50 text-teal-800 border-teal-200/70",
  },
  booking: {
    label: "Booking",
    style: "bg-indigo-50 text-indigo-700 border-indigo-200/70",
  },
  other: {
    label: "Link",
    style: "bg-slate-100 text-slate-700 border-slate-200",
  },
};

function detectPlatform(url: string): { name: string; pill: string } {
  const lower = url.toLowerCase();
  if (lower.includes("instagram.com") || lower.includes("instagr.am")) {
    return { name: "Instagram", pill: "bg-fuchsia-50 text-fuchsia-700" };
  }
  if (lower.includes("tiktok.com")) {
    return { name: "TikTok", pill: "bg-slate-900 text-white" };
  }
  if (lower.includes("youtube.com") || lower.includes("youtu.be")) {
    return { name: "YouTube", pill: "bg-red-50 text-red-700" };
  }
  if (lower.includes("klook.com")) {
    return { name: "Klook", pill: "bg-orange-50 text-[#ff5b00]" };
  }
  if (lower.includes("reddit.com")) {
    return { name: "Reddit", pill: "bg-orange-50 text-orange-700" };
  }
  if (lower.includes("google.com/maps") || lower.includes("maps.app.goo.gl")) {
    return { name: "Google Maps", pill: "bg-emerald-50 text-emerald-700" };
  }
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    return { name: host, pill: "bg-slate-100 text-slate-600" };
  } catch {
    return { name: "Web", pill: "bg-slate-100 text-slate-600" };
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
    return `${detectPlatform(url).name} Link`;
  } catch {
    return "Shared Link";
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
    const detected = detectPlatform(normalizedUrl);
    const autoTag: SharedLinkTag =
      detected.name === "Instagram" ||
      detected.name === "TikTok" ||
      detected.name === "YouTube"
        ? linkTag
        : linkTag;

    const link: SharedLink = {
      id: `lnk-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      url: normalizedUrl,
      title: linkTitle.trim() || inferTitleFromUrl(normalizedUrl),
      tag: autoTag,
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
    <div className="space-y-4 pb-24 lg:grid lg:grid-cols-2 lg:items-start lg:gap-5 lg:space-y-0 lg:pb-8">
      {/* LEFT COLUMN: FLIGHTS + SHARED NOTES & CHECKLIST */}
      <div className="space-y-4">
        {/* FLIGHTS CARD */}
        <section className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
                <Plane className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Flight Details ({details.flights.length})
                </h2>
                <p className="text-[11px] text-slate-500">
                  Flight numbers, PNRs, terminals &amp; baggage notes
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setFlightModalOpen(true)}
              className="inline-flex items-center gap-1 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-800"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add Flight</span>
            </button>
          </div>

          {details.flights.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-xs text-slate-400">
              No flights logged yet. Add outbound/return flights so everyone has the PNR &amp; terminal handy.
            </div>
          ) : (
            <div className="space-y-2.5">
              {details.flights.map((flt) => (
                <article
                  key={flt.id}
                  className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-md bg-sky-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-sky-800">
                        {flt.label}
                      </span>
                      <span className="text-xs font-bold text-slate-900">
                        {flt.airline}{" "}
                        {flt.flightNumber && (
                          <span className="text-teal-700">{flt.flightNumber}</span>
                        )}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveFlight(flt)}
                      aria-label={`Remove ${flt.airline} ${flt.flightNumber}`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  {/* Route + Times */}
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 border border-slate-200/70 tabular-nums">
                    <div>
                      <p className="text-base font-extrabold text-slate-900">
                        {flt.fromCode} → {flt.toCode}
                      </p>
                      <p className="text-[11px] font-medium text-slate-500">
                        {formatDayShortDate(flt.date)} · {flt.departTime} –{" "}
                        {flt.arriveTime}
                      </p>
                    </div>

                    {flt.bookingRef && (
                      <button
                        type="button"
                        onClick={() => handleCopyRef(flt.id, flt.bookingRef!)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-teal-50 hover:border-teal-300"
                        title="Copy booking reference"
                      >
                        <span>PNR: {flt.bookingRef}</span>
                        {copiedRefId === flt.id ? (
                          <Check className="h-3 w-3 text-teal-700" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3 w-3 text-slate-400" aria-hidden="true" />
                        )}
                      </button>
                    )}
                  </div>

                  {flt.terminal && (
                    <p className="text-[11px] font-semibold text-slate-600">
                      Terminal: {flt.terminal}
                    </p>
                  )}
                  {flt.notes && (
                    <p className="text-xs text-slate-600">{flt.notes}</p>
                  )}

                  <div className="pt-1">
                    <ImageAttachmentsPanel
                      tripId={trip.id}
                      firebaseUid={firebaseUid}
                      currentUserId={currentUserId}
                      attachments={flt.attachments ?? []}
                      compact
                      uploadButtonLabel="Boarding Pass / Booking"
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
          <div className="border-t border-slate-100 pt-3">
            <ImageAttachmentsPanel
              tripId={trip.id}
              firebaseUid={firebaseUid}
              currentUserId={currentUserId}
              attachments={details.bookingScreenshots ?? []}
              searchCity={trip.days[0]?.city}
              enableWebSearch
              title="Hotel & Booking Screenshots"
              uploadButtonLabel="Upload Booking"
              placeholderLabel="Label (e.g., Hotel Voucher, JR Pass, Insurance)"
              onChange={(next, addedLabel) =>
                onUpdateBookingScreenshots(next, addedLabel)
              }
            />
          </div>
        </section>

        {/* SHARED TRIP NOTES & CHECKLIST CARD */}
        <section className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                <StickyNote className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Shared Notes &amp; Checklist
                </h2>
                <p className="text-[11px] text-slate-500">
                  Reminders, luggage plans, visa &amp; eSIM notes
                </p>
              </div>
            </div>
            {notesDirty && (
              <button
                type="button"
                onClick={() => {
                  onUpdateGeneralNotes(notesDraft);
                  setNotesDirty(false);
                }}
                className="rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-800"
              >
                Save Notes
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
            placeholder="Write shared notes for the group (e.g., cash reminders, hotel rules, Wi-Fi info)..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-800 outline-none focus:border-teal-600 focus:bg-white"
          />

          {/* Pre-Trip Checklist (Multi-Assignee) */}
          <div className="space-y-2 border-t border-slate-100 pt-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-700">
                Pre-Trip Checklist (
                {details.checklist.filter(isChecklistEntryComplete).length}/
                {details.checklist.length} done)
              </p>
              <span className="text-[10px] font-medium text-slate-400">
                Tap a person chip to mark done
              </span>
            </div>

            <ChecklistSection
              items={details.checklist}
              members={trip.members}
              currentUserId={currentUserId}
              placeholder="Add reminder (e.g., Exchange PHP to JPY)..."
              onChange={onUpdateChecklist}
            />
          </div>
        </section>
      </div>

      {/* RIGHT COLUMN: SHARED LINKS & REELS DUMP */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs space-y-3.5">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-fuchsia-50 text-fuchsia-700">
            <Film className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Shared Links &amp; Reels ({details.links.length})
            </h2>
            <p className="text-[11px] text-slate-500">
              Dump Instagram Reels, TikToks, YouTube vlogs &amp; guides in one place
            </p>
          </div>
        </div>

        {/* Quick Dump Form */}
        <form
          onSubmit={handleLinkSubmit}
          className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3 space-y-2"
        >
          <div className="relative">
            <Link2
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="text"
              required
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="Paste Reel, TikTok, YouTube, or blog URL..."
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs outline-none focus:border-teal-600"
            />
          </div>

          <div className="grid grid-cols-[1fr_auto] gap-2">
            <input
              type="text"
              value={linkTitle}
              onChange={(e) => setLinkTitle(e.target.value)}
              placeholder="Short title (optional — auto-fills from link)"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-teal-600"
            />
            <select
              aria-label="Link category"
              value={linkTag}
              onChange={(e) => setLinkTag(e.target.value as SharedLinkTag)}
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-teal-600"
            >
              <option value="reel">Reel / Video</option>
              <option value="food">Food Inspo</option>
              <option value="guide">Guide / Info</option>
              <option value="booking">Booking</option>
              <option value="other">Other</option>
            </select>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={linkNote}
              onChange={(e) => setLinkNote(e.target.value)}
              placeholder="Quick note for companions (optional)..."
              className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-teal-600"
            />
            <button
              type="submit"
              className="rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-teal-800"
            >
              Share
            </button>
          </div>
        </form>

        {/* Filter Pills */}
        <div className="day-strip-scroller gap-1.5 pb-0.5">
          {(
            [
              { id: "all", label: `All (${details.links.length})` },
              { id: "reel", label: "Reels / Videos" },
              { id: "food", label: "Food" },
              { id: "guide", label: "Guides" },
              { id: "booking", label: "Bookings" },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setLinkFilter(f.id)}
              className={`day-strip-item rounded-full px-3 py-1 text-[11px] font-bold transition ${
                linkFilter === f.id
                  ? "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* Shared Links Feed */}
        <div className="space-y-2.5">
          {filteredLinks.map((link) => {
            const platform = detectPlatform(link.url);
            const tagMeta = LINK_TAG_META[link.tag];
            const actor = getMember(link.addedBy);

            return (
              <article
                key={link.id}
                className="rounded-xl border border-slate-200/85 bg-white p-3 shadow-2xs space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${platform.pill}`}
                    >
                      {platform.name}
                    </span>
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${tagMeta.style}`}
                    >
                      {tagMeta.label}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveLink(link)}
                    aria-label={`Remove link ${link.title}`}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                <div>
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noreferrer"
                    className="group inline-flex items-start gap-1 text-sm font-bold text-slate-900 hover:text-teal-700"
                  >
                    <span>{link.title}</span>
                    <ExternalLink
                      className="mt-1 h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-teal-700"
                      aria-hidden="true"
                    />
                  </a>
                  <p className="mt-0.5 truncate text-[11px] text-slate-400">
                    {link.url}
                  </p>
                  {toEmbed(link.url) && (
                    <button
                      type="button"
                      onClick={() => onOpenReels(link.url)}
                      className="mt-1.5 inline-flex items-center gap-1 rounded-lg bg-teal-50 px-2.5 py-1.5 text-xs font-bold text-teal-800 hover:bg-teal-100"
                    >
                      <Clapperboard className="h-3.5 w-3.5" aria-hidden="true" />
                      Play here
                    </button>
                  )}
                </div>

                {link.note && (
                  <p className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600">
                    {link.note}
                  </p>
                )}

                <div className="flex items-center justify-between text-[10px] text-slate-400">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      style={{ backgroundColor: actor?.color ?? "#64748b" }}
                      className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[8px] font-bold text-white"
                    >
                      {actor?.initials ?? "??"}
                    </span>
                    <span>
                      Shared by <strong className="text-slate-600">{actor?.name ?? "Companion"}</strong>
                    </span>
                  </span>
                  <span>{formatRelativeTime(link.addedAt)}</span>
                </div>
              </article>
            );
          })}

          {filteredLinks.length === 0 && (
            <p className="py-8 text-center text-xs text-slate-400">
              No links shared in this category yet. Paste an Instagram Reel or TikTok above!
            </p>
          )}
        </div>
      </section>

      {/* ADD FLIGHT MODAL */}
      <ModalSheet
        open={flightModalOpen}
        onClose={() => setFlightModalOpen(false)}
        title="Add Flight Details"
        subtitle="Log flight number, airports, times, and booking reference for the group"
      >
        <form onSubmit={handleFlightSubmit} className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Leg
              </label>
              <select
                value={fltLabel}
                onChange={(e) => setFltLabel(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-teal-600 focus:bg-white"
              >
                <option value="Outbound">Outbound</option>
                <option value="Return">Return</option>
                <option value="Connecting">Connecting</option>
                <option value="Domestic">Domestic</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Date
              </label>
              <input
                type="date"
                required
                value={fltDate}
                onChange={(e) => setFltDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-teal-600 focus:bg-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Airline
              </label>
              <input
                type="text"
                required
                value={fltAirline}
                onChange={(e) => setFltAirline(e.target.value)}
                placeholder="e.g., Cebu Pacific"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-teal-600 focus:bg-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Flight No.
              </label>
              <input
                type="text"
                value={fltNumber}
                onChange={(e) => setFltNumber(e.target.value)}
                placeholder="e.g., 5J 5054"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm uppercase outline-none focus:border-teal-600 focus:bg-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                From (Airport Code)
              </label>
              <input
                type="text"
                required
                maxLength={5}
                value={fltFrom}
                onChange={(e) => setFltFrom(e.target.value)}
                placeholder="MNL"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm uppercase outline-none focus:border-teal-600 focus:bg-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                To (Airport Code)
              </label>
              <input
                type="text"
                required
                maxLength={5}
                value={fltTo}
                onChange={(e) => setFltTo(e.target.value)}
                placeholder="NRT"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm uppercase outline-none focus:border-teal-600 focus:bg-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Departure
              </label>
              <input
                type="time"
                value={fltDepart}
                onChange={(e) => setFltDepart(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm tabular-nums outline-none focus:border-teal-600 focus:bg-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Arrival
              </label>
              <input
                type="time"
                value={fltArrive}
                onChange={(e) => setFltArrive(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm tabular-nums outline-none focus:border-teal-600 focus:bg-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Booking Ref / PNR
              </label>
              <input
                type="text"
                value={fltRef}
                onChange={(e) => setFltRef(e.target.value)}
                placeholder="e.g., 8K4M9P"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm uppercase outline-none focus:border-teal-600 focus:bg-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Terminal
              </label>
              <input
                type="text"
                value={fltTerminal}
                onChange={(e) => setFltTerminal(e.target.value)}
                placeholder="e.g., NAIA T3 → NRT T2"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-teal-600 focus:bg-white"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Notes (baggage, seat numbers, meet-up)
            </label>
            <textarea
              rows={2}
              value={fltNotes}
              onChange={(e) => setFltNotes(e.target.value)}
              placeholder="20kg check-in, meet at gate 2 hrs before boarding..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-teal-600 focus:bg-white"
            />
          </div>

          <button
            type="submit"
            className="w-full rounded-xl bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
          >
            Save Flight
          </button>
        </form>
      </ModalSheet>
    </div>
  );
}
