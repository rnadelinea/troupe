"use client";

import { useState } from "react";
import {
  Check,
  Copy,
  History,
  LogOut,
  RotateCcw,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { formatRelativeTime } from "@/lib/trip-helpers";
import type { MemberRole, Trip } from "@/types/trip";

interface ActivityTabProps {
  trip: Trip;
  currentUserId: string;
  canUndo: boolean;
  onOpenIdentityModal: () => void;
  onInviteMember: (name: string, email: string, role: MemberRole) => void;
  onUndo: () => void;
  onRequestLeaveTrip: (trip: Trip) => void;
  onRequestDeleteTrip: (trip: Trip) => void;
  onBeforeCopyInvite?: () => string;
}

export function ActivityTab({
  trip,
  currentUserId,
  canUndo,
  onOpenIdentityModal,
  onInviteMember,
  onUndo,
  onRequestLeaveTrip,
  onRequestDeleteTrip,
  onBeforeCopyInvite,
}: ActivityTabProps) {
  const [inviteName, setInviteName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<MemberRole>("editor");
  const [copied, setCopied] = useState(false);
  const [filterMember, setFilterMember] = useState<string>("all");

  const currentUser =
    trip.members.find((m) => m.id === currentUserId) ?? trip.members[0];

  const inviteUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}${window.location.pathname}?join=${trip.inviteCode}`
      : `https://troupe.app/?join=${trip.inviteCode}`;

  function handleCopyLink() {
    const code = onBeforeCopyInvite ? onBeforeCopyInvite() : trip.inviteCode;
    const urlToCopy =
      typeof window !== "undefined"
        ? `${window.location.origin}${window.location.pathname}?join=${code}`
        : `https://troupe.app/?join=${code}`;
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(urlToCopy);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function handleInviteSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!inviteName.trim()) return;
    onInviteMember(inviteName.trim(), inviteEmail.trim(), inviteRole);
    setInviteName("");
    setInviteEmail("");
  }

  const filteredLogs = trip.activityLog.filter((ev) =>
    filterMember === "all" ? true : ev.actorId === filterMember
  );

  return (
    <div className="space-y-4 pb-24 lg:grid lg:grid-cols-[22rem_1fr] lg:items-start lg:gap-5 lg:space-y-0 lg:pb-8">
      {/* COMPANIONS & DEVICE IDENTITY CARD */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-teal-700" aria-hidden="true" />
            <h2 className="text-sm font-bold text-slate-900">
              Trip Companions ({trip.members.length})
            </h2>
          </div>
          <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-800">
            Code: {trip.inviteCode}
          </span>
        </div>

        {/* Locked Device Identity Banner (prevents accidental edits as another user) */}
        {currentUser && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-teal-200 bg-teal-50/70 p-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <span
                style={{ backgroundColor: currentUser.color }}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
              >
                {currentUser.initials}
              </span>
              <div className="min-w-0">
                <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-teal-800">
                  <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>This device</span>
                </p>
                <p className="truncate text-xs font-extrabold text-slate-900">
                  {currentUser.name}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenIdentityModal}
              className="shrink-0 rounded-lg border border-teal-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-teal-800 hover:bg-teal-50"
            >
              Change User
            </button>
          </div>
        )}

        {/* Shareable Invite Link */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
          <p className="text-[11px] font-semibold text-slate-600">
            Shareable Invite Link (prompts friends to set their own name)
          </p>
          <div className="mt-1.5 flex items-center gap-1.5">
            <code className="flex-1 truncate rounded-lg bg-white px-2.5 py-1.5 text-[11px] text-slate-600 border border-slate-200">
              {inviteUrl}
            </code>
            <button
              type="button"
              onClick={handleCopyLink}
              className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Read-Only Member List (no accidental 1-tap impersonation!) */}
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold text-slate-500">
            Members in this trip
          </p>
          {trip.members.map((member) => {
            const isCurrent = member.id === currentUserId;
            return (
              <div
                key={member.id}
                className={`flex items-center justify-between gap-2.5 rounded-xl border p-2.5 ${
                  isCurrent
                    ? "border-teal-300 bg-teal-50/40"
                    : "border-slate-200/80 bg-white"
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
                      {isCurrent && (
                        <span className="ml-1.5 rounded bg-teal-700 px-1.5 py-0.5 text-[9px] font-bold text-white">
                          You
                        </span>
                      )}
                    </p>
                    <p className="truncate text-[11px] text-slate-500">
                      {member.email || "Joined via invite link"}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold capitalize text-slate-600">
                  {member.role}
                </span>
              </div>
            );
          })}
        </div>

        {/* Invite Form */}
        <form
          onSubmit={handleInviteSubmit}
          className="space-y-2 border-t border-slate-100 pt-3"
        >
          <p className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
            <UserPlus className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
            <span>Invite Companion</span>
          </p>
          <input
            type="text"
            required
            value={inviteName}
            onChange={(e) => setInviteName(e.target.value)}
            placeholder="Companion name (e.g., Kenji)"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none focus:border-teal-600 focus:bg-white"
          />
          <div className="flex gap-2">
            <input
              type="email"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="Email (optional)"
              className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none focus:border-teal-600 focus:bg-white"
            />
            <select
              aria-label="Companion role"
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as MemberRole)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold outline-none focus:border-teal-600 focus:bg-white"
            >
              <option value="editor">Editor</option>
              <option value="viewer">Viewer</option>
            </select>
          </div>
          <button
            type="submit"
            className="w-full rounded-xl bg-slate-900 py-2 text-xs font-bold text-white hover:bg-slate-800"
          >
            Add to Trip
          </button>
        </form>

        {/* Trip Membership & Owner Controls */}
        {currentUser && (
          <div className="space-y-2 border-t border-slate-100 pt-3">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
              Trip Controls
            </p>
            <div className="flex flex-wrap gap-2">
              {(currentUser.role !== "owner" || trip.members.length > 1) && (
                <button
                  type="button"
                  onClick={() => onRequestLeaveTrip(trip)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs font-bold text-amber-900 transition hover:bg-amber-100"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Leave Trip</span>
                </button>
              )}

              {currentUser.role === "owner" && (
                <button
                  type="button"
                  onClick={() => onRequestDeleteTrip(trip)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-100"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Delete Trip</span>
                </button>
              )}
            </div>
            {currentUser.role !== "owner" && (
              <p className="text-[10px] text-slate-400">
                Only the trip owner can permanently delete this trip.
              </p>
            )}
          </div>
        )}
      </section>

      {/* ACTIVITY LOG / CHANGE HISTORY */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-teal-700" aria-hidden="true" />
            <h2 className="text-sm font-bold text-slate-900">
              Activity Log &amp; History
            </h2>
          </div>

          <div className="flex items-center gap-2">
            {canUndo && (
              <button
                type="button"
                onClick={onUndo}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Undo Last</span>
              </button>
            )}
            <select
              aria-label="Filter activity by companion"
              value={filterMember}
              onChange={(e) => setFilterMember(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:bg-white"
            >
              <option value="all">All members</option>
              {trip.members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <ol className="divide-y divide-slate-100">
          {filteredLogs.map((ev) => {
            const actor = trip.members.find((m) => m.id === ev.actorId);
            const day = ev.dayId
              ? trip.days.find((d) => d.id === ev.dayId)
              : undefined;

            return (
              <li key={ev.id} className="flex items-start gap-3 py-3">
                <span
                  style={{ backgroundColor: actor?.color ?? "#64748b" }}
                  className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white"
                >
                  {actor?.initials ?? "??"}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-slate-900">
                    <strong className="font-bold">
                      {actor?.name ?? "Companion"}
                    </strong>{" "}
                    <span className="text-slate-700">{ev.summary}</span>
                  </p>
                  {ev.detail && (
                    <p className="mt-1 rounded-lg bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-600 tabular-nums">
                      {ev.detail}
                    </p>
                  )}
                  <div className="mt-1 flex items-center gap-2 text-[10px] text-slate-400">
                    <span>{formatRelativeTime(ev.createdAt)}</span>
                    {day && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-500">
                        Day {day.dayNumber} · {day.city}
                      </span>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
          {filteredLogs.length === 0 && (
            <li className="py-8 text-center text-xs text-slate-400">
              No activity recorded for this filter yet.
            </li>
          )}
        </ol>
      </section>
    </div>
  );
}
