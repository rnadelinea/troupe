import { isFirebaseConfigured } from "@/lib/firebase";
import { type FirestoreTripDoc, deleteInviteCode } from "@/lib/firestore-sync";
import { hasAccess, newInviteCode, withOwner, withRole, withoutMember } from "@/lib/members";
import { createActivityEvent } from "@/lib/trip-helpers";
import type { MemberRole, TripMember } from "@/types/trip";
import type { EditContext } from "./context";

/** Who is on the trip, and its invite link */
export function memberEdits({ activeTrip, currentUser, isOwner, mutateActiveTrip, showToast }: EditContext) {
  function handleLogEmailInvite(
    email: string,
    role: Exclude<MemberRole, "owner">
  ) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "member_invited",
      summary: `invited ${email}`,
    });

    mutateActiveTrip(
      (t) => ({
        ...t,
        activityLog: [event, ...t.activityLog],
      }),
      false
    );
    showToast(`Sent invite email to ${email}`);
  }

  function handleChangeRole(member: TripMember, role: Exclude<MemberRole, "owner">) {
    if (!isOwner || member.role === role) return;
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "member_role_changed",
      entityTitle: member.name,
      memberId: member.id,
      summary: `made ${member.name} ${role === "viewer" ? "a viewer" : "an editor"}`,
    });
    mutateActiveTrip((t) => ({ ...withRole(t, member.id, role), activityLog: [event, ...t.activityLog] }), false);
    showToast(role === "viewer" ? `${member.name} can only view now` : `${member.name} can edit now`);
  }

  function handleMakeOwner(member: TripMember) {
    if (!isOwner || !hasAccess(activeTrip, member)) return;
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "member_role_changed",
      entityTitle: member.name,
      memberId: member.id,
      summary: `made ${member.name} the owner`,
    });
    mutateActiveTrip((t) => ({ ...withOwner(t, member.id), activityLog: [event, ...t.activityLog] }), false);
    showToast(`${member.name} is the owner now`);
  }

  /** The old link stops working once its record is gone */
  function retireInvite(code: string) {
    void deleteInviteCode(code).catch((err) => {
      console.error("[Troupe] Failed to turn off the old invite:", err);
      showToast("The old invite link may still work. Reset it again");
    });
  }

  function handleRemoveMember(member: TripMember) {
    if (!isOwner || member.id === currentUser.id) return;
    // Someone who could open the trip also has its link
    const newLink = isFirebaseConfigured() && hasAccess(activeTrip, member);
    const oldCode = activeTrip.inviteCode;
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "member_removed",
      entityTitle: member.name,
      memberId: member.id,
      summary: `removed ${member.name} from the trip`,
    });
    mutateActiveTrip((t) => ({
      ...withoutMember(t, member.id),
      ...(newLink ? { inviteCode: newInviteCode() } : {}),
      activityLog: [event, ...t.activityLog],
    }), false);
    showToast(`Removed ${member.name}`);
    if (newLink) retireInvite(oldCode);
  }

  function handleResetInvite() {
    if (!isOwner) return;
    const known = Boolean((activeTrip as Partial<FirestoreTripDoc>).memberUids);
    const oldCode = activeTrip.inviteCode;
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "invite_reset",
      summary: "reset the invite link",
    });
    mutateActiveTrip((t) => ({ ...t, inviteCode: newInviteCode(), activityLog: [event, ...t.activityLog] }), false);
    showToast("The old invite link is off");
    if (known) retireInvite(oldCode);
  }

  return {
    handleLogEmailInvite,
    handleChangeRole,
    handleMakeOwner,
    handleRemoveMember,
    handleResetInvite,
  };
}
