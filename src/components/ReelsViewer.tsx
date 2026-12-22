"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  X,
} from "lucide-react";
import { ScheduleDayButton } from "@/components/ScheduleDayButton";
import { loadCatalogForCities } from "@/lib/catalog-loader";
import {
  catalogPlaceToSearchResult,
  placeResultToSavedPlace,
} from "@/lib/client-services";
import type { GuideEntry } from "@/lib/guide";
import { buildReelFeed, type ReelClip } from "@/lib/reels";
import type { SavedPlace, Trip } from "@/types/trip";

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

interface ReelsViewerProps {
  open: boolean;
  /** Clip to start on, as given by toEmbed */
  startId: string | null;
  onClose: () => void;
  trip: Trip;
  tripCities: string[];
  currentUserId: string;
  onSavePlace: (place: SavedPlace, scheduleDayId?: string | null) => void;
}

export function ReelsViewer({
  open,
  startId,
  onClose,
  trip,
  tripCities,
  currentUserId,
  onSavePlace,
}: ReelsViewerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState("all");
  const [index, setIndex] = useState(0);
  const [saveError, setSaveError] = useState<string | null>(null);

  const links = trip.details?.links;
  const citiesKey = tripCities.join("|");
  const clips = useMemo(
    () => buildReelFeed(links ?? [], citiesKey.split("|")),
    [links, citiesKey]
  );
  const filters = FILTERS.filter((f) => f.id === "all" || clips.some(f.test));
  const visible = clips.filter(
    filters.find((f) => f.id === filter)?.test ?? (() => true)
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  // Start on the reel that was tapped
  useEffect(() => {
    if (!open) return;
    const start = Math.max(0, clips.findIndex((c) => c.id === startId));
    setFilter("all");
    setIndex(start);
    setSaveError(null);
    requestAnimationFrame(() => {
      const feed = feedRef.current;
      feed?.scrollTo({ top: start * feed.clientHeight, behavior: "instant" });
    });
    // Saving a place changes the trip but shouldn't move the feed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, startId]);

  function goTo(next: number) {
    const feed = feedRef.current;
    feed?.scrollTo({ top: next * feed.clientHeight });
  }

  async function save(guide: GuideEntry, dayId: string | null) {
    setSaveError(null);
    const { places } = await loadCatalogForCities([guide.city]);
    const place = places.find((p) => p.id === guide.id);
    if (!place) {
      setSaveError("Couldn't load this place. Check your connection and try again.");
      return;
    }
    onSavePlace(
      placeResultToSavedPlace(catalogPlaceToSearchResult(place), {
        memberId: currentUserId,
        placeLists: trip.placeLists ?? [],
      }),
      dayId
    );
  }

  return (
    <dialog
      ref={dialogRef}
      aria-label="Reels"
      onClose={onClose}
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-slate-950 p-0 text-white sm:m-auto sm:h-[min(94dvh,56rem)] sm:w-[27rem] sm:rounded-3xl"
    >
      {open && (
        <div className="flex h-full flex-col">
          <header className="flex items-center gap-2 px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
            <div className="day-strip-scroller flex-1 gap-1">
              {filters.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={filter === f.id}
                  onClick={() => {
                    setFilter(f.id);
                    setIndex(0);
                    feedRef.current?.scrollTo({ top: 0, behavior: "instant" });
                  }}
                  className={`day-strip-item rounded-full px-3 py-2 text-xs font-bold ${
                    filter === f.id
                      ? "bg-white text-slate-950"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              aria-label="Close reels"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-white/10"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </header>

          {visible.length === 0 ? (
            <p className="m-auto max-w-64 px-4 text-center text-sm text-slate-300">
              No reels for this trip yet. Share an Instagram, TikTok or YouTube
              link in Details and it plays here.
            </p>
          ) : (
            <div
              ref={feedRef}
              onScroll={(e) => {
                const { scrollTop, clientHeight } = e.currentTarget;
                setIndex(Math.round(scrollTop / clientHeight));
              }}
              className="min-h-0 flex-1 snap-y snap-mandatory overflow-y-auto overscroll-contain motion-safe:scroll-smooth"
            >
              {visible.map((clip, i) => (
                <section
                  key={clip.id}
                  aria-label={clip.title}
                  className="flex h-full snap-start snap-always flex-col"
                >
                  <div className="min-h-0 flex-1 bg-slate-900">
                    {/* Only the reel on screen loads its player */}
                    {i === index && (
                      <iframe
                        src={clip.embedUrl}
                        title={clip.title}
                        allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
                        allowFullScreen
                        className="h-full w-full border-0 bg-white"
                      />
                    )}
                  </div>

                  <div className="space-y-2.5 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold">
                          {clip.guides.length > 1 && !clip.shared
                            ? clip.guides.map((g) => g.name).join(" and ")
                            : clip.title}
                        </p>
                        {clip.subtitle && (
                          <p className="truncate text-xs text-slate-400">
                            {clip.subtitle}
                          </p>
                        )}
                      </div>
                      <a
                        href={clip.url}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Open ${clip.title} in its own app`}
                        className="inline-flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/10"
                      >
                        <ExternalLink className="h-4 w-4" aria-hidden="true" />
                      </a>
                      <button
                        type="button"
                        disabled={i === 0}
                        onClick={() => goTo(i - 1)}
                        aria-label="Previous reel"
                        className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30"
                      >
                        <ChevronUp className="h-5 w-5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={i === visible.length - 1}
                        onClick={() => goTo(i + 1)}
                        aria-label="Next reel"
                        className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30"
                      >
                        <ChevronDown className="h-5 w-5" aria-hidden="true" />
                      </button>
                    </div>

                    {clip.guides.map((guide) => {
                      const saved = trip.savedPlaces.find(
                        (p) =>
                          p.guideId === guide.id ||
                          p.name.toLowerCase() === guide.name.toLowerCase()
                      );
                      return (
                        <div key={guide.id} className="space-y-2">
                          <p className="line-clamp-3 text-xs leading-relaxed text-slate-300">
                            {guide.tip ? `${guide.cost}. ` : ""}
                            {guide.summary}
                          </p>
                          {!guide.tip && (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={Boolean(saved)}
                                onClick={() => void save(guide, null)}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-bold hover:bg-white/20 disabled:hover:bg-white/10"
                              >
                                {saved ? (
                                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                ) : (
                                  <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                                {saved ? "Saved" : "Save place"}
                              </button>
                              <ScheduleDayButton
                                days={trip.days}
                                scheduledDayIds={trip.items
                                  .filter((it) => saved && it.savedPlaceId === saved.id)
                                  .map((it) => it.dayId)}
                                onSelectDay={(dayId) => void save(guide, dayId)}
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {saveError && i === index && (
                      <p role="alert" className="text-xs font-semibold text-amber-300">
                        {saveError}
                      </p>
                    )}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}
