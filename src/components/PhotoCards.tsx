"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { X } from "lucide-react";
import { Bookmark } from "@/components/icons";
import { pictureNear } from "@/components/PlaceCard";
import { PlaceIcon } from "@/components/PlaceIcon";
import { PlacePhoto } from "@/components/PlacePhoto";
import { placeResultToSavedPlace, type PlaceSearchResult } from "@/lib/client-services";
import { rememberPicture } from "@/lib/flight";
import { calm, ease } from "@/lib/motion";
import {
  cardsLeft,
  citiesIn,
  lastChoice,
  photoDeck,
  readSkipped,
  savedAs,
  stampFor,
  tintOf,
  wayOf,
  writeSkipped,
  type Choice,
} from "@/lib/photo-cards";
import { useCatalog } from "@/lib/use-catalog";
import type { SavedPlace, Trip } from "@/types/trip";

type Way = Choice["way"];
const SIDE = { save: 1, skip: -1 } as const;
/** Cards drawn with a photo: the one on top, the one under it, and two more so their photos are ready */
const SHOWN = 4;
/** How far each card's edge in the pile sticks out sideways. Nobody stacks a deck perfectly */
const PILE = [0.5, -0.5, 1, 0, -1, 0.5, -0.5, 1, 0];
/** The edges of the cards underneath. The pile gets thinner towards the end */
function pileUnder(cards: number) {
  const edges = PILE.slice(0, Math.ceil(cards / 3)).flatMap((x, i) => [
    `${x}px ${i * 3 + 2}px 0 var(--stock)`,
    `${x}px ${i * 3 + 3}px 0 var(--edge)`,
  ]);
  const thick = edges.length * 1.5;
  return [...edges, `0 ${thick + 5}px 12px -3px var(--under)`].join(", ");
}
const LEAVE_MS = 340;
/** The same curve as --spring in base.css */
const spring = "cubic-bezier(0.34, 1.45, 0.5, 1)";
/** Set once someone has swiped, so the first card stops showing how */
const KNOWN_KEY = "troupe_photo_swipe_v1";
/** The city last looked at in each trip, for coming back from another tab */
const lastCity = new Map<string, string | null>();

const plainName = (name: string) => name.replace(/\s*\(.*?\)/g, "").trim() || name;
const turned = (x: number, y: number, width: number) =>
  `translate(${x}px, ${y}px) rotate(${calm() ? 0 : (x / width) * 9}deg)`;

interface PhotoCardsProps {
  trip: Trip;
  /** The trip's own stops. Nothing from anywhere else is shown */
  cities: string[];
  currentUserId: string;
  /** Goes back to the videos */
  toggle: ReactNode;
  onOpenPlace: (place: SavedPlace) => void;
  onToggleSave: (place: SavedPlace) => void;
  onShowTab: (tab: "saved" | "explore") => void;
}

