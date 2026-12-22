"use client";

import { useEffect, useRef, useState } from "react";
import {
  ExternalLink,
  Link2,
  Loader2,
  MapPin,
  Plus,
  Search,
  Sparkles,
  Ticket,
} from "lucide-react";
import { ModalSheet } from "@/components/ModalSheet";
import { ScheduleDayButton } from "@/components/ScheduleDayButton";
import { resolveCityMeta } from "@/lib/city-catalog";
import {
  searchPlacesClient,
  type DiscoverCategoryFilter,
  type PlaceSearchResult,
} from "@/lib/client-services";
import {
  convertToPhp,
  formatCurrency,
  formatPhp,
  SUPPORTED_CURRENCIES,
} from "@/lib/currency";
import { lookupKlookClient } from "@/lib/klook-client";
import type {
  CurrencyCode,
  DataSource,
  ExchangeRatesState,
  PlaceCategory,
  PlaceList,
  SavedPlace,
  TripDay,
} from "@/types/trip";

type PlaceSearchItem = PlaceSearchResult;

const SEARCH_CATEGORIES: Array<{ id: DiscoverCategoryFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "sights", label: "Sights" },
  { id: "restaurants", label: "Food" },
  { id: "cafes", label: "Cafes" },
  { id: "activities", label: "Activities" },
  { id: "shopping", label: "Shopping" },
];

interface KlookItem {
  id: string;
  title: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  price: number;
  currency: CurrencyCode;
  durationMinutes: number;
  category: PlaceCategory;
  klookUrl: string;
  note?: string;
}

interface AddPlaceModalProps {
  open: boolean;
  onClose: () => void;
  activeCity: string;
  tripCities?: string[];
  days: TripDay[];
  activeDayId: string;
  activeDayLabel: string;
  currentUserId: string;
  rates: ExchangeRatesState;
  placeLists: PlaceList[];
  defaultListId?: string | null;
  initialMode?: "places" | "klook" | "custom";
  onSavePlace: (place: SavedPlace, scheduleDayId?: string | null) => void;
}

