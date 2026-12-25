"use client";

import { Dots } from "@/components/Dots";
import { size, useTripMedia } from "@/components/TripMedia";
import { Clapperboard } from "@/components/icons";
import { ReelsSides } from "@/components/ReelsSides";
import { ReelsSwitchSpace, type ReelsView } from "@/components/ReelsSwitch";
import { ReelsTab } from "@/components/ReelsTab";
import type { MainTab } from "@/components/Shell";
import dynamic from "next/dynamic";
import { memo } from "react";

// Brings the drawings of every known place, so it isn't part of opening the app
const PhotoCards = dynamic(() => import("@/components/PhotoCards").then((m) => m.PhotoCards), { ssr: false, loading: () => <Dots /> });

export const DownloadedReels = memo(function DownloadedReels({ view, onView, stops, onShowTab, ...rest }: Omit<React.ComponentProps<typeof ReelsTab>, "toggle"> & {
  view: ReelsView;
  onView: (view: ReelsView) => void;
  /** The trip's own cities, without the day trips around them */
  stops: string[];
  onShowTab: (tab: MainTab) => void;
}) {
  const { reels, reelBytes, manage } = useTripMedia();
  const props = { ...rest, toggle: <ReelsSwitchSpace /> };
  const photos = () => <PhotoCards {...props} cities={stops} onShowTab={onShowTab} />;
  // With nothing to download, the page is for reels the group shares
  if (reels || reelBytes === 0) return <ReelsSides view={view} onView={onView} photos={photos} videos={() => <ReelsTab {...props} />} />;
  const download = () => (
    <section className="reels-page winter grid place-items-center" aria-label="Reels">
      <div className="reel-filters">{props.toggle}</div>
      <div className="blank reel-blank">
        <Clapperboard aria-hidden="true" />
        <h1>Reels for your trip</h1>
        <p>Download them once and watch without internet</p>
        <button type="button" className="primary" onClick={manage}>
          Download{reelBytes ? `, from ${size(reelBytes)}` : " reels"}
        </button>
      </div>
    </section>
  );
  return <ReelsSides view={view} onView={onView} photos={photos} videos={download} />;
});
