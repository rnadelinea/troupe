"use client";

import { useEffect, useState } from "react";
import {
  CalendarDays,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Loader2,
  MessageSquareText,
  Presentation,
  Sparkles,
} from "lucide-react";
import { ModalSheet } from "@/components/ModalSheet";
import { formatPhp, getBudgetPhpPerPerson } from "@/lib/currency";
import { downloadTripCalendar } from "@/lib/export-calendar";
import {
  collectTripChecklist,
  collectTripQuickLinks,
} from "@/lib/export-helpers";
import {
  renderDayGlancePng,
  renderFullTripGlancePng,
  renderLinksAndChecklistPng,
  triggerDataUrlDownload,
  type ExportOptions,
} from "@/lib/export-image";
import { downloadTripSummaryPdf } from "@/lib/export-pdf";
import { downloadGoogleSlidesDeck } from "@/lib/export-slides";
import { formatMinutesToTime } from "@/lib/travel";
import {
  computeTripMetrics,
  formatDayShortDate,
  getDayAllDayItems,
  getSortedDayTimedItems,
} from "@/lib/trip-helpers";
import {
  getEffectiveField,
  type ExchangeRatesState,
  type Trip,
} from "@/types/trip";

export type ExportTab = "images" | "pdf" | "slides" | "calendar" | "chat";

interface ExportShareModalProps {
  open: boolean;
  onClose: () => void;
  trip: Trip;
  rates: ExchangeRatesState;
  initialTab?: ExportTab;
  onExportDone?: (message: string) => void;
}

