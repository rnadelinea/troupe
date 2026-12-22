"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  ShieldCheck,
  UserCheck,
  UserPlus,
} from "lucide-react";
import { ModalSheet } from "@/components/ModalSheet";
import type { TripMember } from "@/types/trip";

interface IdentityModalProps {
  open: boolean;
  onClose: () => void;
  tripTitle: string;
  members: TripMember[];
  currentUserId: string;
  joinBannerCode?: string | null;
  inviteTripTitle?: string | null;
  inviteLookupPending?: boolean;
  isRemoteInvite?: boolean;
  onConfirmIdentity: (memberId: string) => void;
  onJoinAsNewMember: (name: string, email: string) => void;
  onRenameCurrentUser: (newName: string) => void;
}

export function IdentityModal({
  open,
  onClose,
  tripTitle,
  members,
  currentUserId,
  joinBannerCode,
  inviteTripTitle,
  inviteLookupPending = false,
  isRemoteInvite = false,
  onConfirmIdentity,
  onJoinAsNewMember,
  onRenameCurrentUser,
}: IdentityModalProps) {
  const currentUser =
    members.find((m) => m.id === currentUserId) ?? members[0];

  const [pendingSwitchId, setPendingSwitchId] = useState<string | null>(null);
  const [editingMyName, setEditingMyName] = useState(false);
  const [myNameDraft, setMyNameDraft] = useState(currentUser?.name ?? "");

  const [showJoinForm, setShowJoinForm] = useState(Boolean(joinBannerCode));
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");

  useEffect(() => {
    if (!open) return;
    setPendingSwitchId(null);
    setEditingMyName(false);
    setMyNameDraft(currentUser?.name ?? "");
    setShowJoinForm(Boolean(joinBannerCode));
    setNewName("");
    setNewEmail("");
  }, [open, currentUser?.name, joinBannerCode]);

  const pendingMember = pendingSwitchId
    ? members.find((m) => m.id === pendingSwitchId) ?? null
    : null;

  function handleSaveMyName(e: React.FormEvent) {
    e.preventDefault();
    if (!myNameDraft.trim()) return;
    onRenameCurrentUser(myNameDraft.trim());
    setEditingMyName(false);
  }

  function handleJoinSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    onJoinAsNewMember(newName.trim(), newEmail.trim());
    onClose();
  }

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title={
        joinBannerCode
          ? `Join "${inviteTripTitle ?? tripTitle}"`
          : "Your Identity on This Device"
      }
      subtitle="Edits, checklist ticks, and shared links are locked to your profile so nobody logs changes as someone else"
    >
      <div className="space-y-4">
        {joinBannerCode && (
          <div className="rounded-2xl border border-teal-200 bg-teal-50 p-3 text-xs text-teal-900">
            <p className="font-bold">
              You opened an invite link ({joinBannerCode})!
            </p>
            <p className="mt-0.5 text-teal-800">
              Enter your name below to join as yourself, or claim your existing profile if you were already added.
            </p>
          </div>
        )}

        {/* CURRENTLY LOCKED IDENTITY CARD */}
        {currentUser && !joinBannerCode && (
          <section className="rounded-2xl border border-teal-200 bg-teal-50/70 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  style={{ backgroundColor: currentUser.color }}
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-extrabold text-white shadow-xs"
                >
                  {currentUser.initials}
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <ShieldCheck
                      className="h-3.5 w-3.5 text-teal-700 shrink-0"
                      aria-hidden="true"
                    />
                    <span className="text-[10px] font-bold uppercase tracking-wider text-teal-800">
                      Signed in on this device
                    </span>
                  </div>
                  <p className="truncate text-sm font-extrabold text-slate-900">
                    {currentUser.name}
                  </p>
                </div>
              </div>

              {!editingMyName && (
                <button
                  type="button"
                  onClick={() => setEditingMyName(true)}
                  className="rounded-xl border border-teal-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-teal-800 hover:bg-teal-50"
                >
                  Edit Name
                </button>
              )}
            </div>

            {editingMyName && (
              <form onSubmit={handleSaveMyName} className="flex gap-2 pt-1">
                <input
                  type="text"
                  required
                  value={myNameDraft}
                  onChange={(e) => setMyNameDraft(e.target.value)}
                  placeholder="Your display name"
                  className="flex-1 rounded-xl border border-teal-300 bg-white px-3 py-1.5 text-xs font-semibold outline-none focus:border-teal-700"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-800"
                >
                  Save
                </button>
              </form>
            )}
          </section>
        )}

        {/* JOIN AS NEW COMPANION */}
        <section className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <UserPlus className="h-4 w-4 text-teal-700" aria-hidden="true" />
              <h2 className="text-xs font-bold text-slate-800">
                Not in the list yet? Join as yourself
              </h2>
            </div>
            {!showJoinForm && (
              <button
                type="button"
                onClick={() => setShowJoinForm(true)}
                className="rounded-lg bg-white border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-teal-800 hover:bg-teal-50"
              >
                + Join
              </button>
            )}
          </div>

          {showJoinForm && (
            <form onSubmit={handleJoinSubmit} className="space-y-2 pt-0.5">
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Your name (e.g., Sam)"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium outline-none focus:border-teal-600"
              />
              <input
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="Email (optional)"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium outline-none focus:border-teal-600"
              />
              <button
                type="submit"
                disabled={inviteLookupPending}
                className="w-full rounded-xl bg-teal-700 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-60"
              >
                {inviteLookupPending
                  ? "Connecting…"
                  : "Join & Lock This Device as Me"}
              </button>
            </form>
          )}
        </section>

        {/* EXPLICIT 2-STEP SWITCH PROFILE (NO ACCIDENTAL TAPS) */}
        {!isRemoteInvite && (
        <section className="space-y-2">
          <div className="flex items-center gap-1.5">
            <UserCheck className="h-4 w-4 text-slate-500" aria-hidden="true" />
            <h2 className="text-xs font-bold text-slate-700">
              {joinBannerCode
                ? "Or claim your existing profile"
                : "Switch to a different companion (requires confirmation)"}
            </h2>
          </div>

          <div className="space-y-1.5">
            {members.map((member) => {
              const isCurrent = member.id === currentUserId;
              const isPending = member.id === pendingSwitchId;

              return (
                <button
                  key={member.id}
                  type="button"
                  disabled={isCurrent && !joinBannerCode}
                  onClick={() => setPendingSwitchId(member.id)}
                  className={`flex w-full items-center justify-between gap-2.5 rounded-xl border p-2.5 text-left transition ${
                    isCurrent && !joinBannerCode
                      ? "border-teal-200 bg-teal-50/40 cursor-default"
                      : isPending
                        ? "border-amber-400 bg-amber-50/80 ring-1 ring-amber-400"
                        : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      style={{ backgroundColor: member.color }}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                    >
                      {member.initials}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-slate-900">
                        {member.name}
                      </p>
                      <p className="truncate text-[11px] text-slate-500 capitalize">
                        {member.role}
                        {member.email ? ` · ${member.email}` : ""}
                      </p>
                    </div>
                  </div>
                  {isCurrent && !joinBannerCode ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-teal-700 px-2 py-0.5 text-[10px] font-bold text-white">
                      <Check className="h-3 w-3" aria-hidden="true" />
                      You
                    </span>
                  ) : isPending ? (
                    <span className="rounded-full bg-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                      Selected
                    </span>
                  ) : (
                    <span className="text-[11px] font-semibold text-slate-400">
                      Select
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Explicit confirmation box before switching */}
          {pendingMember && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 space-y-2.5">
              <div className="flex items-start gap-2 text-xs text-amber-900">
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                  aria-hidden="true"
                />
                <p>
                  Switch this device to{" "}
                  <strong>{pendingMember.name}</strong>? All future itinerary
                  edits, notes, and checklist updates from this browser will be
                  logged under <strong>{pendingMember.name}</strong>.
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPendingSwitchId(null)}
                  className="flex-1 rounded-xl border border-amber-200 bg-white py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onConfirmIdentity(pendingMember.id);
                    onClose();
                  }}
                  className="flex-1 rounded-xl bg-slate-900 py-2 text-xs font-bold text-white hover:bg-slate-800"
                >
                  Confirm: I am {pendingMember.name.split(" ")[0]}
                </button>
              </div>
            </div>
          )}
        </section>
        )}
      </div>
    </ModalSheet>
  );
}