export function PhotoCards({
  trip,
  cities,
  currentUserId,
  toggle,
  onOpenPlace,
  onToggleSave,
  onShowTab,
}: PhotoCardsProps) {
  const catalog = useCatalog(cities);
  const citiesKey = cities.join("|");
  const deck = useMemo(() => photoDeck(catalog ?? [], citiesKey.split("|")), [catalog, citiesKey]);
  const stops = useMemo(() => citiesIn(deck, citiesKey.split("|")), [deck, citiesKey]);

  const [picked, setPicked] = useState(() => lastCity.get(trip.id) ?? null);
  const city = picked && stops.includes(picked) ? picked : null;
  const [skipped, setSkipped] = useState(() => readSkipped(localStorage, trip.id));
  const [history, setHistory] = useState<Choice[]>([]);
  /** Cards on their way out, drawn over the rest until they are gone */
  const [leaving, setLeaving] = useState<Choice[]>([]);
  /** A card that was brought back goes on top, wherever it was in the deck */
  const [front, setFront] = useState<string | null>(null);
  const [said, setSaid] = useState("");

  const saved = trip.savedPlaces;
  const left = cardsLeft(deck, { saved, skipped, city });
  const at = left.findIndex((item) => item.id === front);
  if (at > 0) left.unshift(...left.splice(at, 1));
  const top = left[0] as PlaceSearchResult | undefined;
  const last = lastChoice(history, { saved, skipped });

  const tableRef = useRef<HTMLDivElement>(null);
  const back = useRef<{ id: string; way: Way } | null>(null);
  const cardOf = (id: string) =>
    tableRef.current?.querySelector<HTMLElement>(`[data-card="${CSS.escape(id)}"]`) ?? null;

  const placeFor = (item: PlaceSearchResult) =>
    savedAs(item, saved) ??
    placeResultToSavedPlace(item, { memberId: currentUserId, placeLists: trip.placeLists ?? [] });

  // The first time, the top card leans each way to show what a swipe does
  const ready = Boolean(top);
  useEffect(() => {
    if (!ready || localStorage.getItem(KNOWN_KEY)) return;
    const timer = setTimeout(() => {
      const card = tableRef.current?.querySelector<HTMLElement>('[data-depth="0"]');
      if (!card || document.querySelector("dialog[open]")) return;
      const timing = { duration: 2600, easing: "ease-in-out" };
      const width = card.offsetWidth;
      const rest = { transform: "none" };
      if (!calm())
        card.animate(
          [rest, { transform: turned(64, 0, width), offset: 0.2 }, { transform: turned(64, 0, width), offset: 0.36 },
            { transform: turned(-64, 0, width), offset: 0.64 }, { transform: turned(-64, 0, width), offset: 0.8 }, rest],
          timing
        );
      const show = (hint: string, from: number) =>
        card.querySelector(hint)?.animate(
          [{ opacity: 0 }, { opacity: 0, offset: from }, { opacity: 1, scale: 1, offset: from + 0.12 },
            { opacity: 1, scale: 1, offset: from + 0.28 }, { opacity: 0, offset: from + 0.38 }, { opacity: 0 }],
          timing
        );
      show(".save", 0.06);
      show(".skip-hint", 0.5);
    }, 700);
    return () => clearTimeout(timer);
  }, [ready]);

  function pickCity(next: string | null) {
    lastCity.set(trip.id, next);
    setPicked(next);
    setFront(null);
  }

  function keepSkipped(ids: string[]) {
    setSkipped(ids);
    writeSkipped(localStorage, trip.id, ids);
  }

  /** Sends the top card off to its side. `speed` is how fast the finger was going. */
  function choose(way: Way, speed = 0) {
    if (!top) return;
    try {
      localStorage.setItem(KNOWN_KEY, "1");
    } catch {
      // It shows how again next time
    }
    const card = cardOf(top.id);
    if (card) {
      const from = getComputedStyle(card).transform;
      const width = card.offsetWidth;
      const far = SIDE[way] * (innerWidth / 2 + width * 0.75);
      const thrown = Math.abs(speed) > 0.3;
      card.style.setProperty(`--${way}`, "1");
      card.animate(
        calm()
          ? [{ opacity: 1 }, { opacity: 0 }]
          : [{ transform: from }, { transform: `${turned(far, thrown ? 10 : 24, width)}` }],
        {
          duration: calm() ? 120 : thrown ? Math.max(200, Math.min(LEAVE_MS, Math.abs(far / speed))) : LEAVE_MS,
          easing: thrown ? "ease-out" : "cubic-bezier(0.4, 0, 0.7, 0.6)",
          fill: "forwards",
        }
      );
      if (card.contains(document.activeElement)) card.dataset.focused = "";
    }
    const choice: Choice = { item: top, way };
    setLeaving((all) => [...all, choice]);
    setTimeout(() => setLeaving((all) => all.filter((c) => c !== choice)), calm() ? 120 : LEAVE_MS);
    setHistory((all) => [...all, choice]);
    const next = left[1] ? `Next, ${left[1].name}.` : "";
    // The app itself says that a place was saved
    setSaid(way === "skip" ? `Skipped ${top.name}. ${next}` : next);
    if (way === "save") onToggleSave(placeFor(top));
    else keepSkipped([...skipped.filter((id) => id !== top.id), top.id]);
  }

  function undo() {
    if (!last) return;
    const { item, way } = last.choice;
    back.current = { id: item.id, way };
    setHistory(last.before);
    setLeaving((all) => all.filter((c) => c.item.id !== item.id));
    if (city && item.city !== city) pickCity(null);
    setFront(item.id);
    setSaid(`${item.name} is back.`);
    if (way === "save") onToggleSave(placeFor(item));
    else keepSkipped(skipped.filter((id) => id !== item.id));
  }

  const topId = top?.id;
  useLayoutEffect(() => {
    if (!topId) return;
    const card = cardOf(topId);
    if (!card) return;
    const returned = back.current?.id === topId ? back.current : null;
    if (returned) {
      back.current = null;
      card.getAnimations().forEach((a) => a.cancel());
      card.style.removeProperty("--save");
      card.style.removeProperty("--skip");
      const x = SIDE[returned.way] * (innerWidth / 2 + card.offsetWidth * 0.75);
      card.animate(
        calm() ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: turned(x, 16, card.offsetWidth) }, { transform: "none" }],
        { duration: calm() ? 120 : 420, easing: ease }
      );
    }
    // Someone moving through the cards with a keyboard stays on the one on top
    if (tableRef.current?.querySelector("[data-focused]")) {
      tableRef.current.querySelectorAll<HTMLElement>("[data-focused]").forEach((el) => delete el.dataset.focused);
      card.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    }
  }, [topId]);

  /** For listeners that outlast a render, such as when a companion saves something mid-swipe */
  const latest = useRef(choose);
  latest.current = choose;

  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      const way = { ArrowRight: "save", ArrowLeft: "skip" }[e.key] as Way | undefined;
      if (!way || e.repeat || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if ((e.target as Element).closest?.("input, select, textarea, .filter-bar, .navigation") || document.querySelector("dialog[open]"))
        return;
      e.preventDefault();
      latest.current(way);
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, []);

  function grab(e: ReactPointerEvent<HTMLElement>) {
    // The screen's edges belong to the phone's own Back gesture
    const edge = e.pointerType !== "mouse" && (e.clientX < 24 || e.clientX > innerWidth - 24);
    if (!e.isPrimary || e.button || edge) return;
    const card = e.currentTarget;
    const table = tableRef.current;
    if (!table) return;
    const { pointerId, clientX: startX, clientY: startY } = e;
    const width = card.offsetWidth;
    let held = 0;
    let swiping = false;
    let x = 0;
    let y = 0;
    let trail: Array<{ x: number; at: number }> = [];

    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!swiping) {
        if (Math.hypot(dx, dy) < 8) return;
        // Up and down scrolls the page
        if (Math.abs(dy) > Math.abs(dx)) return stop();
        swiping = true;
        // One caught on its way back is picked up from where it is
        held = new DOMMatrix(getComputedStyle(card).transform).m41 - dx;
        card.getAnimations({ subtree: true }).forEach((a) => a.cancel());
        card.setPointerCapture(pointerId);
        table.dataset.held = "";
      }
      x = held + dx;
      y = dy * 0.25;
      trail = [...trail.filter((t) => ev.timeStamp - t.at < 90), { x, at: ev.timeStamp }];
      card.style.transform = turned(x, y, width);
      const reach = (from: number) => Math.min(1, Math.max(0, (from - 14) / 70)).toFixed(3);
      card.style.setProperty("--save", reach(x));
      card.style.setProperty("--skip", reach(-x));
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", drop);
      window.removeEventListener("pointercancel", drop);
      delete table.dataset.held;
    };
    const drop = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      stop();
      if (!swiping) return;
      // The release isn't also a tap
      const swallow = (click: Event) => {
        click.stopPropagation();
        click.preventDefault();
      };
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, true));

      const first = trail.find((t) => ev.timeStamp - t.at < 90);
      const speed = first && ev.timeStamp > first.at ? (x - first.x) / (ev.timeStamp - first.at) : 0;
      const way = ev.type === "pointerup" && card.isConnected ? wayOf(x, speed, width) : null;
      if (way) {
        latest.current(way, speed);
        card.style.transform = "";
        return;
      }
      card.style.transform = "";
      card.style.removeProperty("--save");
      card.style.removeProperty("--skip");
      card.animate([{ transform: turned(x, y, width) }, { transform: "none" }], {
        duration: calm() ? 0 : 420,
        easing: spring,
      });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", drop);
    window.addEventListener("pointercancel", drop);
  }
  const open = (e: MouseEvent<HTMLElement>, item: PlaceSearchResult) => {
    const picture = pictureNear(e.currentTarget);
    if (picture) rememberPicture(picture);
    onOpenPlace(placeFor(item));
  };

  const skippedHere = deck.filter((item) => (!city || item.city === city) && skipped.includes(item.id));
  const cards = [
    ...leaving.map(({ item, way }) => ({ item, way, depth: 0 })),
    ...left
      .slice(0, SHOWN)
      .filter((item) => !leaving.some((c) => c.item.id === item.id))
      .map((item, depth) => ({ item, way: null, depth })),
  ];

  return (
    <section className="photo-page winter" aria-label="Photos of places">
      <h1 className="sr-only">Reels</h1>
      <div className="photo-top">
        {toggle}
        {stops.length > 1 && (
          <select aria-label="City" value={city ?? ""} onChange={(e) => pickCity(e.target.value || null)}>
            <option value="">All cities</option>
            {stops.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
        )}
      </div>

      {catalog === null ? (
        <div className="photo-table" role="status" aria-label="Loading photos">
          <i className="photo-card" />
        </div>
      ) : top || leaving.length ? (
        <>
          <div ref={tableRef} key={city ?? ""} className="photo-table">
            {left.length > 0 && <i className="photo-pile" style={{ boxShadow: pileUnder(left.length - 1) }} />}
            {cards.map(({ item, way, depth }) => {
              const onTop = !way && depth === 0;
              return (
                <article
                  key={item.id}
                  data-card={item.id}
                  data-depth={depth}
                  data-leaving={way ?? undefined}
                  className="photo-card"
                  style={{ "--tint": tintOf(item), "--depth": depth } as CSSProperties}
                  inert={!onTop}
                  onPointerDown={onTop ? grab : undefined}
                >
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    aria-label={`${item.name}, ${item.city}. Open details`}
                    onClick={(e) => open(e, item)}
                  >
                    <span className="card-photo">
                      <PlacePhoto
                        tripId={trip.id}
                        name={item.name}
                        city={item.city}
                        category={item.category}
                        guideId={item.guideId}
                      />
                    </span>
                    <span className="card-caption">
                      <strong>{plainName(item.name)}</strong>
                      <span>{item.city}</span>
                    </span>
                    <span className="card-stamp">
                      <span>
                        <PlaceIcon art={stampFor(item)} />
                      </span>
                    </span>
                  </button>
                  <span className="card-hint save" aria-hidden="true">
                    <Bookmark fill="currentColor" /> Save
                  </span>
                  <span className="card-hint skip-hint" aria-hidden="true">
                    <X /> Skip
                  </span>
                </article>
              );
            })}
          </div>
          {/* For a keyboard or a screen reader. They show only while one of them has the focus */}
          <div className="photo-keys">
            <button type="button" disabled={!top} onClick={() => choose("skip")}>Skip</button>
            <button type="button" disabled={!last} onClick={undo}>Undo</button>
            <button type="button" disabled={!top} onClick={() => choose("save")}>Save</button>
          </div>
        </>
      ) : (
        <TheEnd
          where={city ?? (stops.length === 1 ? stops[0] : null)}
          area={cities[0]}
          any={deck.length > 0}
          skipped={skippedHere.length}
          more={Boolean(city) && cardsLeft(deck, { saved, skipped, city: null }).length > 0}
          onAgain={() => {
            const here = new Set(skippedHere.map((item) => item.id));
            setHistory([]);
            keepSkipped(skipped.filter((id) => !here.has(id)));
          }}
          onAll={() => pickCity(null)}
          onShowTab={onShowTab}
        />
      )}
      <p className="sr-only" role="status">{said}</p>
    </section>
  );
}

