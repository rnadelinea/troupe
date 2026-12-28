import { deleteCloudTrip } from "@/lib/cloud-storage";
import {
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from "firebase/firestore";
import { getFirestoreDb } from "@/lib/firebase";
import { rebase } from "@/lib/sync/cells";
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
  /** `settled` once it's the server's answer, not only what this device remembers.
      `unconfirmed` are trips the server hasn't accepted yet. */
  onUpdate: (trips: FirestoreTripDoc[], settled: boolean, unconfirmed: Set<string>) => void,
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
      const unconfirmed = new Set<string>();
      snapshot.forEach((docSnap) => {
        if (docSnap.metadata.hasPendingWrites) unconfirmed.add(docSnap.id);
        trips.push(docSnap.data() as FirestoreTripDoc);
      });
      trips.sort((a, b) =>
        (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "")
      );
      onUpdate(trips, !snapshot.metadata.fromCache, unconfirmed);
    },
    (err) => {
      onError?.(err);
    }
  );
}

/** What the database keeps of a trip, within the sizes its rules allow */
function clamped(trip: Trip) {
  return {
    ...trip,
    title: (trip.title || "Untitled Trip").slice(0, 120),
    ...(typeof trip.subtitle === "string" ? { subtitle: trip.subtitle.slice(0, 240) } : {}),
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
  };
}

type TripMeta = Pick<FirestoreTripDoc, "ownerUid" | "memberUids" | "updatedAt" | "updatedByUid">;

function tripPatch(theirs: FirestoreTripDoc, merged: FirestoreTripDoc): Record<string, unknown> {
  const payload = clamped(merged) as unknown as Record<string, unknown>;
  const now = theirs as unknown as Record<string, unknown>;
  const next = merged as unknown as Record<string, unknown>;
  const patch: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(now), ...Object.keys(next)])) {
    if (now[key] === next[key]) continue;
    patch[key] = payload[key] === undefined ? deleteField() : stripForFirestore(payload[key]);
  }
  return patch;
}

/** Creates the trip doc in a transaction, rebasing instead of overwriting if it already exists. */
export async function createTripDocInFirestore(
  trip: Trip,
  uid: string,
  baseIfExists?: Trip | null
): Promise<TripMeta | null> {
  const db = getFirestoreDb();
  if (!db) return null;
  const known = trip as Partial<FirestoreTripDoc>;
  const ownerUid = known.ownerUid ?? uid;
  const ref = doc(db, "trips", trip.id);
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const updatedAt = new Date().toISOString();
    if (!snap.exists()) {
      const meta: TripMeta = {
        ownerUid,
        memberUids: Array.from(new Set([...(known.memberUids ?? []), ownerUid, uid])),
        updatedAt,
        updatedByUid: uid,
      };
      tx.set(ref, stripForFirestore({ ...clamped(trip), ...meta }));
      return meta;
    }
    const theirs = snap.data() as FirestoreTripDoc;
    const merged = rebase(theirs, baseIfExists ?? trip, trip);
    if (merged !== theirs) {
      tx.update(ref, { ...tripPatch(theirs, merged), updatedAt, updatedByUid: uid });
      return {
        ownerUid: theirs.ownerUid,
        memberUids: merged.memberUids ?? theirs.memberUids,
        updatedAt,
        updatedByUid: uid,
      };
    }
    return {
      ownerUid: theirs.ownerUid,
      memberUids: theirs.memberUids,
      updatedAt: theirs.updatedAt,
      updatedByUid: theirs.updatedByUid,
    };
  });
}

/** Puts a trip this account just made in the database, rebasing if a copy already arrived. */
export async function createTripInFirestore(
  trip: Trip,
  uid: string,
  baseIfExists?: Trip | null
): Promise<TripMeta | null> {
  const meta = await createTripDocInFirestore(trip, uid, baseIfExists);
  if (meta && meta.ownerUid === uid) await saveInviteCode(trip, uid);
  return meta;
}

/**
 * Lays the edits made here, from `base` to `mine`, over the newest copy in the database. Reading and
 * writing are one step, so nobody's edit replaces anybody else's. Fails without a connection.
 */
async function mergeIntoFirestore(base: Trip, mine: Trip, uid: string): Promise<void> {
  const db = getFirestoreDb();
  if (!db) return;
  const ref = doc(db, "trips", mine.id);
  await runTransaction(db, async (change) => {
    const snapshot = await change.get(ref);
    if (!snapshot.exists()) throw Object.assign(new Error("The trip is gone"), { code: "not-found" });
    const theirs = snapshot.data() as FirestoreTripDoc;
    const merged = rebase(theirs, base, mine);
    if (merged === theirs) return;
    change.update(ref, { ...tripPatch(theirs, merged), updatedAt: new Date().toISOString(), updatedByUid: uid });
  });
}

