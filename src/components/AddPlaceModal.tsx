"use client";

import { startTransition, useEffect, useRef, useState } from "react";
import { TrainFront } from "@/components/icons";
import { FilterBar } from "@/components/Shell";
import { formatDayShortDate } from "@/lib/trip-helpers";
import { formatMinutesToTime } from "@/lib/travel";
import { CHECK_OUT } from "@/lib/bookings";
import { toMinutes } from "@/lib/day-plan";
import { Field } from "@/components/Field";
import { ModalSheet } from "@/components/ModalSheet";
import { ScheduleDayButton } from "@/components/ScheduleDayButton";
import { PlacesSearchPane } from "@/components/add-place/PlacesSearchPane";
import { KlookSearchPane } from "@/components/add-place/KlookSearchPane";
import { CustomPlaceForm } from "@/components/add-place/CustomPlaceForm";
import { resolveCityMeta } from "@/lib/city-catalog";
import { savedPlaceLookup } from "@/lib/place-match";
import { stayNotes, type StayDraft } from "@/lib/stay-reader";
import {
  placeResultToSavedPlace,
  searchPlacesClient,
  type DiscoverCategoryFilter,
  type PlaceSearchResult,
} from "@/lib/client-services";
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
  /** A stay read from a booking, filled in to be checked */
  draft?: StayDraft | null;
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
  draft,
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
    if (draft) {
      setMode("custom");
      pickedRef.current.category = true;
      setCustomName(draft.name);
      setCustomCategory("stay");
      setCustomAddress(draft.address ?? "");
      setCustomNights(draft.nights);
      setCustomNotes(stayNotes(draft));
    }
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
          // What the booking printed in the hotel's script, while it is still about this hotel
          ...(draft?.localName && customName.trim() === draft.name ? { localName: draft.localName } : {}),
          ...(draft?.localAddress && customAddress.trim() === draft.address ? { localAddress: draft.localAddress } : {}),
          lat: resolvedMeta?.lat ?? 0,
          lng: resolvedMeta?.lng ?? 0,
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
        <PlacesSearchPane
          placeQuery={placeQuery}
          onPlaceQueryChange={setPlaceQuery}
          searchCity={searchCity}
          onSearchCityChange={setSearchCity}
          searchCategory={searchCategory}
          onSearchCategoryChange={setSearchCategory}
          tripCities={tripCities}
          placeLoading={placeLoading}
          waitingForLive={waitingForLive}
          placeNotice={placeNotice}
          shownPlaces={shownPlaces}
          placeResultsCount={placeResults.length}
          days={days}
          findSaved={findSaved}
          alreadySaved={alreadySaved}
          onSubmitSearch={(q) => void runPlaceSearch(q)}
          onSaveResult={saveFromPlaceResult}
          onSwitchToCustom={(name) => {
            nameCustom(name);
            setCustomCity(searchCity);
            setCustomCurrency(resolveCityMeta(searchCity)?.currency ?? rates.home);
            setMode("custom");
          }}
        />
      )}

      {/* TAB 2: KLOOK URL / ACTIVITY SEARCH */}
      {mode === "klook" && (
        <KlookSearchPane
          klookInput={klookInput}
          onKlookInputChange={setKlookInput}
          klookLoading={klookLoading}
          waitingForKlook={waitingForKlook}
          klookNotice={klookNotice}
          klookResults={klookResults}
          visibleKlook={visibleKlook}
          onShowMore={() => setVisibleKlook((n) => n + 24)}
          klookSearchUrl={klookSearchUrl}
          days={days}
          rates={rates}
          findSaved={findSaved}
          alreadySaved={alreadySaved}
          onSubmitLookup={(input) => void runKlookLookup(input)}
          onSaveResult={saveFromKlookResult}
        />
      )}

      {/* TAB 3: CUSTOM ENTRY */}
      {mode === "custom" && (
        <CustomPlaceForm
          formRef={customForm}
          activeCity={activeCity}
          customName={customName}
          onNameChange={nameCustom}
          customCategory={customCategory}
          onCategoryChange={(next) => {
            pickedRef.current.category = true;
            setCustomCategory(next);
          }}
          customCity={customCity}
          onCityChange={setCustomCity}
          customAddress={customAddress}
          onAddressChange={setCustomAddress}
          customAmount={customAmount}
          onAmountChange={setCustomAmount}
          customCurrency={customCurrency}
          onCurrencyChange={setCustomCurrency}
          customUnit={customUnit}
          onUnitChange={setCustomUnit}
          isStay={isStay}
          tripDays={tripDays}
          checkIn={checkIn}
          checkInTime={checkInTime}
          onCheckInTimeChange={setPickedCheckIn}
          customNights={customNights}
          onNightsChange={setCustomNights}
          checkOutTime={checkOutTime}
          onCheckOutTimeChange={setCheckOutTime}
          customDuration={customDuration}
          onDurationChange={(m) => {
            pickedRef.current.duration = true;
            setCustomDuration(m);
          }}
          customNotes={customNotes}
          onNotesChange={setCustomNotes}
          onSubmit={(e) => handleCustomSubmit(e, activeDayId)}
        />
      )}
    </ModalSheet>
  );
}
