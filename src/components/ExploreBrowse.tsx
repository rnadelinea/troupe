"use client";

import { memo, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, type MouseEvent, type ReactNode } from "react";
import { ChevronRight, Star } from "lucide-react";
import { KlookBadge } from "@/components/KlookOptions";
import { PlaceIcon } from "@/components/PlaceIcon";
import { PlacePhoto } from "@/components/PlacePhoto";
import { pictureNear, SaveButton } from "@/components/PlaceCard";
import { normalizeDestinationToken } from "@/lib/city-catalog";
import type { PlaceSearchResult } from "@/lib/client-services";
import { findGuide } from "@/lib/guide";
import { rememberPicture } from "@/lib/flight";
import { plainArt } from "@/lib/plain-art";
import { usePlaceArt } from "@/lib/use-place-art";
import { klookOptions, type KlookOption } from "@/lib/place-klook";
import { checkedPhoto } from "@/lib/place-photos";
import { themeOf, themesFor, type Theme } from "@/lib/themes";
import type { SavedPlace } from "@/types/trip";

/** Cards in a row, before "see all" */
const ROW = 12;
const HERO = 8;

/** 2 for a clean photo, 1 for a frame from a reel, which may have a caption on it, 0 for a drawing */
const photoRank = (item: PlaceSearchResult) => {
  if (checkedPhoto(item.name, item.city)?.url) return 2;
  const cover = findGuide(item)?.photos?.[0];
  return cover ? (cover.startsWith("ig_") ? 1 : 2) : 0;
};
const plainName = (name: string) => name.replace(/\s*\(.*?\)/g, "").trim() || name;

/** "83.1K" as a number */
export function reviewCount(option?: Pick<KlookOption, "reviews">): number {
  const n = parseFloat((option?.reviews ?? "").replace(/,/g, ""));
  return Number.isFinite(n) ? n * (/k/i.test(option!.reviews!) ? 1000 : 1) : 0;
}

/** The tile just chosen by keyboard. The tiles are drawn again elsewhere on the page, so focus follows it */
let chosen: Theme | null = null;