/** When there is nothing left to look at: what to do now */
function TheEnd({
  where,
  area,
  any,
  skipped,
  more,
  onAgain,
  onAll,
  onShowTab,
}: {
  /** The one city shown, or null for all of them */
  where: string | null;
  area?: string;
  any: boolean;
  skipped: number;
  /** Other cities still have some */
  more: boolean;
  onAgain: () => void;
  onAll: () => void;
  onShowTab: PhotoCardsProps["onShowTab"];
}) {
  if (!any) {
    const offline = !navigator.onLine;
    return (
      <div className="blank photo-end">
        <h2>{offline ? "Can’t load photos" : `No photos${area ? ` of ${area}` : ""} yet`}</h2>
        <p>{offline ? "Connect to the internet and open this again." : "You can still browse places in Explore."}</p>
        {!offline && (
          <button type="button" className="primary" onClick={() => onShowTab("explore")}>
            Open Explore
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="blank photo-end">
      <h2>You’ve seen every photo{where ? ` of ${where}` : ""}</h2>
      <p>The ones you liked are in Saved.</p>
      <div>
        {more && (
          <button type="button" className="primary" onClick={onAll}>
            See other cities
          </button>
        )}
        {skipped > 0 && (
          <button type="button" className={more ? "secondary" : "primary"} onClick={onAgain}>
            See the {skipped} you skipped
          </button>
        )}
        {!(more && skipped > 0) && (
          <button type="button" className={more || skipped ? "secondary" : "primary"} onClick={() => onShowTab("saved")}>
            Go to Saved
          </button>
        )}
      </div>
    </div>
  );
}
