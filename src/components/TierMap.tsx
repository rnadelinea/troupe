"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Map as LiveMap, Marker } from "maplibre-gl";
import { openMap } from "@/lib/map";
import { placeKey, tiers, type TierPlace } from "@/lib/place-tiers";
import type { Rank, SavedPlace, Trip } from "@/types/trip";
import { PlacePhoto } from "./PlacePhoto";
import { OthersMark, TierPicker, useRanks } from "./TierPicker";

/** Pins closer than this share one, with a count, until there's room for both */
const ROOM = 38;
/** Close enough that every pin stands on its own */
const STREET = 16;

interface Pin<T> {
  item: T;
  /** The map moves this one, so nothing else may */
  spot: HTMLElement;
  button: HTMLButtonElement;
  marker: Marker;
  /** Places this pin stands in for */
  hidden: T[];
}

const boundsOf = (items: TierPlace[]): [[number, number], [number, number]] => {
  const lngs = items.map((item) => item.lng);
  const lats = items.map((item) => item.lat);
  return [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]];
};

/** Leaves out the few far from the rest, so one day trip doesn't shrink a whole city. */
function mostOf<T extends TierPlace>(items: T[]) {
  const middle = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const lat = middle(items.map((item) => item.lat));
  const lng = middle(items.map((item) => item.lng));
  const away = (item: TierPlace) => Math.hypot(item.lat - lat, item.lng - lng);
  return [...items].sort((a, b) => away(a) - away(b)).slice(0, Math.ceil(items.length * 0.8));
}

