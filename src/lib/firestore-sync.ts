import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from "firebase/firestore";
import { getFirestoreDb } from "@/lib/firebase";
import type { ActivityEvent, Trip, TripMember } from "@/types/trip";

export interface FirestoreTripDoc extends Trip {
  ownerUid: string;
  memberUids: string[];
  updatedAt: string;
  updatedByUid: string;
}

/**
 * Recursively strips `undefined` properties and inline `localDataUrl` blobs
 * (actual image bytes live in `trips/{tripId}/images/{imageId}` subcollection).
 */
function stripForFirestore<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((v) => stripForFirestore(v)) as unknown as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined && k !== "localDataUrl") {
        out[k] = stripForFirestore(v);
      }
    }
    return out as T;
  }
  return value;
}

export function subscribeUserTrips(
  uid: string,
  onUpdate: (trips: FirestoreTripDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe | null {
  const db = getFirestoreDb();
  if (!db) return null;

  const q = query(
    collection(db, "trips"),
    where("memberUids", "array-contains", uid)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const trips: FirestoreTripDoc[] = [];
      snapshot.forEach((docSnap) => {
        trips.push(docSnap.data() as FirestoreTripDoc);
      });
      trips.sort((a, b) =>
        (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "")
      );
      onUpdate(trips);
    },
    (err) => {
      onError?.(err);
    }
  );
}

export async function saveTripToFirestore(
  trip: Trip,
  uid: string,
  existingMeta?: { ownerUid?: string; memberUids?: string[] }
): Promise<void> {
  const db = getFirestoreDb();
  if (!db) return;

  const now = new Date().toISOString();
  const existingDoc = trip as Partial<FirestoreTripDoc>;
  const ownerUid = existingMeta?.ownerUid ?? existingDoc.ownerUid ?? uid;
  const memberUids = Array.from(
    new Set([
      ...(existingMeta?.memberUids ?? existingDoc.memberUids ?? []),
      ownerUid,
      uid,
    ])
  );

  const payload: FirestoreTripDoc = stripForFirestore({
    ...trip,
    details: {
      flights: trip.details?.flights ?? [],
      links: trip.details?.links ?? [],
      generalNotes: trip.details?.generalNotes ?? "",
      checklist: trip.details?.checklist ?? [],
      ...(trip.details?.bookingScreenshots
        ? { bookingScreenshots: trip.details.bookingScreenshots }
        : {}),
    },
    ownerUid,
    memberUids,
    updatedAt: now,
    updatedByUid: uid,
  });

  await setDoc(doc(db, "trips", trip.id), payload, { merge: true });

  // Only the trip owner creates/updates the invite code lookup doc
  if (trip.inviteCode && ownerUid === uid) {
    try {
      const codeRef = doc(db, "inviteCodes", trip.inviteCode.toUpperCase());
      const existingInvite = await getDoc(codeRef);
      if (!existingInvite.exists()) {
        await setDoc(codeRef, {
          tripId: trip.id,
          tripTitle: trip.title,
          ownerUid,
          createdAt: now,
        });
      } else if (existingInvite.data()?.tripTitle !== trip.title) {
        await updateDoc(codeRef, {
          tripTitle: trip.title,
        });
      }
    } catch {
      // Ignore if invite code already belongs to another trip
    }
  }
}

export async function deleteTripFromFirestore(
  tripId: string,
  inviteCode?: string
): Promise<void> {
  const db = getFirestoreDb();
  if (!db) return;
  await deleteDoc(doc(db, "trips", tripId));
  if (inviteCode) {
    try {
      await deleteDoc(doc(db, "inviteCodes", inviteCode.toUpperCase()));
    } catch {
      // ignore if invite code doc was already removed
    }
  }
}

export async function leaveTripInFirestore(
  trip: FirestoreTripDoc,
  uid: string,
  nextOwnerUid?: string
): Promise<void> {
  const db = getFirestoreDb();
  if (!db) return;
  const remainingUids = (trip.memberUids ?? []).filter((id) => id !== uid);
  if (remainingUids.length === 0) {
    await deleteTripFromFirestore(trip.id, trip.inviteCode);
    return;
  }

  await updateDoc(doc(db, "trips", trip.id), {
    memberUids: remainingUids,
    ownerUid: nextOwnerUid ?? trip.ownerUid,
    updatedAt: new Date().toISOString(),
    updatedByUid: uid,
  });
}

export async function resolveAndJoinTripByInviteCode(params: {
  inviteCode: string;
  uid: string;
  newMember: TripMember;
  joinEvent: ActivityEvent;
}): Promise<{ tripId: string; tripTitle: string } | null> {
  const db = getFirestoreDb();
  if (!db) return null;

  const codeKey = params.inviteCode.trim().toUpperCase();
  const inviteSnap = await getDoc(doc(db, "inviteCodes", codeKey));
  if (!inviteSnap.exists()) return null;

  const { tripId, tripTitle } = inviteSnap.data() as {
    tripId: string;
    tripTitle: string;
  };

  // Self-join: append uid to memberUids & append member + activity entry
  await updateDoc(doc(db, "trips", tripId), {
    memberUids: arrayUnion(params.uid),
    members: arrayUnion(stripForFirestore(params.newMember)),
    activityLog: arrayUnion(stripForFirestore(params.joinEvent)),
    updatedAt: new Date().toISOString(),
    updatedByUid: params.uid,
  });

  return { tripId, tripTitle };
}
