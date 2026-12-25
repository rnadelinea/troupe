import { useSyncExternalStore } from "react";
import type { PlaceArt } from "@/lib/plain-art";

type Drawings = typeof import("@/lib/place-art");
let drawings: Drawings | null = null;
let loading: Promise<void> | null = null;
const waiting = new Set<() => void>();

/** Fetches the named drawings, once. If it fails, the next call tries again. */
export function loadPlaceArt(): Promise<void> {
  return (loading ??= import("@/lib/place-art").then(
    (module) => {
      drawings = module;
      waiting.forEach((tell) => tell());
    },
    () => {
      loading = null;
    }
  ));
}
function subscribe(tell: () => void) {
  waiting.add(tell);
  void loadPlaceArt();
  return () => {
    waiting.delete(tell);
  };
}
const now = () => drawings;
const none = () => null;

/** The emblem for a place by its name. Null if it has none, or until the drawings have loaded. */
export function usePlaceArt(): (name: string) => PlaceArt | null {
  const module = useSyncExternalStore(subscribe, now, none);
  return module?.placeArt ?? none;
}
