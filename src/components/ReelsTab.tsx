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
import { useCanEdit } from "@/lib/can-edit";
import { copiedText } from "@/lib/copied-text";
import { deleteTripImage, getTripImageDataUrl, uploadTripImage } from "@/lib/image-store";
import { findReel, type FoundReel } from "@/lib/reel-lookup";
import { buildReelFeed, linkIn, parseReel, plainReelTitle, reelApp, type ReelClip } from "@/lib/reels";
import { useCatalog } from "@/lib/use-catalog";
import type { ImageAttachment, SavedPlace, SharedLink, Trip } from "@/types/trip";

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
  firebaseUid: string | null;
  /** Switches to the photo cards */
  toggle: ReactNode;
  /** Clip to start on, as given by parseReel */
  startId: string | null;
  /** Where the feed was left, so coming back resumes it */
  onWatch: (clipId: string) => void;
  onOpenPlace: (place: SavedPlace) => void;
  onToggleSave: (place: SavedPlace) => void;
  onAddLink: (link: SharedLink) => boolean | void;
  onRemoveLink: (link: SharedLink) => void;
}

export function ReelsTab({
  trip,
  tripCities,
  currentUserId,
  firebaseUid,
  toggle,
  startId,
  onWatch,
  onOpenPlace,
  onToggleSave,
  onAddLink,
  onRemoveLink,
}: ReelsTabProps) {
  const canEdit = useCanEdit();
  const feedRef = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState("all");
  const [index, setIndex] = useState(0);
  const [adding, setAdding] = useState(false);
  /** A reel just shared, to show once it's in the feed */
  const [goal, setGoal] = useState<string | null>(null);
  const catalog = useCatalog(tripCities);

  const links = trip.details?.links;
  const { members } = trip;
  const citiesKey = tripCities.join("|");
  const clips = useMemo(
    () => buildReelFeed(links ?? [], citiesKey.split("|"), (id) => members.find((m) => m.id === id)?.name),
    [links, citiesKey, members]
  );
  const filters = FILTERS.filter((f) => f.id === "all" || clips.some(f.test));
  const chosen = filters.find((f) => f.id === filter) ?? FILTERS[0];
  const visible = useMemo(() => clips.filter(chosen.test), [clips, chosen]);
  const activeIndex = visible.length ? Math.min(index, visible.length - 1) : 0;

  useLayoutEffect(() => {
    if (!visible.length || index === activeIndex) return;
    setIndex(activeIndex);
    onWatch(visible[activeIndex].id);
  }, [visible, index, activeIndex, onWatch]);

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
        {canEdit ? <IconButton icon={Plus} label="Add a reel" onClick={() => setAdding(true)} /> : <span />}
      </div>

      {visible.length === 0 ? (
        <div className="blank reel-blank">
          <Clapperboard aria-hidden="true" />
          <p>No reels yet</p>
          {canEdit && (
            <button type="button" className="secondary" onClick={() => setAdding(true)}>
              Add a reel
            </button>
          )}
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
            if (!by || !visible[activeIndex + by]) return;
            e.preventDefault();
            goTo(activeIndex + by);
          }}
          onScroll={(e) => {
            const { scrollTop, clientHeight } = e.currentTarget;
            if (clientHeight <= 0) return;
            const next = Math.round(scrollTop / clientHeight);
            if (next === activeIndex || !visible[next]) return;
            setIndex(next);
            onWatch(visible[next].id);
          }}
        >
          {visible.map((clip, i) => (
            <Slide
              key={clip.id}
              tripId={trip.id}
              clip={clip}
              active={i === activeIndex}
              near={Math.abs(i - activeIndex) <= 1}
              canRemove={canEdit && clip.shared}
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
        tripId={trip.id}
        firebaseUid={firebaseUid}
        known={(url) => {
          const id = parseReel(url)?.id;
          return clips.some((c) => c.shared && c.id === id);
        }}
        onAdd={(link) => {
          const id = parseReel(link.url)?.id ?? null;
          // One that's already shared is shown instead of added again
          const duplicate = clips.some((c) => c.shared && c.id === id);
          const accepted = duplicate ? false : onAddLink(link);
          if (!duplicate && accepted === false) return false;
          setAdding(false);
          setFilter("all");
          setGoal(id);
          return !duplicate;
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
  tripId,
  clip,
  active,
  near,
  canRemove,
  placeFor,
  onOpenPlace,
  onToggleSave,
  onRemove,
}: {
  tripId: string;
  clip: ReelClip;
  active: boolean;
  near: boolean;
  canRemove: boolean;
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
  const cover = useKeptCover(tripId, near ? clip.cover : undefined);
  if (!near) return <article className="reel-slide" inert aria-label={clip.title} />;
  const found = guide ? placeFor(guide) : null;
  // Its own card isn't needed over a cover the trip keeps, and TikTok's is an advert on a phone
  const advert = clip.id.startsWith("tt-") && matchMedia("(pointer: coarse)").matches;
  const embed = canLoad() && !clip.cover && !advert ? clip.embedUrl : undefined;
  const still = cover ? cover : clip.coverUrl && !noCover && canLoad() ? clip.coverUrl : photo;

  return (
    <article className="reel-slide" inert={!active} aria-label={clip.title}>
      <div className="reel-frame">
        {still ? (
          <ReelStill key={still} src={still} onMissing={() => setNoCover(true)} />
        ) : (
          <div className="reel-plain" aria-hidden="true">{reelApp(clip.url)}</div>
        )}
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
          {canRemove && <IconButton icon={Trash2} label="Remove reel" onClick={onRemove} />}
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
          {clip.sharedBy && <small>Shared by {clip.sharedBy}</small>}
        </div>
      </div>
    </article>
  );
}

/** The cover that was kept with the trip, once it's here */
function useKeptCover(tripId: string, cover?: ImageAttachment): string | undefined {
  const [found, setFound] = useState<{ id: string; src: string } | null>(null);
  useEffect(() => {
    if (!cover) return;
    let current = true;
    void getTripImageDataUrl(tripId, cover.id, cover.localDataUrl, cover.cloud).then((src) => {
      if (current && src) setFound({ id: cover.id, src });
    }, () => {});
    return () => {
      current = false;
    };
  }, [tripId, cover]);
  return found && found.id === cover?.id ? found.src : undefined;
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

const NOT_A_VIDEO = "That isn’t a link to an Instagram, TikTok, YouTube or Facebook video.";
/** How long Add waits for a title and cover before going without */
const TITLE_WAIT_MS = 4000;
/** And then for its cover to be stored */
const COVER_WAIT_MS = 4000;
const orAfter = <T,>(work: Promise<T>, ms: number, instead: T) =>
  Promise.race([work.catch(() => instead), new Promise<T>((resolve) => setTimeout(() => resolve(instead), ms))]);

function AddReelSheet({
  open,
  currentUserId,
  tripId,
  firebaseUid,
  known,
  onClose,
  onAdd,
}: {
  open: boolean;
  currentUserId: string;
  tripId: string;
  firebaseUid: string | null;
  /** Whether the feed has this one already */
  known: (url: string) => boolean;
  onClose: () => void;
  onAdd: (link: SharedLink) => boolean | void;
}) {
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const [looking, setLooking] = useState(false);
  const [adding, setAdding] = useState(false);
  /** The last link looked up, so adding it doesn't look again */
  const lookup = useRef<{ url: string; found: Promise<FoundReel> } | null>(null);
  /** The title that was filled in, which another link's may replace */
  const filled = useRef("");
  /** Changes when the sheet closes, so a link still being added then isn't */
  const visit = useRef(0);
  const linkBox = useRef<HTMLInputElement>(null);

  function find(full: string): Promise<FoundReel> {
    if (lookup.current?.url !== full) lookup.current = { url: full, found: findReel(full) };
    return lookup.current.found;
  }

  // The video's own title, unless one was typed
  useEffect(() => {
    const full = linkIn(url);
    if (!open || !parseReel(full)) return;
    let current = true;
    // A link typed by hand is a different one with each letter
    const wait = setTimeout(() => {
      setLooking(true);
      void find(full).then((found) => {
        if (!current) return;
        setLooking(false);
        const before = filled.current;
        filled.current = found.title;
        setTitle((typed) => (!typed || typed === before ? found.title : typed));
      });
    }, 300);
    return () => {
      current = false;
      clearTimeout(wait);
      setLooking(false);
    };
  }, [open, url]);

  useEffect(() => {
    if (open) return;
    visit.current += 1;
    setAdding(false);
  }, [open]);

  /** The link just copied from the app is usually the one to add */
  async function paste() {
    let text: string;
    try {
      text = await copiedText();
    } catch {
      // Ready for a paste by hand, which is always allowed
      linkBox.current?.focus();
      setError(
        matchMedia("(pointer: coarse)").matches
          ? "This browser blocked the button. Press and hold the Link box, then tap Paste."
          : "This browser blocked the button. Paste into the Link box with your keyboard."
      );
      return;
    }
    if (parseReel(linkIn(text))) {
      setUrl(linkIn(text));
      setError("");
    } else {
      setError(text ? NOT_A_VIDEO : "Copy a video’s link first, or type it above.");
    }
  }

  async function keepCover(dataUrl: string, label: string): Promise<ImageAttachment | undefined> {
    const picture = await (await fetch(dataUrl)).blob();
    return uploadTripImage({
      tripId,
      firebaseUid,
      file: new File([picture], "cover", { type: picture.type }),
      label,
      uploadedBy: currentUserId,
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (adding) return;
    const full = linkIn(url);
    if (!parseReel(full)) {
      setError(NOT_A_VIDEO);
      return;
    }
    const typed = title.trim();
    const at = visit.current;
    setAdding(true);
    const found = await orAfter<FoundReel>(find(full), TITLE_WAIT_MS, { url: full, title: "" });
    const name = typed || found.title || plainReelTitle(found.url);
    let kept = false;
    let decided = false;
    let uploadedCover: ImageAttachment | undefined;
    const cleanupIfUnused = (img: ImageAttachment | undefined) => {
      if (img && !kept) void deleteTripImage(tripId, img.id, img.cloud);
    };
    const coverPromise = found.cover && !known(found.url)
      ? keepCover(found.cover, name)
      : undefined;
    coverPromise?.then(
      (img) => {
        uploadedCover = img;
        if (decided) cleanupIfUnused(img);
      },
      () => {}
    );
    const cover = coverPromise
      ? await orAfter(coverPromise, COVER_WAIT_MS, undefined)
      : undefined;
    if (visit.current !== at) {
      decided = true;
      cleanupIfUnused(uploadedCover);
      return;
    }
    setAdding(false);
    const accepted = onAdd({
      id: `lnk-${Date.now()}`,
      url: found.url,
      title: name,
      tag: "reel",
      ...(cover ? { cover } : {}),
      addedBy: currentUserId,
      addedAt: new Date().toISOString(),
    });
    if (cover && accepted !== false) kept = true;
    decided = true;
    if (!kept) cleanupIfUnused(uploadedCover);
    if (accepted !== false || known(found.url)) {
      setUrl("");
      setTitle("");
      filled.current = "";
      setError("");
    }
  }

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title="Add a reel"
      done={
        <button type="submit" form="add-reel" className="sheet-done" disabled={adding}>
          Add
        </button>
      }
    >
      <form id="add-reel" onSubmit={(e) => void submit(e)} className="space-y-3" noValidate>
        <div className="slip">
        <Field label="Link">
          <input
            ref={linkBox}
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
            placeholder={looking || adding ? "Finding its title…" : "Optional"}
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