export function ExportShareModal({
  open,
  onClose,
  trip,
  rates,
  initialTab = "images",
  onExportDone,
}: ExportShareModalProps) {
  const [tab, setTab] = useState<ExportTab>(initialTab);
  const [selectedCard, setSelectedCard] = useState<string>("full"); // "full" | "links-checklist" | dayId
  const [includeBudget, setIncludeBudget] = useState(true);
  const [includeNotes, setIncludeNotes] = useState(true);
  const [includeFlights, setIncludeFlights] = useState(true);
  const [includeLinks, setIncludeLinks] = useState(true);
  const [includeChecklist, setIncludeChecklist] = useState(true);

  const [previewDataUrl, setPreviewDataUrl] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [slidesDownloaded, setSlidesDownloaded] = useState<string | null>(null);
  const [copiedChat, setCopiedChat] = useState(false);

  const allQuickLinks = collectTripQuickLinks(trip);
  const allChecklist = collectTripChecklist(trip);
  const showLinksChecklistCard =
    (includeLinks && allQuickLinks.length > 0) ||
    (includeChecklist && allChecklist.length > 0);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setSlidesDownloaded(null);
  }, [open, initialTab]);

  // Keep selectedCard valid when switching trips or toggles
  useEffect(() => {
    if (selectedCard === "links-checklist" && !showLinksChecklistCard) {
      setSelectedCard("full");
      return;
    }
    if (
      selectedCard !== "full" &&
      selectedCard !== "links-checklist" &&
      !trip.days.some((d) => d.id === selectedCard)
    ) {
      setSelectedCard("full");
    }
  }, [trip, selectedCard, showLinksChecklistCard]);

  // Live render PNG preview whenever Images tab is active
  useEffect(() => {
    if (!open || tab !== "images") return;
    const opts: ExportOptions = {
      includeBudget,
      includeNotes,
      includeFlights,
      includeLinks,
      includeChecklist,
    };

    if (selectedCard === "full") {
      setPreviewDataUrl(renderFullTripGlancePng(trip, rates, opts));
    } else if (selectedCard === "links-checklist") {
      setPreviewDataUrl(renderLinksAndChecklistPng(trip, opts));
    } else {
      const day = trip.days.find((d) => d.id === selectedCard) ?? trip.days[0];
      if (day) {
        setPreviewDataUrl(renderDayGlancePng(trip, day, rates, opts));
      }
    }
  }, [
    open,
    tab,
    selectedCard,
    includeBudget,
    includeNotes,
    includeFlights,
    includeLinks,
    includeChecklist,
    trip,
    rates,
  ]);

  const exportOpts: ExportOptions = {
    includeBudget,
    includeNotes,
    includeFlights,
    includeLinks,
    includeChecklist,
  };

  function handleDownloadCurrentPng() {
    if (!previewDataUrl) return;
    if (selectedCard === "full") {
      triggerDataUrlDownload(previewDataUrl, `${trip.title}-full-summary`);
      onExportDone?.("Saved Full Trip Summary PNG");
    } else if (selectedCard === "links-checklist") {
      triggerDataUrlDownload(previewDataUrl, `${trip.title}-links-checklist`);
      onExportDone?.("Saved Quick Links & Checklist PNG");
    } else {
      const day = trip.days.find((d) => d.id === selectedCard);
      const label = day
        ? `${trip.title}-day-${day.dayNumber}-${day.city}`
        : `${trip.title}-day`;
      triggerDataUrlDownload(previewDataUrl, label);
      onExportDone?.(
        `Saved Day ${day?.dayNumber ?? ""} Glance Card PNG`
      );
    }
  }

  function handleDownloadAllDayPngs() {
    trip.days.forEach((day, idx) => {
      setTimeout(() => {
        const url = renderDayGlancePng(trip, day, rates, exportOpts);
        triggerDataUrlDownload(
          url,
          `${trip.title}-day-${day.dayNumber}-${day.city}`
        );
      }, idx * 220);
    });
    onExportDone?.(`Downloading ${trip.days.length} Day Glance PNG cards`);
  }

  async function handleDownloadPdf() {
    setBusy(true);
    try {
      const filename = await downloadTripSummaryPdf(trip, rates, exportOpts);
      onExportDone?.(`Downloaded ${filename}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleDownloadSlides() {
    setBusy(true);
    try {
      const { filename, slideCount } = await downloadGoogleSlidesDeck(
        trip,
        rates,
        exportOpts
      );
      setSlidesDownloaded(`${filename} (${slideCount} slides)`);
      onExportDone?.(`Created ${slideCount}-slide Google Slides deck`);
    } finally {
      setBusy(false);
    }
  }

  const hasLogisticsSlide =
    (includeFlights && (trip.details?.flights?.length ?? 0) > 0) ||
    (includeNotes && Boolean(trip.details?.generalNotes?.trim())) ||
    (includeChecklist && allChecklist.length > 0);
  const hasInspoSlide =
    trip.savedPlaces.length > 0 || (includeLinks && allQuickLinks.length > 0);
  const estimatedSlides =
    2 +
    (hasLogisticsSlide ? 1 : 0) +
    trip.days.length +
    (hasInspoSlide ? 1 : 0);

  const travelerCount = Math.max(1, trip.members.length);
  const metrics = computeTripMetrics(trip, rates.toPhp);
  const chatSummaryText = (() => {
    const lines: string[] = [];
    lines.push(`✈️ ${trip.title}${trip.subtitle ? ` (${trip.subtitle})` : ""}`);
    lines.push(
      `📅 ${trip.startDate} → ${trip.endDate} · ${travelerCount} travelers`
    );
    if (includeBudget) {
      lines.push(
        `💰 Est. Budget: ${formatPhp(metrics.phpPerPerson)}/pax (${formatPhp(metrics.phpGroupTotal)} group)`
      );
    }

    if (includeFlights && trip.details?.flights?.length) {
      lines.push("");
      lines.push("🛫 FLIGHTS");
      for (const f of trip.details.flights) {
        lines.push(
          `• ${f.label}: ${f.airline} ${f.flightNumber} (${f.fromCode}→${f.toCode}) ${formatDayShortDate(f.date)} ${f.departTime}-${f.arriveTime}${f.bookingRef ? ` · PNR: ${f.bookingRef}` : ""}`
        );
      }
    }

    for (const day of trip.days) {
      const dayItems = getSortedDayTimedItems(trip, day.id);
      const dayAllDay = getDayAllDayItems(trip, day.id);
      lines.push("");
      lines.push(
        `📍 DAY ${day.dayNumber} (${formatDayShortDate(day.date)}) — ${day.city}${day.transferToCity ? ` → ${day.transferToCity}` : ""}`
      );
      for (const ad of dayAllDay) {
        lines.push(`  ★ [All Day] ${ad.title}`);
        if (includeNotes && ad.notes?.trim()) {
          lines.push(`    ${ad.notes.trim()}`);
        }
      }
      if (dayItems.length === 0 && dayAllDay.length === 0) {
        lines.push("  (Open day — no stops scheduled yet)");
      }
      for (const it of dayItems) {
        const effB = getEffectiveField(it.budget);
        const phpVal = getBudgetPhpPerPerson(effB, travelerCount, rates.toPhp);
        lines.push(
          `  • ${formatMinutesToTime(it.startMinutes)} ${it.title}${includeBudget && phpVal > 0 ? ` (~${formatPhp(phpVal)}/pax)` : ""}`
        );
        if (includeNotes && it.notes?.trim()) {
          lines.push(`    ${it.notes.trim()}`);
        }
      }
    }

    if (includeChecklist && allChecklist.length > 0) {
      const doneCount = allChecklist.filter((c) => c.isComplete).length;
      lines.push("");
      lines.push(`✅ CHECKLIST (${doneCount}/${allChecklist.length})`);
      for (const c of allChecklist) {
        const mark = c.isComplete ? "☑️" : "⬜";
        const suffix = [c.context, c.assigneeSummary].filter(Boolean).join(" · ");
        lines.push(
          `• ${mark} ${c.text}${suffix ? ` (${suffix})` : ""}`
        );
      }
    }

    if (includeLinks && allQuickLinks.length > 0) {
      lines.push("");
      lines.push(`🔗 QUICK LINKS (${allQuickLinks.length})`);
      for (const lnk of allQuickLinks) {
        const ctx = lnk.context ? ` · ${lnk.context}` : "";
        lines.push(`• [${lnk.tag}] ${lnk.title}${ctx}`);
        lines.push(`  ${lnk.url}`);
        if (lnk.note) {
          lines.push(`  ${lnk.note}`);
        }
      }
    }

    return lines.join("\n");
  })();

  function handleCopyChatSummary() {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(chatSummaryText);
    }
    setCopiedChat(true);
    onExportDone?.("Copied trip summary for group chat");
    setTimeout(() => setCopiedChat(false), 2200);
  }

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title="Export Summary & Google Slides"
      subtitle="Save offline glanceable PNGs/PDF, copy for group chat, or generate a presentation deck"
    >
      <div className="space-y-4">
        {/* Format Tabs */}
        <div
          role="tablist"
          aria-label="Export format"
          className="flex rounded-xl bg-slate-100 p-1"
        >
          {(
            [
              { id: "images", label: "PNG", icon: ImageIcon },
              { id: "pdf", label: "PDF", icon: FileText },
              { id: "slides", label: "Slides", icon: Presentation },
              { id: "calendar", label: "Calendar", icon: CalendarDays },
              { id: "chat", label: "Chat", icon: MessageSquareText },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t.id)}
                className={`troupe-tab flex flex-1 items-center justify-center gap-1 rounded-lg px-1.5 py-2 text-[11px] font-bold transition ${
                  active
                    ? "bg-white text-teal-800 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Shared Content Toggles */}
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-2 text-xs">
          {tab !== "calendar" && (
            <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={includeBudget}
                onChange={(e) => setIncludeBudget(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-teal-700"
              />
              <span>PHP Budget</span>
            </label>
          )}
          <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={includeNotes}
              onChange={(e) => setIncludeNotes(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-teal-700"
            />
            <span>Notes</span>
          </label>
          <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={includeFlights}
              onChange={(e) => setIncludeFlights(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-teal-700"
            />
            <span>Flights</span>
          </label>
          {tab !== "calendar" && (
            <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={includeLinks}
                onChange={(e) => setIncludeLinks(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-teal-700"
              />
              <span>Quick Links</span>
            </label>
          )}
          {tab !== "calendar" && (
            <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={includeChecklist}
                onChange={(e) => setIncludeChecklist(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-teal-700"
              />
              <span>Checklist</span>
            </label>
          )}
        </div>

        {/* TAB 1: PHONE-FRIENDLY PNG GLANCE CARDS */}
        {tab === "images" && (
          <div className="space-y-3">
            <div className="day-strip-scroller gap-1.5 pb-1">
              <button
                type="button"
                onClick={() => setSelectedCard("full")}
                className={`day-strip-item rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                  selectedCard === "full"
                    ? "border-teal-700 bg-teal-700 text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:border-teal-400"
                }`}
              >
                Full Trip Glance
              </button>
              {showLinksChecklistCard && (
                <button
                  type="button"
                  onClick={() => setSelectedCard("links-checklist")}
                  className={`day-strip-item rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                    selectedCard === "links-checklist"
                      ? "border-teal-700 bg-teal-700 text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:border-teal-400"
                  }`}
                >
                  Links &amp; Checklist
                </button>
              )}
              {trip.days.map((day) => (
                <button
                  key={day.id}
                  type="button"
                  onClick={() => setSelectedCard(day.id)}
                  className={`day-strip-item rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                    selectedCard === day.id
                      ? "border-teal-700 bg-teal-700 text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:border-teal-400"
                  }`}
                >
                  Day {day.dayNumber} · {day.city}
                </button>
              ))}
            </div>

            {/* Live High-Res Card Preview */}
            <div className="max-h-[21rem] overflow-y-auto rounded-2xl border border-slate-200 bg-slate-100 p-2">
              {previewDataUrl ? (
                <img
                  src={previewDataUrl}
                  alt="Trip summary PNG card preview"
                  className="mx-auto w-full max-w-[22rem] rounded-xl shadow-sm"
                />
              ) : (
                <div className="py-16 text-center text-xs text-slate-400">
                  Rendering crisp 1080px card...
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleDownloadCurrentPng}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-teal-800"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>
                  Save{" "}
                  {selectedCard === "full"
                    ? "Full Summary PNG"
                    : selectedCard === "links-checklist"
                      ? "Links & Checklist PNG"
                      : `Day ${
                          trip.days.find((d) => d.id === selectedCard)
                            ?.dayNumber ?? ""
                        } PNG`}
                </span>
              </button>
              <button
                type="button"
                onClick={handleDownloadAllDayPngs}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                <ImageIcon className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                <span>All {trip.days.length} Days</span>
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              Tip: Save to your phone&apos;s photo gallery or lock screen so you can glance at times, PNRs &amp; transit offline.
            </p>
          </div>
        )}

        {/* TAB 2: PRINTABLE / OFFLINE PDF SUMMARY */}
        {tab === "pdf" && (
          <div className="space-y-3.5">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                  <FileText className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-sm font-bold text-slate-900">
                    {trip.title} — Offline Travel PDF
                  </p>
                  <p className="text-[11px] text-slate-500">
                    A4 crisp vector PDF · {formatDayShortDate(trip.startDate)} –{" "}
                    {formatDayShortDate(trip.endDate)}
                  </p>
                </div>
              </div>

              <ul className="space-y-1.5 pl-1 text-xs text-slate-600">
                <li className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-teal-700 shrink-0" aria-hidden="true" />
                  <span>
                    Trip header, companions &amp; PHP multi-currency budget summary
                  </span>
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-teal-700 shrink-0" aria-hidden="true" />
                  <span>
                    Flight details with PNRs &amp; terminals (
                    {trip.details?.flights?.length ?? 0} logged)
                  </span>
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-teal-700 shrink-0" aria-hidden="true" />
                  <span>
                    All {trip.days.length} days with times, addresses, travel connectors &amp; notes
                  </span>
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-teal-700 shrink-0" aria-hidden="true" />
                  <span>
                    Checklist ({includeChecklist ? `${allChecklist.length} tasks` : "hidden"}) &amp;
                    Quick Links ({includeLinks ? `${allQuickLinks.length} clickable links` : "hidden"})
                  </span>
                </li>
              </ul>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDownloadPdf()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 py-3 text-xs font-bold text-white shadow-xs hover:bg-teal-800 disabled:opacity-60"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-4 w-4" aria-hidden="true" />
              )}
              <span>Download Travel Summary PDF (.pdf)</span>
            </button>
          </div>
        )}

        {/* TAB 3: GOOGLE SLIDES PRESENTATION DECK */}
        {tab === "slides" && (
          <div className="space-y-3.5">
            <div className="rounded-2xl border border-amber-200/80 bg-amber-50/50 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
                    <Presentation className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      Google Slides Trip Deck ({estimatedSlides} Slides)
                    </p>
                    <p className="text-[11px] text-slate-600">
                      16:9 widescreen · 100% free ($0), zero OAuth setup needed
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[10px] font-bold text-amber-800 border border-amber-200">
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  Ready
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5 pt-1 text-[11px] text-slate-700">
                <div className="rounded-lg bg-white/90 px-2.5 py-1.5 border border-amber-200/60">
                  <strong>1. Cover Slide</strong> · Route &amp; crew
                </div>
                <div className="rounded-lg bg-white/90 px-2.5 py-1.5 border border-amber-200/60">
                  <strong>2. Budget (PHP)</strong> · FX &amp; totals
                </div>
                {hasLogisticsSlide && (
                  <div className="rounded-lg bg-white/90 px-2.5 py-1.5 border border-amber-200/60">
                    <strong>3. Flights &amp; Checklist</strong> · PNRs
                  </div>
                )}
                <div className="rounded-lg bg-white/90 px-2.5 py-1.5 border border-amber-200/60">
                  <strong>{trip.days.length} Day Slides</strong> · 1 slide/day
                </div>
                {hasInspoSlide && (
                  <div className="col-span-2 rounded-lg bg-white/90 px-2.5 py-1.5 border border-amber-200/60">
                    <strong>Final Slide</strong> · Saved Places &amp; clickable Reels/Links
                  </div>
                )}
              </div>
            </div>

            {slidesDownloaded && (
              <div className="rounded-xl border border-teal-200 bg-teal-50 p-3 text-xs text-teal-900 space-y-1.5">
                <p className="font-bold">
                  Downloaded {slidesDownloaded}!
                </p>
                <ol className="list-decimal space-y-1 pl-4 text-[11px] text-teal-800">
                  <li>
                    Open{" "}
                    <a
                      href="https://slides.new"
                      target="_blank"
                      rel="noreferrer"
                      className="font-bold underline"
                    >
                      Google Slides (slides.new)
                    </a>{" "}
                    or drag the file into Google Drive.
                  </li>
                  <li>
                    Click <strong>File → Import slides</strong> (or{" "}
                    <strong>Open with Google Slides</strong>) to edit &amp; share with your companions!
                  </li>
                </ol>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDownloadSlides()}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-teal-700 px-3.5 py-3 text-xs font-bold text-white shadow-xs hover:bg-teal-800 disabled:opacity-60"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="h-4 w-4" aria-hidden="true" />
                )}
                <span>Download for Google Slides (.pptx)</span>
              </button>
              <a
                href="https://slides.new"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                <span>Open Slides</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
          </div>
        )}
        {/* TAB 4: CALENDAR FILE */}
        {tab === "calendar" && (
          <div className="space-y-3">
            <p className="text-xs leading-relaxed text-slate-600">
              Adds every stop to your phone&apos;s calendar in the
              destination&apos;s time zone, with map links. A last train home
              comes with an alert 15 minutes before you need to leave. The file
              is a copy, so export again after the plan changes.
            </p>
            <button
              type="button"
              onClick={() => {
                downloadTripCalendar(trip, { includeNotes, includeFlights });
                onExportDone?.("Saved calendar file");
              }}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 py-3 text-xs font-bold text-white shadow-xs hover:bg-teal-800"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Download calendar (.ics)</span>
            </button>
          </div>
        )}

        {/* TAB 5: COPY FOR GROUP CHAT */}
        {tab === "chat" && (
          <div className="space-y-3">
            <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-2xl border border-slate-200 bg-slate-50 p-3.5 font-sans text-xs leading-relaxed text-slate-800">
              {chatSummaryText}
            </pre>
            <button
              type="button"
              onClick={handleCopyChatSummary}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 py-3 text-xs font-bold text-white shadow-xs hover:bg-teal-800"
            >
              {copiedChat ? (
                <Check className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4" aria-hidden="true" />
              )}
              <span>
                {copiedChat
                  ? "Copied for Chat!"
                  : "Copy for Messenger / WhatsApp / Viber"}
              </span>
            </button>
          </div>
        )}
      </div>
    </ModalSheet>
  );
}
