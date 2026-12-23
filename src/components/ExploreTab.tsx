"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { ExploreTiers } from "./ExploreTiers";
import { TierMap } from "./TierMap";
import { Search, SlidersHorizontal } from "@/components/icons";
import { Field, FIELD } from "@/components/Field";
import { PhotoOffer } from "@/components/TripMedia";
import { livePlaces } from "@/lib/live-places";
import { ModalSheet } from "@/components/ModalSheet";
import { PlaceCard, type PlaceLook } from "@/components/PlaceCard";
import { FilterBar, IconButton, SectionHeader } from "@/components/Shell";
import { doesPlaceMatchCityToken, normalizeDestinationToken } from "@/lib/city-catalog";
import {
  discoverLivePlacesForCity,
  placeResultToSavedPlace,
  type DiscoverCategoryFilter,
  type PlaceSearchResult,
} from "@/lib/client-services";
import { findGuide } from "@/lib/guide";
import { useGlide } from "@/lib/motion";
import { useCatalog } from "@/lib/use-catalog";
import { formatHome, getBudgetPhpPerPerson } from "@/lib/currency";
import {
  getEffectiveField,
  type ExchangeRatesState,
  type Rank,
  type SavedPlace,
  type Trip,
} from "@/types/trip";

const KINDS: Array<{ id: DiscoverCategoryFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "sights", label: "Sights" },
  { id: "restaurants", label: "Food" },
  { id: "cafes", label: "Cafes" },
  { id: "activities", label: "Activities" },
  { id: "shopping", label: "Shopping" },
];
const LOOKS: Array<{ id: PlaceLook; label: string }> = [
  { id: "normal", label: "Large" },
  { id: "list", label: "List" },
  { id: "icons", label: "Tier list" },
  { id: "shop", label: "Shop" },
];
const LAYOUT: Record<PlaceLook, string> = {
  normal: "layout-gallery",
  list: "layout-index",
  icons: "layout-icons",
  shop: "layout-shop",
};
const LOOK_KEY = "troupe_explore_view_v1";
const PAGE = 12;
const keyOf = normalizeDestinationToken;

const isIn = (item: PlaceSearchResult, city: string) =>
  doesPlaceMatchCityToken(item.city, "", city) !== null || keyOf(item.city) === keyOf(city);

interface ExploreTabProps {
  trip: Trip;
  tripCities: string[];
  currentUserId: string;
  rates: ExchangeRatesState;
  tools: ReactNode;
  onOpenPlace: (place: SavedPlace) => void;
  onToggleSave: (place: SavedPlace) => void;
  onRank: (place: string, rank?: Rank) => void;
  onSearch: () => void;
}