/** Every place where it really is, in the color of its tier. Tap one to rank it. */
export function TierMap<T extends TierPlace>({ trip, userId, onRank, results, near, toPlace, isSaved, onOpen, onSave }: {
  trip: Trip;
  userId: string;
  onRank: (place: string, rank?: Rank) => void;
  results: T[];
  /** Whether a place is in each city to open on. The rest are a pan away */
  near?: Array<(item: T) => boolean>;
  toPlace: (item: T) => SavedPlace;
  isSaved: (item: T) => boolean;
  onOpen: (place: SavedPlace) => void;
  onSave: (place: SavedPlace) => void;
}) {
  const { ranks, others, assign, status } = useRanks(trip, userId, onRank);
  const boxRef = useRef<HTMLDivElement>(null);
  const pinsRef = useRef(new Map<string, Pin<T>>());
  const [drawn, setDrawn] = useState<Pin<T>[]>([]);
  const [live, setLive] = useState<{ map: LiveMap; Marker: typeof Marker } | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState<Pin<T> | null>(null);
  const places = results.filter((item) => Number.isFinite(item.lat) && Number.isFinite(item.lng));
  const shown = JSON.stringify(places.map(placeKey));

  useEffect(() => {
    let map: LiveMap | null = null;
    let left = false;
    const pins = pinsRef.current;
    // Its own element, so closing one map can't undo the next one's styles
    const box = document.createElement("div");
    boxRef.current!.replaceChildren(box);
    // City by city, so one with few places isn't left out as far from the rest
    const close = (near ?? []).map((isIn) => places.filter(isIn)).filter((city) => city.length > 0).flatMap(mostOf);
    const first = close.length ? close : places;
    Promise.all([import("maplibre-gl"), openMap(box, first.length ? boundsOf(first) : undefined)])
      .then(([{ Marker }, opened]) => {
        if (left) return opened.remove();
        map = opened;
        setLive({ map, Marker });
      })
      .catch(() => !left && setFailed(true));
    return () => {
      left = true;
      pins.clear();
      setLive(null);
      setDrawn([]);
      setSelected(null);
      map?.remove();
    };
    // Where it opens is decided once. After that the map is the person's to move
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  useEffect(() => {
    if (!live) return;
    const { map, Marker } = live;
    const pins = pinsRef.current;
    const keys = new Set(places.map(placeKey));
    const dropped = new Set<Pin<T>>();
    for (const [key, pin] of pins) {
      if (keys.has(key)) continue;
      pin.marker.remove();
      pins.delete(key);
      dropped.add(pin);
    }
    if (dropped.size > 0) {
      setSelected((cur) => (cur && dropped.has(cur) ? null : cur));
    }

    function tap(pin: Pin<T>) {
      if (pin.hidden.length === 0) return setSelected(pin);
      const group = [pin.item, ...pin.hidden];
      const camera = map.cameraForBounds(boundsOf(group), { padding: 70, maxZoom: STREET });
      map.easeTo({
        center: camera?.center ?? [pin.item.lng, pin.item.lat],
        zoom: Math.min(STREET, Math.max(camera?.zoom ?? 0, map.getZoom() + 1.5)),
        duration: 450,
      });
    }

    for (const item of places) {
      const key = placeKey(item);
      if (pins.has(key)) continue;
      const spot = document.createElement("div");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "tier-pin";
      spot.append(button);
      const marker = new Marker({ element: spot, subpixelPositioning: true })
        .setLngLat([item.lng, item.lat])
        .addTo(map);
      const pin: Pin<T> = { item, spot, button, marker, hidden: [] };
      button.addEventListener("click", () => tap(pin));
      pins.set(key, pin);
    }

    const order = (pin: Pin<T>) => {
      const at = tiers.findIndex(([id]) => id === ranks[placeKey(pin.item)]);
      return at < 0 ? tiers.length : at;
    };
    // The best tier speaks for its group
    const sorted = [...pins.values()].sort((a, b) => order(a) - order(b));
    let last = -1;
    function arrange() {
      const zoom = map.getZoom();
      if (Math.abs(zoom - last) < 0.08) return;
      last = zoom;
      const leads: Array<{ pin: Pin<T>; x: number; y: number; hidden: T[] }> = [];
      for (const pin of sorted) {
        const { x, y } = map.project([pin.item.lng, pin.item.lat]);
        const beside = leads.filter((other) => Math.hypot(other.x - x, other.y - y) < ROOM);
        const lead = zoom < STREET - 0.01 ? beside[0] : undefined;
        // Two places in one building sit side by side
        pin.marker.setOffset([lead ? 0 : beside.length * ROOM, 0]);
        if (lead) lead.hidden.push(pin.item);
        else leads.push({ pin, x, y, hidden: [] });
        pin.spot.hidden = Boolean(lead);
      }
      for (const { pin, hidden } of leads) {
        const rank = ranks[placeKey(pin.item)];
        pin.hidden = hidden;
        pin.spot.style.zIndex = String(tiers.length + 1 - order(pin));
        if (rank) pin.button.dataset.tier = rank;
        else delete pin.button.dataset.tier;
        if (hidden.length) pin.button.dataset.count = "+" + hidden.length;
        else delete pin.button.dataset.count;
        pin.button.title = pin.item.name;
        pin.button.setAttribute("aria-label", hidden.length
          ? `${pin.item.name} and ${hidden.length} more. Zoom in`
          : `${pin.item.name}, ${rank ?? "unranked"}`);
      }
      setSelected((cur) => (cur && (cur.spot.hidden || !cur.button.isConnected) ? null : cur));
    }
    arrange();
    setDrawn([...pins.values()]);
    map.on("zoom", arrange);
    return () => {
      map.off("zoom", arrange);
    };
    // `shown` stands in for the places, which are a new list on every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, shown, ranks]);

  useEffect(() => {
    if (!selected) return;
    const { button, spot } = selected;
    button.dataset.selected = "";
    spot.dataset.selected = "";
    return () => {
      delete button.dataset.selected;
      delete spot.dataset.selected;
    };
  }, [selected]);

  return (
    <section className="tier-map" aria-label="Tier map">
      {status}
      {failed && (
        <div className="tier-map-failed" role="alert">
          <p>The map couldn’t load. Check your connection.</p>
          <button type="button" className="secondary" onClick={() => { setFailed(false); setAttempt((n) => n + 1); }}>
            Try again
          </button>
        </div>
      )}
      <div ref={boxRef} className="tier-map-box" />
      {drawn.map(({ item, button }) => {
        const place = toPlace(item);
        const key = placeKey(item);
        return createPortal(
          <>
            <span className="tier-pin-photo">
              <PlacePhoto thumbnail="small" tripId={trip.id} name={place.name} city={item.city}
                category={place.category} guideId={place.guideId} attachment={place.attachments?.[0]} />
            </span>
            {ranks[key] && <b aria-hidden="true">{ranks[key]}</b>}
            <OthersMark others={others.get(key)} />
          </>,
          button,
          key
        );
      })}
      {selected && (
        <TierPicker
          item={selected.item}
          anchor={selected.button}
          rank={ranks[placeKey(selected.item)]}
          others={others.get(placeKey(selected.item))}
          place={toPlace(selected.item)}
          saved={isSaved(selected.item)}
          onAssign={assign}
          onOpen={onOpen}
          onSave={onSave}
          onClose={() => setSelected(null)}
        />
      )}
    </section>
  );
}