export const ThemeTiles = memo(function ThemeTiles({
  results,
  value,
  onChange,
}: {
  results: PlaceSearchResult[];
  value: Theme | "all" | null;
  onChange: (theme: Theme | null) => void;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const present = useMemo(() => new Set(results.map(themeOf)), [results]);
  const tiles = themesFor(results).filter((t) => present.has(t.id));

  // The picked tile is centered if it's cut off. scrollIntoView would move the page too
  useLayoutEffect(() => {
    const row = rowRef.current;
    const kept = chosen && row?.querySelector<HTMLElement>(`[data-kind="${chosen}"]`);
    chosen = null;
    const tile = (kept || row?.querySelector('[aria-pressed="true"]'))?.getBoundingClientRect();
    if (!row || !tile) return;
    const box = row.getBoundingClientRect();
    if (tile.left < box.left || tile.right > box.right)
      row.scrollLeft += tile.left + tile.width / 2 - (box.left + box.width / 2);
    // On a short screen this also brings it into sight
    if (kept) kept.focus();
  }, [value, tiles.length]);

  const placeArt = usePlaceArt();
  if (tiles.length < 2) return null;
  return (
    <div ref={rowRef} className="kinds no-scrollbar" role="group" aria-label="Kinds of places">
      {tiles.map((t) => (
        <button
          key={t.id}
          type="button"
          className="kind-tile"
          data-kind={t.id}
          aria-pressed={value === t.id}
          onClick={(e) => {
            // Only a key press has no click count
            chosen = e.detail ? null : t.id;
            onChange(value === t.id ? null : t.id);
          }}
        >
          <PlaceIcon art={placeArt(t.art) ?? plainArt("sight")} />
          <span>{t.label}</span>
        </button>
      ))}
    </div>
  );
});

/** The page in outline, until the places have loaded */
export function BrowseOutline() {
  const row = (count: number) => Array.from({ length: count }, (_, i) => <i key={i} />);
  return (
    <div className="browse outline" role="status" aria-label="Loading places">
      <div className="outline-hero">{row(2)}</div>
      <div className="outline-kinds">{row(6)}</div>
      <div className="outline-shelf">{row(4)}</div>
      <div className="outline-shelf">{row(4)}</div>
    </div>
  );
}

interface CardProps {
  tripId: string;
  item: PlaceSearchResult;
  place: SavedPlace;
  saved: boolean;
  /** Under its name: its city, its rating on Klook, or else its price */
  city?: string;
  rating?: string | number;
  price?: string;
  hero?: boolean;
  onOpen: (place: SavedPlace) => void;
  onSave: (place: SavedPlace) => void;
}

/** Saving one place draws only its own card again. */
const BrowseCard = memo(function BrowseCard({ tripId, item, place, saved, city, rating, price, hero, onOpen, onSave }: CardProps) {
  const meta = city ? <span>{city}</span> : rating ? (
    <>
      <Star aria-hidden="true" /> {rating}
      {price ? <span className="shelf-price">{price}</span> : null}
    </>
  ) : price;
  const open = (e: MouseEvent<HTMLElement>) => {
    const picture = pictureNear(e.currentTarget);
    if (picture) rememberPicture(picture);
    onOpen(place);
  };
  return (
    <article className={hero ? "hero-card" : "shelf-card"}>
      <button
        type="button"
        className="cover"
        aria-label={`Open ${place.name}`}
        onClick={open}
      >
        <span className={hero ? "hero-picture" : "shelf-picture"}>
          <PlacePhoto
            tripId={tripId}
            name={place.name}
            city={item.city}
            category={place.category}
            guideId={place.guideId}
            attachment={place.attachments?.[0]}
            thumbnail={hero ? undefined : "card"}
          />
        </span>
        <KlookBadge names={[place.name]} url={place.klookUrl} />
        {hero && (
          <span className="hero-name">
            <strong>{plainName(place.name)}</strong>
            {meta}
          </span>
        )}
      </button>
      <SaveButton
        place={place}
        saved={saved}
        onPhoto
        onToggle={() => onSave(place)}
      />
      {!hero && (
        <button type="button" className="shelf-caption" tabIndex={-1} aria-hidden="true" onClick={open}>
          <strong>{plainName(place.name)}</strong>
          {meta && <span className="meta">{meta}</span>}
        </button>
      )}
    </article>
  );
});

function Shelf({ title, count, onAll, children }: {
  title: string;
  count?: number;
  onAll?: () => void;
  children: ReactNode;
}) {
  const track = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = track.current;
    if (!row) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      row.dataset.seen = "";
      const pictures = [...row.querySelectorAll(".shelf-picture")].slice(0, 4);
      pictures.forEach((picture) => picture.classList.add("drawing-in"));
      setTimeout(() => pictures.forEach((picture) => picture.classList.remove("drawing-in")), 1200);
    }, { rootMargin: "0px 0px -60px" });
    observer.observe(row);
    return () => observer.disconnect();
  }, []);
  return (
    <section className="shelf" aria-label={title}>
      <h2>
        {onAll ? (
          <button type="button" onClick={onAll}>
            {title}
            <span className="shelf-count">{count}</span>
            <ChevronRight aria-hidden="true" />
          </button>
        ) : title}
      </h2>
      <div ref={track} className="shelf-track no-scrollbar">{children}</div>
    </section>
  );
}

