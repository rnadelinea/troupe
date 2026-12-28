"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Dots } from "@/components/Dots";
import { Download } from "@/components/icons";
import { ModalSheet } from "@/components/ModalSheet";
import { FilterBar } from "@/components/Shell";
import { formatHome, getBudgetPhpPerPerson } from "@/lib/currency";
import { downloadBlob } from "@/lib/download";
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
import { getTripImageDataUrl } from "@/lib/image-store";
import { copyTextToClipboard } from "@/lib/invite";
import { writeTripFile } from "@/lib/trip-import";
import { downloadTripSummaryPdf } from "@/lib/export-pdf";
import { rideFacts, rideRoute, type RideMode } from "@/lib/ride";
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

export type ExportTab = "images" | "pdf" | "calendar" | "chat" | "file";

interface ExportShareModalProps {
  open: boolean;
  onClose: () => void;
  trip: Trip;
  rates: ExchangeRatesState;
  initialTab?: ExportTab;
  onExportDone?: (message: string) => void;
}

const FORMATS = [
  { id: "images" as const, label: "Image" },
  { id: "pdf" as const, label: "PDF" },
  { id: "calendar" as const, label: "Calendar" },
  { id: "chat" as const, label: "Chat" },
  { id: "file" as const, label: "Trip file" },
];

