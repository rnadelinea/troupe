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
import { getFirebaseAuth, getFirestoreDb } from "@/lib/firebase";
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
    { includeMetadataChanges: true },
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
      ...(trip.details?.savedCodes
        ? { savedCodes: trip.details.savedCodes.slice(0, 100) }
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

/** Trips contain JSON values only. Firestore's REST API tags each value with its type. */
function firestoreValue(value: unknown): Record<string, unknown> {
  if (value === null) return { nullValue: null };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number" && Number.isFinite(value)) {
    return Number.isSafeInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(firestoreValue) } };
  if (typeof value === "object") return { mapValue: firestoreFields(value) };
  throw Object.assign(new Error("Invalid trip field"), { code: "invalid-argument" });
}

function firestoreFields(data: object) {
  return { fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, firestoreValue(v)])) };
}

/** Rules deny reads of nonexistent trips. createDocument atomically refuses an existing ID. */
async function createIfMissing(projectId: string, trip: FirestoreTripDoc, uid: string) {
  const user = getFirebaseAuth()?.currentUser;
  if (!user || user.uid !== uid) throw Object.assign(new Error("Account changed"), { code: "permission-denied" });
  const url = new URL(`https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/trips`);
  url.searchParams.set("documentId", trip.id);
  url.searchParams.set("mask.fieldPaths", "id");
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": "application/json" },
    body: JSON.stringify(firestoreFields(stripForFirestore(trip))),
    signal: AbortSignal.timeout(20_000),
  });
  if (response.ok) return true;
  const error = (await response.json().catch(() => null))?.error;
  if (response.status === 409 && error?.status === "ALREADY_EXISTS") return false;
  const code = typeof error?.status === "string" ? error.status.toLowerCase().replaceAll("_", "-") : "unavailable";
  throw Object.assign(new Error("Couldn’t create trip"), { code });
}

/** Create once, then rebase in a transaction if a previous attempt already reached Firestore. */
export async function createTripDocInFirestore(
  trip: Trip,
  uid: string,
  baseIfExists?: Trip | null
): Promise<TripMeta | null> {
  const db = getFirestoreDb();
  if (!db) return null;
  const known = trip as Partial<FirestoreTripDoc>;
  const ownerUid = known.ownerUid ?? uid;
  const meta: TripMeta = {
    ownerUid,
    memberUids: Array.from(new Set([...(known.memberUids ?? []), ownerUid, uid])),
    updatedAt: new Date().toISOString(),
    updatedByUid: uid,
  };
  if (await createIfMissing(db.app.options.projectId!, { ...clamped(trip), ...meta }, uid)) return meta;

  const ref = doc(db, "trips", trip.id);
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw Object.assign(new Error("The trip is gone"), { code: "not-found" });
    const updatedAt = new Date().toISOString();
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
  const tripRef = doc(db, "trips", tripId);
  const inviteRef = inviteCode ? doc(db, "inviteCodes", inviteCode.toUpperCase()) : null;
  // The Worker checks ownership against the live trip. A failed cleanup can be retried while it exists.
  const images = await getDocs(collection(db, "trips", tripId, "images"));
  await deleteCloudTrip(tripId);
  // Deleted documents count toward Firestore's 10 MiB transaction limit. Leave the last small
  // group in the trip transaction so ordinary deletions remain atomic within Firestore.
  const remaining = images.docs.slice();
  while (remaining.length > 10) {
    const batch = remaining.splice(0, 10);
    await runTransaction(db, async (tx) => {
      for (const image of batch) tx.delete(image.ref);
    });
  }
  // The invite and trip must disappear together, including after an ownership handover.
  await runTransaction(db, async (tx) => {
    const invite = inviteRef && await tx.get(inviteRef);
    if (inviteRef && invite?.data()?.tripId === tripId) tx.delete(inviteRef);
    for (const image of remaining) tx.delete(image.ref);
    tx.delete(tripRef);
  });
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
