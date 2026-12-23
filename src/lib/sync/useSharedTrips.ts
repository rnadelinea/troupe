import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { setImageSource } from "@/lib/image-store";
import { calm } from "@/lib/motion";
import type { Trip } from "@/types/trip";
import { fetchRoomPhoto, finishLeaving, Room, type RoomStatus } from "./room";

/** A stop someone else just changed glows for a moment in their color. */
function glow(before: Trip, next: Trip) {
  if (calm() || document.hidden) return;
  const was = new Set(before.items);
  const changed = next.items.filter((i) => !was.has(i));
  if (!changed.length || changed.length > 6) return;
  const color = next.members.find((m) => m.id === next.activityLog[0]?.actorId)?.color ?? "#2563eb";
  // Once the new places are drawn
  requestAnimationFrame(() => requestAnimationFrame(() => {
    for (const { id } of changed) {
      for (const el of document.querySelectorAll(`[data-stop="${CSS.escape(id)}"]`)) {
        const lit = `color-mix(in srgb, ${color} 13%, transparent)`;
        el.animate(
          [
            { backgroundColor: "transparent", boxShadow: "0 0 0 5px transparent", borderRadius: "4px" },
            { backgroundColor: lit, boxShadow: `0 0 0 5px ${lit}`, borderRadius: "4px", offset: 0.15 },
            { backgroundColor: lit, boxShadow: `0 0 0 5px ${lit}`, borderRadius: "4px", offset: 0.5 },
            { backgroundColor: "transparent", boxShadow: "0 0 0 5px transparent", borderRadius: "4px" },
          ],
          { duration: 1800, easing: "ease-out" }
        );
      }
    }
  }));
}

/** Keeps every shared trip in step with the people on it. */
export function useSharedTrips({ trips, tripsRef, hydrated, activeTripId, memberId, memberIds, onTrips, onGone, onOut }: {
  trips: Trip[];
  tripsRef: RefObject<Trip[]>;
  hydrated: boolean;
  activeTripId: string;
  memberId: string;
  /** Who this person is in each shared trip */
  memberIds: Record<string, string>;
  onTrips: (trips: Trip[]) => void;
  onGone: (trip: Trip) => void;
  onOut: (trip: Trip) => void;
}) {
  const rooms = useRef(new Map<string, Room>());
  const [state, setState] = useState<Record<string, { status: RoomStatus; online: string[] }>>({});
  const gone = useRef(onGone);
  gone.current = onGone;
  const out = useRef(onOut);
  out.current = onOut;
  const mine = useRef(memberIds);
  mine.current = memberIds;

  useEffect(() => {
    if (!hydrated) return;
    const live = new Set<string>();
    for (const trip of trips) {
      const key = trip.syncKey;
      if (!key) continue;
      live.add(key);
      const room = rooms.current.get(key);
      if (room) {
        room.edited(trip);
        continue;
      }
      const now = () => tripsRef.current.find((t) => t.syncKey === key);
      setImageSource(trip.id, (imageId) => fetchRoomPhoto(key, imageId));
      rooms.current.set(key, new Room({
        trip,
        current: now,
        onTrip: (next, before) => {
          onTrips(tripsRef.current.map((t) => (t.syncKey === key ? next : t)));
          glow(before, next);
        },
        onStatus: (status, online) => setState((all) => {
          const old = all[key];
          return old?.status === status && old.online.join() === online.join()
            ? all
            : { ...all, [key]: { status, online } };
        }),
        onGone: () => {
          const last = now();
          rooms.current.delete(key);
          if (last) gone.current(last);
        },
        isOut: (before, next) => {
          const me = mine.current[before.id];
          const has = (t: Trip) => t.members.some((m) => m.id === me);
          return Boolean(me) && has(before) && !has(next);
        },
        onOut: () => {
          const last = now();
          rooms.current.delete(key);
          if (last) out.current(last);
        },
      }));
    }
    for (const [key, room] of rooms.current) {
      if (live.has(key)) continue;
      room.close();
      rooms.current.delete(key);
    }
  }, [trips, hydrated, onTrips, tripsRef]);

  const activeKey = trips.find((t) => t.id === activeTripId)?.syncKey;
  useEffect(() => {
    if (!hydrated || !activeKey) return;
    const room = rooms.current.get(activeKey);
    room?.listen(memberId);
    void room?.sync();
    return () => room?.hush();
  }, [activeKey, memberId, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    // A phone that wakes up or gets signal back catches up at once
    const catchUp = () => {
      if (document.hidden) return;
      for (const room of rooms.current.values()) void room.sync();
      void finishLeaving();
    };
    void finishLeaving();
    window.addEventListener("online", catchUp);
    document.addEventListener("visibilitychange", catchUp);
    const open = rooms.current;
    return () => {
      window.removeEventListener("online", catchUp);
      document.removeEventListener("visibilitychange", catchUp);
      for (const room of open.values()) room.close();
      open.clear();
    };
  }, [hydrated]);

  const leave = useCallback((trip: Trip, last: Trip, deleteForAll: boolean) => {
    const room = trip.syncKey && rooms.current.get(trip.syncKey);
    if (!room) return;
    room.leave(last, deleteForAll);
    rooms.current.delete(trip.syncKey!);
  }, []);

  return { shared: activeKey ? state[activeKey] ?? { status: "connecting" as const, online: [] } : null, leave };
}
