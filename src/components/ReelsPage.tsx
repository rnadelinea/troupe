"use client";

import { Dots } from "@/components/Dots";
import { ReelsSides } from "@/components/ReelsSides";
import { ReelsSwitchSpace, type ReelsView } from "@/components/ReelsSwitch";
import { ReelsTab } from "@/components/ReelsTab";
import type { MainTab } from "@/components/Shell";
import dynamic from "next/dynamic";
import { memo } from "react";

// Brings the drawings of every known place, so it isn't part of opening the app
const PhotoCards = dynamic(() => import("@/components/PhotoCards").then((m) => m.PhotoCards), { ssr: false, loading: () => <Dots /> });

/** The Reels tab: links to videos on one side, photo cards on the other */
export const ReelsPage = memo(function ReelsPage({ view, onView, stops, onShowTab, ...rest }: Omit<React.ComponentProps<typeof ReelsTab>, "toggle"> & {
  view: ReelsView;
  onView: (view: ReelsView) => void;
  /** The trip's own cities, without the day trips around them */
  stops: string[];
  onShowTab: (tab: MainTab) => void;
}) {
  const props = { ...rest, toggle: <ReelsSwitchSpace /> };
  return (
    <ReelsSides
      view={view}
      onView={onView}
      photos={() => <PhotoCards {...props} cities={stops} onShowTab={onShowTab} />}
      videos={() => <ReelsTab {...props} />}
    />
  );
});
