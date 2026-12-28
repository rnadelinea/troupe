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
import { pictureNear, plainName } from "@/components/PlaceCard";
import { PlaceIcon } from "@/components/PlaceIcon";
import { PlacesToCome } from "@/components/Postcards";
import { PlacePhoto } from "@/components/PlacePhoto";
import { useCanEdit } from "@/lib/can-edit";
import { placeResultToSavedPlace, type PlaceSearchResult } from "@/lib/client-services";
import { fly, hold, launch, settle, still, turn, type Body, type Point } from "@/lib/card-physics";
import { rememberPicture } from "@/lib/flight";
import { calm, swallowClick } from "@/lib/motion";
import {
  cardsLeft,
  citiesIn,
  FAR,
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
import { safeGetStorage, safeStorageGet, safeStorageSet } from "@/lib/safe-storage";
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
const LEAVE_MS = 420;
const FADE_MS = 120;
/** Set once someone has swiped, so the first card stops showing how */
const KNOWN_KEY = "troupe_photo_swipe_v1";
/** The city last looked at in each trip, for coming back from another tab */
const lastCity = new Map<string, string | null>();

/** A card that isn't lying still on the deck */
interface Moving {
  el: HTMLElement;
  body: Body;
  mode: "held" | "home" | "gone";
  /** Where it is held, from the middle of the card, and where the finger is, from the middle of the deck */
  grip: Point;
  finger: Point;
  /** Where it settles */
  to: Pick<Body, "x" | "y" | "angle">;
}
const HOME = { x: 0, y: 0, angle: 0 };
/** How far out of sight is */
const farOut = (card: HTMLElement) => innerWidth / 2 + card.offsetWidth * 0.75;

function lieFlat(card: HTMLElement) {
  card.style.transform = "";
  card.style.removeProperty("--save");
  card.style.removeProperty("--skip");
  delete card.dataset.pressed;
}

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
  const canEdit = useCanEdit();
  const catalog = useCatalog(cities, trip);
  const citiesKey = cities.join("|");
  const deck = useMemo(() => photoDeck(catalog ?? [], citiesKey.split("|")), [catalog, citiesKey]);
  const stops = useMemo(() => citiesIn(deck, citiesKey.split("|")), [deck, citiesKey]);

  const [picked, setPicked] = useState(() => lastCity.get(trip.id) ?? null);
  const city = picked && stops.includes(picked) ? picked : null;
  const [skipped, setSkipped] = useState(() => {
    const store = safeGetStorage();
    return store ? readSkipped(store, trip.id) : [];
  });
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
  const topId = top?.id;
  const last = lastChoice(history, { saved, skipped });

  const tableRef = useRef<HTMLDivElement>(null);
  const back = useRef<{ id: string; way: Way } | null>(null);
  const moving = useRef(new Map<HTMLElement, Moving>());
  const frame = useRef(0);
  const lesson = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  /** Which way the last card on top went */
  const before = useRef<{ way: Way | null }>({ way: null });
  const cardOf = (id: string) =>
    tableRef.current?.querySelector<HTMLElement>(`[data-card="${CSS.escape(id)}"]`) ?? null;

  const placeFor = (item: PlaceSearchResult) =>
    savedAs(item, saved) ??
    placeResultToSavedPlace(item, { memberId: currentUserId, placeLists: trip.placeLists ?? [] });

  /** Draws a card where it is, and how close it is to being saved or skipped */
  function draw({ el, body, mode }: Moving) {
    el.style.transform = `translate(${body.x.toFixed(2)}px, ${body.y.toFixed(2)}px) rotate(${body.angle.toFixed(4)}rad)`;
    if (mode === "gone") return;
    const reach = (from: number) => Math.min(1, Math.max(0, (from - 14) / 60)).toFixed(3);
    // Setting these restyles the whole card, so not while they stay the same
    for (const [name, value] of [
      ["--save", canEdit ? reach(body.x) : "0"],
      ["--skip", reach(-body.x)],
    ])
      if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value);
    const pressed =
      Math.abs(body.x) < el.offsetWidth * FAR
        ? undefined
        : body.x > 0
          ? canEdit
            ? "save"
            : undefined
          : "skip";
    if (pressed !== el.dataset.pressed) {
      if (!pressed) delete el.dataset.pressed;
      else {
        el.dataset.pressed = pressed;
        if (mode === "held") navigator.vibrate?.(8);
      }
    }
    // The card below is dragged along a little, as paper is
    const under = tableRef.current?.querySelector<HTMLElement>('[data-depth="1"]');
    if (under && el.dataset.depth === "0" && !calm())
      under.style.transform = `translate(${Math.max(-9, Math.min(9, body.x * 0.05)).toFixed(2)}px)`;
  }

  /** Moves whatever is moving until all of it has come to rest */
  function run(card: Moving) {
    moving.current.set(card.el, card);
    if (frame.current) return;
    let was = performance.now();
    const next = (now: number) => {
      const dt = Math.min(0.032, Math.max(0.001, (now - was) / 1000));
      was = now;
      let busy = false;
      for (const m of moving.current.values()) {
        if (!m.el.isConnected) {
          moving.current.delete(m.el);
          continue;
        }
        let rests = false;
        if (m.mode === "held") {
          if (calm()) m.body.x = m.finger.x - m.grip.x;
          else hold(m.body, m.grip, m.finger, dt, { w: m.el.offsetWidth, h: m.el.offsetHeight });
        } else if (m.mode === "gone") fly(m.body, dt);
        else rests = settle(m.body, dt, m.to);
        draw(m);
        if (!rests) busy = true;
        else if (m.to === HOME) {
          moving.current.delete(m.el);
          lieFlat(m.el);
        }
      }
      frame.current = busy ? requestAnimationFrame(next) : 0;
    };
    frame.current = requestAnimationFrame(next);
  }
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  /** The pile gives under a push */
  const give = () =>
    tableRef.current
      ?.querySelector(".photo-pile")
      ?.animate([{ translate: "0" }, { translate: "0 3px", offset: 0.35 }, { translate: "0" }], {
        duration: 280,
        easing: "ease-out",
      });
  /** The deck has been put down on the table: the top card hops */
  function land() {
    const card = topId ? cardOf(topId) : null;
    if (!card || moving.current.has(card) || calm()) return;
    give();
    run({ ...movingOf(card), body: { ...still(), vy: -170, spin: 0.35 } });
  }

  const movingOf = (el: HTMLElement): Moving =>
    moving.current.get(el) ?? { el, body: still(), mode: "home", grip: HOME, finger: HOME, to: HOME };

  // Until someone has swiped, the top card leans each way to show what that does
  const ready = Boolean(top);
  useEffect(() => {
    if (!ready || safeStorageGet(KNOWN_KEY)) return;
    const lean = (x: number) => () => {
      const el = tableRef.current?.querySelector<HTMLElement>('[data-depth="0"]');
      if (!el || document.querySelector("dialog[open]")) return;
      if (calm()) {
        el.style.setProperty("--save", canEdit && x > 0 ? "1" : "0");
        el.style.setProperty("--skip", x < 0 ? "1" : "0");
        return;
      }
      run({ ...movingOf(el), mode: "home", to: x ? { x, y: 0, angle: x / 1800 } : HOME });
    };
    const steps = canEdit ? [lean(76), lean(-76), lean(0)] : [lean(-76), lean(0)];
    lesson.current = steps.map((show, i) => setTimeout(show, 900 + i * 1000));
    return () => lesson.current.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, canEdit]);

  function pickCity(next: string | null) {
    lastCity.set(trip.id, next);
    setPicked(next);
    setFront(null);
  }

  function keepSkipped(ids: string[]) {
    setSkipped(ids);
    const store = safeGetStorage();
    if (store) writeSkipped(store, trip.id, ids);
  }

  /** Sends the top card off to its side. `speed` is how fast the finger was going. */
  function choose(way: Way, speed = 0) {
    if (!top || (way === "save" && !canEdit)) return;
    safeStorageSet(KNOWN_KEY, "1");
    lesson.current.forEach(clearTimeout);
    const card = cardOf(top.id);
    if (card) {
      card.style.setProperty(`--${way}`, "1");
      card.style.setProperty(way === "save" ? "--skip" : "--save", "0");
      card.dataset.pressed = way;
      if (calm()) {
        moving.current.delete(card);
        card.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, fill: "forwards" });
      } else {
        const m = movingOf(card);
        if (speed) m.body.vx = speed * 1000;
        launch(m.body, SIDE[way], farOut(card), 0.36);
        run({ ...m, mode: "gone" });
      }
      if (card.contains(document.activeElement)) card.dataset.focused = "";
    }
    const choice: Choice = { item: top, way };
    setLeaving((all) => [...all, choice]);
    setTimeout(() => setLeaving((all) => all.filter((c) => c !== choice)), calm() ? FADE_MS : LEAVE_MS);
    before.current.way = way;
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
    if (way === "save" && !canEdit) return;
    back.current = { id: item.id, way };
    setHistory(last.before);
    setLeaving((all) => all.filter((c) => c.item.id !== item.id));
    if (city && item.city !== city) pickCity(null);
    setFront(item.id);
    setSaid(`${item.name} is back.`);
    if (way === "save") onToggleSave(placeFor(item));
    else keepSkipped(skipped.filter((id) => id !== item.id));
  }

  useLayoutEffect(() => {
    if (!topId) return;
    const card = cardOf(topId);
    if (!card) return;
    const returned = back.current?.id === topId ? back.current : null;
    const { way } = before.current;
    before.current = { way: null };
    back.current = null;
    if (returned) {
      moving.current.delete(card);
      card.getAnimations().forEach((a) => a.cancel());
      lieFlat(card);
    }
    if (calm()) {
      card.style.transform = "";
      if (returned) card.animate([{ opacity: 0 }, { opacity: 1 }], FADE_MS);
    } else if (returned) {
      const side = SIDE[returned.way];
      run({ ...movingOf(card), body: { ...still(), x: side * farOut(card), y: 60, angle: side * 0.3 } });
    } else if (way) {
      // The pile gives as the top card is pulled off, and the next one slides straight again
      const x = new DOMMatrix(getComputedStyle(card).transform).m41;
      run({ ...movingOf(card), body: { ...still(), x, vy: 130, spin: SIDE[way] * 0.35 } });
      give();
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
      if (!way || (way === "save" && !canEdit) || e.repeat || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if ((e.target as Element).closest?.("input, select, textarea, .filter-bar, .navigation") || document.querySelector("dialog[open]"))
        return;
      e.preventDefault();
      latest.current(way);
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [canEdit]);

  function grab(e: ReactPointerEvent<HTMLElement>) {
    // The screen's edges belong to the phone's own Back gesture
    const edge = e.pointerType !== "mouse" && (e.clientX < 24 || e.clientX > innerWidth - 24);
    if (!e.isPrimary || e.button || edge) return;
    const card = e.currentTarget;
    const table = tableRef.current;
    if (!table) return;
    const { pointerId, clientX: startX, clientY: startY } = e;
    const width = card.offsetWidth;
    let held: Moving | null = null;
    /** Where on the screen the middle of the deck is */
    let middle: Point = HOME;
    let startAt = 0;
    let x = 0;
    let trail: Array<{ x: number; at: number }> = [];

    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!held) {
        if (Math.hypot(dx, dy) < 8) return;
        // Up and down scrolls the page
        if (Math.abs(dy) > Math.abs(dx)) return stop();
        lesson.current.forEach(clearTimeout);
        card.setPointerCapture(pointerId);
        table.dataset.held = "";
        const box = table.getBoundingClientRect();
        middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        // One caught on its way back is picked up from where it is
        const m = movingOf(card);
        const { body } = m;
        const from = { x: ev.clientX - middle.x - body.x, y: ev.clientY - middle.y - body.y };
        held = { ...m, mode: "held", grip: turn(from, -body.angle) };
        startAt = body.x - dx;
      }
      held.finger = { x: ev.clientX - middle.x, y: ev.clientY - middle.y };
      x = startAt + dx;
      trail = [...trail.filter((t) => ev.timeStamp - t.at < 90), { x, at: ev.timeStamp }];
      if (moving.current.get(card) !== held) run(held);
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
      if (!held) return;
      // The release isn't also a tap
      swallowClick();

      const first = trail.find((t) => ev.timeStamp - t.at < 90);
      const speed = first && ev.timeStamp > first.at ? (x - first.x) / (ev.timeStamp - first.at) : 0;
      const rawWay = ev.type === "pointerup" && card.isConnected ? wayOf(x, speed, width) : null;
      const way = rawWay === "save" && !canEdit ? null : rawWay;
      held.mode = "home";
      held.to = HOME;
      if (way) latest.current(way, speed);
      else if (calm()) {
        moving.current.delete(card);
        lieFlat(card);
      }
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
          <div ref={tableRef} key={city ?? ""} className="photo-table"
            onAnimationEnd={(e) => {
              if (e.target === e.currentTarget && e.animationName === "deck-lands") land();
            }}
          >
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
                    <Postmark />
                  </button>
                  {canEdit && (
                    <span className="card-hint save" aria-hidden="true">
                      <Bookmark fill="currentColor" /> Save
                    </span>
                  )}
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
            {canEdit && <button type="button" disabled={!top} onClick={() => choose("save")}>Save</button>}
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

/** The mark that cancels a stamp, pressed on when a card is saved */
function Postmark() {
  return (
    <svg className="card-postmark" viewBox="0 0 104 56" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
      <circle cx="28" cy="28" r="25" />
      <circle cx="28" cy="28" r="17" strokeWidth="1.5" />
      <path d="M28 35.5c-10-6.5-8.5-14-3.8-14 2.3 0 3.8 2.2 3.8 3.6 0-1.4 1.5-3.6 3.8-3.6 4.7 0 6.2 7.5-3.8 14z" fill="currentColor" stroke="none" />
      {[13, 23, 33, 43].map((y) => (
        <path key={y} d={`M57 ${y}q5.5-5 11 0t11 0 11 0 11 0`} strokeLinecap="round" />
      ))}
    </svg>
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
      <PlacesToCome />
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
