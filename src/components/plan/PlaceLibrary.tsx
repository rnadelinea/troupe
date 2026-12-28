"use client";

import { TierMark } from "./PlanTiers";
import { memo, useCallback, useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check, Plus } from "lucide-react";
import { Heart, Search } from "@/components/icons";
import { PlacesToCome } from "@/components/Postcards";
import { KlookBadge } from "@/components/KlookOptions";
import { PlacePhoto } from "@/components/PlacePhoto";
import { FilterBar } from "@/components/Shell";
import { startPress } from "@/components/plan/drag";
import { useCanEdit } from "@/lib/can-edit";
import { placeResultToSavedPlace } from "@/lib/client-services";
import { findGuide } from "@/lib/guide";
import { placeDateIssue } from "@/lib/place-facts";
import { normalizeDestinationToken } from "@/lib/city-catalog";
import { placeMatchKey, placeNameKey, savedPlaceLookup } from "@/lib/place-match";
import { formatDayShortDate } from "@/lib/trip-helpers";
import { placeKey, ranksOf, sayShared, sharedLoves } from "@/lib/place-tiers";
import { useGlide } from "@/lib/motion";
import { useLivePlaces } from "@/lib/live-places";
import { useCatalog } from "@/lib/use-catalog";
import { getEffectiveField, type SavedPlace, type Trip, type TripDay } from "@/types/trip";

type Source = "ideas" | "saved" | "all" | `city:${string}`;
const SOURCES: Array<{ id: Source; label: string }> = [
  { id: "ideas", label: "Ideas" },
  { id: "saved", label: "Saved" },
  { id: "all", label: "All" },
];
const IDEAS = 6;
const keyOf = normalizeDestinationToken;
const rankKey = (place: SavedPlace) =>
  placeKey({ city: getEffectiveField(place.location)?.city ?? "", name: place.name });

interface PlaceLibraryProps {
  trip: Trip;
  tripCities: string[];
  day: TripDay;
  /** A low row over the schedule on a phone, without a search */
  shelf?: boolean;
  currentUserId: string;
  onOpenPlace: (place: SavedPlace) => void;
  /** Saves the place too, if it isn't yet */
  onAddPlace: (place: SavedPlace, dayId: string) => void;
  onRemoveStop: (itemId: string) => void;
  onAddOwn: () => void;
}

