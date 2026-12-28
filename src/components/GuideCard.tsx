"use client";

import { GuideLinks } from "./GuideLinks";
import { More } from "./More";
import { Info } from "lucide-react";
import { weeklyClosure, type GuideEntry } from "@/lib/guide";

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
      <GuideLinks
        guide={guide}
        onWatchReel={onWatchReel}
        label="Visitor links"
        className="resources mt-1 border-t border-line"
        withIcons
      />
    </More>
  );
}
