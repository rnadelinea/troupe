"use client";

import { useEffect, useRef, useState } from "react";
import { Dots } from "@/components/Dots";
import { resolveCityMeta } from "@/lib/city-catalog";
import { placeResultToSavedPlace, searchPlacesClient, type PlaceSearchResult } from "@/lib/client-services";
import { placeMatchKey, savedPlaceLookup } from "@/lib/place-match";
import { canHaveBackup, stopFrom } from "@/lib/stops";
import { getEffectiveField, type CurrencyCode, type ItineraryItem, type SavedPlace, type StopBackup } from "@/types/trip";

const MOST = 12;

/** Picks where to go instead: a saved place of the same city, one found by name, or your own */
export function BackupPicker({ item, city, tripCities, savedPlaces, memberId, home, value, disabled, onChange }: {
  item: ItineraryItem;
  city: string;
  tripCities: string[];
  savedPlaces: SavedPlace[];
  memberId: string;
  home: CurrencyCode;
  value?: StopBackup;
  disabled?: boolean;
  onChange: (backup?: StopBackup) => void;
}) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<PlaceSearchResult[]>([]);
  const [state, setState] = useState<"idle" | "looking" | "done" | "failed">("idle");
  const request = useRef(0);
  const q = query.trim();
  const cities = tripCities.join("|");

  useEffect(() => {
    const mine = ++request.current;
    setFound([]);
    if (q.length < 2) return setState("idle");
    setState("looking");
    const look = async (skipLive: boolean) => {
      try {
        const { results } = await searchPlacesClient({ q, city, tripCities: cities.split("|"), skipLive });
        if (mine !== request.current) return;
        setFound(results);
        if (!skipLive) setState("done");
      } catch {
        if (mine === request.current && !skipLive) setState("failed");
      }
    };
    // What the app already knows comes at once, and the rest when typing stops
    void look(true);
    const timer = setTimeout(() => void look(false), 350);
    return () => {
      request.current++;
      clearTimeout(timer);
    };
  }, [q, city, cities]);

  function choose(place: SavedPlace, saved: boolean) {
    if (disabled) return;
    const { savedPlaceId, ...stop } = stopFrom(place);
    onChange(saved ? { ...stop, savedPlaceId } : stop);
    setQuery("");
  }

  function chooseTyped() {
    const at = resolveCityMeta(city);
    const now = new Date().toISOString();
    choose({
      id: "", name: q, category: item.category, defaultDurationMinutes: item.durationMinutes,
      location: {
        auto: null,
        manual: at ? { address: at.city, city: at.city, lat: at.lat, lng: at.lng } : null,
        isOverridden: Boolean(at), source: "manual", fetchedAt: now,
      },
      budget: {
        auto: { amount: 0, currency: at?.currency ?? home, unit: "per_person" },
        manual: null, isOverridden: false, source: "manual", fetchedAt: now,
      },
      addedBy: memberId, addedAt: now,
    }, false);
  }

  if (value) {
    return (
      <div className="backup-chosen">
        <span>{value.title}</span>
        {!disabled && <button type="button" className="text-action" onClick={() => onChange(undefined)}>Remove</button>}
      </div>
    );
  }

  const here = placeMatchKey({ name: item.title, city });
  const findSaved = savedPlaceLookup(savedPlaces);
  const cityOf = (place: SavedPlace) => getEffectiveField(place.location)?.city ?? "";
  const sameCity = (name: string) => (resolveCityMeta(name)?.slug ?? name) === (resolveCityMeta(city)?.slug ?? city);
  const saved = savedPlaces.filter((p) =>
    p.id !== item.savedPlaceId && placeMatchKey(p) !== here && canHaveBackup(p) &&
    (q ? p.name.toLowerCase().includes(q.toLowerCase()) : sameCity(cityOf(p)))
  );
  const others = q.length < 2 ? [] : found.filter((p) =>
    canHaveBackup(p) && placeMatchKey(p) !== here && !findSaved(p));
  const rows = [
    ...saved.map((place) => ({ key: place.id, name: place.name, city: cityOf(place), pick: () => choose(place, true) })),
    ...others.map((place) => ({
      key: place.id, name: place.name, city: place.city,
      pick: () => choose(placeResultToSavedPlace(place, { memberId, home }), false),
    })),
  ].slice(0, MOST);

  return (
    <div className="slip">
      <div className="slip-search">
        <input
          type="search"
          value={query}
          disabled={disabled}
          onChange={(e) => setQuery(e.target.value)}
          // The form around it would be saved instead
          onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
          aria-label="Find a backup"
          placeholder="Somewhere indoors"
        />
      </div>
      <div className="backup-results" aria-busy={state === "looking"}>
        {rows.map((row) => (
          <button key={row.key} type="button" className="sheet-row" disabled={disabled} onClick={row.pick}>
            <span>{row.name}</span>
            <small>{row.city}</small>
          </button>
        ))}
        {state === "looking" && !rows.length && <Dots label="Searching places" />}
        {state === "failed" && <p role="status" className="py-2 text-sm text-warning">Couldn’t search places. Try again.</p>}
        {q.length >= 2 && state !== "looking" && !rows.some((row) => row.name.toLowerCase() === q.toLowerCase()) && (
          <button type="button" className="sheet-row" disabled={disabled} onClick={chooseTyped}><span>Use “{q}”</span></button>
        )}
      </div>
    </div>
  );
}