export const PlaceLibrary = memo(function PlaceLibrary({
  trip,
  tripCities,
  day,
  shelf = false,
  currentUserId,
  onOpenPlace,
  onAddPlace,
  onRemoveStop,
  onAddOwn,
}: PlaceLibraryProps) {
  const [chosen, setSource] = useState<Source>("ideas");
  const canEdit = useCanEdit();
  const [typed, setTyped] = useState("");
  // The field keeps up with the typing, and the places follow
  const query = useDeferredValue(typed);
  const guidePlaces = useCatalog(tripCities, trip);
  // A city the guide doesn't cover gets its best-known places from the web
  const uncovered = guidePlaces !== null && keyOf(day.city) !== "destination" &&
    !guidePlaces.some((p) => keyOf(p.city) === keyOf(day.city));
  const live = useLivePlaces(uncovered ? day.city : null);
  const catalog = useMemo(
    () => (guidePlaces === null || live === null ? null : live.length ? [...guidePlaces, ...live] : guidePlaces),
    [guidePlaces, live]
  );
  const gridRef = useRef<HTMLDivElement>(null);

  // Made apart from what's saved, so saving one place leaves every other tile as it was
  const drafts = useMemo(() => (catalog ?? []).map(c => placeResultToSavedPlace(c, {
    memberId: currentUserId,
    placeLists: trip.placeLists ?? [],
  })), [catalog, currentUserId, trip.placeLists]);
  const suggestions = useMemo(() => {
    const findSaved = savedPlaceLookup(trip.savedPlaces);
    const named = new Map<string, SavedPlace>();
    for (const draft of drafts) {
      const place = findSaved(draft) ?? draft;
      named.set(placeMatchKey(place), place);
    }
    return [...named.values()];
  }, [drafts, trip.savedPlaces]);

  // Index both saved IDs and free-form titles, preserving itinerary order.
  const stopsFor = useMemo(() => {
    const byId = new Map<string, typeof trip.items>();
    const byName = new Map<string, typeof trip.items>();
    const savedIds = new Set(trip.savedPlaces.map((p) => p.id));
    const days = new Map(trip.days.map((day) => [day.id, day.city]));
    const order = new Map(trip.items.map((item, i) => [item, i]));
    function add(index: typeof byId, key: string, item: Trip["items"][number]) {
      const list = index.get(key);
      if (list) list.push(item);
      else index.set(key, [item]);
    }
    for (const item of trip.items) {
      if (item.savedPlaceId && savedIds.has(item.savedPlaceId)) add(byId, item.savedPlaceId, item);
      else {
        const city = getEffectiveField(item.location)?.city || days.get(item.dayId) || "";
        add(byName, placeNameKey(item.title, city), item);
      }
    }
    return (place: SavedPlace) => {
      const linked = byId.get(place.id);
      const named = byName.get(placeMatchKey(place));
      if (!linked || !named) return linked ?? named ?? [];
      return [...new Set([...linked, ...named])].sort((a, b) => order.get(a)! - order.get(b)!);
    };
  }, [trip.items, trip.days, trip.savedPlaces]);

  // Only a change of ranks sorts the places again, not every edit of the trip
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shared = useMemo(() => sharedLoves(trip, currentUserId), [trip.tiers, trip.members, currentUserId]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ranks = useMemo(() => ranksOf(trip, currentUserId), [trip.tiers, currentUserId]);
  const lovedBy = useCallback((place: SavedPlace) => shared.get(rankKey(place)), [shared]);

  const ideas = useMemo(() => {
    const cities = [day.city, day.transferToCity ?? ""].map(keyOf);
    const loved: SavedPlace[] = [];
    const today: SavedPlace[] = [];
    const others: SavedPlace[] = [];
    // Places you added yourselves count too, once you both love them
    const known = new Set(suggestions.map((p) => p.id));
    const own = trip.savedPlaces.filter((p) => !known.has(p.id) && lovedBy(p));
    for (const place of [...suggestions, ...own]) {
      if (!cities.includes(keyOf(getEffectiveField(place.location)?.city ?? ""))) continue;
      const guide = findGuide(place);
      if (placeDateIssue(guide, place.name, getEffectiveField(place.location)?.city, day.date) || stopsFor(place).some(s => s.dayId !== day.id)) continue;
      if (ranks[rankKey(place)] === "D") continue;
      (lovedBy(place) ? loved : guide?.dates?.includes(day.date) ? today : others).push(place);
    }
    // Everything you both love stays, however much there is
    return [...loved, ...[...today, ...others].slice(0, Math.max(2, IDEAS - loved.length))];
  }, [suggestions, trip.savedPlaces, lovedBy, ranks, day.city, day.transferToCity, day.date, day.id, stopsFor]);

  // Every place in each city: what's in the guide, and what you saved there yourselves
  const { all, byCity } = useMemo(() => {
    const known = new Set(suggestions.map((p) => p.id));
    const all = [...suggestions, ...trip.savedPlaces.filter((p) => !known.has(p.id) && p.category !== "transit")];
    const last = (p: SavedPlace) => (lovedBy(p) ? 0 : ranks[rankKey(p)] === "D" ? 2 : 1);
    const groups = new Map<string, SavedPlace[]>();
    for (const place of all) {
      const key = keyOf(getEffectiveField(place.location)?.city ?? "");
      const group = groups.get(key);
      if (group) group.push(place);
      else groups.set(key, [place]);
    }
    const byCity = new Map(
      tripCities.map((city) => [city, [...(groups.get(keyOf(city)) ?? [])].sort((a, b) => last(a) - last(b))])
    );
    return { all, byCity };
  }, [suggestions, trip.savedPlaces, tripCities, lovedBy, ranks]);
  // One city alone would only repeat All
  const cityTabs = tripCities.length < 2 ? [] : tripCities.filter((c) => catalog === null || byCity.get(c)?.length);
  const tabs = [...SOURCES, ...cityTabs.map((c) => ({ id: `city:${c}` as const, label: c }))];
  const source = tabs.some((t) => t.id === chosen) ? chosen : "ideas";
  const shownCity = source.startsWith("city:") ? source.slice(5) : null;
  useGlide(gridRef, `${source} ${day.id}`, { fade: true });

  // A row that snaps holds on to the tile it was at, so a better first one would come in out of sight
  const atStart = useRef(true);
  const rowOf = useRef("");
  useLayoutEffect(() => {
    const row = `${source} ${day.id}`;
    if (gridRef.current && (atStart.current || rowOf.current !== row)) gridRef.current.scrollLeft = 0;
    rowOf.current = row;
  }, [source, day.id, ideas]);

  // The low row has no search, so what was typed in another view can't filter it unseen
  const needle = query && shelf && matchMedia("(max-width: 899px)").matches ? "" : keyOf(query);
  const pool = shownCity ? byCity.get(shownCity) ?? [] : source === "saved" ? trip.savedPlaces : source === "all" ? all : ideas;
  const shown = source === "all" && needle
    ? pool.filter(p => keyOf(`${p.name} ${getEffectiveField(p.location)?.city ?? ""}`).includes(needle))
    : pool;

  const date = formatDayShortDate(day.date);

  return (
    <section className="place-library winter" aria-label="Places to add">
      <div className="source-bar">
        <FilterBar label="Places to show" options={tabs} value={source} onChange={setSource} />
      </div>

      {source === "all" && (
        <label className="field-search">
          <Search aria-hidden="true" />
          <input
            type="search"
            value={typed}
            placeholder="Search"
            aria-label="Filter places"
            onChange={(e) => setTyped(e.target.value)}
          />
        </label>
      )}

      <div
        ref={gridRef}
        className="place-grid no-scrollbar"
        onScroll={(e) => { atStart.current = e.currentTarget.scrollLeft < 8; }}
      >
        {shown.map((place) => {
          const stops = stopsFor(place);
          const here = stops.find((s) => s.dayId === day.id);
          const elsewhere = trip.days.find((d) => d.id === stops[0]?.dayId);
          const guide = findGuide({ guideId: place.guideId, name: place.name });
          const detail = here
            ? "In plan"
            : elsewhere
              ? formatDayShortDate(elsewhere.date)
              : placeDateIssue(guide, place.name, getEffectiveField(place.location)?.city, day.date)
                ? guide?.datesLabel ?? "Closed"
                : "";
          const also = detail ? undefined : lovedBy(place);
          return (
            <Tile
              key={place.id}
              place={place}
              tripId={trip.id}
              dayId={day.id}
              date={date}
              here={here?.id}
              detail={detail}
              loved={also && sayShared(trip, also)}
              canEdit={canEdit}
              onOpen={onOpenPlace}
              onAdd={onAddPlace}
              onRemove={onRemoveStop}
            />
          );
        })}
      </div>

      {shown.length === 0 && (
        <div className="empty-library">
          {source !== "saved" && catalog === null ? (
            <p role="status">{uncovered ? `Finding places in ${day.city}…` : "Loading places…"}</p>
          ) : source === "saved" ? (
            <>
              <PlacesToCome />
              <p>No saved places yet</p>
              <button type="button" onClick={() => setSource("all")}>
                Browse places
              </button>
            </>
          ) : (
            <>
              <p>{needle ? "No matches" : shownCity ? `No places in ${shownCity} yet` : `No ideas for ${day.city} on this date`}</p>
              {canEdit && (
                <button type="button" onClick={onAddOwn}>
                  <Plus aria-hidden="true" />
                  Search or add your own
                </button>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
});

/** On its own, so adding or typing only draws the tiles that change. */
const Tile = memo(function Tile({ place, tripId, dayId, date, here, detail, loved, canEdit, onOpen, onAdd, onRemove }: {
  place: SavedPlace;
  tripId: string;
  dayId: string;
  /** The day it would be added to */
  date: string;
  /** Its stop on that day */
  here?: string;
  detail: string;
  loved?: string;
  canEdit: boolean;
  onOpen: (place: SavedPlace) => void;
  onAdd: (place: SavedPlace, dayId: string) => void;
  onRemove: (itemId: string) => void;
}) {
  const [tapped, setTapped] = useState(false);
  return (
    <article
      className="place-tile"
      onPointerDown={canEdit ? (e) =>
        startPress(e, { kind: "place", place, minutes: place.defaultDurationMinutes })
      : undefined}
    >
      <button type="button" className="place-open" aria-haspopup="dialog" onClick={() => onOpen(place)}>
        <span className="place-image">
          <PlacePhoto thumbnail="card"
            tripId={tripId}
            name={place.name}
            city={getEffectiveField(place.location)?.city}
            category={place.category}
            guideId={place.guideId}
            attachment={place.attachments?.[0]}
          />
          <KlookBadge names={[place.name]} url={place.klookUrl} />
        </span>
        <strong><TierMark place={place} />{place.name}</strong>
        {detail && <span className="meta">{detail}</span>}
        {loved && <span className="meta loved"><Heart aria-hidden="true" />{loved}</span>}
      </button>
      {canEdit && (
        <button
          type="button"
          className="icon-button place-add"
          aria-pressed={Boolean(here)}
          aria-label={here ? `Remove ${place.name} from ${date}` : `Add ${place.name} on ${date}`}
          data-tapped={tapped ? "" : undefined}
          onClick={() => {
            setTapped(true);
            if (here) onRemove(here);
            else onAdd(place, dayId);
          }}
        >
          <span>{here ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}</span>
        </button>
      )}
    </article>
  );
});
