"use client";

import { ArrowUpRight } from "lucide-react";
import { Clapperboard } from "@/components/icons";
import { useTripMedia } from "@/components/TripMedia";
import type { GuideEntry } from "@/lib/guide";

interface GuideLinksProps {
  guide?: GuideEntry | null;
  onWatchReel?: (code: string) => void;
  label?: string;
  className?: string;
  withIcons?: boolean;
}

/** Shared Instagram reel link/button and guide external links. */
export function GuideLinks({
  guide,
  onWatchReel,
  label = "Related links",
  className = "resources",
  withIcons = false,
}: GuideLinksProps) {
  const { paths } = useTripMedia();
  const reel = guide?.reels?.[0];
  const links = guide?.links ?? [];
  const hasDownloadedReel = Boolean(reel && paths.has("ig-" + reel));
  const showOriginal = Boolean(reel && !hasDownloadedReel);
  const showWatch = Boolean(reel && onWatchReel && hasDownloadedReel);

  if (!showOriginal && !showWatch && links.length === 0) return null;

  return (
    <nav className={className} aria-label={label}>
      {showOriginal && (
        <a href={`https://www.instagram.com/reel/${reel}/`} target="_blank" rel="noreferrer">
          Original reel ↗
        </a>
      )}
      {showWatch && reel && (
        <button
          type="button"
          onClick={() => onWatchReel?.(reel)}
          className={
            withIcons
              ? "inline-flex min-h-11 items-center gap-1 text-sm font-medium text-accent"
              : "resource"
          }
        >
          {withIcons && <Clapperboard className="h-4 w-4" aria-hidden="true" />}
          Watch reel
        </button>
      )}
      {links.map((link) => (
        <a key={link.url} href={link.url} target="_blank" rel="noreferrer">
          {link.label}
          {withIcons && <ArrowUpRight size={14} aria-hidden="true" />}
        </a>
      ))}
    </nav>
  );
}
