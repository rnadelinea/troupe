"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { PlaceSearchResult as Result } from "@/lib/client-services";
import type { Rank, SavedPlace, Trip, TripMember } from "@/types/trip";
import { calm, ease } from "@/lib/motion";
import { safeStorageGet, safeStorageSet } from "@/lib/safe-storage";
import { PlacePhoto } from "./PlacePhoto";
import { FilterBar } from "./Shell";
import { OthersMark, sayOthers, TierPicker, useRanks } from "./TierPicker";
import { startPress, usePressGuard } from "./plan/drag";

import { placeKey, tiers, unclaimedRankers } from "@/lib/place-tiers";

const SCOPE_KEY = "troupe_tier_scope_v1";
type Scope = "everyone" | "mine";
const SCOPES: Array<{ id: Scope; label: string }> = [
  { id: "everyone", label: "Everyone" },
  { id: "mine", label: "Mine" },
];

export function ExploreTiers({
  trip, userId, onRank, onTakeRanks, results, shown, more, toPlace, isSaved, onOpen, onSave,
}: {
  trip: Trip;
  userId: string;
  onRank: (place: string, rank?: Rank) => void;
  onTakeRanks: (member: TripMember) => void;
  results: Result[];
  shown: number;
  more: (hidden: boolean) => ReactNode;
  toPlace: (item: Result) => SavedPlace;
  isSaved: (item: Result) => boolean;
  onOpen: (place: SavedPlace) => void;
  onSave: (place: SavedPlace) => void;
}) {
  const { ranks, others, group, assign, status } = useRanks(trip, userId, onRank);
  const [scope, setScope] = useState<Scope>(() =>
    safeStorageGet(SCOPE_KEY) === "mine" ? "mine" : "everyone"
  );
  const together = trip.members.length > 1 && scope === "everyone";
  const rankOf = (key: string) => (together ? group.get(key)?.rank : ranks[key]);
  // Someone with no ranks yet may have ranked under another name, before signing in
  const former = scope === "mine" && !Object.keys(ranks).length ? unclaimedRankers(trip, userId) : [];
  const [selected, setSelected] = useState<Result | null>(null);
  usePressGuard();
  const unranked = results.filter(item => !rankOf(placeKey(item)));

  // A tile someone else moved pops in where it lands. One dropped here has already landed.
  const board = useRef<HTMLElement>(null);
  const placed = useRef<{ together: boolean; at: Map<string, Rank | undefined> } | null>(null);
  const dropped = useRef<string | null>(null);
  useLayoutEffect(() => {
    const at = new Map(results.map(item => [placeKey(item), rankOf(placeKey(item))]));
    const was = placed.current;
    placed.current = { together, at };
    const own = dropped.current;
    dropped.current = null;
    if (!was || was.together !== together || calm()) return;
    const moved = new Set([...at].filter(([key, rank]) => was.at.has(key) && was.at.get(key) !== rank && key !== own).map(([key]) => key));
    if (!moved.size) return;
    board.current?.querySelectorAll<HTMLElement>("[data-tile-key]").forEach(el => {
      if (!moved.has(el.dataset.tileKey!)) return;
      el.animate([{ opacity: 0, transform: "scale(0.7)" }, { transform: "scale(1.06)", offset: 0.6 }, { opacity: 1, transform: "none" }],
        { duration: 340, easing: ease });
    });
  });

  const anchor = useRef<HTMLButtonElement>(null);

  function tile(item: Result) {
    const key = placeKey(item);
    const place = toPlace(item);
    const given = together ? group.get(key)?.given : others.get(key);
    return (
      <button key={key} type="button" className="tier-tile" data-tile-key={key}
        data-ranked={rankOf(key)}
        title={item.name} aria-label={[item.name, rankOf(key) ?? "unranked", sayOthers(given)].filter(Boolean).join(", ")}
        aria-expanded={selected === item}
        onClick={e => {
          anchor.current = e.currentTarget;
          setSelected(item);
        }}
        onPointerDown={e => startPress(e, {
          kind: "tile",
          onDrop: target => {
            const rank = tiers.find(([id]) => id === target)?.[0];
            if (!rank && target !== "pool") return;
            // Others' ranks can still pull it to another row, and then it pops in there
            if (!together || !others.has(key)) dropped.current = key;
            assign(item, rank);
          },
        })}>
        <span className="tier-frame">
          <span className="tier-photo">
            <PlacePhoto thumbnail="small" tripId={trip.id} name={place.name} city={item.city} category={place.category}
              guideId={place.guideId} attachment={place.attachments?.[0]} />
          </span>
          <OthersMark others={given} />
        </span>
        <span className="tier-caption">{item.name}</span>
      </button>
    );
  }

  return (
    <>
      {results.length > 0 && <section ref={board} className="tier-board" aria-label={together ? "Everyone's tier list" : "My tier list"}>
        {status}
        {trip.members.length > 1 && (
          <div className="tier-scope">
            <FilterBar label="Whose ranks" options={SCOPES} value={scope} onChange={next => {
              safeStorageSet(SCOPE_KEY, next);
              setScope(next);
            }} />
          </div>
        )}
        {former.length > 0 && (
          <p>
            Ranked before you signed in?{" "}
            {former.map((member) => (
              <button key={member.id} type="button" className="min-h-11 px-2 text-accent" onClick={() => onTakeRanks(member)}>
                I’m {member.name}
              </button>
            ))}
          </p>
        )}
        {tiers.map(([rank, label]) => {
          const items = results.filter(item => rankOf(placeKey(item)) === rank);
          // Within a row, the places the group likes most come first
          if (together) items.sort((a, b) => group.get(placeKey(b))!.average - group.get(placeKey(a))!.average);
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
