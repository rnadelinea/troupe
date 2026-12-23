"use client";

import { useRef, useState, type ReactNode } from "react";
import type { PlaceSearchResult as Result } from "@/lib/client-services";
import type { Rank, SavedPlace, Trip } from "@/types/trip";
import { PlacePhoto } from "./PlacePhoto";
import { OthersMark, sayOthers, TierPicker, useRanks } from "./TierPicker";
import { startPress, usePressGuard } from "./plan/drag";

import { placeKey, tiers } from "@/lib/place-tiers";

export function ExploreTiers({
  trip, userId, onRank, results, shown, more, toPlace, isSaved, onOpen, onSave,
}: {
  trip: Trip;
  userId: string;
  onRank: (place: string, rank?: Rank) => void;
  results: Result[];
  shown: number;
  more: (hidden: boolean) => ReactNode;
  toPlace: (item: Result) => SavedPlace;
  isSaved: (item: Result) => boolean;
  onOpen: (place: SavedPlace) => void;
  onSave: (place: SavedPlace) => void;
}) {
  const { ranks, others, assign, status } = useRanks(trip, userId, onRank);
  const [selected, setSelected] = useState<Result | null>(null);
  usePressGuard();
  const unranked = results.filter(item => !ranks[placeKey(item)]);

  const anchor = useRef<HTMLButtonElement>(null);

  function tile(item: Result) {
    const key = placeKey(item);
    const place = toPlace(item);
    return (
      <button key={key} type="button" className="tier-tile" data-tile-key={key}
        data-ranked={ranks[key]}
        title={item.name} aria-label={[item.name, ranks[key] ?? "unranked", sayOthers(others.get(key))].filter(Boolean).join(", ")}
        aria-expanded={selected === item}
        onClick={e => {
          anchor.current = e.currentTarget;
          setSelected(item);
        }}
        onPointerDown={e => startPress(e, {
          kind: "tile",
          onDrop: group => {
            const rank = tiers.find(([id]) => id === group)?.[0];
            if (rank || group === "pool") assign(item, rank);
          },
        })}>
        <span className="tier-frame">
          <span className="tier-photo">
            <PlacePhoto thumbnail="small" tripId={trip.id} name={place.name} city={item.city} category={place.category}
              guideId={place.guideId} attachment={place.attachments?.[0]} />
          </span>
          <OthersMark others={others.get(key)} />
        </span>
        <span className="tier-caption">{item.name}</span>
      </button>
    );
  }

  return (
    <>
      {results.length > 0 && <section className="tier-board" aria-label="My tier list">
        {status}
        {tiers.map(([rank, label]) => {
          const items = results.filter(item => ranks[placeKey(item)] === rank);
          return (
            <section key={rank} className="tier-row" data-tier={rank} data-tile-group={rank} aria-label={rank + " · " + label}>
              <strong>{rank}</strong>
              <div className="tier-strip">{items.length ? items.map(tile) : <span>{label}</span>}</div>
            </section>
          );
        })}
        <section className="tier-pool" data-tile-group="pool">
          <header><h2>Unranked</h2><span>{unranked.length}</span></header>
          <div>{unranked.slice(0, shown).map(tile)}</div>
        </section>
      </section>}
      {more(unranked.length > shown)}
      {selected && anchor.current && (
        <TierPicker
          item={selected}
          anchor={anchor.current}
          rank={ranks[placeKey(selected)]}
          others={others.get(placeKey(selected))}
          place={toPlace(selected)}
          saved={isSaved(selected)}
          onAssign={assign}
          onOpen={onOpen}
          onSave={onSave}
          onClose={() => setSelected(null)}
        />
      )}
    </>
  );
}
