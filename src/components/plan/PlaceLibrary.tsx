"use client";

import { useRef, useState } from "react";
import { Bookmark, Check, Dices, Plus, Search } from "lucide-react";
import { PlacePhoto } from "@/components/PlacePhoto";
import { endDrag, startDrag } from "@/components/plan/drag";
import { placeResultToSavedPlace } from "@/lib/client-services";
import { findGuide, guideDateIssue } from "@/lib/guide";
import { normalizeDestinationToken } from "@/lib/city-catalog";
import { formatDayShortDate } from "@/lib/trip-helpers";
import { useCatalog } from "@/lib/use-catalog";
import { getEffectiveField, type SavedPlace, type Trip, type TripDay } from "@/types/trip";

type Source = "ideas" | "saved" | "all";
const SOURCES: Array<[Source, string]> = [
  ["ideas", "Ideas"],
  ["saved", "Saved"],
  ["all", "All"],
];
const IDEAS = 6;

interface PlaceLibraryProps {
  trip: Trip;
  tripCities: string[];
  day: TripDay;
  currentUserId: string;
  onOpenPlace: (place: SavedPlace) => void;
  /** Saves the place too, if it isn't yet */
  onAddPlace: (place: SavedPlace, dayId: string) => void;
  onOpenStop: (itemId: string) => void;
  onAddOwn: () => void;
}

export function PlaceLibrary({
  trip,
  tripCities,
  day,
  currentUserId,
  onOpenPlace,
  onAddPlace,
  onOpenStop,
  onAddOwn,
}: PlaceLibraryProps) {
  const [source, setSource] = useState<Source>("ideas");
  const [query, setQuery] = useState("");
  const drawnRef = useRef<Set<string>>(new Set());
  const catalog = useCatalog(tripCities);

  const keyOf = (name: string) => normalizeDestinationToken(name);
  const saved = new Map(trip.savedPlaces.map((p) => [keyOf(p.name), p]));
  const suggestions = (catalog ?? []).map(
    (c) =>
      saved.get(keyOf(c.name)) ??
      placeResultToSavedPlace(c, {
        memberId: currentUserId,
        placeLists: trip.placeLists ?? [],
      })
  );
  const stopsFor = (place: SavedPlace) =>
    trip.items.filter(
      (i) => i.savedPlaceId === place.id || keyOf(i.title) === keyOf(place.name)
    );
  const dateIssue = (place: SavedPlace) =>
    guideDateIssue(findGuide({ guideId: place.guideId, name: place.name }), day.date);

  // Places in today's cities that suit the date and aren't in the plan yet
  const cities = [day.city, day.transferToCity ?? ""].map(keyOf);
  const ideas = suggestions.filter(
    (p) =>
      cities.includes(keyOf(getEffectiveField(p.location)?.city ?? "")) &&
      !dateIssue(p) &&
      stopsFor(p).every((s) => s.dayId === day.id)
  );
  const onlyToday = (p: SavedPlace) =>
    findGuide({ guideId: p.guideId, name: p.name })?.dates?.includes(day.date) ? 0 : 1;
  ideas.sort((a, b) => onlyToday(a) - onlyToday(b));

  const needle = keyOf(query);
  const pool = source === "saved" ? trip.savedPlaces : source === "all" ? suggestions : ideas;
  const matches =
    source === "all" && needle
      ? pool.filter((p) =>
          keyOf(`${p.name} ${getEffectiveField(p.location)?.city ?? ""}`).includes(needle)
        )
      : pool;
  const shown = source === "ideas" ? matches.slice(0, IDEAS) : matches;

  function surprise() {
    const unseen = ideas.filter((p) => !drawnRef.current.has(p.name));
    if (unseen.length === 0) drawnRef.current.clear();
    const options = unseen.length > 0 ? unseen : ideas;
    const pick = options[Math.floor(Math.random() * options.length)];
    drawnRef.current.add(pick.name);
    onOpenPlace(pick);
  }

  return (
    <section className="place-library winter" aria-label="Places to add">
      <div className="source-bar">
        <div className="source-tabs" role="group" aria-label="Place list">
          {SOURCES.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={id === source}
              data-active={id === source ? "" : undefined}
              onClick={() => setSource(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {source === "all" && (
        <label className="field-search">
          <Search aria-hidden="true" />
          <input
            type="search"
            value={query}
            placeholder="Find a place or city"
            aria-label="Filter places"
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      )}

      <div className="place-grid">
        {shown.map((place) => {
          const stops = stopsFor(place);
          const here = stops.find((s) => s.dayId === day.id);
          const elsewhere = trip.days.find((d) => d.id === stops[0]?.dayId);
          const guide = findGuide({ guideId: place.guideId, name: place.name });
          const city = getEffectiveField(place.location)?.city;
          const detail = here
            ? "In plan"
            : elsewhere
              ? formatDayShortDate(elsewhere.date)
              : dateIssue(place)
                ? guide?.datesLabel ?? "Closed"
                : "";
          return (
            <article
              key={place.name}
              className="place-tile"
              draggable
              onDragStart={(e) =>
                startDrag(e, { kind: "place", place, minutes: place.defaultDurationMinutes })
              }
              onDragEnd={endDrag}
            >
              <button
                type="button"
                className="place-open"
                aria-haspopup="dialog"
                onClick={() => onOpenPlace(place)}
              >
                <span className="place-image">
                  <PlacePhoto
                    tripId={trip.id}
                    name={place.name}
                    city={city}
                    category={place.category}
                    guideId={place.guideId}
                    attachment={place.attachments?.[0]}
                  />
                </span>
                <strong>{place.name}</strong>
                <span className="meta">{[city, detail].filter(Boolean).join(" · ")}</span>
              </button>
              <button
                type="button"
                className="icon-button place-add"
                aria-pressed={Boolean(here)}
                aria-label={
                  here
                    ? `Edit ${place.name}`
                    : `Add ${place.name} on ${formatDayShortDate(day.date)}`
                }
                onClick={() => (here ? onOpenStop(here.id) : onAddPlace(place, day.id))}
              >
                <span>{here ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}</span>
              </button>
            </article>
          );
        })}
      </div>

      {source === "ideas" && shown.length > 0 && (
        <div className="more-ideas">
          <button type="button" className="secondary" onClick={() => setSource("all")}>
            Browse all places
          </button>
          <button type="button" className="secondary dice" aria-label="Surprise me" title="Surprise me" aria-haspopup="dialog" onClick={surprise}>
            <Dices aria-hidden="true" />
          </button>
        </div>
      )}

      {shown.length === 0 && (
        <div className="empty-library">
          {source !== "saved" && catalog === null ? (
            <p role="status">Loading places…</p>
          ) : source === "saved" ? (
            <>
              <Bookmark aria-hidden="true" />
              <p>No saved places yet</p>
              <button type="button" onClick={() => setSource("all")}>
                Browse places
              </button>
            </>
          ) : (
            <>
              <p>{needle ? "No matches" : `No ideas for ${day.city} on this date`}</p>
              <button type="button" onClick={onAddOwn}>
                <Plus aria-hidden="true" />
                Search or add your own
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