export async function saveTripEdits(base: Trip, mine: Trip, uid: string, forceInvite = false): Promise<void> {
  await mergeIntoFirestore(base, mine, uid);
  const owner = (mine as Partial<FirestoreTripDoc>).ownerUid;
  if (owner === uid && (forceInvite || base === mine || base.title !== mine.title || base.inviteCode !== mine.inviteCode)) {
    await saveInviteCode(mine, uid);
  }
}

function firestoreErrorCode(err: unknown): string | undefined {
  if (!err || typeof err !== "object") return undefined;
  const code = (err as { code?: unknown }).code;
  return typeof code === "string" ? code : undefined;
}

/** Keeps the record an invite link is looked up by. Only the trip's owner can. */
export async function saveInviteCode(trip: Trip, uid: string): Promise<void> {
  const db = getFirestoreDb();
  if (!db || !trip.inviteCode) return;
  const { title } = clamped(trip);
  try {
    const codeRef = doc(db, "inviteCodes", trip.inviteCode.toUpperCase());
    const existingInvite = await getDoc(codeRef);
    if (!existingInvite.exists()) {
      await setDoc(codeRef, {
        tripId: trip.id,
        tripTitle: title,
        ownerUid: uid,
        createdAt: new Date().toISOString(),
      });
    } else if (existingInvite.data()?.tripId !== trip.id) {
      console.warn("Invite code already belongs to another trip", trip.inviteCode.toUpperCase());
      return;
    } else if (existingInvite.data()?.tripTitle !== title) {
      await updateDoc(codeRef, { tripTitle: title });
    }
  } catch (err) {
    // Only ignore permission-denied (race where another trip owns the code); rethrow transient errors so Outbox retries.
    if (firestoreErrorCode(err) === "permission-denied") return;
    console.warn("Failed to save invite code", err);
    throw err;
  }
}

export async function deleteTripFromFirestore(
  tripId: string,
  inviteCode?: string
): Promise<void> {
  const db = getFirestoreDb();
  if (!db) return;
  // Photos kept here because Cloudflare couldn't take them. Deleting a trip leaves them behind, and
  // only its members may remove them, so they go while it still exists
  const images = getDocs(collection(db, "trips", tripId, "images"))
    .then((found) => Promise.all(found.docs.map((image) => deleteDoc(image.ref))))
    .catch(() => null);
  await Promise.all([deleteCloudTrip(tripId), images]);
  // Remove invite code while the trip still exists so post-handover owners pass isInvitedTripOwner().
  if (inviteCode) {
    try {
      await deleteDoc(doc(db, "inviteCodes", inviteCode.toUpperCase()));
    } catch (err) {
      if (firestoreErrorCode(err) !== "not-found") throw err;
    }
  }
  await deleteDoc(doc(db, "trips", tripId));
}

/** Turns an invite link off. */
export async function deleteInviteCode(inviteCode: string): Promise<void> {
  const db = getFirestoreDb();
  if (db) await deleteDoc(doc(db, "inviteCodes", inviteCode.toUpperCase()));
}

/** Takes this account out of a trip, from `before` to `after`. */
export const leaveTripInFirestore = (before: Trip, after: FirestoreTripDoc, uid: string) =>
  mergeIntoFirestore(before, after, uid);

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
  joinEvent: Omit<ActivityEvent, "tripId">;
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
  } catch (err) {
    // Expected permission-denied when this UID has not joined yet; rethrow transient errors.
    if (firestoreErrorCode(err) !== "permission-denied") throw err;
  }

  const updatePayload: Record<string, unknown> = {
    memberUids: arrayUnion(params.uid),
    updatedAt: new Date().toISOString(),
    updatedByUid: params.uid,
  };

  if (params.newMember) {
    updatePayload.members = arrayUnion(stripForFirestore(params.newMember));
  }

  const joinEvent: ActivityEvent = { ...params.joinEvent, tripId, code: params.inviteCode.trim().toUpperCase() };
  updatePayload.activityLog = arrayUnion(stripForFirestore(joinEvent));

  // Self-join: append uid to memberUids & optionally append member + activity entry
  try {
    await updateDoc(doc(db, "trips", tripId), updatePayload);
  } catch (err) {
    const code = firestoreErrorCode(err);
    if (code === "not-found" || code === "permission-denied") return null;
    throw err;
  }

  return { tripId, tripTitle, alreadyMember: false };
}
