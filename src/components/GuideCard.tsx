"use client";

import { Fragment } from "react";
import { AlertTriangle, Clapperboard, ExternalLink } from "lucide-react";
import type { GuideEntry } from "@/lib/guide";

interface GuideCardProps {
  guide: GuideEntry;
  /** Alerts were checked for the guide's season, so other trips don't show them */
  inSeason: boolean;
  onWatchReel?: (code: string) => void;
}

export function GuideCard({ guide, inSeason, onWatchReel }: GuideCardProps) {
  const alert = inSeason || guide.closedMonths ? guide.alert : undefined;
  const reel = guide.reels?.[0];
  const facts = [
    ["Hours", guide.hours],
    ["Cost", guide.cost],
    ["Dates", inSeason && guide.datesLabel],
    ["Access", guide.access],
  ] as const;

  return (
    <div className="space-y-2 text-xs text-slate-600">
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {facts.map(
          ([label, value]) =>
            value && (
              <Fragment key={label}>
                <dt className="font-semibold text-slate-500">{label}</dt>
                <dd>{value}</dd>
              </Fragment>
            )
        )}
      </dl>

      {alert && (
        <p className="flex items-start gap-1.5 font-semibold text-amber-800">
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
          <span>{alert}</span>
        </p>
      )}

      {guide.bullets && (
        <ul className="list-disc space-y-0.5 pl-4">
          {guide.bullets.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>
      )}

      {(guide.links.length > 0 || (reel && onWatchReel)) && (
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {reel && onWatchReel && (
            <button
              type="button"
              onClick={() => onWatchReel(reel)}
              className="inline-flex items-center gap-1 py-1 font-bold text-teal-800 hover:underline"
            >
              <Clapperboard className="h-3 w-3" aria-hidden="true" />
              Watch reel
            </button>
          )}
          {guide.links.map((l) => (
            <a
              key={l.url}
              href={l.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 py-1 font-bold text-teal-800 hover:underline"
            >
              {l.label}
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
