import { deleteCloudTrip } from "@/lib/cloud-storage";
import {
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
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
  /** `settled` once it's the server's answer, not only what this device remembers */
  onUpdate: (trips: FirestoreTripDoc[], settled: boolean) => void,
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
      onUpdate(trips, !snapshot.metadata.fromCache);
    },
    (err) => {
      onError?.(err);
    }
  );
}

export async function saveTripToFirestore(
  trip: Trip,
  uid: string,
  existingMeta?: { ownerUid?: string; memberUids?: string[] },
  previous?: Trip
): Promise<{
  ownerUid: string;
  memberUids: string[];
  updatedAt: string;
  updatedByUid: string;
} | null> {
  const db = getFirestoreDb();
  if (!db) return null;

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

  const clampedTitle = (trip.title || "Untitled Trip").slice(0, 120);
  const clampedSubtitle =
    trip.subtitle !== undefined && trip.subtitle !== null
      ? trip.subtitle.slice(0, 240)
      : undefined;

  const payload: FirestoreTripDoc = {
    ...trip,
    title: clampedTitle,
    ...(clampedSubtitle !== undefined ? { subtitle: clampedSubtitle } : {}),
    details: {
      flights: trip.details?.flights ?? [],
      links: trip.details?.links ?? [],
      generalNotes: (trip.details?.generalNotes ?? "").slice(0, 20000),
      checklist: trip.details?.checklist ?? [],
      ...(trip.details?.bookingScreenshots
        ? { bookingScreenshots: trip.details.bookingScreenshots }
        : {}),
    },
    activityLog: (trip.activityLog ?? []).slice(0, 500),
    ownerUid,
    memberUids,
    updatedAt: now,
    updatedByUid: uid,
  };

  const ref = doc(db, "trips", trip.id);
  // Only patch a known cloud document. Creation and explicit full sync still use setDoc.
  const patchable = previous?.id === trip.id && existingDoc.memberUids?.includes(uid) &&
    existingDoc.updatedAt && !existingMeta;
  if (patchable && previous) {
    const patch: Record<string, unknown> = { updatedAt: now, updatedByUid: uid };
    for (const key of Object.keys(trip) as (keyof Trip)[]) {
      if (previous[key] === trip[key]) continue;
      patch[key] = payload[key] === undefined ? deleteField() : stripForFirestore(payload[key]);
    }
    if (previous.subtitle !== undefined && trip.subtitle === undefined) patch.subtitle = deleteField();
    await updateDoc(ref, patch);
  } else {
    await setDoc(ref, stripForFirestore(payload));
  }

  // Only the trip owner creates/updates the invite code lookup doc
  if (trip.inviteCode && ownerUid === uid && (!patchable || previous?.title !== trip.title || previous?.inviteCode !== trip.inviteCode)) {
    try {
      const codeRef = doc(db, "inviteCodes", trip.inviteCode.toUpperCase());
      const existingInvite = await getDoc(codeRef);
      if (!existingInvite.exists()) {
        await setDoc(codeRef, {
          tripId: trip.id,
          tripTitle: clampedTitle,
          ownerUid,
          createdAt: now,
        });
      } else if (existingInvite.data()?.tripTitle !== clampedTitle) {
        await updateDoc(codeRef, {
          tripTitle: clampedTitle,
        });
      }
    } catch {
      // Ignore if invite code already belongs to another trip
    }
  }

  return { ownerUid, memberUids, updatedAt: now, updatedByUid: uid };
}

export async function deleteTripFromFirestore(
  tripId: string,
  inviteCode?: string
): Promise<void> {
  const db = getFirestoreDb();
  if (!db) return;
  await deleteCloudTrip(tripId);
  await deleteDoc(doc(db, "trips", tripId));
  if (inviteCode) {
    try {
      await deleteDoc(doc(db, "inviteCodes", inviteCode.toUpperCase()));
    } catch {
      // ignore if invite code doc was already removed
    }
  }
}

/** Turns an invite link off. */
export async function deleteInviteCode(inviteCode: string): Promise<void> {
  const db = getFirestoreDb();
  if (db) await deleteDoc(doc(db, "inviteCodes", inviteCode.toUpperCase()));
}

/** Writes the trip as it is once this account is out of it. */
export async function leaveTripInFirestore(
  before: Trip,
  after: FirestoreTripDoc,
  uid: string
): Promise<void> {
  const db = getFirestoreDb();
  if (!db) return;
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(after) as (keyof Trip)[]) {
    if (before[key] !== after[key]) patch[key] = stripForFirestore(after[key]);
  }
  await updateDoc(doc(db, "trips", after.id), {
    ...patch,
    activityLog: stripForFirestore(after.activityLog.slice(0, 500)),
    updatedAt: new Date().toISOString(),
    updatedByUid: uid,
  });
}

export async function lookupInviteCode(
  inviteCode: string
): Promise<{ tripId: string; tripTitle: string } | null> {
  const db = getFirestoreDb();
  if (!db) return null;

  const codeKey = inviteCode.trim().toUpperCase();
  if (!codeKey) return null;

  const inviteSnap = await getDoc(doc(db, "inviteCodes", codeKey));
  if (!inviteSnap.exists()) return null;

  const data = inviteSnap.data() as { tripId?: string; tripTitle?: string };
  if (!data?.tripId) return null;

  return {
    tripId: data.tripId,
    tripTitle: data.tripTitle ?? "Shared Trip",
  };
}

export async function resolveAndJoinTripByInviteCode(params: {
  inviteCode: string;
  uid: string;
  newMember?: TripMember;
  joinEvent?: Omit<ActivityEvent, "tripId">;
}): Promise<{ tripId: string; tripTitle: string; alreadyMember: boolean } | null> {
  const db = getFirestoreDb();
  if (!db) return null;

  const invite = await lookupInviteCode(params.inviteCode);
  if (!invite) return null;

  const { tripId, tripTitle } = invite;

  // Because firestore.rules only allows read if request.auth.uid is in memberUids,
  // a successful read with exists() confirms this UID is already a member.
  try {
    const existingTripSnap = await getDoc(doc(db, "trips", tripId));
    if (existingTripSnap.exists()) {
      return { tripId, tripTitle, alreadyMember: true };
    }
  } catch {
    // Expected permission-denied when this UID has not joined yet
  }

  const updatePayload: Record<string, unknown> = {
    memberUids: arrayUnion(params.uid),
    updatedAt: new Date().toISOString(),
    updatedByUid: params.uid,
  };

  if (params.newMember) {
    updatePayload.members = arrayUnion(stripForFirestore(params.newMember));
  }

  if (params.joinEvent) {
    const resolvedJoinEvent: ActivityEvent = {
      ...params.joinEvent,
      tripId,
    };
    updatePayload.activityLog = arrayUnion(stripForFirestore(resolvedJoinEvent));
  }

  // Self-join: append uid to memberUids & optionally append member + activity entry
  await updateDoc(doc(db, "trips", tripId), updatePayload);

  return { tripId, tripTitle, alreadyMember: false };
}
