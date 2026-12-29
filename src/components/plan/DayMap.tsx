"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Plus } from "lucide-react";
import { Dots } from "@/components/Dots";
import type { LngLatBoundsLike, Map as LiveMap, Marker } from "maplibre-gl";
import { Footprints, TrainFront } from "@/components/icons";
import { ModalSheet } from "@/components/ModalSheet";
import { MapAnchor, MapLinks } from "@/components/plan/MapLinks";
import { StopPhoto } from "@/components/plan/StopPhoto";
import { RideMark } from "@/components/plan/TransitSheet";
import { useCanEdit } from "@/lib/can-edit";
import { resolveCityMeta } from "@/lib/city-catalog";
import { doorToDoor, suggestRides, walkFromStation, type RideSuggestion, type Walk } from "@/lib/suggest-ride";
import { useNetworks } from "@/lib/transit-net";
import { dayRoute, formatKm, kmBetween, mapEndOf, WALK_KM, type RouteStop, type Spot } from "@/lib/day-route";
import { mapLinks } from "@/lib/map-links";
import { openMap } from "@/lib/map";
import { walkTo } from "@/lib/day-plan";
import { calm } from "@/lib/motion";
import { formatDuration, formatMinutesToTime } from "@/lib/travel";
import type { ItineraryItem, Trip, TripDay } from "@/types/trip";

type Placed = RouteStop & { spot: Spot };
interface Pin {
  id: string;
  spot: Spot;
  /** The map moves this one, so nothing else may */
  el: HTMLElement;
  button: HTMLButtonElement;
  marker: Marker;
}
/** Pins closer than this stand side by side */
const ROOM = 34;
const SVG = "http://www.w3.org/2000/svg";

function boundsOf(spots: Spot[], day: TripDay): LngLatBoundsLike {
  const city = resolveCityMeta(day.city);
  if (spots.length === 0 && city) {
    return [[city.lng - 0.08, city.lat - 0.06], [city.lng + 0.08, city.lat + 0.06]];
  }
  const lngs = spots.length ? spots.map((s) => s.lng) : [139.6, 139.8];
  const lats = spots.length ? spots.map((s) => s.lat) : [35.6, 35.75];
  return [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]];
}

/** The day's stops where they are, joined in order. There are no real routes here:
    the dots show the order, and each step opens directions in a map app. */
