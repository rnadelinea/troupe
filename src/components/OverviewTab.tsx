"use client";

import { useEffect, useState } from "react";
import {
  Clock,
  ListTree,
  Loader2,
  MapPin,
  Pencil,
  RefreshCw,
  Table2,
  Ticket,
  TrainFront,
} from "lucide-react";
import { More } from "@/components/More";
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
      className={`relative shrink-0 overflow-hidden border border-line bg-gradient-to-br from-wash via-selected to-wash ${sizeClass}`}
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
        <div className="flex h-full w-full items-center justify-center text-hint">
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
}: OverviewTabProps) {
  const [viewMode, setViewMode] = useState<"timeline" | "table">("timeline");
  const travelerCount = Math.max(1, trip.members.length);
  const metrics = computeTripMetrics(trip, rates.toPhp);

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
      <div className="flex items-end justify-between gap-4">
        <p>
          <span className="block text-3xl font-bold tracking-tight tabular-nums">
            {formatPhp(metrics.phpPerPerson)}
          </span>
          <span className="text-sm text-muted">per person</span>
        </p>
        {travelerCount > 1 && (
          <p className="text-right">
            <span className="block text-lg font-bold tabular-nums">
              {formatPhp(metrics.phpGroupTotal)}
            </span>
            <span className="text-sm text-muted">for {travelerCount}</span>
          </p>
        )}
      </div>

      {categoryEntries.length > 0 && (
        <dl className="divide-y divide-line text-sm">
          {categoryEntries.map(([cat, phpAmt]) => (
            <div key={cat} className="flex justify-between gap-3 py-2">
              <dt className="text-muted">{CATEGORY_STYLE[cat].label}</dt>
              <dd className="font-semibold tabular-nums">{formatPhp(phpAmt)}</dd>
            </div>
          ))}
        </dl>
      )}

      {currencyEntries.some(([code]) => code !== "PHP") && (
        <div className="winter">
          <More
            label="Currencies"
            value={currencyEntries.map(([code]) => code).join(", ")}
          >
            <dl className="space-y-2 text-sm tabular-nums">
              {currencyEntries.map(([code, amt]) => (
                <div key={code} className="flex justify-between gap-3">
                  <dt className="text-muted">{formatCurrency(amt, code)}</dt>
                  <dd>{formatPhp(convertToPhp(amt, code, rates.toPhp))}</dd>
                </div>
              ))}
            </dl>
            <button
              type="button"
              onClick={onRefreshRates}
              disabled={refreshingRates}
              className="secondary mt-3"
            >
              {refreshingRates ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw aria-hidden="true" />
              )}
              Update rates
            </button>
          </More>
        </div>
      )}

      {/* View Switcher: Timeline vs Compact Responsive Table */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold tracking-tight text-ink">
          By day
        </h2>
        <div
          role="tablist"
          aria-label="Summary view format"
          className="inline-flex rounded-xl bg-wash p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "timeline"}
            onClick={() => setViewMode("timeline")}
            className={`troupe-tab inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              viewMode === "timeline"
                ? "bg-surface text-accent"
                : "text-muted hover:text-ink"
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
                ? "bg-surface text-accent"
                : "text-muted hover:text-ink"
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
                className="border-t border-line pt-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-accent">
                      {formatDayShortDate(day.date)}
                    </p>
                    <h3 className="flex items-center gap-1 text-sm font-bold text-ink">
                      <MapPin className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                      <span>
                        {day.city}
                        {day.transferToCity ? ` → ${day.transferToCity}` : ""}
                      </span>
                    </h3>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="text-sm font-bold text-accent">
                      {formatPhp(dm.phpPerPerson)} each
                    </p>
                    <p className="text-xs text-muted">
                      {formatDuration(dm.totalTravelMinutes)} travel
                    </p>
                  </div>
                </div>

                {allDay.length === 0 && timed.length === 0 ? (
                  <p className="py-4 text-center text-xs text-hint">
                    Nothing planned yet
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
                            className="flex w-full items-center justify-between gap-3 rounded-lg py-1.5 text-left transition hover:bg-selected"
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-3">
                              <ItemThumbnail
                                trip={trip}
                                item={item}
                                city={effLoc?.city ?? day.city}
                                sizeClass="h-14 w-14 rounded-xl"
                              />
                              <div className="min-w-0 flex-1">
                                <p className="flex items-center gap-1.5 text-xs font-semibold text-muted tabular-nums">
                                  <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                                  <span className="truncate">
                                    {item.isAllDay
                                      ? "All day"
                                      : `${formatMinutesToTime(
                                          item.startMinutes
                                        )} (${formatDuration(item.durationMinutes)})`}
                                  </span>
                                  {item.budget.source === "klook" && (
                                    <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-wash px-1.5 py-0.5 text-xs font-bold text-accent">
                                      <Ticket className="h-2.5 w-2.5" aria-hidden="true" />
                                      Klook
                                    </span>
                                  )}
                                </p>
                                <p className="mt-0.5 truncate text-sm font-bold text-ink">
                                  {item.title}
                                </p>
                                {item.notes && (
                                  <p className="mt-0.5 text-xs text-muted line-clamp-1">
                                    {item.notes}
                                  </p>
                                )}
                              </div>
                            </div>
                            <div className="shrink-0 text-right tabular-nums">
                              {effBudget && effBudget.amount > 0 ? (
                                <>
                                  <p className="text-xs font-bold text-ink">
                                    {formatPhp(phpVal)}
                                  </p>
                                  {effBudget.currency !== "PHP" && (
                                    <p className="text-xs text-hint">
                                      {formatCurrency(
                                        effBudget.amount,
                                        effBudget.currency
                                      )}
                                      {item.budget.isOverridden ? " ✎" : ""}
                                    </p>
                                  )}
                                </>
                              ) : (
                                <span className="text-xs text-hint">
                                  —
                                </span>
                              )}
                            </div>
                          </button>

                          {segTime && idx < allDay.length + timed.length - 1 && (
                            <div className="flex items-center gap-1.5 pl-4 text-xs text-muted tabular-nums">
                              <TrainFront className="h-3 w-3 text-accent" aria-hidden="true" />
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
          className="troupe-table-wrapper"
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
                <th scope="col">Time</th>
                <th scope="col">City</th>
                <th scope="col">Travel</th>
                <th scope="col">Cost</th>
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
                      className="cursor-pointer transition hover:bg-selected"
                    >
                      <th scope="row" className="text-ink">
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
                                className="h-3 w-3 text-warning shrink-0"
                                aria-label="Manually edited"
                              />
                            )}
                          </div>
                        </div>
                      </th>
                      <td data-label="Time" className="tabular-nums text-muted">
                        D{day.dayNumber} ·{" "}
                        {item.isAllDay
                          ? "All day"
                          : formatMinutesToTime(item.startMinutes)}
                      </td>
                      <td data-label="City" className="text-muted">
                        {effLoc?.city ?? day.city}
                      </td>
                      <td data-label="Travel" className="tabular-nums text-muted">
                        {segTime
                          ? `${formatDuration(segTime.minutes)} (${segTime.mode})`
                          : "—"}
                      </td>
                      <td data-label="Cost" className="tabular-nums">
                        {effBudget && effBudget.amount > 0 ? (
                          <span className="font-semibold text-accent">
                            {formatPhp(phpVal)}
                            {effBudget.currency !== "PHP" && (
                              <span className="ml-1 font-normal text-hint">
                                ({formatCurrency(effBudget.amount, effBudget.currency)})
                              </span>
                            )}
                          </span>
                        ) : (
                          <span className="text-hint">—</span>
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
