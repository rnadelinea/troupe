"use client";

import { useEffect, useState } from "react";
import { FilterBar } from "@/components/Shell";

export type ReelsView = "videos" | "photos";
const VIEWS: Array<{ id: ReelsView; label: string }> = [
  { id: "videos", label: "Videos" },
  { id: "photos", label: "Photos" },
];
const VIEW_KEY = "troupe_reels_view_v1";

/** Which half of the Reels tab is showing, as it was left on this device */
export function useReelsView(): [ReelsView, (view: ReelsView) => void] {
  const [view, setView] = useState<ReelsView>("videos");
  useEffect(() => {
    if (localStorage.getItem(VIEW_KEY) === "photos") setView("photos");
  }, []);
  function change(next: ReelsView) {
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // The choice lasts until the app closes
    }
  }
  return [view, change];
}

export function ReelsSwitch({ view, onChange }: { view: ReelsView; onChange: (view: ReelsView) => void }) {
  return (
    <div className="reels-switch">
      <FilterBar label="Videos or photos" options={VIEWS} value={view} onChange={onChange} />
    </div>
  );
}
