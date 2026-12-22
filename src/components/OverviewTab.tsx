"use client";

import { useEffect, useState } from "react";
import {
  Check,
  Clock,
  Copy,
  FileText,
  Image as ImageIcon,
  ListTree,
  Loader2,
  MapPin,
  Pencil,
  Presentation,
  RefreshCw,
  Table2,
  Ticket,
  TrainFront,
} from "lucide-react";
import {
  convertToPhp,
  formatCurrency,
  formatPhp,
  getBudgetPhpPerPerson,
} from "@/lib/currency";
import {
  fetchAutoCoverPhotoUrl,
  getTripImageDataUrl,
} from "@/lib/image-store";
import { formatDuration, formatMinutesToTime } from "@/lib/travel";
import {
  CATEGORY_STYLE,
  computeDayMetrics,
  computeTripMetrics,
  formatDayShortDate,
  getDayAllDayItems,
  getSortedDayTimedItems,
  resolveTravelSegment,
} from "@/lib/trip-helpers";
import {
  getEffectiveField,
  type CurrencyCode,
  type ExchangeRatesState,
  type ItineraryItem,
  type PlaceCategory,
  type Trip,
} from "@/types/trip";

interface OverviewTabProps {
  trip: Trip;
  rates: ExchangeRatesState;
  refreshingRates: boolean;
  onRefreshRates: () => void;
  onSelectItem: (item: ItineraryItem) => void;
  onOpenExport: (initialTab: "images" | "pdf" | "slides") => void;
}

function ItemThumbnail({
  trip,
  item,
  city,
  sizeClass = "h-14 w-14 rounded-xl",
}: {
  trip: Trip;
  item: ItineraryItem;
  city?: string;
  sizeClass?: string;
}) {
  const linkedPlace = item.savedPlaceId
    ? trip.savedPlaces.find((p) => p.id === item.savedPlaceId)
    : undefined;
  const primaryAtt =
    item.attachments?.[0] ?? linkedPlace?.attachments?.[0] ?? null;

  const [src, setSrc] = useState<string | null>(
    primaryAtt?.localDataUrl ?? null
  );

  useEffect(() => {
    let cancelled = false;

    async function resolve() {
      if (primaryAtt) {
        const url = await getTripImageDataUrl(
          trip.id,
          primaryAtt.id,
          primaryAtt.localDataUrl
        );
        if (!cancelled && url) {
          setSrc(url);
          return;
        }
      }
      const autoUrl = await fetchAutoCoverPhotoUrl(item.title, city);
      if (!cancelled) setSrc(autoUrl);
    }

    void resolve();
    return () => {
      cancelled = true;
    };
  }, [trip.id, primaryAtt, item.title, city]);

  return (
    <div
      className={`relative shrink-0 overflow-hidden border border-slate-200/80 bg-gradient-to-br from-teal-900/10 via-slate-100 to-amber-500/10 ${sizeClass}`}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={item.title}
          loading="lazy"
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-slate-400">
          <MapPin className="h-4 w-4 opacity-50" aria-hidden="true" />
        </div>
      )}
    </div>
  );
}

