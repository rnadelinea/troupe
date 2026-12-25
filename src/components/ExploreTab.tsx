"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Dots } from "@/components/Dots";
import { ExploreTiers } from "./ExploreTiers";
import { TierMap } from "./TierMap";
import { Search, SlidersHorizontal } from "@/components/icons";
import { Field, FIELD } from "@/components/Field";
import {
  BrowseOutline,
  ExploreBrowse,
  planBrowse,
  ThemeTiles,
} from "@/components/ExploreBrowse";
import { livePlaces } from "@/lib/live-places";
import { ModalSheet } from "@/components/ModalSheet";
import { PlaceCard, type PlaceLook } from "@/components/PlaceCard";
import { PlacesToCome } from "@/components/Postcards";
import { FilterBar, IconButton, SectionHeader } from "@/components/Shell";
import { cityFirst, doesPlaceMatchCityToken, normalizeDestinationToken } from "@/lib/city-catalog";
import {
  discoverLivePlacesForCity,
  placeResultToSavedPlace,
  type DiscoverCategoryFilter,
  type PlaceSearchResult,
} from "@/lib/client-services";
import { findGuide } from "@/lib/guide";
import { useGlide } from "@/lib/motion";
import { steady } from "@/lib/steady";
import { useCatalog } from "@/lib/use-catalog";
import { convertToPhp, formatHome, getBudgetPhpPerPerson } from "@/lib/currency";
import { themeOf, type Theme } from "@/lib/themes";
import {
  getEffectiveField,
  type ExchangeRatesState,
  type Rank,
  type SavedPlace,
  type Trip,
  type TripMember,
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
  { id: "normal", label: "Browse" },
  { id: "list", label: "List" },
  { id: "icons", label: "Tier list" },
  { id: "shop", label: "Shop" },
];
const LAYOUT: Record<PlaceLook, string> = {
  normal: "layout-shop",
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
  /** Where the open day is */
  dayCity: string;
  currentUserId: string;
  rates: ExchangeRatesState;
  tools: ReactNode;
  onOpenPlace: (place: SavedPlace) => void;
  onToggleSave: (place: SavedPlace) => void;
  onRank: (place: string, rank?: Rank) => void;
  onTakeRanks: (member: TripMember) => void;
  onSearch: () => void;
}

