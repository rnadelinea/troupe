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
import { collectTripChecklist } from "@/lib/export-helpers";
import {
  downloadDataUrl,
  renderChecklistImage,
  renderDayImage,
  renderTripImage,
  renderTripPages,
  type ExportOptions,
} from "@/lib/export-image";
import { downloadTripSummaryPdf } from "@/lib/export-pdf";
import { downloadGoogleSlidesDeck } from "@/lib/export-slides";
import { formatMinutesToTime } from "@/lib/travel";
import {
  computeTripMetrics,
  formatDayShortDate,
  formatDayWeekday,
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
  const [selectedCard, setSelectedCard] = useState<string>("full"); // "full" | "checklist" | dayId
  const [includeBudget, setIncludeBudget] = useState(true);
  const [includeNotes, setIncludeNotes] = useState(true);
  const [includeFlights, setIncludeFlights] = useState(true);
  const [includeChecklist, setIncludeChecklist] = useState(true);

  const [preview, setPreview] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [slidesDownloaded, setSlidesDownloaded] = useState(false);
  const [copiedChat, setCopiedChat] = useState(false);

  const allChecklist = collectTripChecklist(trip);
  const showChecklist = includeChecklist && allChecklist.length > 0;

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setSlidesDownloaded(false);
  }, [open, initialTab]);

  // Keep selectedCard valid when switching trips or toggles
  useEffect(() => {
    if (selectedCard === "checklist" && !showChecklist) {
      setSelectedCard("full");
      return;
    }
    if (
      selectedCard !== "full" &&
      selectedCard !== "checklist" &&
      !trip.days.some((d) => d.id === selectedCard)
    ) {
      setSelectedCard("full");
    }
  }, [trip, selectedCard, showChecklist]);

  const exportOpts: ExportOptions = {
    includeBudget,
    includeNotes,
    includeFlights,
    includeChecklist,
  };

  // Shows exactly what will be saved
  useEffect(() => {
    if (!open || (tab !== "images" && tab !== "pdf")) return;
    let stale = false;
    const day = trip.days.find((d) => d.id === selectedCard);
    const drawn =
      tab === "pdf"
        ? renderTripPages(trip, rates, exportOpts).then((pages) =>
            pages.map((p) => p.canvas.toDataURL("image/jpeg", 0.8))
          )
        : (selectedCard === "checklist"
            ? renderChecklistImage(trip, rates, exportOpts)
            : day
              ? renderDayImage(trip, day, rates, exportOpts)
              : renderTripImage(trip, rates, exportOpts)
          ).then((url) => [url]);
    void drawn.then((urls) => {
      if (!stale) setPreview(urls);
    });
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    open,
    tab,
    selectedCard,
    includeBudget,
    includeNotes,
    includeFlights,
    includeChecklist,
    trip,
    rates,
  ]);

  const dayName = (day: Trip["days"][number]) =>
    `${trip.title}-${formatDayShortDate(day.date)}-${day.city}`;

  function handleDownloadImage() {
    if (!preview[0]) return;
    const day = trip.days.find((d) => d.id === selectedCard);
    downloadDataUrl(
      preview[0],
      day ? dayName(day) : selectedCard === "checklist" ? `${trip.title}-checklist` : trip.title
    );
    onExportDone?.("Image saved");
  }

  async function handleDownloadAllDays() {
    setBusy(true);
    try {
      for (const day of trip.days) {
        downloadDataUrl(await renderDayImage(trip, day, rates, exportOpts), dayName(day));
        // Browsers drop downloads that start all at once
        await new Promise((next) => setTimeout(next, 220));
      }
      onExportDone?.(`Saved ${trip.days.length} images`);
    } finally {
      setBusy(false);
    }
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
    const lines: string[] = [trip.title];
    lines.push(
      [
        `${formatDayShortDate(trip.startDate)} – ${formatDayShortDate(trip.endDate)}`,
        includeBudget && metrics.phpPerPerson > 0
          ? `${formatPhp(metrics.phpPerPerson)} per person`
          : "",
      ]
        .filter(Boolean)
        .join(" · ")
    );

    if (includeFlights && trip.details?.flights?.length) {
      lines.push("", "Flights");
      for (const f of trip.details.flights) {
        lines.push(
          `${formatDayShortDate(f.date)}, ${f.departTime}–${f.arriveTime}: ${f.fromCode} to ${f.toCode}, ${f.flightNumber || f.airline}${f.bookingRef ? ` (${f.bookingRef})` : ""}`
        );
      }
    }

    for (const day of trip.days) {
      const items = [
        ...getDayAllDayItems(trip, day.id),
        ...getSortedDayTimedItems(trip, day.id),
      ];
      lines.push(
        "",
        `${formatDayWeekday(day.date)}, ${formatDayShortDate(day.date)} · ${day.city}${day.transferToCity ? ` → ${day.transferToCity}` : ""}`
      );
      if (items.length === 0) lines.push("Nothing planned yet");
      for (const it of items) {
        const php = getBudgetPhpPerPerson(
          getEffectiveField(it.budget),
          travelerCount,
          rates.toPhp
        );
        lines.push(
          `${it.isAllDay ? "All day" : formatMinutesToTime(it.startMinutes)} ${it.title}${includeBudget && php > 0 ? ` (${formatPhp(php)})` : ""}`
        );
        if (includeNotes && it.notes?.trim()) lines.push(`   ${it.notes.trim()}`);
      }
    }

    if (showChecklist) {
      lines.push(
        "",
        `Checklist (${allChecklist.filter((c) => c.isComplete).length}/${allChecklist.length})`
      );
      for (const c of allChecklist) {
        lines.push(
          `${c.isComplete ? "✓" : "–"} ${c.text}${c.assigneeSummary ? ` (${c.assigneeSummary})` : ""}`
        );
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
                onClick={() => {
                  if (t.id !== tab) setPreview([]);
                  setTab(t.id);
                }}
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
              {showChecklist && (
                <button
                  type="button"
                  onClick={() => setSelectedCard("checklist")}
                  className={`day-strip-item rounded-md border px-3 py-1.5 text-xs font-bold transition ${
                    selectedCard === "checklist"
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-surface text-ink hover:border-accent"
                  }`}
                >
                  Checklist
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

            <Preview pages={preview} />

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleDownloadImage}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent px-3.5 py-2.5 text-xs font-bold text-on-accent hover:bg-ink"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>
                  Save image
                </span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDownloadAllDays()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2.5 text-xs font-bold text-ink hover:bg-wash"
              >
                <span>Save every day</span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 2: PRINTABLE / OFFLINE PDF SUMMARY */}
        {tab === "pdf" && (
          <div className="space-y-3">
            <Preview pages={preview} />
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

function Preview({ pages }: { pages: string[] }) {
  return (
    <div className="h-[46dvh] space-y-3 overflow-y-auto rounded-lg border border-line bg-wash p-3">
      {pages.map((src, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={i}
          src={src}
          alt={pages.length > 1 ? `Preview, page ${i + 1}` : "Preview"}
          className="mx-auto w-full max-w-[24rem] rounded-md shadow-sm"
        />
      ))}
    </div>
  );
}