export function OverviewTab({
  trip,
  rates,
  refreshingRates,
  onRefreshRates,
  onSelectItem,
  onOpenExport,
}: OverviewTabProps) {
  const [viewMode, setViewMode] = useState<"timeline" | "table">("timeline");
  const [copiedChat, setCopiedChat] = useState(false);
  const travelerCount = Math.max(1, trip.members.length);
  const metrics = computeTripMetrics(trip, rates.toPhp);

  function handleCopyForGroupChat() {
    const lines: string[] = [];
    lines.push(`✈️ ${trip.title}${trip.subtitle ? ` (${trip.subtitle})` : ""}`);
    lines.push(
      `📅 ${trip.startDate} → ${trip.endDate} · ${trip.members.length} travelers`
    );
    lines.push(
      `💰 Est. Budget: ${formatPhp(metrics.phpPerPerson)}/pax (${formatPhp(metrics.phpGroupTotal)} group)`
    );

    if (trip.details?.flights?.length) {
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
      }
      if (dayItems.length === 0 && dayAllDay.length === 0) {
        lines.push("  (Open day — no stops scheduled yet)");
      }
      for (const it of dayItems) {
        const effB = getEffectiveField(it.budget);
        const phpVal = getBudgetPhpPerPerson(effB, travelerCount, rates.toPhp);
        lines.push(
          `  • ${formatMinutesToTime(it.startMinutes)} ${it.title}${phpVal > 0 ? ` (~${formatPhp(phpVal)}/pax)` : ""}`
        );
      }
    }

    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(lines.join("\n"));
    }
    setCopiedChat(true);
    setTimeout(() => setCopiedChat(false), 2200);
  }

  const currencyEntries = Object.entries(metrics.byCurrencyPerPerson).filter(
    ([, amt]) => (amt ?? 0) > 0
  ) as Array<[CurrencyCode, number]>;

  const categoryEntries = (
    Object.entries(metrics.byCategoryPhpPerPerson) as Array<
      [PlaceCategory, number]
    >
  ).filter(([, amt]) => amt > 0);

  return (
    <div className="space-y-4 pb-24 lg:pb-8">
      {/* KPI Summary Cards (Summarized in PHP) */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-2xl border border-teal-200/80 bg-teal-700 p-3.5 text-white shadow-xs">
          <p className="text-[10px] font-bold uppercase tracking-wider text-teal-100">
            Est. Budget / Pax
          </p>
          <p className="mt-1 text-xl font-extrabold tabular-nums">
            {formatPhp(metrics.phpPerPerson)}
          </p>
          <p className="mt-0.5 text-[11px] text-teal-100">
            Summarized in PHP
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-2xs">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Group Total ({travelerCount} pax)
          </p>
          <p className="mt-1 text-xl font-extrabold text-slate-900 tabular-nums">
            {formatPhp(metrics.phpGroupTotal)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Lightweight estimate
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-2xs">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Planned Stops
          </p>
          <p className="mt-1 text-xl font-extrabold text-slate-900 tabular-nums">
            {metrics.totalStops}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Across {trip.days.length} days
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-2xs">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Computed Transit
          </p>
          <p className="mt-1 text-xl font-extrabold text-slate-900 tabular-nums">
            {formatDuration(metrics.totalTravelMinutes)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Between timed stops
          </p>
        </div>
      </div>

      {/* Offline Glance Exports & Google Slides Bar */}
      <section className="rounded-2xl border border-teal-200/80 bg-gradient-to-r from-teal-50/90 via-white to-amber-50/60 p-3.5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-teal-900">
              Take Your Trip Offline or Present
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-600">
              Save phone-ready glance PNGs/PDF for offline viewing, or export a Google Slides deck.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onOpenExport("images")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-white px-3 py-2 text-xs font-bold text-teal-800 shadow-2xs hover:bg-teal-50"
            >
              <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>PNG Cards</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenExport("pdf")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 shadow-2xs hover:bg-slate-50"
            >
              <FileText className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
              <span>Save PDF</span>
            </button>
            <button
              type="button"
              onClick={handleCopyForGroupChat}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 shadow-2xs hover:bg-slate-50"
              title="Copy plain-text summary for Messenger, Viber, or WhatsApp"
            >
              {copiedChat ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
              )}
              <span>{copiedChat ? "Copied!" : "Copy for Chat"}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenExport("slides")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-2 text-xs font-bold text-white shadow-2xs hover:bg-teal-800"
            >
              <Presentation className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Google Slides</span>
            </button>
          </div>
        </div>
      </section>

      {/* Multi-Currency Breakdown & FX Rate Strip */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Multi-Currency Breakdown (Per Person → PHP)
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
              FX rates: {rates.source === "live" ? "Live" : "Cached"} · 1 JPY = ₱
              {rates.toPhp.JPY.toFixed(3)} · 1 USD = ₱
              {rates.toPhp.USD.toFixed(2)}
            </p>
          </div>
          <button
            type="button"
            onClick={onRefreshRates}
            disabled={refreshingRates}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-60"
          >
            {refreshingRates ? (
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
            )}
            <span>Refresh FX</span>
          </button>
        </div>

        {currencyEntries.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {currencyEntries.map(([code, amt]) => {
              const phpVal = convertToPhp(amt, code, rates.toPhp);
              return (
                <div
                  key={code}
                  className="rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs tabular-nums"
                >
                  <span className="font-bold text-slate-900">
                    {formatCurrency(amt, code)}
                  </span>
                  {code !== "PHP" && (
                    <span className="ml-1.5 font-semibold text-teal-700">
                      ≈ {formatPhp(phpVal)}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-slate-500">
            Add estimated costs to itinerary items to see your multi-currency PHP rollup.
          </p>
        )}

        {/* Lightweight Category Rollup */}
        {categoryEntries.length > 0 && (
          <div className="flex flex-wrap gap-1.5 border-t border-slate-100 pt-2.5">
            {categoryEntries.map(([cat, phpAmt]) => (
              <span
                key={cat}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold tabular-nums ${CATEGORY_STYLE[cat].badge}`}
              >
                <span>{CATEGORY_STYLE[cat].label}:</span>
                <strong>{formatPhp(phpAmt)}</strong>
              </span>
            ))}
          </div>
        )}
      </section>

      {/* View Switcher: Timeline vs Compact Responsive Table */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-slate-900">
          Itinerary Summary
        </h2>
        <div
          role="tablist"
          aria-label="Summary view format"
          className="inline-flex rounded-xl bg-slate-200/70 p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "timeline"}
            onClick={() => setViewMode("timeline")}
            className={`troupe-tab inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              viewMode === "timeline"
                ? "bg-white text-teal-800 shadow-2xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <ListTree className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Timeline</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "table"}
            onClick={() => setViewMode("table")}
            className={`troupe-tab inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              viewMode === "table"
                ? "bg-white text-teal-800 shadow-2xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Table</span>
          </button>
        </div>
      </div>

      {/* TIMELINE VIEW */}
      {viewMode === "timeline" && (
        <div className="space-y-3">
          {trip.days.map((day) => {
            const dm = computeDayMetrics(trip, day.id, rates.toPhp);
            const allDay = getDayAllDayItems(trip, day.id);
            const timed = getSortedDayTimedItems(trip, day.id);

            return (
              <section
                key={day.id}
                className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-teal-700">
                      Day {day.dayNumber} · {formatDayShortDate(day.date)}
                    </p>
                    <h3 className="flex items-center gap-1 text-sm font-bold text-slate-900">
                      <MapPin className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                      <span>
                        {day.city}
                        {day.transferToCity ? ` → ${day.transferToCity}` : ""}
                      </span>
                    </h3>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="text-sm font-extrabold text-teal-800">
                      {formatPhp(dm.phpPerPerson)}/pax
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {formatDuration(dm.totalTravelMinutes)} travel
                    </p>
                  </div>
                </div>

                {allDay.length === 0 && timed.length === 0 ? (
                  <p className="py-4 text-center text-xs text-slate-400">
                    Nothing scheduled yet for Day {day.dayNumber}.
                  </p>
                ) : (
                  <ol className="mt-3 space-y-2.5">
                    {[...allDay, ...timed].map((item, idx) => {
                      const effBudget = getEffectiveField(item.budget);
                      const effLoc = getEffectiveField(item.location);
                      const phpVal = getBudgetPhpPerPerson(
                        effBudget,
                        travelerCount,
                        rates.toPhp
                      );
                      const timedIdx = timed.findIndex((t) => t.id === item.id);
                      const nextTimed =
                        timedIdx >= 0 ? timed[timedIdx + 1] : undefined;
                      const seg = nextTimed
                        ? resolveTravelSegment(trip, item, nextTimed)
                        : null;
                      const segTime = seg
                        ? getEffectiveField(seg.travelTime)
                        : null;

                      return (
                        <li key={item.id} className="space-y-1.5">
                          <button
                            type="button"
                            onClick={() => onSelectItem(item)}
                            className="flex w-full items-center justify-between gap-3 rounded-xl bg-slate-50/80 p-2.5 text-left transition hover:bg-teal-50/50"
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-3">
                              <ItemThumbnail
                                trip={trip}
                                item={item}
                                city={effLoc?.city ?? day.city}
                                sizeClass="h-14 w-14 rounded-xl"
                              />
                              <div className="min-w-0 flex-1">
                                <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 tabular-nums">
                                  <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                                  <span className="truncate">
                                    {item.isAllDay
                                      ? "All-Day"
                                      : `${formatMinutesToTime(
                                          item.startMinutes
                                        )} (${formatDuration(item.durationMinutes)})`}
                                  </span>
                                  {item.budget.source === "klook" && (
                                    <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-orange-100 px-1.5 py-0.5 text-[9px] font-bold text-[#ff5b00]">
                                      <Ticket className="h-2.5 w-2.5" aria-hidden="true" />
                                      Klook
                                    </span>
                                  )}
                                </p>
                                <p className="mt-0.5 truncate text-sm font-bold text-slate-900">
                                  {item.title}
                                </p>
                                {item.notes && (
                                  <p className="mt-0.5 text-[11px] text-slate-500 line-clamp-1">
                                    {item.notes}
                                  </p>
                                )}
                              </div>
                            </div>
                            <div className="shrink-0 text-right tabular-nums">
                              {effBudget && effBudget.amount > 0 ? (
                                <>
                                  <p className="text-xs font-bold text-slate-900">
                                    {formatPhp(phpVal)}
                                  </p>
                                  {effBudget.currency !== "PHP" && (
                                    <p className="text-[10px] text-slate-400">
                                      {formatCurrency(
                                        effBudget.amount,
                                        effBudget.currency
                                      )}
                                      {item.budget.isOverridden ? " ✎" : ""}
                                    </p>
                                  )}
                                </>
                              ) : (
                                <span className="text-[11px] text-slate-400">
                                  —
                                </span>
                              )}
                            </div>
                          </button>

                          {segTime && idx < allDay.length + timed.length - 1 && (
                            <div className="flex items-center gap-1.5 pl-4 text-[11px] text-slate-500 tabular-nums">
                              <TrainFront className="h-3 w-3 text-teal-600" aria-hidden="true" />
                              <span>
                                {formatDuration(segTime.minutes)} {segTime.mode}
                                {seg?.travelTime.isOverridden ? " (manual)" : ""}
                              </span>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* RESPONSIVE DATA TABLE VIEW (Container-query stacked on narrow screens) */}
      {viewMode === "table" && (
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="itinerary-summary-caption"
          className="troupe-table-wrapper shadow-2xs"
        >
          <table className="troupe-table">
            <caption
              id="itinerary-summary-caption"
              className="sr-only"
            >
              Itinerary timeline, travel times, and multi-currency budget summarized in PHP
            </caption>
            <thead>
              <tr>
                <th scope="col">Stop</th>
                <th scope="col">Day &amp; Time</th>
                <th scope="col">City</th>
                <th scope="col">Travel to Next</th>
                <th scope="col">Est. Cost (Orig → PHP/pax)</th>
              </tr>
            </thead>
            <tbody>
              {trip.days.flatMap((day) => {
                const allDay = getDayAllDayItems(trip, day.id);
                const timed = getSortedDayTimedItems(trip, day.id);
                const combined = [...allDay, ...timed];

                return combined.map((item) => {
                  const effBudget = getEffectiveField(item.budget);
                  const effLoc = getEffectiveField(item.location);
                  const phpVal = getBudgetPhpPerPerson(
                    effBudget,
                    travelerCount,
                    rates.toPhp
                  );
                  const timedIdx = timed.findIndex((t) => t.id === item.id);
                  const nextItem =
                    timedIdx >= 0 ? timed[timedIdx + 1] : undefined;
                  const seg = nextItem
                    ? resolveTravelSegment(trip, item, nextItem)
                    : null;
                  const segTime = seg
                    ? getEffectiveField(seg.travelTime)
                    : null;

                  return (
                    <tr
                      key={item.id}
                      onClick={() => onSelectItem(item)}
                      className="cursor-pointer transition hover:bg-teal-50/40"
                    >
                      <th scope="row" className="text-slate-900">
                        <div className="flex items-center gap-2.5">
                          <ItemThumbnail
                            trip={trip}
                            item={item}
                            city={effLoc?.city ?? day.city}
                            sizeClass="h-9 w-9 rounded-lg"
                          />
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate">{item.title}</span>
                            {item.budget.isOverridden && (
                              <Pencil
                                className="h-3 w-3 text-amber-600 shrink-0"
                                aria-label="Manually edited"
                              />
                            )}
                          </div>
                        </div>
                      </th>
                      <td data-label="Day & Time" className="tabular-nums text-slate-600">
                        D{day.dayNumber} ·{" "}
                        {item.isAllDay
                          ? "All-Day"
                          : formatMinutesToTime(item.startMinutes)}
                      </td>
                      <td data-label="City" className="text-slate-600">
                        {effLoc?.city ?? day.city}
                      </td>
                      <td data-label="Travel to Next" className="tabular-nums text-slate-600">
                        {segTime
                          ? `${formatDuration(segTime.minutes)} (${segTime.mode})`
                          : "—"}
                      </td>
                      <td data-label="Est. Cost" className="tabular-nums">
                        {effBudget && effBudget.amount > 0 ? (
                          <span className="font-semibold text-teal-800">
                            {formatPhp(phpVal)}
                            {effBudget.currency !== "PHP" && (
                              <span className="ml-1 font-normal text-slate-400">
                                ({formatCurrency(effBudget.amount, effBudget.currency)})
                              </span>
                            )}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                });
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
