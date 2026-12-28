"use client";

import { Check, MapPinned } from "lucide-react";
import { Dots } from "@/components/Dots";
import { Bookmark } from "@/components/icons";
import { PlacePhoto } from "@/components/PlacePhoto";
import { ScheduleDayButton } from "@/components/ScheduleDayButton";
import { IconButton } from "@/components/Shell";
import type { DiscoverCategoryFilter, PlaceSearchResult } from "@/lib/client-services";
import type { SavedPlace, TripDay } from "@/types/trip";

const SEARCH_CATEGORIES: Array<{ id: DiscoverCategoryFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "sights", label: "Sights" },
  { id: "restaurants", label: "Food" },
  { id: "cafes", label: "Cafes" },
  { id: "activities", label: "Activities" },
  { id: "shopping", label: "Shopping" },
];

interface PlacesSearchPaneProps {
  placeQuery: string;
  onPlaceQueryChange: (q: string) => void;
  searchCity: string;
  onSearchCityChange: (city: string) => void;
  searchCategory: DiscoverCategoryFilter;
  onSearchCategoryChange: (cat: DiscoverCategoryFilter) => void;
  tripCities: string[];
  placeLoading: boolean;
  waitingForLive: boolean;
  placeNotice: string | null;
  shownPlaces: PlaceSearchResult[];
  placeResultsCount: number;
  days: TripDay[];
  findSaved: (item: PlaceSearchResult) => SavedPlace | undefined;
  alreadySaved: (place?: SavedPlace) => boolean;
  onSubmitSearch: (q: string) => void;
  onSaveResult: (item: PlaceSearchResult, scheduleDayId?: string | null) => void;
  onSwitchToCustom: (name: string) => void;
}

export function PlacesSearchPane({
  placeQuery,
  onPlaceQueryChange,
  searchCity,
  onSearchCityChange,
  searchCategory,
  onSearchCategoryChange,
  tripCities,
  placeLoading,
  waitingForLive,
  placeNotice,
  shownPlaces,
  placeResultsCount,
  days,
  findSaved,
  alreadySaved,
  onSubmitSearch,
  onSaveResult,
  onSwitchToCustom,
}: PlacesSearchPaneProps) {
  return (
    <div className="space-y-3">
      <div className="slip">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSubmitSearch(placeQuery.trim());
          }}
          className="slip-search"
        >
          <input
            type="search"
            enterKeyHint="search"
            value={placeQuery}
            onChange={(e) => onPlaceQueryChange(e.target.value)}
            aria-label="Search or paste a Maps link"
            placeholder="Name or Maps link"
          />
          <button type="submit" disabled={placeLoading}>
            {placeLoading ? <Dots label="Searching places" /> : "Search"}
          </button>
        </form>

        <div className="slip-row slip-filters">
          {tripCities.length > 1 && (
            <select
              aria-label="City"
              value={searchCity}
              onChange={(e) => onSearchCityChange(e.target.value)}
              className="sheet-select"
            >
              {[...new Set([...tripCities, searchCity])].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          )}
          <select
            aria-label="Type"
            value={searchCategory}
            onChange={(e) => onSearchCategoryChange(e.target.value as DiscoverCategoryFilter)}
            className="sheet-select"
          >
            {SEARCH_CATEGORIES.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.label}
              </option>
            ))}
          </select>
          <a
            href={`https://www.google.com/maps/search/?api=1&hl=en&query=${encodeURIComponent(
              placeQuery.trim()
                ? `${placeQuery.trim()}, ${searchCity}`
                : `top places in ${searchCity}`
            )}`}
            target="_blank"
            rel="noreferrer"
            aria-label="Search on Google Maps"
            title="Search on Google Maps"
            className="icon-button"
          >
            <MapPinned aria-hidden="true" />
          </a>
        </div>
      </div>

      <div className="slip" aria-busy={placeLoading || waitingForLive}>
        {shownPlaces.map((item) => {
          const saved = alreadySaved(findSaved(item));
          return (
            <div key={item.id} className="place-row py-1.5">
              <div className="flex items-center gap-1">
                <span className="result-photo">
                  <PlacePhoto
                    tripId=""
                    name={item.name}
                    city={item.city}
                    category={item.category}
                    thumbnail="small"
                  />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-medium text-ink">{item.name}</p>
                  <p className="truncate text-[15px] text-muted">{item.city}</p>
                </div>
                <IconButton
                  icon={saved ? Check : Bookmark}
                  disabled={saved}
                  label={saved ? `${item.name} is already saved` : `Save ${item.name}`}
                  onClick={() => onSaveResult(item, null)}
                />
                <ScheduleDayButton
                  iconOnly
                  days={days}
                  ariaLabel={`Add ${item.name} to the plan`}
                  onSelectDay={(dayId) => onSaveResult(item, dayId)}
                />
              </div>
            </div>
          );
        })}
        {placeNotice && (
          <p role="status" className="py-2 text-sm text-warning">
            {placeNotice}
          </p>
        )}
        {!placeLoading && !waitingForLive && placeResultsCount === 0 && (
          <div className="py-6 text-center text-sm text-muted" role="status">
            {!placeNotice && <p>Nothing found</p>}
            {placeQuery.trim() && !/^https?:/.test(placeQuery.trim()) && (
              <button
                type="button"
                className="text-action"
                onClick={() => onSwitchToCustom(placeQuery.trim())}
              >
                Add “{placeQuery.trim()}” yourself
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
