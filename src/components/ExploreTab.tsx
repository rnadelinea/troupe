"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2, Search } from "lucide-react";
import { PlaceCard } from "@/components/PlaceCard";
import { FilterBar, IconButton, SectionHeader } from "@/components/Shell";
import { doesPlaceMatchCityToken, normalizeDestinationToken } from "@/lib/city-catalog";
import {
  discoverLivePlacesForCity,
  placeResultToSavedPlace,
  type DiscoverCategoryFilter,
  type PlaceSearchResult,
} from "@/lib/client-services";
import { findGuide, inGuideSeason } from "@/lib/guide";
import { useCatalog } from "@/lib/use-catalog";
import type { SavedPlace, Trip } from "@/types/trip";

const KINDS: Array<{ id: DiscoverCategoryFilter; label: string }> = [
  { id: "all", label: "Everything" },
  { id: "sights", label: "Sights" },
  { id: "restaurants", label: "Restaurants" },
  { id: "cafes", label: "Cafes" },
  { id: "activities", label: "Activities" },
  { id: "shopping", label: "Shopping" },
];
const BATCH = 5;
const keyOf = normalizeDestinationToken;

interface ExploreTabProps {
  trip: Trip;
  tripCities: string[];
  currentUserId: string;
  tools: ReactNode;
  onOpenPlace: (place: SavedPlace) => void;
  onToggleSave: (place: SavedPlace) => void;
  onSavePlacesBatch: (places: SavedPlace[]) => void;
  onSearch: () => void;
}

export function ExploreTab({
  trip,
  tripCities,
  currentUserId,
  tools,
  onOpenPlace,
  onToggleSave,
  onSavePlacesBatch,
  onSearch,
}: ExploreTabProps) {
  const [filter, setFilter] = useState("all");
  const [kind, setKind] = useState<DiscoverCategoryFilter>("all");
  const [hideSaved, setHideSaved] = useState(false);
  const [live, setLive] = useState<PlaceSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const searchedRef = useRef<Set<string>>(new Set());
  const catalog = useCatalog(tripCities);

  const options = [
    { id: "all", label: "All" },
    { id: "must", label: "Must-see" },
    ...tripCities.map((city) => ({ id: city, label: city })),
  ];
  const active = options.some((o) => o.id === filter) ? filter : "all";
  const city = tripCities.includes(active) ? active : null;
  const targetCity = city ?? tripCities[0] ?? "";
  const saved = new Map(trip.savedPlaces.map((p) => [keyOf(p.name), p]));
  const inSeason = inGuideSeason(trip);

  const seen = new Set<string>();
  const results = [...(catalog ?? []), ...live].filter((item) => {
    const key = keyOf(item.name);
    if (seen.has(key)) return false;
    seen.add(key);
    if (active === "must" && !findGuide(item)?.must) return false;
    if (
      city &&
      doesPlaceMatchCityToken(item.city, "", city) === null &&
      keyOf(item.city) !== keyOf(city)
    ) {
      return false;
    }
    if (kind !== "all" && item.listCategoryKey !== kind) return false;
    return !hideSaved || !saved.has(key);
  });
  const toPlace = (item: PlaceSearchResult) =>
    saved.get(keyOf(item.name)) ??
    placeResultToSavedPlace(item, {
      memberId: currentUserId,
      placeLists: trip.placeLists ?? [],
    });
  const batch = results.filter((r) => !saved.has(keyOf(r.name))).slice(0, BATCH);

  async function findMore() {
    if (!targetCity || targetCity.toLowerCase() === "destination") return;
    setSearching(true);
    setMessage(null);
    try {
      const found = await discoverLivePlacesForCity({
        city: targetCity,
        category: kind,
        excludeNames: new Set([
          ...saved.keys(),
          ...(catalog ?? []).map((c) => keyOf(c.name)),
          ...live.map((l) => keyOf(l.name)),
        ]),
        limit: 18,
      });
      if (found.length === 0) setMessage(`Nothing more found in ${targetCity}.`);
      setLive((prev) => [...prev, ...found]);
    } catch {
      setMessage("Couldn’t search right now. Check your connection and try again.");
    } finally {
      setSearching(false);
    }
  }

  // A city with no suggestions of its own searches the web by itself, once
  const empty = catalog !== null && results.length === 0 && active !== "must" && kind === "all";
  useEffect(() => {
    if (!empty || hideSaved || searchedRef.current.has(targetCity)) return;
    searchedRef.current.add(targetCity);
    void findMore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [empty, targetCity]);

  return (
    <section className="guide" aria-label="Explore">
      <SectionHeader
        title="Explore"
        tools={
          <>
            <IconButton icon={Search} label="Search or add a place" onClick={onSearch} />
            {tools}
          </>
        }
      >
        <FilterBar
          label="Destinations"
          options={options}
          value={active}
          onChange={(id) => {
            setFilter(id);
            setMessage(null);
            window.scrollTo(0, 0);
          }}
        />
      </SectionHeader>

      <div className="winter">
        <div className="result-tools">
          <select
            aria-label="Kind of place"
            value={kind}
            onChange={(e) => setKind(e.target.value as DiscoverCategoryFilter)}
          >
            {KINDS.map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </select>
          <label>
            <input
              type="checkbox"
              checked={hideSaved}
              onChange={(e) => setHideSaved(e.target.checked)}
            />
            Hide saved
          </label>
        </div>

        {catalog === null ? (
          <p className="blank" role="status">
            Loading places…
          </p>
        ) : (
          results.length > 0 && (
            <div className="guide-results layout-gallery">
              {results.map((item) => {
                const place = toPlace(item);
                const guide = findGuide(item);
                const note = guide?.closedMonths && guide.alert ? "Closed in winter" : inSeason ? guide?.datesLabel : "";
                return (
                  <PlaceCard
                    key={keyOf(item.name)}
                    tripId={trip.id}
                    place={place}
                    saved={saved.has(keyOf(item.name))}
                    meta={[city ? "" : item.city, note].filter(Boolean).join(" · ") || item.address}
                    onOpen={() => onOpenPlace(place)}
                    onToggleSave={() => onToggleSave(place)}
                  />
                );
              })}
            </div>
          )
        )}

        {catalog !== null && (
          <div className="result-more">
            {results.length === 0 && !searching && <h2>No places here yet</h2>}
            {message && <p role="status">{message}</p>}
            <div>
              {targetCity && (
                <button
                  type="button"
                  className="secondary"
                  disabled={searching}
                  onClick={() => void findMore()}
                >
                  {searching && <Loader2 className="animate-spin" aria-hidden="true" />}
                  {searching ? `Searching ${targetCity}…` : `Find more in ${targetCity}`}
                </button>
              )}
              {batch.length > 1 && (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => onSavePlacesBatch(batch.map(toPlace))}
                >
                  Save the first {batch.length}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
