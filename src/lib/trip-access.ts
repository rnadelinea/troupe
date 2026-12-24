import type { FirestoreTripDoc } from "@/lib/firestore-sync";
import { loadSavedUserProfile } from "@/lib/invite";
import type { Trip, TripMember } from "@/types/trip";

export function resolveMemberForTrip(
  trip: Trip,
  storedUserId: string,
  uid: string | null
): TripMember | null {
  if (trip.members.length === 0) return null;
  if (uid) {
    const byUid = trip.members.find((m) => m.uid === uid);
    if (byUid) return byUid;
  }
  const byStoredId = trip.members.find(
    (m) => m.id === storedUserId && (!uid || !m.uid || m.uid === uid)
  );
  if (byStoredId) return byStoredId;

  const savedProfile = loadSavedUserProfile();
  if (savedProfile?.email) {
    const targetEmail = savedProfile.email.toLowerCase();
    const byEmail = trip.members.find(
      (m) => m.email?.toLowerCase() === targetEmail
    );
    if (byEmail) return byEmail;
  }
  return trip.members[0];
}

export function isUserTripOwner(
  trip: Trip,
  member: TripMember | null,
  uid: string | null
): boolean {
  const docMeta = trip as Partial<FirestoreTripDoc>;
  if (docMeta.ownerUid && uid) {
    return docMeta.ownerUid === uid;
  }
  return member?.role === "owner";
}
