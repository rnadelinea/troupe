import type { DragEvent } from "react";
import type { SavedPlace } from "@/types/trip";

export type DragPayload =
  | { kind: "itinerary-item"; id: string; minutes: number }
  | { kind: "place"; place: SavedPlace; minutes: number };

/** `startAt` turns the drop into a start time. Without it the stop keeps its own, or follows the day's last. */
export type DropHandler = (
  e: DragEvent,
  dayId: string,
  startAt?: (grabOffsetPx: number) => number
) => void;

// The browser hides a drag's contents until it's dropped, but the preview needs its length.
let current: (DragPayload & { grabOffsetPx: number }) | null = null;

export const currentDrag = () => current;

export function startDrag(e: DragEvent<HTMLElement>, payload: DragPayload) {
  const isStop = payload.kind === "itinerary-item";
  current = {
    ...payload,
    grabOffsetPx: isStop ? e.clientY - e.currentTarget.getBoundingClientRect().top : 0,
  };
  e.dataTransfer.effectAllowed = "move";
  // Firefox starts a drag only when it carries something
  e.dataTransfer.setData("text/plain", isStop ? "stop" : payload.place.name);
}

export function endDrag() {
  current = null;
}
