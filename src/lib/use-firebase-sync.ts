"use client";

import { useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { SyncStatus } from "@/components/Shell";
import { Outbox, unsentOnDevice, withUnanswered } from "@/lib/cloud-outbox";
import {
  isFirebaseConfigured,
  subscribeGoogleUser,
  toAuthSummary,
  type FirebaseAuthSummary,
} from "@/lib/firebase";
import {
  createTripInFirestore,
  saveTripEdits,
  subscribeUserTrips,
  type FirestoreTripDoc,
} from "@/lib/firestore-sync";
import { loadSavedUserProfile, saveUserProfile } from "@/lib/invite";
import { sendPendingPhotos } from "@/lib/image-store";
import type { UndoStep } from "@/lib/edits/history";
import type { Trip } from "@/types/trip";

/** Auth state, Outbox, real-time Firestore subscription, and online/visibility flush. */
export function useFirebaseSync(options: {
  tripsRef: MutableRefObject<Trip[]>;
  updateTripsState: (next: Trip[]) => void;
  setActiveTripId: Dispatch<SetStateAction<string>>;
  setCurrentUserId: Dispatch<SetStateAction<string>>;
  setUndoStack: Dispatch<SetStateAction<UndoStep[]>>;
  showToast: (message: string, canUndo?: boolean) => void;
  onSyncError: (message: string) => void;
}) {
  const {
    tripsRef,
    updateTripsState,
    setActiveTripId,
    setCurrentUserId,
    setUndoStack,
    showToast,
    onSyncError,
  } = options;

  const firebaseUidRef = useRef<string | null>(null);
  const prevAuthUidRef = useRef<string | null>(null);
  const signedOutSwitchRef = useRef<boolean>(false);
  const pendingJoinedRef = useRef<{ tripId: string; memberId?: string } | null>(null);
  const onSyncErrorRef = useRef(onSyncError);
  onSyncErrorRef.current = onSyncError;

  const [firebaseUid, setFirebaseUid] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<FirebaseAuthSummary | null>(null);
  /** Whether Firebase has said yet if someone is signed in */
  const [authKnown, setAuthKnown] = useState(false);
  // Builds without Firebase have no accounts
  const allowedIn = !isFirebaseConfigured() || authUser !== null;
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() =>
    isFirebaseConfigured() ? "connecting" : "local"
  );

  const outbox = useState(
    () =>
      new Outbox({
        store: unsentOnDevice,
        current: (id) => tripsRef.current.find((t) => t.id === id),
        send: (base, mine, uid, baseIfExists, forceInvite) =>
          base ? saveTripEdits(base, mine, uid, forceInvite) : createTripInFirestore(mine, uid, baseIfExists),
        onSent: (id, added) => {
          // Who owns a new trip, so the next edit is known to be to one the database has
          if (added) {
            updateTripsState(
              tripsRef.current.map((t) => (t.id === id ? { ...t, ...added } : t))
            );
          }
          setSyncStatus("live");
        },
        onFailed: (err, refused) => {
          if (!refused) return setSyncStatus("offline");
          console.error("[Troupe] Failed to save trip to Firestore:", err);
          setSyncStatus("error");
          onSyncErrorRef.current("Couldn’t sync. Saved on this device");
        },
      })
  )[0];

  // Google sign-in + real-time Firestore subscription
  useEffect(() => {
    if (!isFirebaseConfigured()) {
      setSyncStatus("local");
      return;
    }

    let cancelled = false;
    let unsubscribeTrips: (() => void) | null = null;

    setSyncStatus("connecting");

    const unsubscribeAuth = subscribeGoogleUser((user) => {
      if (cancelled) return;
      setAuthKnown(true);

      if (!user) {
        unsubscribeTrips?.();
        unsubscribeTrips = null;
        firebaseUidRef.current = null;
        setFirebaseUid(null);
        setAuthUser(null);
        return;
      }

      // Only a refreshed token
      if (firebaseUidRef.current === user.uid) return;

      const uid = user.uid;
      const summary = toAuthSummary(user);
      const switchedAccount = Boolean(
        prevAuthUidRef.current && prevAuthUidRef.current !== uid
      );

      prevAuthUidRef.current = uid;
      firebaseUidRef.current = uid;
      setFirebaseUid(uid);
      setAuthUser(summary);

      if (summary.email) {
        const saved = loadSavedUserProfile();
        saveUserProfile({
          name:
            summary.displayName ||
            saved?.name ||
            summary.email.split("@")[0] ||
            "Traveler",
          email: summary.email,
        });
      }

      if (switchedAccount) {
        outbox.clear();
        setUndoStack([]);
      }

      unsubscribeTrips?.();
      unsubscribeTrips = null;

      void (async () => {
        // Edits left unsent last time go on top of what the database answers
        await outbox.open(uid);
        if (cancelled || firebaseUidRef.current !== uid) return;

        unsubscribeTrips = subscribeUserTrips(
          uid,
          (inDatabase, settled, unconfirmed) => {
            if (cancelled || firebaseUidRef.current !== uid) return;
            const cloudTrips = withUnanswered(
              outbox.over(inDatabase, unconfirmed),
              tripsRef.current as FirestoreTripDoc[],
              uid,
              settled
            );
            // An answer from the phone's own copy says nothing about being connected
            if (settled && !outbox.waiting) setSyncStatus("live");
            // Trips the server had for this account and no longer does
            const lost = settled
              ? (tripsRef.current as Array<Partial<FirestoreTripDoc>>).filter(
                  (t) =>
                    t.updatedAt &&
                    t.memberUids?.includes(uid) &&
                    !cloudTrips.some((c) => c.id === t.id)
                )
              : [];
            for (const { id } of lost) if (id) outbox.drop(id);
            if (lost.length) {
              showToast(`You’re no longer in ${lost.map((t) => t.title).join(", ")}`);
            }
            if (cloudTrips.length > 0) {
              signedOutSwitchRef.current = false;
              updateTripsState(cloudTrips);
              const pendingJoin = pendingJoinedRef.current;
              if (
                pendingJoin &&
                cloudTrips.some((t) => t.id === pendingJoin.tripId)
              ) {
                setActiveTripId(pendingJoin.tripId);
                if (pendingJoin.memberId) {
                  setCurrentUserId(pendingJoin.memberId);
                }
                pendingJoinedRef.current = null;
              } else {
                setActiveTripId((prev) =>
                  cloudTrips.some((t) => t.id === prev) ? prev : cloudTrips[0].id
                );
              }
            } else if (switchedAccount || signedOutSwitchRef.current) {
              signedOutSwitchRef.current = false;
              updateTripsState([]);
            } else if (lost.length) {
              updateTripsState(
                tripsRef.current.filter((t) => !lost.some((l) => l.id === t.id))
              );
            }
            if (settled) {
              outbox.serverAnswered();
              void sendPendingPhotos(uid, inDatabase.filter((trip) => !unconfirmed.has(trip.id)));
            }
          },
          (err) => {
            if (cancelled || firebaseUidRef.current !== uid) return;
            console.error("[Troupe] Firestore subscription error:", err);
            setSyncStatus("error");
          }
        );
      })();
    });

    return () => {
      cancelled = true;
      unsubscribeAuth?.();
      unsubscribeTrips?.();
    };
  }, [showToast, updateTripsState, outbox, tripsRef, setActiveTripId, setCurrentUserId, setUndoStack]);

  // Signal is back, or the app is: send what waited
  useEffect(() => {
    if (!isFirebaseConfigured()) return;
    const send = () => {
      if (!document.hidden) outbox.flush();
    };
    window.addEventListener("online", send);
    document.addEventListener("visibilitychange", send);
    return () => {
      window.removeEventListener("online", send);
      document.removeEventListener("visibilitychange", send);
    };
  }, [outbox]);

  const persistTripToCloud = useCallback(
    (trip: Trip, previous?: Trip) => {
      if (isFirebaseConfigured()) outbox.edited(trip, previous);
    },
    [outbox]
  );

  return {
    firebaseUid,
    firebaseUidRef,
    signedOutSwitchRef,
    pendingJoinedRef,
    authUser,
    setAuthUser,
    authKnown,
    allowedIn,
    syncStatus,
    outbox,
    persistTripToCloud,
  };
}
