"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ClipboardPaste, BookOpenText, ExternalLink, Play, Plus } from "lucide-react";
import { Clapperboard, Trash2 } from "@/components/icons";
import { Field } from "@/components/Field";
import { ModalSheet } from "@/components/ModalSheet";
import { SaveButton } from "@/components/PlaceCard";
import { FilterBar, IconButton } from "@/components/Shell";
import {
  placeResultToSavedPlace,
  type PlaceSearchResult,
} from "@/lib/client-services";
import { canLoad, usePhoto } from "./TripMedia";
import { guidePhotoUrl, type GuideEntry } from "@/lib/guide";
import { usePlaceDetails } from "@/lib/place-details";
import { checkedPhoto } from "@/lib/place-photos";
import { savedPlaceLookup } from "@/lib/place-match";
import { buildReelFeed, linkIn, parseReel, reelTitle, type ReelClip } from "@/lib/reels";
import { useCatalog } from "@/lib/use-catalog";
import type { SavedPlace, SharedLink, Trip } from "@/types/trip";

const FILTERS: Array<{
  id: string;
  label: string;
  test: (c: ReelClip) => boolean;
}> = [
  { id: "all", label: "All", test: () => true },
  { id: "shared", label: "Shared", test: (c) => c.shared },
  { id: "places", label: "Places", test: (c) => c.guides.some((g) => !g.tip) },
  { id: "tips", label: "Tips", test: (c) => c.guides.some((g) => g.tip) },
];

interface ReelsTabProps {
  trip: Trip;
  tripCities: string[];
  currentUserId: string;
  /** Switches to the photo cards */
  toggle: ReactNode;
  /** Clip to start on, as given by parseReel */
  startId: string | null;
  /** Where the feed was left, so coming back resumes it */
  onWatch: (clipId: string) => void;
  onOpenPlace: (place: SavedPlace) => void;
  onToggleSave: (place: SavedPlace) => void;
  onAddLink: (link: SharedLink) => void;
  onRemoveLink: (link: SharedLink) => void;
}

export function ReelsTab({
  trip,
  tripCities,
  currentUserId,
  toggle,
  startId,
  onWatch,
  onOpenPlace,
  onToggleSave,
  onAddLink,
  onRemoveLink,
}: ReelsTabProps) {
  const feedRef = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState("all");
  const [index, setIndex] = useState(0);
  const [adding, setAdding] = useState(false);
  /** A reel just shared, to show once it's in the feed */
  const [goal, setGoal] = useState<string | null>(null);
  const catalog = useCatalog(tripCities);

  const links = trip.details?.links;
  const citiesKey = tripCities.join("|");
  const clips = useMemo(
    () => buildReelFeed(links ?? [], citiesKey.split("|")),
    [links, citiesKey]
  );
  const filters = FILTERS.filter((f) => f.id === "all" || clips.some(f.test));
  const chosen = filters.find((f) => f.id === filter) ?? FILTERS[0];
  const visible = useMemo(() => clips.filter(chosen.test), [clips, chosen]);

  function jump(to: number) {
    const feed = feedRef.current;
    setIndex(to);
    feed?.scrollTo({ top: to * feed.clientHeight, behavior: "instant" });
  }

  // Start on the reel that was tapped, or where the feed was left
  useLayoutEffect(() => {
    jump(Math.max(0, clips.findIndex((c) => c.id === startId)));
    // Only when the feed opens. Saving a place mustn't move it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    const at = goal ? visible.findIndex((c) => c.id === goal) : -1;
    if (at < 0) return;
    setGoal(null);
    jump(at);
  }, [goal, visible]);

  function goTo(next: number) {
    const feed = feedRef.current;
    feed?.scrollTo({ top: next * feed.clientHeight, behavior: "smooth" });
  }

  return (
    <section className="reels-page winter" aria-label="Reels">
      <h1 className="sr-only">Reels</h1>
      <div className="reel-filters">
        {toggle}
        {filters.length > 1 ? (
          <FilterBar
            label="Filter reels"
            options={filters}
            value={chosen.id}
            onChange={(id) => {
              setFilter(id);
              jump(0);
            }}
          />
        ) : (
          <span />
        )}
        <IconButton icon={Plus} label="Add a reel" onClick={() => setAdding(true)} />
      </div>

      {visible.length === 0 ? (
        <div className="blank reel-blank">
          <Clapperboard aria-hidden="true" />
          <p>No reels yet</p>
          <button type="button" className="secondary" onClick={() => setAdding(true)}>
            Add a reel
          </button>
        </div>
      ) : (
        <div
          ref={feedRef}
          className="reel-stream no-scrollbar"
          role="region"
          aria-label="Travel reels"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === " " && e.target === e.currentTarget) {
              e.preventDefault();
              e.currentTarget.querySelector<HTMLElement>(".play-surface")?.click();
              return;
            }
            const by = { ArrowDown: 1, PageDown: 1, ArrowUp: -1, PageUp: -1 }[e.key];
            if (!by || !visible[index + by]) return;
            e.preventDefault();
            goTo(index + by);
          }}
          onScroll={(e) => {
            const { scrollTop, clientHeight } = e.currentTarget;
            const next = Math.round(scrollTop / clientHeight);
            if (next === index || !visible[next]) return;
            setIndex(next);
            onWatch(visible[next].id);
          }}
        >
          {visible.map((clip, i) => (
            <Slide
              key={clip.id}
              clip={clip}
              active={i === index}
              near={Math.abs(i - index) <= 1}
              placeFor={(guide) => placeForGuide(trip, catalog, currentUserId, guide)}
              onOpenPlace={onOpenPlace}
              onToggleSave={onToggleSave}
              onRemove={() => {
                const link = links?.find((l) => parseReel(l.url)?.id === clip.id);
                if (link) onRemoveLink(link);
              }}
            />
          ))}
        </div>
      )}

      <AddReelSheet
        open={adding}
        currentUserId={currentUserId}
        onClose={() => setAdding(false)}
        onAdd={(link) => {
          const id = parseReel(link.url)?.id ?? null;
          // One that's already shared is shown instead of added again
          if (!clips.some((c) => c.shared && c.id === id)) onAddLink(link);
          setAdding(false);
          setFilter("all");
          setGoal(id);
        }}
      />
    </section>
  );
}