const RIDE_EMOJI: Record<RideMode, string> = {
  rail: "🚆", bus: "🚌", car: "🚗", walk: "🚶", ferry: "⛴️", fly: "✈️",
};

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
  const [error, setError] = useState<string | null>(null);
  const [copiedChat, setCopiedChat] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
  }, []);

  const allChecklist = collectTripChecklist(trip);
  const showChecklist = includeChecklist && allChecklist.length > 0;

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setError(null);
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
    void drawn.then(
      (urls) => {
        if (!stale) {
          setError(null);
          setPreview(urls);
        }
      },
      () => {
        if (!stale) {
          setPreview([]);
          setError("Couldn’t render the preview. Try again.");
        }
      }
    );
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
    setError(null);
    try {
      for (const day of trip.days) {
        downloadDataUrl(await renderDayImage(trip, day, rates, exportOpts), dayName(day));
        // Browsers drop downloads that start all at once
        await new Promise((next) => setTimeout(next, 220));
      }
      onExportDone?.(`Saved ${trip.days.length} images`);
    } catch {
      setError("Couldn’t save all day images. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDownloadPdf() {
    setBusy(true);
    setError(null);
    try {
      const filename = await downloadTripSummaryPdf(trip, rates, exportOpts);
      onExportDone?.(`Downloaded ${filename}`);
    } catch {
      setError("Couldn’t create the PDF. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveTripFile() {
    setBusy(true);
    setError(null);
    try {
      const { text, missing } = await writeTripFile(trip, (photo) =>
        getTripImageDataUrl(trip.id, photo.id, photo.localDataUrl, photo.cloud)
      );
      const filename = `${trip.title.replace(/[^\w-]+/g, "-").replace(/^-|-$/g, "") || "trip"}.json`;
      downloadBlob(new Blob([text], { type: "application/json" }), filename);
      onExportDone?.(missing ? `Saved without ${missing} photo${missing > 1 ? "s" : ""}` : "Saved trip file");
    } catch {
      setError("Couldn’t save the trip file. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const travelerCount = Math.max(1, trip.members.length);
  const metrics = computeTripMetrics(trip, rates.toPhp);
  const chatSummaryText = (() => {
    const lines: string[] = [`🗺️ ${trip.title}`];
    lines.push(
      [
        trip.startDate === trip.endDate
          ? formatDayShortDate(trip.startDate)
          : `${formatDayShortDate(trip.startDate)} – ${formatDayShortDate(trip.endDate)}`,
        includeBudget && metrics.phpPerPerson > 0
          ? `${formatHome(metrics.phpPerPerson, rates)} per person`
          : "",
      ]
        .filter(Boolean)
        .join(" · ")
    );

    if (includeFlights && trip.details?.flights?.length) {
      lines.push("", "✈️ Flights");
      for (const f of trip.details.flights) {
        lines.push(
          `• ${formatDayShortDate(f.date)} · ${f.fromCode} → ${f.toCode}`,
          `  ${f.departTime}–${f.arriveTime} · ${f.flightNumber || f.airline}`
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
        `📍 ${formatDayWeekday(day.date)}, ${formatDayShortDate(day.date)}${day.city ? ` · ${day.city}` : ""}${day.transferToCity ? ` → ${day.transferToCity}` : ""}`
      );
      if (items.length === 0) lines.push("Nothing planned yet");
      for (const it of items) {
        const php = getBudgetPhpPerPerson(
          getEffectiveField(it.budget),
          travelerCount,
          rates.toPhp
        );
        const ride = rideFacts(it);
        if (ride) {
          const service = ride.from && ride.to ? ride.service : "";
          lines.push(
            `${RIDE_EMOJI[ride.mode]} ${ride.departs}–${ride.arrives} — ${rideRoute(ride)}${service ? ` · ${service}` : ""}${includeBudget && php > 0 ? ` · ${formatHome(php, rates)}` : ""}`
          );
        } else lines.push(
          `• ${it.isAllDay ? "All day" : formatMinutesToTime(it.startMinutes)} — ${it.title}${includeBudget && php > 0 ? ` · ${formatHome(php, rates)}` : ""}`
        );
        if (includeNotes && it.notes?.trim()) lines.push(`  ↳ ${it.notes.trim().replace(/\s+/g, " ")}`);
      }
    }

    if (showChecklist) {
      lines.push(
        "",
        `📋 Checklist (${allChecklist.filter((c) => c.isComplete).length}/${allChecklist.length})`
      );
      for (const c of allChecklist) {
        lines.push(
          `${c.isComplete ? "☑" : "☐"} ${c.text}${c.assigneeSummary ? ` (${c.assigneeSummary})` : ""}`
        );
      }
    }

    return lines.join("\n");
  })();

  async function handleCopyChatSummary() {
    setError(null);
    const ok = await copyTextToClipboard(chatSummaryText);
    if (!ok) {
      setError("Couldn’t copy automatically. Select the text above and copy it.");
      return;
    }
    setCopiedChat(true);
    onExportDone?.("Copied trip summary for group chat");
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedChat(false), 2200);
  }

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title="Export and share"
      cover={
        <FilterBar
          label="Export format"
          options={FORMATS}
          value={tab}
          onChange={(next) => {
            if (next !== tab) setPreview([]);
            setError(null);
            setTab(next);
          }}
        />
      }
      footer={
        <>
          {tab === "images" && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDownloadAllDays()}
                className="secondary flex-1"
              >
                <span>Save every day</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadImage}
                className="primary flex-1"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>
                  Save image
                </span>
              </button>
            </>
          )}
          {tab === "pdf" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDownloadPdf()}
              className="primary flex-1"
            >
              {busy ? (
                <Dots />
              ) : (
                <Download className="h-4 w-4" aria-hidden="true" />
              )}
              <span>Download PDF</span>
            </button>
          )}
          {tab === "calendar" && (
            <button
              type="button"
              onClick={() => {
                downloadTripCalendar(trip, { includeNotes, includeFlights });
                onExportDone?.("Saved calendar file");
              }}
              className="primary flex-1"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Download calendar</span>
            </button>
          )}
          {tab === "file" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSaveTripFile()}
              className="primary flex-1"
            >
              {busy ? (
                <Dots />
              ) : (
                <Download className="h-4 w-4" aria-hidden="true" />
              )}
              <span>Save trip file</span>
            </button>
          )}
          {tab === "chat" && (
            <button
              type="button"
              onClick={() => void handleCopyChatSummary()}
              className="primary flex-1"
            >
              {copiedChat ? (
                <Check className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4" aria-hidden="true" />
              )}
              <span>
                {copiedChat
                  ? "Copied"
                  : "Copy message"}
              </span>
            </button>
          )}
        </>
      }
    >
      <div className="space-y-1.5">
        {/* Shared Content Toggles */}
        {tab !== "file" && (
          <div className="slip slip-pairs">
            {tab !== "calendar" && (
              <label className="sheet-setting">
                Budget
                <input
                  type="checkbox"
                  role="switch"
                  checked={includeBudget}
                  onChange={(e) => setIncludeBudget(e.target.checked)}
                  className="sheet-switch"
                />
              </label>
            )}
            <label className="sheet-setting">
              Notes
              <input
                type="checkbox"
                role="switch"
                checked={includeNotes}
                onChange={(e) => setIncludeNotes(e.target.checked)}
                className="sheet-switch"
              />
            </label>
            <label className="sheet-setting">
              Flights
              <input
                type="checkbox"
                role="switch"
                checked={includeFlights}
                onChange={(e) => setIncludeFlights(e.target.checked)}
                className="sheet-switch"
              />
            </label>
            {tab !== "calendar" && (
              <label className="sheet-setting">
                Checklist
                <input
                  type="checkbox"
                  role="switch"
                  checked={includeChecklist}
                  onChange={(e) => setIncludeChecklist(e.target.checked)}
                  className="sheet-switch"
                />
              </label>
            )}
          </div>
        )}

        {/* PHONE-FRIENDLY PNG GLANCE CARDS */}
        {tab === "images" && (
          <div className="space-y-2">
            <FilterBar
              label="What to save"
              options={[
                { id: "full", label: "Whole trip" },
                ...(showChecklist ? [{ id: "checklist", label: "Checklist" }] : []),
                ...trip.days.map((day) => ({
                  id: day.id,
                  label: formatDayShortDate(day.date),
                })),
              ]}
              value={selectedCard}
              onChange={setSelectedCard}
            />

            <Preview pages={preview} />

          </div>
        )}

        {/* PRINTABLE / OFFLINE PDF SUMMARY */}
        {tab === "pdf" && (
          <div className="space-y-2">
            <Preview pages={preview} />
          </div>
        )}

        {/* CALENDAR FILE */}
        {tab === "calendar" && (
          <div className="space-y-2">
            <p className="text-sm text-muted">
              Export again if the plan changes.
            </p>
          </div>
        )}

        {tab === "file" && (
          <p className="text-sm text-muted">
            The whole trip with its photos, to import on another account. Anyone with the file can read it.
          </p>
        )}

        {/* COPY FOR GROUP CHAT */}
        {tab === "chat" && (
          <div className="space-y-2">
            <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-wash p-3 font-sans text-sm leading-relaxed text-ink">
              {chatSummaryText}
            </pre>
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm font-medium text-danger">
            {error}
          </p>
        )}
      </div>
    </ModalSheet>
  );
}

function Preview({ pages }: { pages: string[] }) {
  return (
    <div className="h-[46dvh] space-y-3 overflow-y-auto rounded-lg bg-wash p-2">
      {pages.map((src, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={i}
          src={src}
          alt={pages.length > 1 ? `Preview, page ${i + 1}` : "Preview"}
          className="mx-auto w-full max-w-[24rem]"
        />
      ))}
    </div>
  );
}