export const DayMap = memo(function DayMap({ trip, day, onSelectItem, onFindSpot, onAdd }: {
  trip: Trip;
  day: TripDay;
  onSelectItem: (item: ItineraryItem) => void;
  /** Looks its address up. False when nothing was found */
  onFindSpot: (item: ItineraryItem) => Promise<boolean>;
  onAdd: () => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const lineRef = useRef<SVGSVGElement | null>(null);
  const stripRef = useRef<HTMLOListElement>(null);
  const [live, setLive] = useState<{ map: LiveMap; Marker: typeof Marker } | null>(null);
  const [pins, setPins] = useState<Pin[]>([]);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const canEdit = useCanEdit();
  const [finding, setFinding] = useState<Record<string, "looking" | "missing">>({});

  const stops = useMemo(() => dayRoute(trip, day), [trip, day]);
  const nets = useNetworks(trip, day);
  const rides = useMemo(() => suggestRides(trip, day, nets), [trip, day, nets]);
  const lastWalks = useMemo(() => new Map(trip.items.filter((item) => item.dayId === day.id && item.ride)
    .map((item) => [item.id, rides.has(item.id) ? undefined : walkFromStation(trip, day, nets, item.ride!, item.startMinutes, item.id)])), [trip, day, nets, rides]);
  const placed = useMemo(() => stops.filter((s): s is Placed => s.spot !== null), [stops]);
  const shape = JSON.stringify(placed.map((s) => [s.item.id, s.spot.lat, s.spot.lng]));
  const byId = new Map(placed.map((s) => [s.item.id, s]));

  // Only a swipe by hand moves the map. The cards also scroll by themselves, to follow it
  const byHand = useRef(false);
  const pick = useRef((id: string) => void id);
  pick.current = (id) => {
    setSelected(id);
    const card = stripRef.current?.querySelector<HTMLElement>(`[data-card="${CSS.escape(id)}"]`);
    if (!card || !stripRef.current) return;
    byHand.current = false;
    stripRef.current.scrollTo({ left: card.offsetLeft - 18, behavior: calm() ? "instant" : "smooth" });
  };

  const fit = (map: LiveMap, animate: boolean) =>
    map.fitBounds(boundsOf(placed.map((s) => s.spot), day), {
      padding: { top: 52, bottom: 62, left: 48, right: 48 },
      maxZoom: 14.5,
      duration: animate && !calm() ? 650 : 0,
    });

  useEffect(() => {
    let map: LiveMap | null = null;
    let left = false;
    // Its own element, so closing one map can't undo the next one's styles
    const box = document.createElement("div");
    boxRef.current!.replaceChildren(box);
    Promise.all([import("maplibre-gl"), openMap(box, boundsOf(placed.map((s) => s.spot), day))])
      .then(([{ Marker }, opened]) => {
        if (left) return opened.remove();
        map = opened;
        const line = document.createElementNS(SVG, "svg");
        line.setAttribute("class", "route-line");
        line.setAttribute("aria-hidden", "true");
        opened.getCanvas().after(line);
        lineRef.current = line;
        setLive({ map: opened, Marker });
      })
      .catch(() => !left && setFailed(true));
    return () => {
      left = true;
      lineRef.current = null;
      setLive(null);
      setPins([]);
      map?.remove();
    };
    // Where it opens is decided once. Another day glides there
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  // Pins and the line between them, drawn again when a stop moves, comes or goes
  const drawnDay = useRef<string | null>(null);
  useEffect(() => {
    const line = lineRef.current;
    if (!live || !line) return;
    const { map, Marker } = live;
    const next: Pin[] = placed.map(({ item, spot }, i) => {
      const el = document.createElement("div");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "tier-pin day-pin";
      button.style.setProperty("--i", String(i));
      button.addEventListener("click", () => pick.current(item.id));
      el.append(button);
      const marker = new Marker({ element: el, subpixelPositioning: true }).setLngLat([spot.lng, spot.lat]).addTo(map);
      return { id: item.id, spot, el, button, marker };
    });
    const legs = next.slice(1).map((_, i) => {
      const leg = document.createElementNS(SVG, "g");
      leg.style.setProperty("--i", String(i));
      leg.append(document.createElementNS(SVG, "path"), document.createElementNS(SVG, "path"));
      line.append(leg);
      return leg;
    });
    const draw = () => {
      const at = next.map(({ spot }) => map.project([spot.lng, spot.lat]));
      const taken: Array<{ x: number; y: number }> = [];
      // Read before any pin moves, or each one would lay the page out again
      const middle = map.getContainer().clientWidth / 2;
      next.forEach((pin, i) => {
        const { x, y } = at[i];
        // Toward the middle, so it doesn't slip off the edge
        const way = x > middle ? -1 : 1;
        let by = 0;
        while (taken.some((p) => Math.hypot(p.x - x - by, p.y - y) < ROOM - 0.5)) by += way * ROOM;
        taken.push({ x: x + by, y });
        if (pin.marker.getOffset().x !== by) pin.marker.setOffset([by, 0]);
      });
      legs.forEach((leg, i) => {
        const [a, b] = [at[i], at[i + 1]];
        // A slight bend, so there and back again don't lie on top of each other
        const bend = `${(a.x + b.x) / 2 + (b.y - a.y) * 0.14} ${(a.y + b.y) / 2 - (b.x - a.x) * 0.14}`;
        for (const path of leg.children) path.setAttribute("d", `M${a.x} ${a.y}Q${bend} ${b.x} ${b.y}`);
      });
    };
    draw();
    map.on("move", draw);
    map.on("resize", draw);
    setPins(next);
    if (drawnDay.current !== null) fit(map, true);
    if (drawnDay.current !== day.id) {
      setSelected(null);
      byHand.current = false;
      stripRef.current?.scrollTo({ left: 0, behavior: "instant" });
    }
    drawnDay.current = day.id;
    return () => {
      map.off("move", draw);
      map.off("resize", draw);
      next.forEach((pin) => pin.marker.remove());
      legs.forEach((leg) => leg.remove());
    };
    // `shape` stands in for the stops, which are a new list on every edit
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, shape, day.id]);

  // Swiping the cards walks along the day
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    let rest: ReturnType<typeof setTimeout>;
    const settle = () => {
      if (!byHand.current) return;
      byHand.current = false;
      const cards = [...strip.querySelectorAll<HTMLElement>("[data-card]")];
      const nearest = cards.reduce<HTMLElement | null>((best, card) => {
        const off = (c: HTMLElement) => Math.abs(c.offsetLeft - 18 - strip.scrollLeft);
        return !best || off(card) < off(best) ? card : best;
      }, null);
      if (nearest) setSelected(nearest.dataset.card!);
    };
    const wait = () => {
      clearTimeout(rest);
      rest = setTimeout(settle, 110);
    };
    const hand = () => { byHand.current = true; };
    const gestures = ["touchmove", "wheel"] as const;
    strip.addEventListener("scroll", wait, { passive: true });
    gestures.forEach((name) => strip.addEventListener(name, hand, { passive: true }));
    return () => {
      clearTimeout(rest);
      strip.removeEventListener("scroll", wait);
      gestures.forEach((name) => strip.removeEventListener(name, hand));
    };
  }, []);

  useEffect(() => {
    const pin = pins.find((p) => p.id === selected);
    if (!live || !pin) return;
    pin.button.dataset.selected = "";
    pin.el.dataset.selected = "";
    live.map.easeTo({
      center: [pin.spot.lng, pin.spot.lat],
      zoom: Math.max(live.map.getZoom(), 13.5),
      duration: calm() ? 0 : 520,
    });
    return () => {
      delete pin.button.dataset.selected;
      delete pin.el.dataset.selected;
    };
  }, [selected, pins, live]);

  async function find(item: ItineraryItem) {
    setFinding((prev) => ({ ...prev, [item.id]: "looking" }));
    const found = await onFindSpot(item).catch(() => false);
    setFinding((prev) => {
      const next = { ...prev };
      if (found) delete next[item.id];
      else next[item.id] = "missing";
      return next;
    });
  }

  return (
    <section className="day-map winter" aria-label="Map of the day">
      <div className="day-map-frame">
        {failed && (
          <div className="tier-map-failed" role="alert">
            <p>The map couldn’t load. Check your connection.</p>
            <button type="button" className="secondary" onClick={() => { setFailed(false); setAttempt((n) => n + 1); }}>
              Try again
            </button>
          </div>
        )}
        <div ref={boxRef} className="day-map-box" />
        {selected && live && placed.length > 1 && (
          <button type="button" className="whole-day" onClick={() => { setSelected(null); fit(live.map, true); }}>
            Whole day
          </button>
        )}
      </div>
      {pins.map((pin) => {
        const stop = byId.get(pin.id);
        return stop && createPortal(
          <>
            <span className="tier-pin-photo"><StopPhoto trip={trip} day={day} item={stop.item} /></span>
            <b aria-hidden="true">{stop.number}</b>
            <span className="sr-only">{`${stop.number}. ${stop.item.title}`}</span>
          </>,
          pin.button,
          pin.id
        );
      })}

      <ol ref={stripRef} className="route-strip no-scrollbar" aria-label="Stops in order">
        {stops.map((stop, i) => {
          const { item, spot, number, ride } = stop;
          const before = stops[i - 1];
          const km = spot && before?.spot ? kmBetween(before.spot, spot) : null;
          return (
            <li key={item.id}>
              {before && (km !== null || ride) && (
                <Leg trip={trip} city={day.city} from={before} to={stop} km={km} ride={ride} after={ride && lastWalks.get(ride.id)} found={rides.get(before.item.id)} />
              )}
              <div className="route-card" data-card={item.id} data-selected={selected === item.id ? "" : undefined}>
                <button type="button" className="route-open" aria-haspopup="dialog" onClick={() => onSelectItem(item)}>
                  <span className="route-photo">
                    <StopPhoto trip={trip} day={day} item={item} />
                    {number && <b aria-hidden="true">{number}</b>}
                  </span>
                  <span className="route-text">
                    <strong>{item.title}</strong>
                    <time>{formatMinutesToTime(item.startMinutes)}–{formatMinutesToTime(item.startMinutes + item.durationMinutes)}</time>
                  </span>
                </button>
                {canEdit && !spot && !item.flightPart && (
                  finding[item.id] === "missing" ? (
                    <button type="button" className="route-find" onClick={() => onSelectItem(item)}>Add address</button>
                  ) : (
                    <button type="button" className="route-find" disabled={finding[item.id] === "looking"} onClick={() => void find(item)}>
                      {finding[item.id] === "looking" ? <Dots label="Looking" /> : "Find it"}
                    </button>
                  )
                )}
              </div>
            </li>
          );
        })}
        {canEdit && <li>
          <button type="button" className="route-add" onClick={onAdd}>
            <Plus aria-hidden="true" />
            {stops.length === 0 ? "Add the first place" : "Add place"}
          </button>
        </li>}
      </ol>
    </section>
  );
});

/** From one stop to the next: how far, the ride that's planned, or how long the best way takes. Opens directions,
    after asking which app when there's a choice. */
function Leg({ trip, city, from, to, km, ride, after, found }: {
  trip: Trip;
  city: string;
  from: RouteStop;
  to: RouteStop;
  km: number | null;
  ride?: ItineraryItem;
  /** The walk from where the ride ends */
  after?: Walk;
  found?: RideSuggestion;
}) {
  const [asking, setAsking] = useState(false);
  const mark = ride?.ride ? <RideMark ride={ride.ride} />
    : found ? <RideMark ride={found} />
    : km !== null && km <= WALK_KM ? <Footprints aria-hidden="true" /> : <TrainFront aria-hidden="true" />;
  const [minutes, walk, last] = ride ? [ride.durationMinutes, walkTo(ride), after] : [found?.minutes, found?.walk, found?.after];
  const text = minutes === undefined ? formatKm(km ?? 0) : formatDuration(doorToDoor(minutes, walk, last) ?? minutes);
  if (!from.spot || !to.spot) return <span className="route-leg">{mark}{text}</span>;
  const mode = ride?.ride?.mode ?? found?.mode ?? (km !== null && km <= WALK_KM ? "walk" : "rail");
  const [start, end] = [from, to].map((stop) => mapEndOf(trip, stop, stop.spot!));
  const links = mapLinks(start, end, mode, city);
  const label = `${text}. Directions from ${from.item.title} to ${to.item.title}`;
  if (links.length > 1) return (
    <>
      <button type="button" className="route-leg" aria-haspopup="dialog" aria-label={label} onClick={() => setAsking(true)}>
        {mark}
        {text}
      </button>
      <ModalSheet open={asking} onClose={() => setAsking(false)} title="Directions" subtitle={`${start.name} → ${end.name}`}>
        <div className="ride-ticket"><MapLinks links={links} /></div>
      </ModalSheet>
    </>
  );
  return (
    <MapAnchor link={links[0]} className="route-leg" ariaLabel={label}>
      {mark}
      {text}
    </MapAnchor>
  );
}