function placeForGuide(
  trip: Trip,
  catalog: PlaceSearchResult[] | null,
  memberId: string,
  guide: GuideEntry
): { place: SavedPlace; saved: boolean } | null {
  if (guide.tip) return null;
  const saved = savedPlaceLookup(trip.savedPlaces)({ ...guide, guideId: guide.id });
  if (saved) return { place: saved, saved: true };
  const found = catalog?.find((c) => c.guideId === guide.id);
  return found
    ? {
        place: placeResultToSavedPlace(found, {
          memberId,
          placeLists: trip.placeLists ?? [],
        }),
        saved: false,
      }
    : null;
}

function Slide({
  clip,
  active,
  near,
  placeFor,
  onOpenPlace,
  onToggleSave,
  onRemove,
}: {
  clip: ReelClip;
  active: boolean;
  near: boolean;
  placeFor: (guide: GuideEntry) => { place: SavedPlace; saved: boolean } | null;
  onOpenPlace: (place: SavedPlace) => void;
  onToggleSave: (place: SavedPlace) => void;
  onRemove: () => void;
}) {
  const [choice, setChoice] = useState(0);
  const [noCover, setNoCover] = useState(false);
  const guide = clip.guides[choice];
  usePlaceDetails(near ? guide?.city : undefined);
  // The place's photo stands in until the video's own cover is here, and without a connection
  const photo = usePhoto(near ? checkedPhoto(guide?.name ?? "", guide?.city)?.url ?? guidePhotoUrl(guide ?? null) : null) ?? undefined;
  if (!near) return <article className="reel-slide" inert aria-label={clip.title} />;
  const found = guide ? placeFor(guide) : null;
  const embed = canLoad() ? clip.embedUrl : undefined;
  const still = clip.coverUrl && !noCover && canLoad() ? clip.coverUrl : photo;

  return (
    <article className="reel-slide" inert={!active} aria-label={clip.title}>
      <div className="reel-frame">
        {still && <ReelStill key={still} src={still} onMissing={() => setNoCover(true)} />}
        <a
          className="play-surface"
          href={clip.url}
          target="_blank"
          rel="noreferrer"
          aria-label={`Watch ${clip.title}`}
        >
          <span>
            <Play fill="currentColor" aria-hidden="true" />
          </span>
        </a>
        {active && embed && <ReelCover src={embed} upright={!clip.id.startsWith("ig-")} />}

        <div className="reel-actions" role="group" aria-label="Reel actions">
          {found && (
            <>
              <SaveButton
                place={found.place}
                saved={found.saved}
                onToggle={() => onToggleSave(found.place)}
              />
              <IconButton
                icon={BookOpenText}
                label="Details"
                aria-haspopup="dialog"
                onClick={() => onOpenPlace(found.place)}
              />
            </>
          )}
          <a
            className="icon-button"
            href={clip.url}
            target="_blank"
            rel="noreferrer"
            aria-label="Open original"
            title="Open original"
          >
            <ExternalLink aria-hidden="true" />
          </a>
          {clip.shared && <IconButton icon={Trash2} label="Remove reel" onClick={onRemove} />}
        </div>

        <div className="reel-caption">
          {clip.guides.length > 1 ? (
            <div role="group" className="reel-destinations" aria-label="Places in this reel">
              {clip.guides.map((g, i) => (
                <button
                  key={g.id}
                  type="button"
                  aria-pressed={i === choice}
                  onClick={() => setChoice(i)}
                >
                  {g.name}
                </button>
              ))}
            </div>
          ) : (
            <strong>{clip.title}</strong>
          )}
          {/* The enlarged card leaves out whose video it is */}
          {guide?.creator && <small>{guide.creator}</small>}
        </div>
      </div>
    </article>
  );
}