export function AddPlaceModal({
  open,
  onClose,
  activeCity,
  tripCities = [],
  days,
  activeDayId,
  activeDayLabel,
  currentUserId,
  rates,
  placeLists,
  defaultListId = null,
  initialMode = "places",
  onSavePlace,
}: AddPlaceModalProps) {
  const [mode, setMode] = useState<"places" | "klook" | "custom">(initialMode);
  const [selectedListId, setSelectedListId] = useState<string>(defaultListId ?? "");

  // Places Search state
  const [placeQuery, setPlaceQuery] = useState("");
  const [searchCity, setSearchCity] = useState(activeCity);
  const [searchCategory, setSearchCategory] = useState<DiscoverCategoryFilter>("all");
  const [placeLoading, setPlaceLoading] = useState(false);
  const [placeResults, setPlaceResults] = useState<PlaceSearchItem[]>([]);
  const [placeSearchSource, setPlaceSearchSource] = useState<string | null>(
    null
  );
  const searchSeqRef = useRef(0);

  // Klook URL / Search state
  const [klookInput, setKlookInput] = useState("");
  const [klookLoading, setKlookLoading] = useState(false);
  const [klookResults, setKlookResults] = useState<KlookItem[]>([]);
  const [klookNotice, setKlookNotice] = useState<string | null>(null);
  const [klookSearchUrl, setKlookSearchUrl] = useState<string | null>(null);

  // Custom entry state
  const [customName, setCustomName] = useState("");
  const [customCategory, setCustomCategory] = useState<PlaceCategory>("sight");
  const [customCity, setCustomCity] = useState(activeCity);
  const [customAddress, setCustomAddress] = useState("");
  const [customAmount, setCustomAmount] = useState("");
  const [customCurrency, setCustomCurrency] = useState<CurrencyCode>(
    () => resolveCityMeta(activeCity)?.currency ?? "PHP"
  );
  const [customUnit, setCustomUnit] = useState<"per_person" | "group_total">(
    "per_person"
  );
  const [customDuration, setCustomDuration] = useState(90);
  const [customNotes, setCustomNotes] = useState("");

  const tripCitiesKey = tripCities.join(",");

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setSearchCity(activeCity);
    setSearchCategory("all");
    setCustomCity(activeCity);
    setCustomCurrency(resolveCityMeta(activeCity)?.currency ?? "PHP");
    setSelectedListId(defaultListId ?? "");
    setPlaceQuery("");
    setKlookInput("");
    setKlookNotice(null);
    setPlaceResults([]);
    setKlookResults([]);
    setKlookSearchUrl(null);
  }, [open, initialMode, activeCity, defaultListId]);

  // Refresh suggestions when modal opens or city/mode/category changes
  useEffect(() => {
    if (!open) return;
    if (mode === "places") {
      const trimmed = placeQuery.trim();
      if (!trimmed) {
        void runPlaceSearch("", false, searchCity, searchCategory);
      } else {
        // Immediate 0ms local catalog filter, followed by debounced live search
        void runPlaceSearch(trimmed, true, searchCity, searchCategory);
        if (trimmed.length >= 2) {
          const timer = window.setTimeout(() => {
            void runPlaceSearch(trimmed, false, searchCity, searchCategory);
          }, 300);
          return () => window.clearTimeout(timer);
        }
      }
    } else if (mode === "klook") {
      setKlookResults([]);
      setKlookNotice(null);
      void runKlookLookup("", false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, searchCity, searchCategory, placeQuery, tripCitiesKey]);

  async function runPlaceSearch(
    q: string,
    skipLive = false,
    cityOverride?: string,
    catOverride?: DiscoverCategoryFilter
  ) {
    const seq = ++searchSeqRef.current;
    if (!skipLive) setPlaceLoading(true);
    try {
      const data = await searchPlacesClient({
        q,
        city: cityOverride ?? searchCity,
        tripCities,
        category: catOverride ?? searchCategory,
        skipLive,
      });
      if (seq !== searchSeqRef.current) return;
      setPlaceResults(data.results ?? []);
      setPlaceSearchSource(data.source ?? null);
    } finally {
      if (seq === searchSeqRef.current && !skipLive) {
        setPlaceLoading(false);
      }
    }
  }

  async function runKlookLookup(input: string, isExplicitSubmit = true) {
    setKlookLoading(true);
    setKlookNotice(null);
    const trimmed = input.trim();
    const isUrl = /^https?:\/\/.*klook\.com/i.test(trimmed);

    try {
      const data = await lookupKlookClient(
        isUrl
          ? { url: trimmed, cityHint: activeCity, tripCities }
          : { query: trimmed, cityHint: activeCity, tripCities }
      );

      if (data.mode === "url" && data.result) {
        setKlookResults([data.result]);
        if (data.message) {
          setKlookNotice(data.message);
        } else if (isExplicitSubmit) {
          setKlookNotice("Matched Klook activity details & pricing.");
        }
      } else {
        setKlookResults(data.results ?? []);
        setKlookSearchUrl(data.klookSearchUrl ?? null);
      }
    } finally {
      setKlookLoading(false);
    }
  }

  function saveFromPlaceResult(
    item: PlaceSearchItem,
    scheduleDayId?: string | null
  ) {
    const now = new Date().toISOString();
    const mappedSource: DataSource =
      item.source === "google-maps-url"
        ? "maps"
        : item.klookUrl
          ? "klook"
          : item.source === "photon" ||
              item.source === "nominatim" ||
              item.source === "overpass"
            ? "nominatim"
            : "estimate";

    const sourceLabel =
      item.source === "google-maps-url"
        ? "Google Maps URL"
        : item.klookUrl
          ? "Klook Activity"
          : item.source === "catalog"
            ? "Local Catalog"
            : item.source === "wikipedia"
              ? "Wikipedia"
              : item.source === "photon" ||
                  item.source === "nominatim" ||
                  item.source === "overpass"
                ? "OpenStreetMap"
                : "City Suggestion";

    const place: SavedPlace = {
      id: `sp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: item.name,
      category: item.category,
      defaultDurationMinutes: item.defaultDurationMinutes,
      location: {
        auto: {
          address: item.address,
          city: item.city,
          lat: item.lat,
          lng: item.lng,
        },
        manual: null,
        isOverridden: false,
        source: mappedSource,
        sourceLabel,
        fetchedAt: now,
      },
      budget: {
        auto: item.estimatedPrice
          ? {
              amount: item.estimatedPrice.amount,
              currency: item.estimatedPrice.currency,
              unit: "per_person",
            }
          : { amount: 0, currency: "PHP", unit: "per_person" },
        manual: null,
        isOverridden: false,
        source: item.klookUrl ? "klook" : "estimate",
        sourceLabel: item.klookUrl ? "Klook" : "Estimate",
        sourceUrl: item.klookUrl,
        fetchedAt: now,
      },
      klookUrl: item.klookUrl,
      notes: item.notes,
      listIds: selectedListId ? [selectedListId] : [],
      addedBy: currentUserId,
      addedAt: now,
    };
    onSavePlace(place, scheduleDayId ?? null);
    onClose();
  }

  function saveFromKlookResult(item: KlookItem, scheduleDayId?: string | null) {
    const now = new Date().toISOString();
    const place: SavedPlace = {
      id: `sp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: item.title,
      category: item.category,
      defaultDurationMinutes: item.durationMinutes,
      location: {
        auto: {
          address: item.address,
          city: item.city,
          lat: item.lat,
          lng: item.lng,
        },
        manual: null,
        isOverridden: false,
        source: "klook",
        sourceLabel: "Klook Activity",
        sourceUrl: item.klookUrl,
        fetchedAt: now,
      },
      budget: {
        auto: {
          amount: item.price,
          currency: item.currency,
          unit: "per_person",
        },
        manual: null,
        isOverridden: false,
        source: "klook",
        sourceLabel: "Klook",
        sourceUrl: item.klookUrl,
        fetchedAt: now,
      },
      klookUrl: item.klookUrl,
      klookPackageNote: item.note,
      notes: item.note,
      listIds: selectedListId ? [selectedListId] : [],
      addedBy: currentUserId,
      addedAt: now,
    };
    onSavePlace(place, scheduleDayId ?? null);
    onClose();
  }

  function handleCustomSubmit(
    e: React.FormEvent | null,
    scheduleDayId?: string | null
  ) {
    e?.preventDefault();
    if (!customName.trim()) return;
    const now = new Date().toISOString();
    const parsedAmount = Number(customAmount) || 0;

    const resolvedMeta = resolveCityMeta(customCity.trim() || activeCity);
    const place: SavedPlace = {
      id: `sp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: customName.trim(),
      category: customCategory,
      defaultDurationMinutes: customDuration,
      location: {
        auto: null,
        manual: {
          address: customAddress.trim() || `${customCity.trim() || activeCity}`,
          city: customCity.trim() || activeCity,
          lat: resolvedMeta?.lat ?? 14.5995,
          lng: resolvedMeta?.lng ?? 120.9842,
        },
        isOverridden: true,
        source: "manual",
        sourceLabel: "Manual",
        editedBy: currentUserId,
        editedAt: now,
      },
      budget: {
        auto: null,
        manual: {
          amount: parsedAmount,
          currency: customCurrency,
          unit: customUnit,
        },
        isOverridden: true,
        source: "manual",
        sourceLabel: "Manual",
        editedBy: currentUserId,
        editedAt: now,
      },
      notes: customNotes.trim() || undefined,
      listIds: selectedListId ? [selectedListId] : [],
      addedBy: currentUserId,
      addedAt: now,
    };

    onSavePlace(place, scheduleDayId ?? null);
    setCustomName("");
    setCustomAddress("");
    setCustomAmount("");
    setCustomNotes("");
    onClose();
  }

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title="Add a place"
      subtitle={`${activeCity} · ${activeDayLabel}`}
    >
      {/* Accessible mode tablist */}
      <div
        role="tablist"
        aria-label="Add place method"
        className="mb-3 flex rounded-xl bg-wash p-1"
      >
        {(
          [
            { id: "places", label: "Places", icon: MapPin },
            { id: "klook", label: "Klook URL / Search", icon: Ticket },
            { id: "custom", label: "Custom", icon: Plus },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = mode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setMode(tab.id)}
              className={`troupe-tab flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition ${
                active
                  ? "bg-surface text-accent"
                  : "text-muted hover:text-ink"
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Optional Save-to-List picker */}
      {placeLists.length > 0 && (
        <div className="mb-3.5 flex items-center justify-between gap-2 rounded-xl border border-line bg-wash px-3 py-2 text-xs">
          <span className="font-semibold text-muted">Save to list:</span>
          <select
            aria-label="Target list for new saved place"
            value={selectedListId}
            onChange={(e) => setSelectedListId(e.target.value)}
            className="rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-semibold text-ink outline-none focus:border-accent"
          >
            <option value="">No specific list (All Places)</option>
            {placeLists.map((list) => (
              <option key={list.id} value={list.id}>
                {list.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* TAB 1: PLACES SEARCH */}
      {mode === "places" && (
        <div className="space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runPlaceSearch(placeQuery, false, searchCity, searchCategory);
            }}
            className="flex gap-2"
          >
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-hint"
                aria-hidden="true"
              />
              <input
                type="search"
                value={placeQuery}
                onChange={(e) => setPlaceQuery(e.target.value)}
                placeholder={`Search ${searchCity} or paste a Google Maps URL...`}
                className="w-full rounded-xl border border-line bg-wash py-2.5 pl-9 pr-3 text-sm outline-none focus:border-accent focus:bg-surface"
              />
            </div>
            <button
              type="submit"
              disabled={placeLoading}
              className="rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-on-accent transition hover:bg-ink disabled:opacity-60"
            >
              {placeLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                "Search"
              )}
            </button>
          </form>

          {/* City selector chips (multi-city trips) */}
          {tripCities.length > 1 && (
            <div className="day-strip-scroller gap-1.5">
              {tripCities.map((c) => {
                const active = searchCity === c;
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setSearchCity(c)}
                    className={`day-strip-item rounded-md border px-2.5 py-1 text-xs font-bold transition ${
                      active
                        ? "border-accent bg-accent text-on-accent"
                        : "border-line bg-surface text-muted hover:border-accent"
                    }`}
                  >
                    {c}
                  </button>
                );
              })}
            </div>
          )}

          {/* Category filter chips */}
          <div className="day-strip-scroller gap-1">
            {SEARCH_CATEGORIES.map((cat) => {
              const active = searchCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSearchCategory(cat.id)}
                  className={`day-strip-item rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                    active
                      ? "bg-selected text-accent ring-1 ring-accent"
                      : "bg-wash text-muted hover:text-ink"
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <span>
              {placeSearchSource === "google-maps-url"
                ? "From your Google Maps link"
                : placeSearchSource === "hybrid"
                  ? "From the guide and the web"
                  : placeSearchSource === "photon" ||
                      placeSearchSource === "nominatim" ||
                      placeSearchSource === "live-discovery"
                    ? "From OpenStreetMap and Wikipedia"
                    : placeSearchSource === "catalog"
                      ? `Instant local catalog for ${searchCity}`
                      : `Catalog + live search · paste any Google Maps URL for exact pins`}
            </span>
            <a
              href={`https://www.google.com/maps/search/?api=1&hl=en&query=${encodeURIComponent(
                placeQuery.trim()
                  ? `${placeQuery.trim()}, ${searchCity}`
                  : `top places in ${searchCity}`
              )}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-bold text-accent hover:underline"
            >
              <span>Search Google Maps</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          </div>

          <div className="space-y-2">
            {placeResults.map((item) => {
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
                  className="border-t border-line py-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-ink text-sm">
                        {item.name}
                      </p>
                      <p className="mt-0.5 text-xs text-muted line-clamp-2">
                        {item.address}
                      </p>
                      {item.notes && (
                        <p className="mt-1 text-xs text-muted line-clamp-2">
                          {item.notes}
                        </p>
                      )}
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="rounded-md bg-wash px-2 py-0.5 font-medium text-muted capitalize">
                          {item.category}
                        </span>
                        <span className="rounded-md bg-selected px-2 py-0.5 font-medium text-accent">
                          {item.city}
                        </span>
                        {item.klookUrl && (
                          <span className="inline-flex items-center gap-0.5 rounded-md bg-wash px-1.5 py-0.5 text-xs font-bold text-accent">
                            <Ticket className="h-3 w-3" aria-hidden="true" />
                            Klook
                          </span>
                        )}
                        {item.estimatedPrice && item.estimatedPrice.amount > 0 && (
                          <span className="tabular-nums text-muted">
                            {formatCurrency(
                              item.estimatedPrice.amount,
                              item.estimatedPrice.currency
                            )}{" "}
                            <span className="text-hint">
                              (≈ {formatPhp(phpEst)})
                            </span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={() => saveFromPlaceResult(item, null)}
                      className="flex-1 rounded-xl border border-line bg-wash px-3 py-2 text-xs font-semibold text-ink transition hover:bg-selected"
                    >
                      Save
                    </button>
                    <ScheduleDayButton
                      days={days}

                      onSelectDay={(dayId) => saveFromPlaceResult(item, dayId)}
                    />
                  </div>
                </div>
              );
            })}
            {!placeLoading && placeResults.length === 0 && (
              <p className="py-6 text-center text-xs text-muted">
                No matching places yet. Try another keyword or switch to the Custom tab.
              </p>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: KLOOK URL / ACTIVITY SEARCH */}
      {mode === "klook" && (
        <div className="space-y-3">
          <div className="rounded-2xl border border-line bg-wash p-3 text-xs text-accent">
            <div className="flex items-center gap-1.5 font-semibold text-accent">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Klook Activity Pricing</span>
            </div>
            <p className="mt-1 text-accent">
              Paste any <strong>klook.com</strong> activity URL to pull its details &
              price, or search activities below. Multi-currency prices auto-convert to{" "}
              <strong>PHP (₱)</strong>.
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runKlookLookup(klookInput, true);
            }}
            className="flex gap-2"
          >
            <div className="relative flex-1">
              <Link2
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-hint"
                aria-hidden="true"
              />
              <input
                type="text"
                value={klookInput}
                onChange={(e) => setKlookInput(e.target.value)}
                placeholder={`Paste klook.com URL or search ${activeCity} activities...`}
                className="w-full rounded-xl border border-line bg-wash py-2.5 pl-9 pr-3 text-sm outline-none focus:border-line focus:bg-surface"
              />
            </div>
            <button
              type="submit"
              disabled={klookLoading}
              className="rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-on-accent transition hover:bg-ink disabled:opacity-60"
            >
              {klookLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                "Lookup"
              )}
            </button>
          </form>

          {klookNotice && (
            <p className="rounded-xl bg-warning-fill px-3 py-2 text-xs text-warning border border-warning/25">
              {klookNotice}
            </p>
          )}

          <div className="space-y-2.5">
            {klookResults.map((item) => {
              const phpVal = convertToPhp(item.price, item.currency, rates.toPhp);
              return (
                <div
                  key={item.id}
                  className="border-t border-line py-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 rounded-md bg-wash px-1.5 py-0.5 text-xs font-bold text-accent">
                          <Ticket className="h-3 w-3" aria-hidden="true" />
                          Klook
                        </span>
                        <span className="text-xs font-medium text-muted">
                          {item.city}
                        </span>
                      </div>
                      <p className="mt-1 font-semibold text-sm text-ink">
                        {item.title}
                      </p>
                      {item.note && (
                        <p className="mt-0.5 text-xs text-muted">{item.note}</p>
                      )}
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p className="text-sm font-bold text-ink">
                        {formatCurrency(item.price, item.currency)}
                      </p>
                      {item.currency !== "PHP" && (
                        <p className="text-xs font-semibold text-accent">
                          ≈ {formatPhp(phpVal)}/pax
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => saveFromKlookResult(item, null)}
                      className="flex-1 rounded-xl border border-line bg-wash px-3 py-2 text-xs font-semibold text-ink transition hover:bg-selected"
                    >
                      Save
                    </button>
                    <ScheduleDayButton
                      days={days}

                      onSelectDay={(dayId) => saveFromKlookResult(item, dayId)}
                    />
                    <a
                      href={item.klookUrl}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`Open ${item.title} on Klook`}
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line text-muted hover:bg-wash hover:text-accent"
                    >
                      <ExternalLink className="h-4 w-4" aria-hidden="true" />
                    </a>
                  </div>
                </div>
              );
            })}

            {!klookLoading && klookResults.length === 0 && (
              <p className="rounded-xl border border-dashed border-line bg-wash px-3 py-5 text-center text-xs text-muted">
                No curated Klook activities matched{" "}
                <strong className="text-ink">
                  {klookInput.trim() || activeCity}
                </strong>{" "}
                yet. Paste any klook.com activity URL above or browse live
                results below.
              </p>
            )}

            {klookSearchUrl && (
              <a
                href={klookSearchUrl}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-line bg-wash px-3 py-2.5 text-xs font-semibold text-accent hover:bg-selected"
              >
                <span>Browse live results on Klook & paste URL back here</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: CUSTOM ENTRY */}
      {mode === "custom" && (
        <form
          onSubmit={(e) => handleCustomSubmit(e, activeDayId)}
          className="space-y-3.5"
        >
          <div>
            <label className="mb-1 block text-xs font-semibold text-ink">
              Place or Activity Name
            </label>
            <input
              type="text"
              required
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder={`e.g., Local Coffee Spot in ${activeCity}`}
              className="w-full rounded-xl border border-line bg-wash px-3 py-2.5 text-sm outline-none focus:border-accent focus:bg-surface"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-ink">
                Category
              </label>
              <select
                value={customCategory}
                onChange={(e) =>
                  setCustomCategory(e.target.value as PlaceCategory)
                }
                className="w-full rounded-xl border border-line bg-wash px-3 py-2.5 text-sm outline-none focus:border-accent focus:bg-surface"
              >
                <option value="activity">Activity</option>
                <option value="food">Food & Drink</option>
                <option value="sight">Sightseeing</option>
                <option value="stay">Hotel / Stay</option>
                <option value="transit">Transit</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-ink">
                City
              </label>
              <input
                type="text"
                value={customCity}
                onChange={(e) => setCustomCity(e.target.value)}
                placeholder={activeCity || "City"}
                className="w-full rounded-xl border border-line bg-wash px-3 py-2.5 text-sm outline-none focus:border-accent focus:bg-surface"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-ink">
              Address / Area
            </label>
            <input
              type="text"
              value={customAddress}
              onChange={(e) => setCustomAddress(e.target.value)}
              placeholder="Optional street or station exit"
              className="w-full rounded-xl border border-line bg-wash px-3 py-2.5 text-sm outline-none focus:border-accent focus:bg-surface"
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-ink">
                Est. Cost
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={customAmount}
                onChange={(e) => setCustomAmount(e.target.value)}
                placeholder="0"
                className="w-full rounded-xl border border-line bg-wash px-3 py-2.5 text-sm tabular-nums outline-none focus:border-accent focus:bg-surface"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-ink">
                Currency
              </label>
              <select
                value={customCurrency}
                onChange={(e) =>
                  setCustomCurrency(e.target.value as CurrencyCode)
                }
                className="w-full rounded-xl border border-line bg-wash px-2.5 py-2.5 text-sm outline-none focus:border-accent focus:bg-surface"
              >
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-ink">
                Basis
              </label>
              <select
                value={customUnit}
                onChange={(e) =>
                  setCustomUnit(e.target.value as "per_person" | "group_total")
                }
                className="w-full rounded-xl border border-line bg-wash px-2 py-2.5 text-xs outline-none focus:border-accent focus:bg-surface"
              >
                <option value="per_person">Per Pax</option>
                <option value="group_total">Group Total</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-ink">
              Default Duration (mins)
            </label>
            <div className="flex gap-1.5">
              {[45, 60, 90, 120, 180].map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => setCustomDuration(mins)}
                  className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition ${
                    customDuration === mins
                      ? "bg-accent text-on-accent"
                      : "bg-wash text-muted hover:bg-selected"
                  }`}
                >
                  {mins}m
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-ink">
              Notes
            </label>
            <textarea
              rows={2}
              value={customNotes}
              onChange={(e) => setCustomNotes(e.target.value)}
              placeholder="Booking ref, tips, dress code..."
              className="w-full rounded-xl border border-line bg-wash px-3 py-2 text-sm outline-none focus:border-accent focus:bg-surface"
            />
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={(e) => handleCustomSubmit(e, null)}
              className="flex-1 rounded-xl border border-line bg-wash py-2.5 text-xs font-semibold text-ink hover:bg-selected"
            >
              Save
            </button>
            <ScheduleDayButton
              days={days}
              label="Save and add to day"
              disabled={!customName.trim()}
              onSelectDay={(dayId) => handleCustomSubmit(null, dayId)}
            />
          </div>
        </form>
      )}
    </ModalSheet>
  );
}