export function planBrowse(results: PlaceSearchResult[], city: string | null, cities: string[]) {
  const cityOf = (item: PlaceSearchResult) => normalizeDestinationToken(item.city);
  // The best photos first, otherwise in the catalog's own order
  const ordered = [...results].sort((a, b) => photoRank(b) - photoRank(a));
  const pictured = results.filter((item) => photoRank(item) === 2);

  // The big row mixes kinds of places, or destinations when all of them are shown
  const turns = new Map<string, PlaceSearchResult[]>();
  for (const item of pictured) {
    const key = city ? themeOf(item) : cityOf(item);
    turns.set(key, [...(turns.get(key) ?? []), item]);
  }
  const queues = city
    ? [...turns.values()]
    : cities.map((c) => turns.get(normalizeDestinationToken(c)) ?? []);
  const hero: PlaceSearchResult[] = [];
  for (let turn = 0; hero.length < HERO && queues.some((q) => q[turn]); turn++)
    for (const queue of queues) if (queue[turn] && hero.length < HERO) hero.push(queue[turn]);

  const booked = results
    .map((item) => ({ item, option: klookOptions([item.name], item.klookUrl)[0] }))
    .filter(({ option }) => option?.rating && reviewCount(option) >= 100)
    .sort((a, b) => reviewCount(b.option) - reviewCount(a.option))
    .slice(0, ROW);

  const rows = city
    ? themesFor(ordered).map((t) => ({ id: t.id, label: t.label, items: ordered.filter((i) => themeOf(i) === t.id) }))
        .filter((row) => row.items.length > 2)
    : cities.map((c) => ({ id: c, label: c, items: ordered.filter((i) => cityOf(i) === normalizeDestinationToken(c)) }))
        .filter((row) => row.items.length);
  // Null when no row has enough to show, so Explore lists the places instead
  return hero.length > 2 || booked.length > 3 || rows.length ? { hero, booked, rows } : null;
}

interface ExploreBrowseProps {
  tripId: string;
  /** Null while every destination is shown */
  city: string | null;
  plan: NonNullable<ReturnType<typeof planBrowse>>;
  tiles: ReactNode;
  toPlace: (item: PlaceSearchResult) => SavedPlace;
  priceOf: (item: PlaceSearchResult, place: SavedPlace) => string;
  usd: (amount: number) => string;
  isSaved: (item: PlaceSearchResult) => boolean;
  onOpen: (place: SavedPlace) => void;
  onSave: (place: SavedPlace) => void;
  onTheme: (theme: Theme) => void;
  onCity: (city: string) => void;
}

export const ExploreBrowse = memo(function ExploreBrowse({
  tripId, city, plan, tiles, toPlace, priceOf, usd, isSaved, onOpen, onSave, onTheme, onCity,
}: ExploreBrowseProps) {
  const { hero, booked, rows } = plan;
  // The first rows fill the screen. The rest are drawn between frames, so opening Explore doesn't hold up a phone
  const drawn = useDeferredValue(rows.length, 2);

  const card = (item: PlaceSearchResult, line?: Pick<CardProps, "city" | "rating" | "price">, big = false) => {
    const place = toPlace(item);
    return (
      <BrowseCard
        key={item.id}
        tripId={tripId}
        item={item}
        place={place}
        saved={isSaved(item)}
        {...(line ?? { price: priceOf(item, place) })}
        hero={big}
        onOpen={onOpen}
        onSave={onSave}
      />
    );
  };

  return (
    <div className="browse">
      {hero.length > 2 && (
        <div className="hero-track no-scrollbar" role="group" aria-label="Places to see">
          {hero.map((item) => card(item, city ? {} : { city: item.city }, true))}
        </div>
      )}
      {tiles}
      {booked.length > 3 && (
        <Shelf title="Most booked on Klook">
          {booked.map(({ item, option }) => card(item, {
            rating: option.rating,
            price: option.usd ? usd(option.usd) : undefined,
          }))}
        </Shelf>
      )}
      {rows.slice(0, drawn).map((row) => (
        <Shelf
          key={row.id}
          title={row.label}
          count={row.items.length}
          onAll={() => (city ? onTheme(row.id as Theme) : onCity(row.id))}
        >
          {row.items.slice(0, ROW).map((item) => card(item))}
        </Shelf>
      ))}
    </div>
  );
});
