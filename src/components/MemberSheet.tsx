"use client";

import { useEffect, useState } from "react";
import { Field } from "@/components/Field";
import { ModalSheet } from "@/components/ModalSheet";
import { hasAccess } from "@/lib/members";
import type { MemberRole, Trip, TripMember } from "@/types/trip";

export interface MemberActions {
  onChangeRole: (member: TripMember, role: Exclude<MemberRole, "owner">) => void;
  onMakeOwner: (member: TripMember) => void;
  onRemove: (member: TripMember) => void;
}

/** What the owner can do about one companion */
export function MemberSheet({
  trip,
  member,
  open,
  accounts,
  onClose,
  onChangeRole,
  onMakeOwner,
  onRemove,
}: MemberActions & {
  trip: Trip;
  /** Kept while the sheet closes */
  member: TripMember | null;
  open: boolean;
  /** People sign in, so an old invite link can be turned off */
  accounts: boolean;
  onClose: () => void;
}) {
  const [asking, setAsking] = useState<"owner" | "remove" | null>(null);
  useEffect(() => {
    if (open) setAsking(null);
  }, [open, member?.id]);
  if (!member) return null;

  const now = trip.members.find((m) => m.id === member.id) ?? member;
  const joined = hasAccess(trip, now);

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title={
        asking === "remove" ? `Remove ${now.name}?` : asking === "owner" ? `Make ${now.name} the owner?` : now.name
      }
      footer={
        asking && (
          <>
            <button type="button" autoFocus onClick={() => setAsking(null)} className="secondary flex-1">
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                (asking === "remove" ? onRemove : onMakeOwner)(now);
                onClose();
              }}
              className={`primary flex-1 ${asking === "remove" ? "sheet-danger" : ""}`}
            >
              {asking === "remove" ? "Remove" : "Make owner"}
            </button>
          </>
        )
      }
    >
      {asking === "remove" ? (
        <div className="space-y-2">
          <p>
            {joined ? "They lose access to the trip. " : ""}What they added to the plan stays, and their ranks and
            to-dos go.
          </p>
          {joined && (
            <p>
              {accounts
                ? "The invite link changes too, so they can’t come back with the old one."
                : "Anyone who still has the invite link can join again."}
            </p>
          )}
        </div>
      ) : asking === "owner" ? (
        <p>They’ll be able to remove people and delete the trip. You’ll stay on as an editor.</p>
      ) : (
        <div className="slip">
          <Field label="Can">
            <select
              value={now.role}
              onChange={(e) => onChangeRole(now, e.target.value as Exclude<MemberRole, "owner">)}
            >
              <option value="editor">Edit the trip</option>
              <option value="viewer">View only</option>
            </select>
          </Field>
          {joined && (
            <button type="button" className="sheet-row" onClick={() => setAsking("owner")}>
              Make owner
            </button>
          )}
          <button type="button" className="sheet-row sheet-remove" onClick={() => setAsking("remove")}>
            Remove from trip
          </button>
        </div>
      )}
    </ModalSheet>
  );
}