export function ExploreTab({
  trip,
  tripCities: visited,
  currentUserId,
  rates,
  tools,
  onOpenPlace,
  onToggleSave,
  onRank,
  onSearch,
}: ExploreTabProps) {
  // Tokyo goes last, in the chips and in the list
  const tripCities = useMemo(() => {
    const isTokyo = (name: string) => keyOf(name) === "tokyo";
    return [...visited.filter((name) => !isTokyo(name)), ...visited.filter(isTokyo)];
  }, [visited]);
  const [filter, setFilter] = useState("all");
  /** The city the map opens on: the one being looked at before it */
  const [nearCity, setNearCity] = useState<string | null>(null);
  const [look, setLook] = useState<PlaceLook>("normal");
  const resultsRef = useRef<HTMLDivElement>(null);
  const keepRef = useRef<Element | null>(null);

  useEffect(() => {
    const last = LOOKS.find((l) => l.id === localStorage.getItem(LOOK_KEY));
    if (last) setLook(last.id);
  }, []);

  function changeLook(next: PlaceLook) {
    if (next === look) return;
    // The place at the top of the screen stays there in the new view
    keepRef.current =
      window.scrollY > 0
        ? ([...(resultsRef.current?.children ?? [])].find(
            (card) => card.getBoundingClientRect().bottom > 140
          ) ?? null)
        : null;
    localStorage.setItem(LOOK_KEY, next);
    setLook(next);
  }

  useLayoutEffect(() => {
    keepRef.current?.scrollIntoView();
    keepRef.current = null;
  }, [look]);
  const [kind, setKind] = useState<DiscoverCategoryFilter>("all");
  const [hideSaved, setHideSaved] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [choosing, setChoosing] = useState(false);
  const filtering = kind !== "all" || hideSaved;
  const [live, setLive] = useState<PlaceSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const searchedRef = useRef<Set<string>>(new Set());
  const catalog = useCatalog(tripCities);

  const options = [
    { id: "all", label: "All" },
    { id: "map", label: "Map" },
    ...tripCities.map((city) => ({ id: city, label: city })),
  ];
  const active = options.some((o) => o.id === filter) ? filter : "all";
  const city = tripCities.includes(active) ? active : null;
  function selectDestination(id: string) {
    if (id === "map") setNearCity(city);
    setFilter(id);
    setShown(PAGE);
    setMessage(null);
    window.scrollTo(0, 0);
  }
  const targetCity = city ?? tripCities[0] ?? "";
  const saved = new Map(trip.savedPlaces.map((p) => [keyOf(p.name), p]));

  const seen = new Set<string>();
  const results = [...(catalog ?? []), ...live].filter((item) => {
    const key = keyOf(item.name);
    const identity = JSON.stringify([keyOf(item.city), key || item.name]);
    if (seen.has(identity)) return false;
    seen.add(identity);
    if (city && !isIn(item, city)) return false;
    if (kind !== "all" && item.listCategoryKey !== kind) return false;
    return !hideSaved || !saved.has(key);
  });
  const toPlace = (item: PlaceSearchResult) =>
    saved.get(keyOf(item.name)) ??
    placeResultToSavedPlace(item, {
      memberId: currentUserId,
      placeLists: trip.placeLists ?? [],
    });

  useGlide(resultsRef, `${look} ${active} ${kind}`, { fade: true });

  async function findMore(first = false) {
    if (!targetCity || targetCity.toLowerCase() === "destination") return;
    setSearching(true);
    setMessage(null);
    try {
      const found = first ? await livePlaces(targetCity) : await discoverLivePlacesForCity({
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
      setShown((n) => n + PAGE);
    } catch {
      setMessage("Couldn’t search right now. Check your connection and try again.");
    } finally {
      setSearching(false);
    }
  }

  // A city with no suggestions of its own searches the web by itself, once
  const empty = catalog !== null && results.length === 0 && kind === "all";
  useEffect(() => {
    if (!empty || hideSaved || searchedRef.current.has(targetCity)) return;
    searchedRef.current.add(targetCity);
    void findMore(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [empty, targetCity]);

  const more = (hidden: boolean) => (
    <div className="result-more">
      {results.length === 0 && !searching && <h2>No places here yet</h2>}
      {message && <p role="status">{message}</p>}
      {hidden ? (
        <button type="button" className="secondary" onClick={() => setShown((n) => n + PAGE)}>
          Show more
        </button>
      ) : (
        targetCity && (
          <button
            type="button"
            className="secondary"
            disabled={searching}
            onClick={() => void findMore()}
          >
            {searching && <Loader2 className="animate-spin" aria-hidden="true" />}
            {searching ? "Searching…" : `Find more in ${targetCity}`}
          </button>
        )
      )}
    </div>
  );

  return (
    <section className="guide" aria-label="Explore">
      <SectionHeader
        title="Explore"
        tools={
          <>
            <IconButton icon={Search} label="Search or add a place" onClick={onSearch} />
            <span className={filtering ? "is-filtering" : undefined}>
              <IconButton
                icon={SlidersHorizontal}
                label={filtering ? "View and filters, some on" : "View and filters"}
                onClick={() => setChoosing(true)}
              />
            </span>
            {tools}
          </>
        }
      >
        <FilterBar
          label="Destinations"
          options={options}
          value={active}
          onChange={selectDestination}
        />
      </SectionHeader>

      <div className="winter">
        {active !== "map" && results.length > 0 && <PhotoOffer />}
        {catalog === null ? (
          <p className="blank" role="status">
            Loading places…
          </p>
        ) : active === "map" && results.length > 0 ? (
          <TierMap
            key={JSON.stringify([trip.id, currentUserId])}
            trip={trip}
            userId={currentUserId}
            onRank={onRank}
            results={results}
            near={nearCity ? (item) => isIn(item, nearCity) : undefined}
            toPlace={toPlace}
            isSaved={(item) => saved.has(keyOf(item.name))}
            onOpen={onOpenPlace}
            onSave={onToggleSave}
          />
        ) : look === "icons" ? (
          <ExploreTiers
            key={JSON.stringify([trip.id, currentUserId])}
            trip={trip}
            userId={currentUserId}
            onRank={onRank}
            results={results}
            shown={shown}
            more={more}
            toPlace={toPlace}
            isSaved={(item) => saved.has(keyOf(item.name))}
            onOpen={onOpenPlace}
            onSave={onToggleSave}
          />
        ) : (
          results.length > 0 && (
            <div ref={resultsRef} className={`guide-results ${LAYOUT[look]}`}>
              {results.slice(0, shown).map((item) => {
                const place = toPlace(item);
                const cost = getBudgetPhpPerPerson(
                  getEffectiveField(place.budget),
                  Math.max(1, trip.members.length),
                  rates.toPhp
                );
                const price =
                  cost > 0
                    ? formatHome(cost, rates)
                    : /^free\b/i.test(findGuide(item)?.cost ?? "")
                      ? "Free"
                      : "";
                const meta = { normal: item.city, list: item.city, icons: "", shop: price };
                return (
                  <PlaceCard
                    key={item.id}
                    tripId={trip.id}
                    place={place}
                    saved={saved.has(keyOf(item.name))}
                    look={look}
                    meta={city && look !== "shop" ? "" : meta[look]}
                    onOpen={() => onOpenPlace(place)}
                    onToggleSave={() => onToggleSave(place)}
                  />
                );
              })}
            </div>
          )
        )}

        {catalog !== null && look !== "icons" && !(active === "map" && results.length > 0) &&
          more(results.length > shown)}
      </div>

      <ModalSheet
        open={choosing}
        onClose={() => setChoosing(false)}
        title="View"
        cover={
          <FilterBar label="View" options={LOOKS} value={look} onChange={changeLook} />
        }
      >
        <div className="slip">
          <Field label="Destination">
            <select className={FIELD} value={active} onChange={e => selectDestination(e.target.value)}>
              {options.map(option => (
                <option key={option.id} value={option.id}>{option.label}</option>
              ))}
            </select>
          </Field>
          <Field label="Show">
            <select
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as DiscoverCategoryFilter);
                setShown(PAGE);
              }}
              className={FIELD}
            >
              {KINDS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
            </select>
          </Field>
          <label className="sheet-setting">
            Hide saved
            <input
              type="checkbox"
              role="switch"
              checked={hideSaved}
              onChange={(e) => setHideSaved(e.target.checked)}
              className="sheet-switch"
            />
          </label>
        </div>
      </ModalSheet>
    </section>
  );
}