export const ExploreTab = memo(function ExploreTab({
  trip,
  tripCities: visited,
  dayCity,
  currentUserId,
  rates,
  tools,
  onOpenPlace,
  onToggleSave,
  onRank,
  onTakeRanks,
  onSearch,
}: ExploreTabProps) {
  // The open day's city goes first, in the chips and in the list
  const tripCities = useMemo(() => cityFirst(visited, dayCity), [visited, dayCity]);
  const [filter, setFilter] = useState("all");
  /** The city the map opens on: the one being looked at before it. Otherwise it's where the trip goes */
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
  /** The kind of place picked under the big pictures, or every one of them */
  const [theme, setTheme] = useState<Theme | "all" | null>(null);
  const filtering = kind !== "all" || hideSaved;
  const [live, setLive] = useState<PlaceSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const searchedRef = useRef<Set<string>>(new Set());
  const catalog = useCatalog(tripCities, trip);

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
    setTheme(null);
    setShown(PAGE);
    setMessage(null);
    window.scrollTo(0, 0);
  }
  const pickTheme = useCallback((next: Theme | "all" | null) => {
    setTheme(next);
    setShown(PAGE);
    window.scrollTo(0, 0);
  }, []);
  const on = steady(useRef(null), { selectDestination });
  const near = nearCity ? [nearCity] : [...new Set(trip.days.flatMap((d) => [d.city, d.transferToCity ?? ""]))].filter(Boolean);
  const targetCity = city ?? tripCities[0] ?? "";
  const saved = useMemo(() => new Map(trip.savedPlaces.map((p) => [keyOf(p.name), p])), [trip.savedPlaces]);

  // Hundreds of places, so they're only gone through when what's asked for changes
  const left = hideSaved ? saved : null;
  const everything = useMemo(() => {
    const seen = new Set<string>();
    return [...(catalog ?? []), ...live].filter((item) => {
      const key = keyOf(item.name);
      const identity = JSON.stringify([keyOf(item.city), key || item.name]);
      if (seen.has(identity)) return false;
      seen.add(identity);
      if (city && !isIn(item, city)) return false;
      if (kind !== "all" && item.listCategoryKey !== kind) return false;
      return !left?.has(key);
    });
  }, [catalog, live, city, kind, left]);
  const inBrowse = look === "normal" && active !== "map" && kind === "all";
  const picked = inBrowse && theme !== "all" ? theme : null;
  const results = useMemo(
    () => (picked ? everything.filter((item) => themeOf(item) === picked) : everything),
    [everything, picked]
  );
  // Null shows the grid: a kind is picked, one page holds every place, or no row has enough to show
  const browsePlan = useMemo(
    () => (inBrowse && !theme && everything.length > PAGE ? planBrowse(everything, city, tripCities) : null),
    [inBrowse, theme, everything, city, tripCities]
  );
  // A place not saved yet stays the same one from draw to draw, so its card can tell it hasn't changed
  const draftOf = useMemo(() => {
    const drafts = new WeakMap<PlaceSearchResult, SavedPlace>();
    return (item: PlaceSearchResult) => {
      let draft = drafts.get(item);
      if (!draft) {
        draft = placeResultToSavedPlace(item, { memberId: currentUserId, placeLists: trip.placeLists ?? [] });
        drafts.set(item, draft);
      }
      return draft;
    };
  }, [currentUserId, trip.placeLists]);
  const toPlace = useCallback((item: PlaceSearchResult) => saved.get(keyOf(item.name)) ?? draftOf(item), [saved, draftOf]);
  const isSaved = useCallback((item: PlaceSearchResult) => saved.has(keyOf(item.name)), [saved]);

  const travelers = Math.max(1, trip.members.length);
  const usd = useCallback((amount: number) => formatHome(convertToPhp(amount, "USD", rates.toPhp), rates), [rates]);
  const priceOf = useCallback((item: PlaceSearchResult, place: SavedPlace) => {
    const cost = getBudgetPhpPerPerson(
      getEffectiveField(place.budget),
      travelers,
      rates.toPhp
    );
    return cost > 0
      ? formatHome(cost, rates)
      : /^free\b/i.test(findGuide(item)?.cost ?? "")
        ? "Free"
        : "";
  }, [rates, travelers]);

  useGlide(resultsRef, `${look} ${active} ${kind} ${theme}`, { fade: true });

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
      // Past one page the rows would replace the list being read
      if (!first && inBrowse) setTheme((now) => now ?? "all");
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

  const tiles = useMemo(
    () => <ThemeTiles key={active} results={everything} value={theme} onChange={pickTheme} />,
    [active, everything, theme, pickTheme]
  );

  const more = (hidden: boolean) => (
    <div className="result-more">
      {results.length === 0 && !searching && <><PlacesToCome /><h2>No places here yet</h2></>}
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
            {searching && <Dots />}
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
        {catalog !== null && inBrowse && !browsePlan && tiles}
        {catalog === null ? (
          <BrowseOutline />
        ) : active === "map" && results.length > 0 ? (
          <TierMap
            key={JSON.stringify([trip.id, currentUserId])}
            trip={trip}
            userId={currentUserId}
            onRank={onRank}
            results={results}
            near={near.map((name) => (item: PlaceSearchResult) => isIn(item, name))}
            toPlace={toPlace}
            isSaved={isSaved}
            onOpen={onOpenPlace}
            onSave={onToggleSave}
          />
        ) : look === "icons" ? (
          <ExploreTiers
            key={JSON.stringify([trip.id, currentUserId])}
            trip={trip}
            userId={currentUserId}
            onRank={onRank}
            onTakeRanks={onTakeRanks}
            results={results}
            shown={shown}
            more={more}
            toPlace={toPlace}
            isSaved={isSaved}
            onOpen={onOpenPlace}
            onSave={onToggleSave}
          />
        ) : browsePlan ? (
          <ExploreBrowse
            key={active}
            plan={browsePlan}
            tripId={trip.id}
            city={city}
            tiles={tiles}
            toPlace={toPlace}
            priceOf={priceOf}
            usd={usd}
            isSaved={isSaved}
            onOpen={onOpenPlace}
            onSave={onToggleSave}
            onTheme={pickTheme}
            onCity={on.selectDestination}
          />
        ) : (
          results.length > 0 && (
            <div ref={resultsRef} className={`guide-results ${LAYOUT[look]}`}>
              {results.slice(0, shown).map((item) => {
                const place = toPlace(item);
                const price = priceOf(item, place);
                const meta = { normal: price, list: item.city, icons: "", shop: price };
                return (
                  <PlaceCard
                    key={item.id}
                    tripId={trip.id}
                    place={place}
                    saved={isSaved(item)}
                    look={look}
                    meta={city && look === "list" ? "" : meta[look]}
                    onOpen={onOpenPlace}
                    onToggleSave={onToggleSave}
                  />
                );
              })}
            </div>
          )
        )}

        {catalog !== null && look !== "icons" && !(active === "map" && results.length > 0) &&
          (browsePlan ? (
            <div className="result-more">
              <button type="button" className="secondary" onClick={() => pickTheme("all")}>
                See all {results.length} places
              </button>
            </div>
          ) : more(results.length > shown))}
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
});
