"use client";

import { memo } from "react";
import { RefreshCw } from "lucide-react";
import { useCount } from "@/lib/use-count";
import { CurrencySelect } from "@/components/CurrencySelect";
import { IconButton } from "@/components/Shell";
import { TypeDot } from "@/components/TypePicker";
import { convertToPhp, CURRENCY_META, formatCurrency, formatHome, getBudgetPhpPerPerson } from "@/lib/currency";
import {
  CATEGORY_STYLE,
  computeTripMetrics,
  formatDayShortDate,
  flightPhp,
  formatDayWeekday,
  getDayAllDayItems,
  getSortedDayTimedItems,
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
  onChangeCurrency: (currency: CurrencyCode) => void;
  onSelectItem: (item: ItineraryItem) => void;
  onOpenFlight: (flightId: string) => void;
}

/** "$1 = ₱58.20", or "₱100 = $1.72" when one alone would come to next to nothing */
function rateLine(code: CurrencyCode, { home, toPhp }: ExchangeRatesState) {
  const one = convertToPhp(1, code, toPhp) / convertToPhp(1, home, toPhp);
  const many = one >= 0.1 ? 1 : one >= 0.001 ? 100 : 10_000;
  const { symbol } = CURRENCY_META[home];
  const digits = one * many >= 1000 ? 0 : 2;
  const rate = (one * many).toLocaleString("en-PH", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${formatCurrency(many, code)} = ${symbol}${rate}`;
}

/** What the trip costs each person: the total, by type, then day by day. */
export const OverviewTab = memo(function OverviewTab({
  trip,
  rates,
  refreshingRates,
  onRefreshRates,
  onChangeCurrency,
  onSelectItem,
  onOpenFlight,
}: OverviewTabProps) {
  const travelerCount = Math.max(1, trip.members.length);
  const metrics = computeTripMetrics(trip, rates.toPhp);
  const used = (Object.entries(metrics.byCurrencyPerPerson) as Array<[CurrencyCode, number]>)
    .filter(([code, amount]) => code !== rates.home && amount > 0)
    .map(([code]) => code);
  const types = (
    Object.entries(metrics.byCategoryPhpPerPerson) as Array<[PlaceCategory, number]>
  ).filter(([, amount]) => amount > 0);

  const flights = trip.details?.flights ?? [];
  // A flight can leave the day before the trip starts, or land after it ends
  const dates = [...new Set([...trip.days, ...flights].map(({ date }) => date))].sort();
  const days = dates
    .map((date) => {
      const day = trip.days.find((d) => d.date === date);
      const costs = [
        ...flights
          .filter((f) => f.date === date)
          .map((f) => ({
            id: f.id,
            title: `${f.fromCode} to ${f.toCode}`,
            php: flightPhp(f, rates.toPhp),
            open: () => onOpenFlight(f.id),
          })),
        ...(day ? [...getDayAllDayItems(trip, day.id), ...getSortedDayTimedItems(trip, day.id)] : []).map(
          (item) => ({
            id: item.id,
            title: item.title,
            php: getBudgetPhpPerPerson(getEffectiveField(item.budget), travelerCount, rates.toPhp),
            open: () => onSelectItem(item),
          })
        ),
      ].filter(({ php }) => php > 0);
      return { date, costs, total: costs.reduce((sum, { php }) => sum + php, 0) };
    })
    .filter(({ total }) => total > 0);

  const unpriced = trip.items.filter(
    (i) => i.stay !== "out" && !(getBudgetPhpPerPerson(getEffectiveField(i.budget), travelerCount, rates.toPhp) > 0)
  ).length;

  return (
    <div className="winter space-y-5 pb-6 text-[15px] tabular-nums">
      <div className="flex items-baseline justify-between gap-4">
        <p>
          <b className="text-[28px] tracking-tight">{formatHome(useCount(metrics.phpPerPerson), rates)}</b>{" "}
          <span className="text-muted">per person</span>
        </p>
        {travelerCount > 1 && (
          <p className="text-muted">
            {formatHome(metrics.phpGroupTotal, rates)} for {travelerCount}
          </p>
        )}
      </div>

      {types.length === 0 && <p className="text-muted">Add a price to a stop or a flight to see it here</p>}

      {types.length > 0 && unpriced > 0 && (
        <p className="text-muted">{unpriced === 1 ? "1 stop has" : `${unpriced} stops have`} no price yet</p>
      )}

      {types.length > 1 && (
        <div className="budget-bar" aria-hidden="true">
          {types.map(([type, amount]) => (
            <i key={type} className="type-dot" data-category={type} style={{ flexGrow: amount }} />
          ))}
        </div>
      )}

      {types.length > 0 && (
        <dl className="space-y-2">
          {types.map(([type, amount]) => (
            <div key={type} className="flex items-center gap-2.5">
              <TypeDot type={type} />
              <dt>{CATEGORY_STYLE[type].label}</dt>
              <dd className="ml-auto text-muted">{formatHome(amount, rates)}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="rates">
        <CurrencySelect aria-label="Show prices in" value={rates.home} onChange={onChangeCurrency} />
        {used.length > 0 && (<>
          <span>
            {used
              .map(
                (code) =>
                  rateLine(code, rates)
              )
              .join(", ")}
          </span>
          <IconButton
            icon={RefreshCw}
            label={refreshingRates ? "Updating rates" : "Update rates"}
            className={refreshingRates ? "animate-spin" : ""}
            onClick={onRefreshRates}
          />
        </>)}
      </div>

      <div className="budget-days">
        {days.map(({ date, total, costs }) => (
          <section key={date} aria-labelledby={`budget-${date}`}>
            <div className="budget-day">
              <h3 id={`budget-${date}`}>
                {formatDayWeekday(date)}, {formatDayShortDate(date)}
              </h3>
              <b>{formatHome(total, rates)}</b>
            </div>
            <ul>
              {costs.map(({ id, title, php, open }) => (
                <li key={id}>
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    onClick={open}
                    className="flex min-h-10 w-full items-center justify-between gap-4 text-left"
                  >
                    <span className="min-w-0 truncate">{title}</span>
                    <span className="shrink-0 text-muted">{formatHome(php, rates)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
});
