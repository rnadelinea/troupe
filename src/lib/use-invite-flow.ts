"use client";

import { useEffect, useState, type MutableRefObject } from "react";
import { isFirebaseConfigured } from "@/lib/firebase";
import { lookupInviteCode } from "@/lib/firestore-sync";
import { isRoomKey, lookUpRoom } from "@/lib/sync/room";
import type { MemberRole, Trip } from "@/types/trip";

export interface PendingInviteInfo {
  code: string;
  status: "loading" | "found" | "not_found" | "offline";
  tripId?: string;
  tripTitle?: string;
  trip?: Trip;
}

export function clearJoinUrlParams() {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.searchParams.delete("join");
  url.searchParams.delete("email");
  url.searchParams.delete("role");
  window.history.replaceState({}, "", url.toString());
}

/** Tracks ?join=CODE invite state and resolves metadata via room key, local trips, or Firestore. */
export function useInviteFlow(options: {
  tripsRef: MutableRefObject<Trip[]>;
  allowedIn: boolean;
  setActiveTripId: (id: string) => void;
  setIdentityModalOpen: (open: boolean) => void;
}) {
  const { tripsRef, allowedIn, setActiveTripId, setIdentityModalOpen } = options;
  const [joinInviteCode, setJoinInviteCode] = useState<string | null>(null);
  const [joinInviteEmail, setJoinInviteEmail] = useState<string | null>(null);
  const [joinInviteRole, setJoinInviteRole] = useState<Exclude<MemberRole, "owner">>("editor");
  const [pendingInviteInfo, setPendingInviteInfo] = useState<PendingInviteInfo | null>(null);
  const [inviteTry, setInviteTry] = useState(0);

  // Resolve invite code metadata when opening a ?join=CODE link
  useEffect(() => {
    if (!joinInviteCode) {
      setPendingInviteInfo(null);
      return;
    }

    const code = joinInviteCode.trim().toUpperCase();
    if (isRoomKey(code)) {
      const mine = tripsRef.current.find((t) => t.syncKey === code);
      if (mine) {
        // Already on this device
        setActiveTripId(mine.id);
        setIdentityModalOpen(false);
        setJoinInviteCode(null);
        clearJoinUrlParams();
        return;
      }
      let stale = false;
      setPendingInviteInfo({ code, status: "loading" });
      lookUpRoom(code).then(
        (trip) => {
          if (stale) return;
          setPendingInviteInfo(
            trip
              ? { code, status: "found", tripId: trip.id, tripTitle: trip.title, trip }
              : { code, status: "not_found" }
          );
        },
        () => {
          if (!stale) setPendingInviteInfo({ code, status: "offline" });
        }
      );
      return () => {
        stale = true;
      };
    }
    if (!isFirebaseConfigured()) {
      const localMatch = tripsRef.current.find(
        (t) => t.inviteCode?.toUpperCase() === code
      );
      if (localMatch) {
        setPendingInviteInfo({
          code,
          status: "found",
          tripId: localMatch.id,
          tripTitle: localMatch.title,
        });
      } else {
        setPendingInviteInfo({ code, status: "not_found" });
      }
      return;
    }

    let cancelled = false;
    setPendingInviteInfo({ code, status: "loading" });
    // Looked up once they're in
    if (!allowedIn) return;

    async function resolveInvite() {
      try {
        const info = await lookupInviteCode(code);
        if (cancelled) return;
        if (info) {
          setPendingInviteInfo({
            code,
            status: "found",
            tripId: info.tripId,
            tripTitle: info.tripTitle,
          });
        } else {
          setPendingInviteInfo({ code, status: "not_found" });
        }
      } catch (err) {
        if (cancelled) return;
        console.error("[Troupe] Failed to look up invite code:", err);
        setPendingInviteInfo({ code, status: "offline" });
      }
    }

    void resolveInvite();

    return () => {
      cancelled = true;
    };
  }, [joinInviteCode, inviteTry, allowedIn, tripsRef, setActiveTripId, setIdentityModalOpen]);

  return {
    joinInviteCode,
    setJoinInviteCode,
    joinInviteEmail,
    setJoinInviteEmail,
    joinInviteRole,
    setJoinInviteRole,
    pendingInviteInfo,
    setPendingInviteInfo,
    inviteTry,
    setInviteTry,
  };
}
