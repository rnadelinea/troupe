"use client";

import { useTripMedia } from "./TripMedia";
import { More } from "./More";
import { Info, ArrowUpRight } from "lucide-react";
import { Clapperboard } from "@/components/icons";
import { weeklyClosure, type GuideEntry } from "@/lib/guide";

interface GuideCardProps {
  guide: GuideEntry;
  /** Alerts were checked for the guide's season, so other trips don't show them */
  inSeason: boolean;
  onWatchReel?: (code: string) => void;
}

export function GuideCard({ guide, inSeason, onWatchReel }: GuideCardProps) {
  const alert = inSeason || guide.closedMonths ? guide.alert : undefined;
  const { paths } = useTripMedia();
  const reel = guide.reels?.[0];
  const facts = [
    ["Hours", guide.hours],
    ["Closed", weeklyClosure(guide)],
    ["Cost", guide.cost],
    ["Dates", inSeason && guide.datesLabel],
    ["Access", guide.access],
  ] as const;

  const visible = facts.filter(([, value]) => value);
  const showReel = Boolean(reel && onWatchReel);
  if (!visible.length && !alert && !guide.bullets?.length && !guide.links.length && !showReel) {
    return null;
  }

  return (
    <More label="Visitor info" value={alert || guide.hours || guide.cost} hideValueWhenOpen>
      {visible.length > 0 && (
        <dl className="facts mt-0">
          {visible.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd className="font-normal">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {alert && (
        <p className="flex items-start gap-2 py-2 text-sm text-warning">
          <Info size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
          {alert}
        </p>
      )}
      {guide.bullets && guide.bullets.length > 0 && (
        <ul className="tips">
          {guide.bullets.map((tip) => (
            <li key={tip}>{tip}</li>
          ))}
        </ul>
      )}
      {(guide.links.length > 0 || showReel) && (
        <nav className="resources mt-1 border-t border-line" aria-label="Visitor links">
          {reel && !paths.has("ig-" + reel) && (
            <a href={`https://www.instagram.com/reel/${reel}/`} target="_blank" rel="noreferrer">Original reel ↗</a>
          )}
          {reel && onWatchReel && paths.has("ig-" + reel) && (
            <button
              type="button"
              onClick={() => onWatchReel(reel)}
              className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-accent"
            >
              <Clapperboard className="h-4 w-4" aria-hidden="true" />
              Watch reel
            </button>
          )}
          {guide.links.map((link) => (
            <a key={link.url} href={link.url} target="_blank" rel="noreferrer">
              {link.label}
              <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          ))}
        </nav>
      )}
    </More>
  );
}
