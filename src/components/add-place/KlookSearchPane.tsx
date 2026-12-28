"use client";

import { Check, ExternalLink } from "lucide-react";
import { Dots } from "@/components/Dots";
import { Bookmark } from "@/components/icons";
import { KlookMark } from "@/components/KlookMark";
import { ScheduleDayButton } from "@/components/ScheduleDayButton";
import { IconButton } from "@/components/Shell";
import { convertToPhp, formatCurrency, formatHome } from "@/lib/currency";
import type { KlookCatalogItem as KlookItem } from "@/lib/klook-client";
import type { ExchangeRatesState, SavedPlace, TripDay } from "@/types/trip";

interface KlookSearchPaneProps {
  klookInput: string;
  onKlookInputChange: (value: string) => void;
  klookLoading: boolean;
  waitingForKlook: boolean;
  klookNotice: string | null;
  klookResults: KlookItem[];
  visibleKlook: number;
  onShowMore: () => void;
  klookSearchUrl: string | null;
  days: TripDay[];
  rates: ExchangeRatesState;
  findSaved: (item: { name: string; city: string }) => SavedPlace | undefined;
  alreadySaved: (place?: SavedPlace) => boolean;
  onSubmitLookup: (input: string) => void;
  onSaveResult: (item: KlookItem, scheduleDayId?: string | null) => void;
}

export function KlookSearchPane({
  klookInput,
  onKlookInputChange,
  klookLoading,
  waitingForKlook,
  klookNotice,
  klookResults,
  visibleKlook,
  onShowMore,
  klookSearchUrl,
  days,
  rates,
  findSaved,
  alreadySaved,
  onSubmitLookup,
  onSaveResult,
}: KlookSearchPaneProps) {
  return (
    <div className="space-y-3">
      <div className="slip">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSubmitLookup(klookInput);
          }}
          className="slip-search"
        >
          <input
            type="search"
            enterKeyHint="search"
            value={klookInput}
            onChange={(e) => onKlookInputChange(e.target.value)}
            aria-label="Search or paste a Klook link"
            placeholder="Kansai, Da Nang, activity or link"
          />
          <button type="submit" disabled={klookLoading}>
            {klookLoading ? <Dots label="Searching Klook" /> : "Search"}
          </button>
        </form>
      </div>

      {klookNotice && (
        <p role="status" className="rounded-lg bg-warning-fill px-3.5 py-2.5 text-sm text-warning">
          {klookNotice}
        </p>
      )}

      <div className="slip" aria-busy={klookLoading || waitingForKlook}>
        {klookResults.length > 1 && (
          <p className="py-2 text-xs text-muted" role="status">
            Showing {Math.min(visibleKlook, klookResults.length)} of {klookResults.length} activities
          </p>
        )}
        {klookResults.some((item) => item.packagePrice != null) && (
          <p className="pb-2 text-xs text-muted">
            Sample prices vary by package. Set your budget after checking Klook.
          </p>
        )}
        {klookResults.slice(0, visibleKlook).map((item) => {
          const price = item.price ?? item.packagePrice;
          const saved = alreadySaved(findSaved({ name: item.title, city: item.city }));
          return (
            <div key={item.id} className="py-1.5">
              <div className="flex items-center gap-1">
                <a
                  href={item.klookUrl}
                  target="_blank"
                  rel="noreferrer"
                  title="Open on Klook"
                  className="min-w-0 flex-1"
                >
                  <span className="block text-sm font-semibold text-ink">{item.title}</span>
                  <span className="mt-0.5 block text-xs text-muted tabular-nums">
                    {price == null ? (
                      "Check price on Klook"
                    ) : (
                      <>
                        {item.price == null ? "Sample package" : "Est."}{" "}
                        {formatCurrency(price, item.currency)}
                        {item.currency !== rates.home &&
                          ` · ${formatHome(convertToPhp(price, item.currency, rates.toPhp), rates)}`}
                      </>
                    )}
                    {item.group && " · group estimate"}
                  </span>
                  <span className="block text-xs text-muted">
                    {item.city}
                    {item.rating && ` · ★ ${item.rating}`}
                    {item.reviews && ` (${item.reviews} reviews)`}
                    {item.checked && ` · Saved ${item.checked}`}
                  </span>
                </a>
                <IconButton
                  icon={saved ? Check : Bookmark}
                  disabled={saved}
                  label={saved ? `${item.title} is already saved` : `Save ${item.title}`}
                  onClick={() => onSaveResult(item, null)}
                />
                <ScheduleDayButton
                  iconOnly
                  days={days}
                  ariaLabel={`Add ${item.title} to the plan`}
                  onSelectDay={(dayId) => onSaveResult(item, dayId)}
                />
              </div>
            </div>
          );
        })}

        {visibleKlook < klookResults.length && (
          <button type="button" className="text-action" onClick={onShowMore}>
            Show {Math.min(24, klookResults.length - visibleKlook)} more
          </button>
        )}
        {!klookLoading && !waitingForKlook && !klookNotice && klookResults.length === 0 && (
          <p role="status" className="py-6 text-center text-sm text-muted">
            Nothing found
          </p>
        )}

        {klookSearchUrl && (
          <a href={klookSearchUrl} target="_blank" rel="noreferrer" className="text-action">
            <KlookMark label="" />
            <span>See all on Klook</span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        )}
      </div>
    </div>
  );
}
