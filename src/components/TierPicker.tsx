"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, Minus } from "lucide-react";
import { fadePopover } from "@/lib/motion";
import { groupRanks, placeKey, ranksOf, ranksOfOthers, tiers, type OthersRank, type TierPlace } from "@/lib/place-tiers";
import type { Rank, SavedPlace, Trip } from "@/types/trip";
import { SaveButton } from "./PlaceCard";

/** My ranks for a trip's places, and what everyone else gave them. */
export function useRanks(trip: Trip, userId: string, onRank: (place: string, rank?: Rank) => void) {
  const [notice, setNotice] = useState("");
  const { tiers: all, members } = trip;
  // Only a change of ranks draws the places again, not every edit of the trip
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ranks = useMemo(() => ranksOf(trip, userId), [all, userId]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const others = useMemo(() => ranksOfOthers(trip, userId), [all, members, userId]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const group = useMemo(() => groupRanks(trip), [all, members]);

  function assign(item: TierPlace, rank?: Rank) {
    onRank(placeKey(item), rank);
    setNotice(item.name + (rank ? " moved to " + rank : " returned to Unranked"));
  }

  const status = <span role="status" className="sr-only">{notice}</span>;
  return { ranks, others, group, assign, status };
}

export const sayOthers = (others: OthersRank[] = []) =>
  others.map(({ member, rank }) => `${member.name}: ${rank}`).join(", ");

/** What companions ranked it, each in their own color */
export function OthersMark({ others }: { others?: OthersRank[] }) {
  if (!others?.length) return null;
  return (
    <span className="others-rank" aria-hidden="true">
      {others.slice(0, 3).map(({ member, rank }) => (
        <i key={member.id} style={{ "--member": member.color } as React.CSSProperties}>{rank}</i>
      ))}
    </span>
  );
}

export function TierPicker<T extends TierPlace>({ item, anchor, rank, others, place, saved, onAssign, onOpen, onSave, onClose }: {
  item: T;
  /** The tile or pin it opens beside */
  anchor: HTMLElement;
  rank?: Rank;
  others?: OthersRank[];
  place: SavedPlace;
  saved: boolean;
  onAssign: (item: T, rank?: Rank) => void;
  onOpen: (place: SavedPlace) => void;
  onSave: (place: SavedPlace) => void;
  onClose: () => void;
}) {
  const picker = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useLayoutEffect(() => {
    const menu = picker.current;
    if (!menu) return;
    menu.showPopover();
    const box = anchor.getBoundingClientRect();
    const left = box.left + (box.width - menu.offsetWidth) / 2;
    const above = box.top - menu.offsetHeight - 8;
    menu.style.left = Math.max(10, Math.min(left, document.documentElement.clientWidth - menu.offsetWidth - 10)) + "px";
    menu.style.top = (above >= 10 ? above : box.bottom + 8) + "px";
    menu.style.transformOrigin = above >= 10 ? "50% 100%" : "50% 0";
    const close = () => closeRef.current();
    const onToggle = () => {
      if (!menu.matches(":popover-open")) close();
    };
    const onBeforeToggle = (e: Event) => {
      if ((e as ToggleEvent).newState === "closed") fadePopover(menu);
    };
    menu.addEventListener("beforetoggle", onBeforeToggle);
    menu.addEventListener("toggle", onToggle);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    const current = menu.querySelector<HTMLButtonElement>('.tier-choices [aria-pressed="true"]');
    // With no tier yet, no letter gets the focus ring: it would look already chosen
    (current ?? menu).focus({ preventScroll: true });
    return () => {
      // Still open here when a choice, not a tap outside, takes it away
      fadePopover(menu);
      menu.removeEventListener("beforetoggle", onBeforeToggle);
      menu.removeEventListener("toggle", onToggle);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [anchor]);

  const choose = (next?: Rank) => {
    onAssign(item, next);
    onClose();
  };

  return (
    <div ref={picker} tabIndex={-1} popover="auto" className="tier-picker" role="group" aria-label={"Rank " + item.name}>
      <div className="tier-actions">
        <button type="button" className="tier-details" aria-label={"View details for " + item.name}
          onClick={() => { onClose(); onOpen(place); }}>
          <span>{item.name}</span><ChevronRight size={14} aria-hidden="true" />
        </button>
        <SaveButton place={place} saved={saved} onToggle={() => { onClose(); onSave(place); }} />
      </div>
      <div className="tier-choices">
        {tiers.map(([id, label]) => (
          <button type="button" key={id} data-tier={id} title={label}
            aria-label={id + " · " + label} aria-pressed={rank === id} onClick={() => choose(id)}>
            {id}
          </button>
        ))}
        {rank && (
          <button type="button" aria-label="Unrank" title="Unrank" onClick={() => choose()}>
            <Minus size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      {others && <p className="tier-others">{sayOthers(others)}</p>}
    </div>
  );
}
