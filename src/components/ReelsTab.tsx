"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  BookOpenText,
  Clapperboard,
  ExternalLink,
  Play,
  Plus,
  Trash2,
} from "lucide-react";
import { ModalSheet } from "@/components/ModalSheet";
import { SaveButton } from "@/components/PlaceCard";
import { ReelPlayer } from "@/components/ReelPlayer";
import { FilterBar, IconButton } from "@/components/Shell";
import {
  placeResultToSavedPlace,
  type PlaceSearchResult,
} from "@/lib/client-services";
import { guidePhotoUrl, type GuideEntry } from "@/lib/guide";
import { buildReelFeed, parseReel, type ReelClip } from "@/lib/reels";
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
  const catalog = useCatalog(tripCities);

  const links = trip.details?.links;
  const citiesKey = tripCities.join("|");
  const clips = useMemo(
    () => buildReelFeed(links ?? [], citiesKey.split("|")),
    [links, citiesKey]
  );
  const filters = FILTERS.filter((f) => f.id === "all" || clips.some(f.test));
  const chosen = filters.find((f) => f.id === filter) ?? FILTERS[0];
  const visible = clips.filter(chosen.test);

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

  function goTo(next: number) {
    const feed = feedRef.current;
    feed?.scrollTo({ top: next * feed.clientHeight, behavior: "smooth" });
  }

  return (
    <section className="reels-page winter" aria-label="Reels">
      <h1 className="sr-only">Reels</h1>
      <div className="reel-filters">
        <FilterBar
          label="Filter reels"
          options={filters}
          value={chosen.id}
          onChange={(id) => {
            setFilter(id);
            jump(0);
          }}
        />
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
          onAddLink(link);
          setAdding(false);
          setFilter("all");
          // Shared reels lead the feed, newest first
          requestAnimationFrame(() => jump(0));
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
  const saved = trip.savedPlaces.find(
    (p) => p.guideId === guide.id || p.name.toLowerCase() === guide.name.toLowerCase()
  );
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
  const [missing, setMissing] = useState(false);
  const guide = clip.guides[choice];
  const found = guide ? placeFor(guide) : null;
  const still = clip.coverUrl ?? guidePhotoUrl(guide ?? null) ?? undefined;
  const plays = Boolean(clip.videoUrl) && !missing;

  return (
    <article className="reel-slide" inert={!active} aria-label={clip.title}>
      <div className="reel-frame">
        {near && still && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={still} alt="" className="reel-still" />
        )}
        {near && plays && (
          <ReelPlayer
            src={clip.videoUrl!}
            poster={still}
            title={clip.title}
            active={active}
            onMissing={() => setMissing(true)}
          />
        )}
        {!plays && (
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
        )}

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
        </div>
      </div>
    </article>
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

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const raw = url.trim();
    const full = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    if (!parseReel(full)) {
      setError("Use the full link to an Instagram, TikTok or YouTube video.");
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
      footer={
        <button type="submit" form="add-reel" className="primary flex-1">
          Add
        </button>
      }
    >
      <form id="add-reel" onSubmit={submit} className="space-y-4" noValidate>
        <label className="block space-y-1.5 text-sm font-semibold">
          <span>Link</span>
          <input
            type="url"
            inputMode="url"
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setError("");
            }}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? "add-reel-error" : undefined}
            className="w-full rounded-lg bg-wash px-3 py-2.5 text-base outline-none"
          />
        </label>
        {error && (
          <p id="add-reel-error" role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <label className="block space-y-1.5 text-sm font-semibold">
          <span>Title</span>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Optional"
            className="w-full rounded-lg bg-wash px-3 py-2.5 text-base outline-none"
          />
        </label>
      </form>
    </ModalSheet>
  );
}
