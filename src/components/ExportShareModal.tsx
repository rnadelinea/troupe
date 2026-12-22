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
  const [slidesDownloaded, setSlidesDownloaded] = useState(false);
  const [copiedChat, setCopiedChat] = useState(false);

  const allQuickLinks = collectTripQuickLinks(trip);
  const allChecklist = collectTripChecklist(trip);
  const showLinksChecklistCard =
    (includeLinks && allQuickLinks.length > 0) ||
    (includeChecklist && allChecklist.length > 0);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setSlidesDownloaded(false);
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
      onExportDone?.("Image saved");
    } else if (selectedCard === "links-checklist") {
      triggerDataUrlDownload(previewDataUrl, `${trip.title}-links-checklist`);
      onExportDone?.("Image saved");
    } else {
      const day = trip.days.find((d) => d.id === selectedCard);
      const label = day
        ? `${trip.title}-day-${day.dayNumber}-${day.city}`
        : `${trip.title}-day`;
      triggerDataUrlDownload(previewDataUrl, label);
      onExportDone?.(
        "Image saved"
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
    onExportDone?.(`Saving ${trip.days.length} images`);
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
      await downloadGoogleSlidesDeck(trip, rates, exportOpts);
      setSlidesDownloaded(true);
      onExportDone?.("Slides saved");
    } finally {
      setBusy(false);
    }
  }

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
      title="Export and share"
    >
      <div className="space-y-4">
        {/* Format Tabs */}
        <div
          role="tablist"
          aria-label="Export format"
          className="flex rounded-xl bg-wash p-1"
        >
          {(
            [
              { id: "images", label: "Image", icon: ImageIcon },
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
                className={`troupe-tab flex flex-1 items-center justify-center gap-1 rounded-lg px-1.5 py-2 text-xs font-bold transition ${
                  active
                    ? "bg-surface text-accent"
                    : "text-muted hover:text-ink"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Shared Content Toggles */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
          {tab !== "calendar" && (
            <label className="inline-flex items-center gap-1.5 font-semibold text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={includeBudget}
                onChange={(e) => setIncludeBudget(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-accent"
              />
              <span>Budget</span>
            </label>
          )}
          <label className="inline-flex items-center gap-1.5 font-semibold text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={includeNotes}
              onChange={(e) => setIncludeNotes(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-accent"
            />
            <span>Notes</span>
          </label>
          <label className="inline-flex items-center gap-1.5 font-semibold text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={includeFlights}
              onChange={(e) => setIncludeFlights(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-accent"
            />
            <span>Flights</span>
          </label>
          {tab !== "calendar" && (
            <label className="inline-flex items-center gap-1.5 font-semibold text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={includeLinks}
                onChange={(e) => setIncludeLinks(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-accent"
              />
              <span>Links</span>
            </label>
          )}
          {tab !== "calendar" && (
            <label className="inline-flex items-center gap-1.5 font-semibold text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={includeChecklist}
                onChange={(e) => setIncludeChecklist(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-accent"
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
                className={`day-strip-item rounded-md border px-3 py-1.5 text-xs font-bold transition ${
                  selectedCard === "full"
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-surface text-ink hover:border-accent"
                }`}
              >
                Whole trip
              </button>
              {showLinksChecklistCard && (
                <button
                  type="button"
                  onClick={() => setSelectedCard("links-checklist")}
                  className={`day-strip-item rounded-md border px-3 py-1.5 text-xs font-bold transition ${
                    selectedCard === "links-checklist"
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-surface text-ink hover:border-accent"
                  }`}
                >
                  Links
                </button>
              )}
              {trip.days.map((day) => (
                <button
                  key={day.id}
                  type="button"
                  onClick={() => setSelectedCard(day.id)}
                  className={`day-strip-item rounded-md border px-3 py-1.5 text-xs font-bold transition ${
                    selectedCard === day.id
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-surface text-ink hover:border-accent"
                  }`}
                >
                  {formatDayShortDate(day.date)}
                </button>
              ))}
            </div>

            {/* Live High-Res Card Preview */}
            <div className="max-h-[21rem] overflow-y-auto rounded-2xl border border-line bg-wash p-2">
              {previewDataUrl ? (
                <img
                  src={previewDataUrl}
                  alt="Trip summary PNG card preview"
                  className="mx-auto w-full max-w-[22rem] rounded-xl"
                />
              ) : (
                <div className="py-16 text-center text-xs text-hint">
                  Loading…
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleDownloadCurrentPng}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent px-3.5 py-2.5 text-xs font-bold text-on-accent hover:bg-ink"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>
                  Save image
                </span>
              </button>
              <button
                type="button"
                onClick={handleDownloadAllDayPngs}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2.5 text-xs font-bold text-ink hover:bg-wash"
              >
                <ImageIcon className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                <span>Every day</span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 2: PRINTABLE / OFFLINE PDF SUMMARY */}
        {tab === "pdf" && (
          <div className="space-y-3.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDownloadPdf()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent py-3 text-xs font-bold text-on-accent hover:bg-ink disabled:opacity-60"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-4 w-4" aria-hidden="true" />
              )}
              <span>Download PDF</span>
            </button>
          </div>
        )}

        {/* TAB 3: GOOGLE SLIDES PRESENTATION DECK */}
        {tab === "slides" && (
          <div className="space-y-3.5">
            {slidesDownloaded && (
              <p className="text-sm text-muted">
                In Google Slides, choose <b>File</b>, then <b>Import slides</b>.
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDownloadSlides()}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-accent px-3.5 py-3 text-xs font-bold text-on-accent hover:bg-ink disabled:opacity-60"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="h-4 w-4" aria-hidden="true" />
                )}
                <span>Download slides</span>
              </button>
              <a
                href="https://slides.new"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center justify-center gap-1 rounded-xl border border-line bg-surface px-3 py-3 text-xs font-bold text-ink hover:bg-wash"
              >
                <span>Google Slides</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
          </div>
        )}
        {/* TAB 4: CALENDAR FILE */}
        {tab === "calendar" && (
          <div className="space-y-3">
            <p className="text-xs leading-relaxed text-muted">
              Export again if the plan changes.
            </p>
            <button
              type="button"
              onClick={() => {
                downloadTripCalendar(trip, { includeNotes, includeFlights });
                onExportDone?.("Saved calendar file");
              }}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent py-3 text-xs font-bold text-on-accent hover:bg-ink"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Download calendar</span>
            </button>
          </div>
        )}

        {/* TAB 5: COPY FOR GROUP CHAT */}
        {tab === "chat" && (
          <div className="space-y-3">
            <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-2xl border border-line bg-wash p-3.5 font-sans text-xs leading-relaxed text-ink">
              {chatSummaryText}
            </pre>
            <button
              type="button"
              onClick={handleCopyChatSummary}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent py-3 text-xs font-bold text-on-accent hover:bg-ink"
            >
              {copiedChat ? (
                <Check className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4" aria-hidden="true" />
              )}
              <span>
                {copiedChat
                  ? "Copied"
                  : "Copy"}
              </span>
            </button>
          </div>
        )}
      </div>
    </ModalSheet>
  );
}
