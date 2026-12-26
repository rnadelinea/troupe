"use client";

import { startTransition, useEffect, useRef, useState } from "react";
import { Check, ExternalLink, MapPinned } from "lucide-react";
import { Dots } from "@/components/Dots";
import { Bookmark, TrainFront } from "@/components/icons";
import { KlookMark } from "@/components/KlookMark";
import { FilterBar, IconButton } from "@/components/Shell";
import { formatDayShortDate } from "@/lib/trip-helpers";
import { formatDuration, formatMinutesToTime } from "@/lib/travel";
import { CHECK_OUT } from "@/lib/bookings";
import { toMinutes } from "@/lib/day-plan";
import { CheckOutFields } from "@/components/CheckOutFields";
import { Field } from "@/components/Field";
import { ModalSheet } from "@/components/ModalSheet";
import { PlacePhoto } from "@/components/PlacePhoto";
import { TypePicker } from "@/components/TypePicker";
import { ScheduleDayButton } from "@/components/ScheduleDayButton";
import { resolveCityMeta } from "@/lib/city-catalog";
import { savedPlaceLookup } from "@/lib/place-match";
import {
  placeResultToSavedPlace,
  searchPlacesClient,
  type DiscoverCategoryFilter,
  type PlaceSearchResult,
} from "@/lib/client-services";
import {
  convertToPhp,
  formatCurrency,
  formatHome,
  SUPPORTED_CURRENCIES,
} from "@/lib/currency";
import { lookupKlookClient, type KlookCatalogItem as KlookItem } from "@/lib/klook-client";
import type {
  CurrencyCode,
  ExchangeRatesState,
  PlaceCategory,
  PlaceList,
  SavedPlace,
  TripDay,
} from "@/types/trip";

type PlaceSearchItem = PlaceSearchResult;

const ADD_MODES = [
  { id: "places" as const, label: "Places" },
  { id: "klook" as const, label: "Klook" },
  { id: "custom" as const, label: "Your own" },
];

const DURATIONS = [45, 60, 90, 120, 180];

const SEARCH_CATEGORIES: Array<{ id: DiscoverCategoryFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "sights", label: "Sights" },
  { id: "restaurants", label: "Food" },
  { id: "cafes", label: "Cafes" },
  { id: "activities", label: "Activities" },
  { id: "shopping", label: "Shopping" },
];

interface AddPlaceModalProps {
  onAddTransit?: () => void;
  open: boolean;
  onClose: () => void;
  activeCity: string;
  tripCities?: string[];
  days: TripDay[];
  activeDayId: string;
  activeDayLabel: string;
  /** Opened from a time in the schedule, where only saving it would leave the time empty */
  atTime?: boolean;
  savedPlaces: SavedPlace[];
  currentUserId: string;
  rates: ExchangeRatesState;
  placeLists: PlaceList[];
  defaultListId?: string | null;
  initialMode?: "places" | "klook" | "custom";
  tripDays: TripDay[];
  /** When a hotel added here would start */
  checkInStart: number;
  onSavePlace: (
    place: SavedPlace,
    scheduleDayId?: string | null,
    nights?: number,
    checkOutStart?: number,
    checkInStart?: number
  ) => void;
}