/** Pictures narrower than this turn to mush when they fill a phone */
const SHARP_WIDE = 400;

/** Fills the screen. A small picture keeps its own shape instead, over a blurred copy that does the filling. */
function ReelStill({ src, onMissing }: { src: string; onMissing: () => void }) {
  const [small, setSmall] = useState(false);
  return (
    <div className="reel-still" data-small={small || undefined}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" onLoad={(e) => setSmall(e.currentTarget.naturalWidth <= SHARP_WIDE)} onError={onMissing} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {small && <img src={src} alt="" />}
    </div>
  );
}

const PROBE_WIDE = 300;
const PROBE = `<script>onload=onresize=()=>requestAnimationFrame(()=>parent.postMessage(innerWidth,"*"))</script>`;

/**
 * Chrome's phone preview draws other sites' frames as a small box when it plays a sharper screen than
 * the computer's. A frame of a known width shows it. This never happens on a real phone.
 */
function useFramesTooSmall() {
  const probe = useRef<HTMLIFrameElement>(null);
  const [tooSmall, setTooSmall] = useState(false);
  useEffect(() => {
    const hear = (e: MessageEvent) => {
      if (e.source !== probe.current?.contentWindow || typeof e.data !== "number" || !(e.data > 0)) return;
      setTooSmall(e.data < PROBE_WIDE * 0.95);
    };
    window.addEventListener("message", hear);
    return () => window.removeEventListener("message", hear);
  }, []);
  return { probe, tooSmall };
}

/** Only a picture here: taps and swipes go through to the link behind it, which opens the video in its own app. */
function ReelCover({ src, upright }: { src: string; upright: boolean }) {
  const { probe, tooSmall } = useFramesTooSmall();
  const [shown, setShown] = useState(false);
  return (
    <div className={`reel-cover${upright ? " upright" : ""}`} aria-hidden="true">
      <iframe ref={probe} title="" tabIndex={-1} className="reel-probe" sandbox="allow-scripts" srcDoc={PROBE} style={{ width: PROBE_WIDE }} />
      <iframe
        src={src}
        title=""
        className="reel-embed"
        tabIndex={-1}
        data-shown={(shown && !tooSmall) || undefined}
        sandbox="allow-scripts allow-same-origin"
        referrerPolicy="strict-origin-when-cross-origin"
        onLoad={() => setShown(true)}
      />
    </div>
  );
}

function AddReelSheet({
  open,
  currentUserId,
  onClose,
  onAdd,
}: {
  open: boolean;
  currentUserId: string;
  onClose: () => void;
  onAdd: (link: SharedLink) => void;
}) {
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");

  // The video's own title, unless one was typed
  useEffect(() => {
    if (!open || !url.trim()) return;
    let current = true;
    void reelTitle(linkIn(url)).then((found) => {
      if (current && found) setTitle((typed) => typed || found);
    });
    return () => {
      current = false;
    };
  }, [open, url]);

  /** The link just copied from the app is usually the one to add */
  async function paste() {
    const text = await navigator.clipboard?.readText().catch(() => "");
    if (text && parseReel(linkIn(text))) {
      setUrl(linkIn(text));
      setError("");
    } else {
      setError("Copy a video’s link first, or type it above.");
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const full = linkIn(url);
    if (!parseReel(full)) {
      setError("Use the full link to an Instagram, TikTok, YouTube or Facebook video.");
      return;
    }
    onAdd({
      id: `lnk-${Date.now()}`,
      url: full,
      title: title.trim() || "Shared reel",
      tag: "reel",
      addedBy: currentUserId,
      addedAt: new Date().toISOString(),
    });
    setUrl("");
    setTitle("");
    setError("");
  }

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title="Add a reel"
      done={
        <button type="submit" form="add-reel" className="sheet-done">
          Add
        </button>
      }
    >
      <form id="add-reel" onSubmit={submit} className="space-y-3" noValidate>
        <div className="slip">
        <Field label="Link">
          <input
            type="text"
            inputMode="url"
            autoCapitalize="none"
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setError("");
            }}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? "add-reel-error" : undefined}
            className="sheet-field w-full"
          />
        </Field>
        {!url && (
          <button type="button" className="sheet-row" onClick={() => void paste()}>
            <ClipboardPaste aria-hidden="true" />
            Paste copied link
          </button>
        )}
        <Field label="Title">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Optional"
            className="sheet-field w-full"
          />
        </Field>
        </div>
        {error && (
          <p id="add-reel-error" role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </form>
    </ModalSheet>
  );
}
