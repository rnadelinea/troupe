"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ExternalLink,
  Loader2,
  MapPin,
  Plus,
  Sparkles,
  Ticket,
} from "lucide-react";
import { ModalSheet } from "@/components/ModalSheet";
import { ScheduleDayButton } from "@/components/ScheduleDayButton";
import { loadCatalogForCities } from "@/lib/catalog-loader";
import {
  doesPlaceMatchCityToken,
  normalizeDestinationToken,
} from "@/lib/city-catalog";
import {
  catalogPlaceToSearchResult,
  discoverLivePlacesForCity,
  placeResultToSavedPlace,
  type DiscoverCategoryFilter,
  type PlaceSearchResult,
} from "@/lib/client-services";
import { convertToPhp, formatCurrency, formatPhp } from "@/lib/currency";
import { findGuide, guidePhotoUrl, inGuideSeason } from "@/lib/guide";
import type { ExchangeRatesState, SavedPlace, Trip } from "@/types/trip";

interface SuggestPlacesModalProps {
  open: boolean;
  onClose: () => void;
  trip: Trip;
  tripCities: string[];
  currentUserId: string;
  rates: ExchangeRatesState;
  onSavePlace: (place: SavedPlace, scheduleDayId?: string | null) => void;
  onSavePlacesBatch: (places: SavedPlace[]) => void;
}

const CATEGORY_OPTIONS: Array<{ id: DiscoverCategoryFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "sights", label: "Sights" },
  { id: "restaurants", label: "Restaurants" },
  { id: "cafes", label: "Cafes" },
  { id: "activities", label: "Activities" },
  { id: "shopping", label: "Shopping" },
];

function sourceBadgeLabel(source: PlaceSearchResult["source"]): string {
  switch (source) {
    case "catalog":
      return "Catalog";
    case "wikipedia":
      return "Wikipedia";
    case "overpass":
    case "photon":
    case "nominatim":
      return "OSM Live";
    default:
      return "Suggestion";
  }
}