export function AddPlaceModal({
  onAddTransit,
  open,
  onClose,
  activeCity,
  tripCities = [],
  days,
  activeDayId,
  activeDayLabel,
  atTime = false,
  savedPlaces,
  currentUserId,
  rates,
  placeLists,
  defaultListId = null,
  initialMode = "places",
  tripDays,
  checkInStart,
  onSavePlace,
}: AddPlaceModalProps) {
  const [mode, setMode] = useState<"places" | "klook" | "custom">(initialMode);
  const [selectedListId, setSelectedListId] = useState<string>(defaultListId ?? "");
  const findSaved = savedPlaceLookup(savedPlaces);
  const alreadySaved = (place?: SavedPlace) => Boolean(place && (!selectedListId || place.listIds?.includes(selectedListId)));

  // Places Search state
  const [placeQuery, setPlaceQuery] = useState("");
  const [searchCity, setSearchCity] = useState(activeCity);
  const [searchCategory, setSearchCategory] = useState<DiscoverCategoryFilter>("all");
  const [placeLoading, setPlaceLoading] = useState(false);
  const [waitingForLive, setWaitingForLive] = useState(false);
  const [placeNotice, setPlaceNotice] = useState<string | null>(null);
  const searchTimer = useRef<number | undefined>(undefined);
  const [placeResults, setPlaceResults] = useState<PlaceSearchItem[]>([]);
  // The first screenful opens with the sheet, the rest follow once it has settled
  const [showAll, setShowAll] = useState(false);
  const shownPlaces = showAll ? placeResults : placeResults.slice(0, 10);
  useEffect(() => {
    if (!open) return setShowAll(false);
    if (showAll || placeResults.length === 0) return;
    const timer = window.setTimeout(() => startTransition(() => setShowAll(true)), 450);
    return () => window.clearTimeout(timer);
  }, [open, showAll, placeResults.length]);
  const searchSeqRef = useRef(0);

  // Klook URL / Search state
  const [klookInput, setKlookInput] = useState("");
  const [klookLoading, setKlookLoading] = useState(false);
  const [klookResults, setKlookResults] = useState<KlookItem[]>([]);
  const [visibleKlook, setVisibleKlook] = useState(24);
  const lookupRequest = useRef(0);
  const klookTimer = useRef<number | undefined>(undefined);
  const [waitingForKlook, setWaitingForKlook] = useState(false);
  const [klookNotice, setKlookNotice] = useState<string | null>(null);
  const [klookSearchUrl, setKlookSearchUrl] = useState<string | null>(null);

  // Custom entry state
  const [customName, setCustomName] = useState("");
  const [customCategory, setCustomCategory] = useState<PlaceCategory>("sight");
  const [customCity, setCustomCity] = useState(activeCity);
  const [customAddress, setCustomAddress] = useState("");
  const [customAmount, setCustomAmount] = useState("");
  const [customCurrency, setCustomCurrency] = useState<CurrencyCode>(
    () => resolveCityMeta(activeCity)?.currency ?? rates.home
  );
  const [customUnit, setCustomUnit] = useState<"per_person" | "group_total">(
    "per_person"
  );
  const [customDuration, setCustomDuration] = useState(90);
  const [customNotes, setCustomNotes] = useState("");
  const [customNights, setCustomNights] = useState(1);
  const customForm = useRef<HTMLFormElement>(null);
  /** Null until it is changed from the usual */
  const [pickedCheckIn, setPickedCheckIn] = useState<string | null>(null);
  const checkInTime = pickedCheckIn ?? formatMinutesToTime(checkInStart);
  const [checkOutTime, setCheckOutTime] = useState(formatMinutesToTime(CHECK_OUT));
  // With several days on offer, the check-in day is only chosen at the end
  const checkIn = days.length === 1 ? tripDays.findIndex((d) => d.id === activeDayId) : -1;
  const isStay = customCategory === "stay";
  // "Dinner" again starts out like the last one, until you say otherwise
  const pickedRef = useRef({ category: false, duration: false });
  function nameCustom(name: string) {
    setCustomName(name);
    const same = savedPlaces.find((p) => p.name.trim().toLowerCase() === name.trim().toLowerCase());
    if (!same) return;
    if (!pickedRef.current.category) setCustomCategory(same.category);
    if (!pickedRef.current.duration && same.category !== "stay") setCustomDuration(same.defaultDurationMinutes);
  }

  const tripCitiesKey = tripCities.join(",");

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    pickedRef.current = { category: false, duration: false };
    setCustomName("");
    setCustomAddress("");
    setCustomAmount("");
    setCustomNotes("");
    setCustomUnit("per_person");
    setCustomCategory("sight");
    setCustomDuration(90);
    setCustomNights(1);
    setPickedCheckIn(null);
    setCheckOutTime(formatMinutesToTime(CHECK_OUT));
    setSearchCity(activeCity);
    setSearchCategory("all");
    setCustomCity(activeCity);
    setCustomCurrency(resolveCityMeta(activeCity)?.currency ?? rates.home);
    setSelectedListId(defaultListId ?? "");
    setPlaceQuery("");
    setKlookInput("");
    setKlookNotice(null);
    setPlaceResults([]);
    setKlookResults([]);
    setKlookSearchUrl(null);
    // A companion editing this day's city should not reset an open form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open || mode !== "places") return;
    const q = placeQuery.trim();
    setPlaceResults([]);
    setPlaceNotice(null);
    setWaitingForLive(q.length >= 2);
    void runPlaceSearch(q, Boolean(q));
    if (q.length >= 2) {
      searchTimer.current = window.setTimeout(() => void runPlaceSearch(q), 300);
    }
    return () => {
      searchSeqRef.current++;
      window.clearTimeout(searchTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, searchCity, searchCategory, placeQuery, tripCitiesKey]);

  async function runPlaceSearch(q: string, skipLive = false) {
    const seq = ++searchSeqRef.current;
    if (!skipLive) {
      window.clearTimeout(searchTimer.current);
      setWaitingForLive(false);
    }
    setPlaceLoading(true);
    setPlaceNotice(null);
    try {
      const data = await searchPlacesClient({ q, city: searchCity, tripCities, category: searchCategory, skipLive });
      if (seq === searchSeqRef.current) setPlaceResults(data.results);
    } catch {
      if (seq === searchSeqRef.current) setPlaceNotice("Couldn’t search places. Try again.");
    } finally {
      if (seq === searchSeqRef.current) setPlaceLoading(false);
    }
  }

  useEffect(() => {
    if (!open || mode !== "klook") return;
    setKlookResults([]);
    setKlookSearchUrl(null);
    setKlookNotice(null);
    setKlookLoading(false);
    setWaitingForKlook(Boolean(klookInput.trim()));
    if (klookInput.trim()) {
      klookTimer.current = window.setTimeout(() => void runKlookLookup(klookInput), 300);
    } else {
      void runKlookLookup("");
    }
    return () => {
      lookupRequest.current++;
      window.clearTimeout(klookTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, activeCity, klookInput, tripCitiesKey]);

  async function runKlookLookup(input: string) {
    window.clearTimeout(klookTimer.current);
    setWaitingForKlook(false);
    const request = ++lookupRequest.current;
    setVisibleKlook(24);
    setKlookSearchUrl(null);
    setKlookLoading(true);
    setKlookNotice(null);
    const trimmed = input.trim();
    const isUrl = /^https?:\/\/(?:[\w-]+\.)*klook\.com\//i.test(trimmed);

    try {
      const data = await lookupKlookClient(
        isUrl
          ? { url: trimmed, cityHint: activeCity, tripCities }
          : { query: trimmed, cityHint: activeCity, tripCities }
      );
      if (request !== lookupRequest.current) return;
      if (data.mode === "url" && data.result) {
        setKlookResults([data.result]);
        setKlookNotice(data.message ?? "Found a saved listing. Confirm the price on Klook.");
      } else {
        setKlookResults(data.results ?? []);
        setKlookSearchUrl(data.klookSearchUrl ?? null);
      }
    } catch {
      if (request === lookupRequest.current) setKlookNotice("Couldn’t load activities. Try again.");
    } finally {
      if (request === lookupRequest.current) setKlookLoading(false);
    }
  }

  function saveFromPlaceResult(item: PlaceSearchItem, scheduleDayId?: string | null) {
    const place = placeResultToSavedPlace(item, {
      memberId: currentUserId,
      explicitListIds: selectedListId ? [selectedListId] : [],
      home: rates.home,
    });
    onSavePlace(place, scheduleDayId ?? null);
    onClose();
  }

  function saveFromKlookResult(item: KlookItem, scheduleDayId?: string | null) {
    const now = new Date().toISOString();
    // Most listings only say the city, whose center stands for "somewhere in it"
    const spot = item.lat == null || item.lng == null ? resolveCityMeta(item.city) : item;
    const place: SavedPlace = {
      id: `sp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: item.title,
      category: item.category,
      defaultDurationMinutes: item.durationMinutes,
      location: {
        auto: spot?.lat == null || spot.lng == null ? null : {
          address: item.address || item.city,
          city: item.city,
          lat: spot.lat,
          lng: spot.lng,
        },
        manual: null,
        isOverridden: false,
        source: "klook",
        sourceLabel: "Klook Activity",
        sourceUrl: item.klookUrl,
        fetchedAt: now,
      },
      budget: {
        auto: item.price == null ? null : {
          amount: item.price,
          currency: item.currency,
          unit: item.group ? "group_total" : "per_person",
        },
        manual: null,
        isOverridden: false,
        source: "klook",
        sourceLabel: "Klook",
        sourceUrl: item.klookUrl,
        fetchedAt: now,
      },
      klookUrl: item.klookUrl,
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
    if (!customName.trim() || !customForm.current?.reportValidity()) return;
    const now = new Date().toISOString();
    const parsedAmount = Number(customAmount) || 0;

    const resolvedMeta = resolveCityMeta(customCity.trim() || activeCity);
    const place: SavedPlace = {
      id: `sp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: customName.trim(),
      category: customCategory,
      defaultDurationMinutes: isStay ? 30 : customDuration,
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

    // A blank time is left to the app
    const timeOf = (time: string) => (time ? toMinutes(time) : undefined);
    onSavePlace(
      place,
      scheduleDayId ?? null,
      ...(isStay ? [customNights, timeOf(checkOutTime), timeOf(checkInTime)] : [])
    );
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
      dirty={Boolean(customName || customAddress || customAmount || customNotes)}
      subtitle={`${activeCity}, ${activeDayLabel}`}
      cover={
        <FilterBar
          label="How to add it"
          options={ADD_MODES}
          value={mode}
          onChange={setMode}
        />
      }
      footer={
        mode === "custom" && (
          <>
            {!atTime && (
              <button
                type="button"
                disabled={!customName.trim()}
                onClick={(e) => handleCustomSubmit(e, null)}
                className="secondary flex-1"
              >
                {days.length === 1 ? "Save for later" : "Save"}
              </button>
            )}
            <ScheduleDayButton
              days={days}
              label={days.length === 1 ? `Add to ${formatDayShortDate(days[0].date)}` : "Add to plan"}
              fullWidth={atTime}
              disabled={!customName.trim()}
              onSelectDay={(dayId) => handleCustomSubmit(null, dayId)}
            />
          </>
        )
      }
    >
      {onAddTransit && mode === "places" && (
        <button type="button" className="ride-shortcut" onClick={onAddTransit}>
          <TrainFront aria-hidden="true" /> Add transit
          <span>Train, bus, car & more</span>
        </button>
      )}
      {/* Optional Save-to-List picker */}
      {placeLists.length > 0 && (mode === "custom" || selectedListId) && (
        <div className="slip mb-3">
          <Field label="Save to list">
          <select
            value={selectedListId}
            onChange={(e) => setSelectedListId(e.target.value)}
            className="sheet-field w-full"
          >
            <option value="">None</option>
            {placeLists.map((list) => (
              <option key={list.id} value={list.id}>
                {list.name}
              </option>
            ))}
          </select>
          </Field>
        </div>
      )}

      {/* TAB 1: PLACES SEARCH */}
      {mode === "places" && (
        <div className="space-y-3">
          <div className="slip">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runPlaceSearch(placeQuery.trim());
            }}
            className="slip-search"
          >
              <input
                type="search"
                enterKeyHint="search"
                value={placeQuery}
                onChange={(e) => setPlaceQuery(e.target.value)}
                aria-label="Search or paste a Maps link"
                placeholder="Name or Maps link"
              />
            <button
              type="submit"
              disabled={placeLoading}
            >
              {placeLoading ? (
                <Dots label="Searching places" />
              ) : (
                "Search"
              )}
            </button>
          </form>

          <div className="slip-row slip-filters">
            {tripCities.length > 1 && (
              <select
                aria-label="City"
                value={searchCity}
                onChange={(e) => setSearchCity(e.target.value)}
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
              onChange={(e) => setSearchCategory(e.target.value as typeof searchCategory)}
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
                <div
                  key={item.id}
                  className="place-row py-1.5"
                >
                  <div className="flex items-center gap-1">
                    <span className="result-photo">
                      <PlacePhoto tripId="" name={item.name} city={item.city} category={item.category} thumbnail="small" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-medium text-ink">{item.name}</p>
                      <p className="truncate text-[15px] text-muted">{item.city}</p>
                    </div>
                    <IconButton
                      icon={saved ? Check : Bookmark}
                      disabled={saved}
                      label={saved ? `${item.name} is already saved` : `Save ${item.name}`}
                      onClick={() => saveFromPlaceResult(item, null)}
                    />
                    <ScheduleDayButton
                      iconOnly
                      days={days}
                      ariaLabel={`Add ${item.name} to the plan`}
                      onSelectDay={(dayId) => saveFromPlaceResult(item, dayId)}
                    />
                  </div>
                </div>
              );
            })}
            {placeNotice && <p role="status" className="py-2 text-sm text-warning">{placeNotice}</p>}
            {!placeLoading && !waitingForLive && placeResults.length === 0 && (
              <div className="py-6 text-center text-sm text-muted" role="status">
                {!placeNotice && <p>Nothing found</p>}
                {placeQuery.trim() && !/^https?:/.test(placeQuery.trim()) && (
                  <button
                    type="button"
                    className="text-action"
                    onClick={() => {
                      nameCustom(placeQuery.trim());
                      setCustomCity(searchCity);
                      setCustomCurrency(resolveCityMeta(searchCity)?.currency ?? rates.home);
                      setMode("custom");
                    }}
                  >
                    Add “{placeQuery.trim()}” yourself
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: KLOOK URL / ACTIVITY SEARCH */}
      {mode === "klook" && (
        <div className="space-y-3">
          <div className="slip">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runKlookLookup(klookInput);
            }}
            className="slip-search"
          >
              <input
                type="search"
                enterKeyHint="search"
                value={klookInput}
                onChange={(e) => setKlookInput(e.target.value)}
                aria-label="Search or paste a Klook link"
                placeholder="Kansai, Da Nang, activity or link"
              />
            <button
              type="submit"
              disabled={klookLoading}
            >
              {klookLoading ? (
                <Dots label="Searching Klook" />
              ) : (
                "Search"
              )}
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
            {klookResults.some(item => item.packagePrice != null) && (
              <p className="pb-2 text-xs text-muted">
                Sample prices vary by package. Set your budget after checking Klook.
              </p>
            )}
            {klookResults.slice(0, visibleKlook).map((item) => {
              const price = item.price ?? item.packagePrice;
              const saved = alreadySaved(findSaved({ name: item.title, city: item.city }));
              return (
                <div
                  key={item.id}
                  className="py-1.5"
                >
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
                        {price == null ? "Check price on Klook" : (
                          <>
                            {item.price == null ? "Sample package" : "Est."} {formatCurrency(price, item.currency)}
                            {item.currency !== rates.home && ` · ${formatHome(convertToPhp(price, item.currency, rates.toPhp), rates)}`}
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
                      onClick={() => saveFromKlookResult(item, null)}
                    />
                    <ScheduleDayButton
                      iconOnly
                      days={days}
                      ariaLabel={`Add ${item.title} to the plan`}
                      onSelectDay={(dayId) => saveFromKlookResult(item, dayId)}
                    />
                  </div>
                </div>
              );
            })}

            {visibleKlook < klookResults.length && (
              <button type="button" className="text-action" onClick={() => setVisibleKlook(n => n + 24)}>
                Show {Math.min(24, klookResults.length - visibleKlook)} more
              </button>
            )}
            {!klookLoading && !waitingForKlook && !klookNotice && klookResults.length === 0 && (
              <p role="status" className="py-6 text-center text-sm text-muted">
                Nothing found
              </p>
            )}

            {klookSearchUrl && (
              <a
                href={klookSearchUrl}
                target="_blank"
                rel="noreferrer"
                className="text-action"
              >
                <KlookMark label="" />
                <span>See all on Klook</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: CUSTOM ENTRY */}
      {mode === "custom" && (
        <form
          ref={customForm}
          onSubmit={(e) => handleCustomSubmit(e, activeDayId)}
          className="slip"
        >
          <Field label="Name">
            <input
              type="text"
              required
              value={customName}
              onChange={(e) => nameCustom(e.target.value)}
              className="sheet-field w-full"
            />
          </Field>

          <TypePicker value={customCategory} onChange={(next) => {
            pickedRef.current.category = true;
            setCustomCategory(next);
          }} />
          <div className="slip-row">
            <Field label="City">
              <input
                type="text"
                value={customCity}
                onChange={(e) => setCustomCity(e.target.value)}
                placeholder={activeCity || "City"}
                className="sheet-field w-full"
              />
            </Field>
          </div>

          <Field label="Address">
            <input
              type="text"
              value={customAddress}
              onChange={(e) => setCustomAddress(e.target.value)}
              className="sheet-field w-full"
            />
          </Field>

          <div className="slip-row slip-money">
            <Field label="Cost">
              <input
                type="number"
                min="0"
                step="any"
                value={customAmount}
                onChange={(e) => setCustomAmount(e.target.value)}
                placeholder="0"
                className="sheet-field w-full tabular-nums"
              />
            </Field>
            <Field label="Currency">
              <select
                value={customCurrency}
                onChange={(e) =>
                  setCustomCurrency(e.target.value as CurrencyCode)
                }
                className="sheet-field w-full"
              >
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Price is">
              <select
                value={customUnit}
                onChange={(e) =>
                  setCustomUnit(e.target.value as "per_person" | "group_total")
                }
                className="sheet-field w-full"
              >
                <option value="per_person">Per person</option>
                <option value="group_total">Whole group</option>
              </select>
            </Field>
          </div>

          {isStay && (
            <Field label="Check-in time">
              <input type="time" value={checkInTime} onChange={(e) => setPickedCheckIn(e.target.value)} />
            </Field>
          )}
          {isStay ? (
            checkIn < tripDays.length - 1 && (
              <CheckOutFields
                days={tripDays}
                checkIn={checkIn}
                nights={customNights}
                time={checkOutTime}
                onNights={setCustomNights}
                onTime={setCheckOutTime}
              />
            )
          ) : (
            <div className="cell-stack" role="group" aria-labelledby="custom-length">
              <span id="custom-length" className="cell-label">
                Duration
              </span>
              <FilterBar
                label="Duration"
                options={[...new Set([...DURATIONS, customDuration])].sort((a, b) => a - b).map((m) => ({ id: `${m}`, label: formatDuration(m) }))}
                value={`${customDuration}`}
                onChange={(m) => {
                  pickedRef.current.duration = true;
                  setCustomDuration(Number(m));
                }}
              />
            </div>
          )}

          <Field label="Notes">
            <textarea
              rows={2}
              value={customNotes}
              onChange={(e) => setCustomNotes(e.target.value)}
              className="sheet-field w-full"
            />
          </Field>
        </form>
      )}
    </ModalSheet>
  );
}
