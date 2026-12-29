"use client";

import { useCallback, useEffect, useState } from "react";
import { safeStorageGet, safeStorageSet } from "@/lib/safe-storage";

export type CenterSlot = "reels" | "passes";

const SLOT_KEY = "troupe_center_slot_v1";
const SWAPPED_KEY = "troupe_center_swapped_v1";

/** Remembers whether the centre navigation slot holds Reels or Passes on this device only. */
export function useCenterTab() {
  const [slot, setSlot] = useState<CenterSlot>("reels");
  const [hasSwapped, setHasSwapped] = useState(true);

  useEffect(() => {
    const saved = safeStorageGet(SLOT_KEY);
    if (saved === "passes" || saved === "reels") setSlot(saved);
    setHasSwapped(safeStorageGet(SWAPPED_KEY) === "1" || saved === "passes");
  }, []);

  const swapTo = useCallback((next: CenterSlot) => {
    setSlot(next);
    setHasSwapped(true);
    safeStorageSet(SLOT_KEY, next);
    safeStorageSet(SWAPPED_KEY, "1");
  }, []);

  return { slot, hasSwapped, swapTo };
}