export function SuggestPlacesModal({
  open,
  onClose,
  trip,
  tripCities,
  currentUserId,
  rates,
  onSavePlace,
  onSavePlacesBatch,
}: SuggestPlacesModalProps) {
  const [selectedCity, setSelectedCity] = useState<string>("all");
  const [category, setCategory] = useState<DiscoverCategoryFilter>("all");
  const [hideSaved, setHideSaved] = useState(true);

  const [catalogItems, setCatalogItems] = useState<PlaceSearchResult[]>([]);
  const [liveItems, setLiveItems] = useState<PlaceSearchResult[]>([]);
  const [catalogUpdatedAt, setCatalogUpdatedAt] = useState<string | null>(null);

  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [loadingLive, setLoadingLive] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);

  // Track which places were saved inside this modal session so cards stay visible briefly as "Saved ✓"
  const [justSavedKeys, setJustSavedKeys] = useState<Set<string>>(new Set());
  const autoDiscoveredForRef = useRef<Set<string>>(new Set());

  const citiesKey = tripCities.join("|");

  // Reset modal state on open / trip switch
  useEffect(() => {
    if (!open) return;
    setSelectedCity(tripCities.length === 1 ? tripCities[0] : "all");
    setCategory("all");
    setHideSaved(true);
    setLiveItems([]);
    setLiveError(null);
    setJustSavedKeys(new Set());
    autoDiscoveredForRef.current = new Set();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, trip.id, citiesKey]);

  const savedNameSet = useMemo(
    () =>
      new Set(
        trip.savedPlaces.map((p) => normalizeDestinationToken(p.name))
      ),
    [trip.savedPlaces]
  );

  // Load local per-city catalog whenever modal opens or selected city changes
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const citiesToLoad =
      selectedCity === "all" ? tripCities : [selectedCity];

    setLoadingCatalog(true);
    void loadCatalogForCities(citiesToLoad)
      .then(({ places, updatedAt }) => {
        if (cancelled) return;
        const mapped = places.map(catalogPlaceToSearchResult);
        setCatalogItems(mapped);
        setCatalogUpdatedAt(updatedAt);

        // Auto-trigger live discovery if catalog has zero unsaved entries for the active city
        const targetCity =
          selectedCity !== "all" ? selectedCity : tripCities[0];
        const unsavedCount = mapped.filter(
          (i) => !savedNameSet.has(normalizeDestinationToken(i.name))
        ).length;
        const autoKey = `${selectedCity}::all`;
        if (
          targetCity &&
          unsavedCount === 0 &&
          !autoDiscoveredForRef.current.has(autoKey)
        ) {
          autoDiscoveredForRef.current.add(autoKey);
          void runLiveDiscovery(targetCity, "all", mapped);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingCatalog(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, selectedCity, citiesKey]);

  async function runLiveDiscovery(
    targetCity: string,
    targetCategory: DiscoverCategoryFilter,
    existingCatalog?: PlaceSearchResult[]
  ) {
    if (!targetCity || targetCity.toLowerCase() === "destination") return;
    setLoadingLive(true);
    setLiveError(null);

    try {
      const baseCatalog = existingCatalog ?? catalogItems;
      const exclude = new Set<string>([
        ...Array.from(savedNameSet),
        ...baseCatalog.map((c) => normalizeDestinationToken(c.name)),
        ...liveItems.map((l) => normalizeDestinationToken(l.name)),
      ]);

      const discovered = await discoverLivePlacesForCity({
        city: targetCity,
        category: targetCategory,
        excludeNames: exclude,
        limit: 18,
      });

      if (discovered.length === 0) {
        setLiveError(
          `No additional live spots found for ${targetCity} right now. Try another category or city.`
        );
        return;
      }

      setLiveItems((prev) => {
        const seen = new Set(prev.map((i) => normalizeDestinationToken(i.name)));
        return [
          ...prev,
          ...discovered.filter((d) => !seen.has(normalizeDestinationToken(d.name))),
        ];
      });
    } catch {
      setLiveError("Could not reach live discovery services. Try again in a moment.");
    } finally {
      setLoadingLive(false);
    }
  }

  const allSuggestions = useMemo(() => {
    const seen = new Set<string>();
    const combined: PlaceSearchResult[] = [];
    for (const item of [...catalogItems, ...liveItems]) {
      const key = normalizeDestinationToken(item.name);
      if (seen.has(key)) continue;
      seen.add(key);

      if (selectedCity !== "all") {
        const matchesCity =
          doesPlaceMatchCityToken(item.city, "", selectedCity) !== null ||
          normalizeDestinationToken(item.city) ===
            normalizeDestinationToken(selectedCity);
        if (!matchesCity) continue;
      }

      if (category !== "all" && item.listCategoryKey !== category) continue;
      combined.push(item);
    }
    return combined;
  }, [catalogItems, liveItems, selectedCity, category]);

  const visibleSuggestions = useMemo(() => {
    return allSuggestions.filter((item) => {
      const key = normalizeDestinationToken(item.name);
      if (!hideSaved) return true;
      return !savedNameSet.has(key) || justSavedKeys.has(key);
    });
  }, [allSuggestions, hideSaved, savedNameSet, justSavedKeys]);

  const unsavedVisible = useMemo(
    () =>
      visibleSuggestions.filter(
        (i) => !savedNameSet.has(normalizeDestinationToken(i.name))
      ),
    [visibleSuggestions, savedNameSet]
  );

  function handleSaveOne(item: PlaceSearchResult, scheduleDayId?: string | null) {
    const saved = placeResultToSavedPlace(item, {
      memberId: currentUserId,
      placeLists: trip.placeLists ?? [],
    });
    const key = normalizeDestinationToken(item.name);
    setJustSavedKeys((prev) => new Set(prev).add(key));
    onSavePlace(saved, scheduleDayId ?? null);
  }

  function handleSaveTop5() {
    const batch = unsavedVisible.slice(0, 5);
    if (batch.length === 0) return;
    const savedBatch = batch.map((item) =>
      placeResultToSavedPlace(item, {
        memberId: currentUserId,
        placeLists: trip.placeLists ?? [],
      })
    );
    setJustSavedKeys((prev) => {
      const next = new Set(prev);
      for (const item of batch) {
        next.add(normalizeDestinationToken(item.name));
      }
      return next;
    });
    onSavePlacesBatch(savedBatch);
  }

  const discoveryTargetCity =
    selectedCity !== "all" ? selectedCity : tripCities[0] ?? "";

  const formattedUpdatedAt = useMemo(() => {
    if (!catalogUpdatedAt) return null;
    const d = new Date(catalogUpdatedAt);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    });
  }, [catalogUpdatedAt]);

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title="Suggest Places"
      subtitle={
        tripCities.length > 0
          ? `${tripCities.join(" · ")}${
              formattedUpdatedAt ? ` · Catalog updated ${formattedUpdatedAt}` : ""
            }`
          : "Browse local catalog & live discoveries"
      }
    >
      <div className="space-y-3">
        {/* City filter chips (shown when multiple trip cities) */}
        {tripCities.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedCity("all")}
              className={`rounded-full border px-3 py-1 text-xs font-bold transition ${
                selectedCity === "all"
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
              }`}
            >
              All Cities
            </button>
            {tripCities.map((city) => (
              <button
                key={city}
                type="button"
                onClick={() => setSelectedCity(city)}
                className={`rounded-full border px-3 py-1 text-xs font-bold transition ${
                  selectedCity === city
                    ? "border-teal-700 bg-teal-700 text-white"
                    : "border-slate-200 bg-white text-slate-600 hover:border-teal-300"
                }`}
              >
                {city}
              </button>
            ))}
          </div>
        )}

        {/* Category filter tabs */}
        <div className="day-strip-scroller gap-1 pb-0.5" role="tablist" aria-label="Suggestion category">
          {CATEGORY_OPTIONS.map((opt) => {
            const active = category === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setCategory(opt.id)}
                className={`day-strip-item rounded-xl px-2.5 py-1.5 text-xs font-bold transition ${
                  active
                    ? "bg-teal-50 text-teal-800 ring-1 ring-teal-200"
                    : "bg-slate-100 text-slate-600 hover:text-slate-900"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Actions row: Hide saved toggle + Save Top 5 + Discover More Live */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs">
          <label className="inline-flex items-center gap-1.5 font-semibold text-slate-600">
            <input
              type="checkbox"
              checked={hideSaved}
              onChange={(e) => setHideSaved(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 accent-teal-700"
            />
            <span>Hide already saved</span>
          </label>

          <div className="flex flex-wrap items-center gap-1.5">
            {unsavedVisible.length > 0 && (
              <button
                type="button"
                onClick={handleSaveTop5}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                <span>Save Top {Math.min(5, unsavedVisible.length)}</span>
              </button>
            )}
            <button
              type="button"
              disabled={loadingLive || !discoveryTargetCity}
              onClick={() => void runLiveDiscovery(discoveryTargetCity, category)}
              className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-teal-800 hover:bg-teal-50 disabled:opacity-60"
            >
              {loadingLive ? (
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="h-3 w-3" aria-hidden="true" />
              )}
              <span>
                {loadingLive ? "Discovering..." : "Discover More Live"}
              </span>
            </button>
          </div>
        </div>

        {liveError && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            {liveError}
          </p>
        )}

        {/* Loading indicator */}
        {(loadingCatalog || (loadingLive && visibleSuggestions.length === 0)) && (
          <div className="flex items-center justify-center gap-2 py-8 text-xs font-medium text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-teal-700" aria-hidden="true" />
            <span>
              {loadingCatalog
                ? "Loading local city catalog..."
                : `Discovering live places in ${discoveryTargetCity}...`}
            </span>
          </div>
        )}

        {/* Suggestion Cards */}
        {!loadingCatalog && visibleSuggestions.length > 0 && (
          <div className="space-y-2.5">
            {visibleSuggestions.map((item) => {
              const normKey = normalizeDestinationToken(item.name);
              const isSaved = savedNameSet.has(normKey);
              const guide = findGuide(item);
              const photo = guidePhotoUrl(guide);
              const dates = inGuideSeason(trip) ? guide?.datesLabel : undefined;
              const phpEst = item.estimatedPrice
                ? convertToPhp(
                    item.estimatedPrice.amount,
                    item.estimatedPrice.currency,
                    rates.toPhp
                  )
                : 0;

              return (
                <div
                  key={item.id}
                  className="rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-2xs"
                >
                  <div className="flex items-start justify-between gap-3">
                    {photo && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={photo}
                        alt=""
                        loading="lazy"
                        className="h-20 w-20 shrink-0 rounded-xl object-cover"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-slate-900">
                        {item.name}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                        <MapPin className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                        <span className="truncate">{item.address}</span>
                      </p>
                      {item.notes && (
                        <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600 line-clamp-2">
                          {item.notes}
                        </p>
                      )}
                      {(dates || guide?.hours) && (
                        <p className="mt-1 text-[11px] font-semibold text-slate-700">
                          {[dates, guide?.hours].filter(Boolean).join(" · ")}
                        </p>
                      )}
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-600 capitalize">
                          {item.listCategoryKey ?? item.category}
                        </span>
                        <span className="rounded-md bg-teal-50 px-1.5 py-0.5 font-semibold text-teal-700">
                          {item.city}
                        </span>
                        <span className="rounded-md bg-slate-50 px-1.5 py-0.5 font-medium text-slate-500 ring-1 ring-slate-200/70">
                          {sourceBadgeLabel(item.source)}
                        </span>
                        {item.klookUrl && (
                          <span className="inline-flex items-center gap-0.5 rounded-md bg-orange-50 px-1.5 py-0.5 font-bold text-[#ff5b00]">
                            <Ticket className="h-2.5 w-2.5" aria-hidden="true" />
                            Klook
                          </span>
                        )}
                        {item.estimatedPrice && item.estimatedPrice.amount > 0 && (
                          <span className="tabular-nums font-semibold text-slate-600">
                            {formatCurrency(
                              item.estimatedPrice.amount,
                              item.estimatedPrice.currency
                            )}{" "}
                            <span className="text-slate-400">
                              (≈ {formatPhp(phpEst)})
                            </span>
                          </span>
                        )}
                      </div>
                    </div>

                    {item.klookUrl && (
                      <a
                        href={item.klookUrl}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`View ${item.name} on Klook`}
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:border-orange-300 hover:text-[#ff5b00]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    )}
                  </div>

                  <div className="mt-3 flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isSaved}
                      onClick={() => handleSaveOne(item, null)}
                      className={`flex-1 inline-flex items-center justify-center gap-1 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                        isSaved
                          ? "border-teal-200 bg-teal-50 text-teal-800 cursor-default"
                          : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      {isSaved ? (
                        <>
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>In Pool</span>
                        </>
                      ) : (
                        <>
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Save to Pool</span>
                        </>
                      )}
                    </button>

                    <ScheduleDayButton
                      days={trip.days}
                      label="Add to Day"
                      onSelectDay={(dayId) => handleSaveOne(item, dayId)}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Empty state */}
        {!loadingCatalog && !loadingLive && visibleSuggestions.length === 0 && (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/60 px-4 py-8 text-center">
            <p className="text-sm font-semibold text-slate-700">
              {allSuggestions.length > 0 && hideSaved
                ? "All loaded suggestions are already in your pool"
                : `No suggestions loaded for ${
                    selectedCity === "all" ? "these cities" : selectedCity
                  }`}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Tap Discover More Live to pull fresh sights, restaurants, and cafes from Wikipedia &amp; OpenStreetMap.
            </p>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              {allSuggestions.length > 0 && hideSaved && (
                <button
                  type="button"
                  onClick={() => setHideSaved(false)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
                >
                  Show Already Saved
                </button>
              )}
              <button
                type="button"
                disabled={!discoveryTargetCity}
                onClick={() => void runLiveDiscovery(discoveryTargetCity, category)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-60"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Discover More Live</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </ModalSheet>
  );
}
