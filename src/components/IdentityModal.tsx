"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  AlertCircle,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import { ModalSheet } from "@/components/ModalSheet";
import { isValidEmail, loadSavedUserProfile } from "@/lib/invite";
import type { MemberRole, TripMember } from "@/types/trip";

interface IdentityModalProps {
  open: boolean;
  onClose: () => void;
  tripTitle: string;
  currentUser: TripMember | null;
  joinBannerCode?: string | null;
  inviteTripTitle?: string | null;
  inviteLookupPending?: boolean;
  inviteNotFound?: boolean;
  prefillEmail?: string | null;
  inviteRole?: Exclude<MemberRole, "owner">;
  onJoinViaInvite: (name: string, email: string) => void;
  onUpdateCurrentUser: (name: string, email: string) => void;
}

export function IdentityModal({
  open,
  onClose,
  tripTitle,
  currentUser,
  joinBannerCode,
  inviteTripTitle,
  inviteLookupPending = false,
  inviteNotFound = false,
  prefillEmail = null,
  inviteRole = "editor",
  onJoinViaInvite,
  onUpdateCurrentUser,
}: IdentityModalProps) {
  const idPrefix = useId();
  const nameInputRef = useRef<HTMLInputElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);

  const [nameDraft, setNameDraft] = useState("");
  const [emailDraft, setEmailDraft] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);

  const isInviteMode = Boolean(joinBannerCode);
  const emailMissing = Boolean(
    currentUser && (!currentUser.email || !isValidEmail(currentUser.email))
  );

  useEffect(() => {
    if (!open) return;
    setNameError(null);
    setEmailError(null);
    if (isInviteMode) {
      const saved = loadSavedUserProfile();
      setNameDraft(saved?.name ?? "");
      setEmailDraft(prefillEmail?.trim() || saved?.email || "");
    } else {
      setNameDraft(currentUser?.name ?? "");
      setEmailDraft(currentUser?.email ?? "");
    }
  }, [open, isInviteMode, prefillEmail, currentUser?.name, currentUser?.email]);

  function validateName(val: string): string | null {
    return val.trim() ? null : "Please enter your display name.";
  }

  function validateEmail(val: string): string | null {
    const trimmed = val.trim();
    if (!trimmed) return "Email is required for all users.";
    if (!isValidEmail(trimmed)) {
      return "Enter an email address in the format you@example.com.";
    }
    return null;
  }

  function handleJoinSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (inviteLookupPending || inviteNotFound) return;

    const nErr = validateName(nameDraft);
    const eErr = validateEmail(emailDraft);
    setNameError(nErr);
    setEmailError(eErr);

    if (nErr) {
      nameInputRef.current?.focus();
      return;
    }
    if (eErr) {
      emailInputRef.current?.focus();
      return;
    }

    onJoinViaInvite(nameDraft.trim(), emailDraft.trim());
    onClose();
  }

  function handleProfileSubmit(e: React.FormEvent) {
    e.preventDefault();
    const nErr = validateName(nameDraft);
    const eErr = validateEmail(emailDraft);
    setNameError(nErr);
    setEmailError(eErr);

    if (nErr) {
      nameInputRef.current?.focus();
      return;
    }
    if (eErr) {
      emailInputRef.current?.focus();
      return;
    }

    onUpdateCurrentUser(nameDraft.trim(), emailDraft.trim());
    onClose();
  }

  const nameId = `${idPrefix}-name`;
  const nameErrId = `${idPrefix}-name-error`;
  const emailId = `${idPrefix}-email`;
  const emailErrId = `${idPrefix}-email-error`;
  const emailHintId = `${idPrefix}-email-hint`;

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title={
        isInviteMode
          ? `Join "${inviteTripTitle ?? tripTitle}"`
          : "Your Profile Settings"
      }
      subtitle={
        isInviteMode
          ? "Enter your name and email to join this trip on your device"
          : "Edits, checklist ticks, and shared links on this device are attributed to your profile"
      }
    >
      <div className="space-y-4">
        {isInviteMode ? (
          <>
            {inviteLookupPending && (
              <div className="flex items-center gap-2.5 rounded-2xl border border-teal-200 bg-teal-50 p-3.5 text-xs text-teal-900">
                <Loader2
                  className="h-4 w-4 shrink-0 animate-spin text-teal-700"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-bold">
                    Checking invite link ({joinBannerCode})…
                  </p>
                  <p className="mt-0.5 text-teal-800">
                    Verifying your invitation with the trip owner.
                  </p>
                </div>
              </div>
            )}

            {!inviteLookupPending && inviteNotFound && (
              <div className="space-y-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900">
                <div className="flex items-start gap-2.5">
                  <AlertCircle
                    className="mt-0.5 h-4 w-4 shrink-0 text-rose-600"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-bold">
                      Invite link invalid or expired
                    </p>
                    <p className="mt-1 leading-relaxed text-rose-800">
                      We couldn&apos;t find an active trip for invite code{" "}
                      <code className="rounded bg-white/80 px-1.5 py-0.5 font-bold">
                        {joinBannerCode}
                      </code>
                      . Please ask the trip owner to send you a new invite link
                      or email invitation.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full rounded-xl bg-white py-2 text-xs font-bold text-rose-800 border border-rose-200 hover:bg-rose-100/60"
                >
                  Close
                </button>
              </div>
            )}

            {!inviteLookupPending && !inviteNotFound && (
              <>
                <div className="rounded-2xl border border-teal-200 bg-teal-50 p-3 text-xs text-teal-900">
                  <div className="flex items-center justify-between gap-2">
                    <p className="inline-flex items-center gap-1.5 font-bold">
                      <UserPlus className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                      <span>You&apos;re invited ({joinBannerCode})</span>
                    </p>
                    <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold capitalize text-teal-800 border border-teal-200">
                      Joining as {inviteRole}
                    </span>
                  </div>
                  <p className="mt-1 text-teal-800">
                    Your name and email are required so your companions know who
                    made edits and checklist updates.
                  </p>
                </div>

                <form
                  onSubmit={handleJoinSubmit}
                  className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5"
                >
                  <div>
                    <label
                      htmlFor={nameId}
                      className="mb-1 block text-xs font-semibold text-slate-700"
                    >
                      Your Name{" "}
                      <span className="text-rose-600" aria-hidden="true">*</span>
                    </label>
                    <input
                      ref={nameInputRef}
                      id={nameId}
                      name="memberName"
                      type="text"
                      required
                      autoComplete="name"
                      aria-invalid={nameError ? "true" : "false"}
                      aria-describedby={nameError ? nameErrId : undefined}
                      value={nameDraft}
                      onChange={(e) => {
                        setNameDraft(e.target.value);
                        if (nameError) setNameError(null);
                      }}
                      onBlur={() => setNameError(validateName(nameDraft))}
                      placeholder="e.g., Sam Santos"
                      className="troupe-input w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none"
                    />
                    {nameError && (
                      <p
                        id={nameErrId}
                        className="mt-1 flex items-center gap-1 text-[11px] font-medium text-rose-700"
                      >
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{nameError}</span>
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor={emailId}
                      className="mb-1 block text-xs font-semibold text-slate-700"
                    >
                      Your Email{" "}
                      <span className="text-rose-600" aria-hidden="true">*</span>
                    </label>
                    <span
                      id={emailHintId}
                      className="mb-1 block text-[11px] text-slate-500"
                    >
                      Required for all trip members (e.g., you@example.com).
                    </span>
                    <input
                      ref={emailInputRef}
                      id={emailId}
                      name="memberEmail"
                      type="email"
                      required
                      autoComplete="email"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      aria-invalid={emailError ? "true" : "false"}
                      aria-describedby={
                        emailError ? `${emailHintId} ${emailErrId}` : emailHintId
                      }
                      value={emailDraft}
                      onChange={(e) => {
                        setEmailDraft(e.target.value);
                        if (emailError) setEmailError(null);
                      }}
                      onBlur={() => {
                        if (emailDraft.trim().length > 0) {
                          setEmailError(validateEmail(emailDraft));
                        }
                      }}
                      placeholder="you@example.com"
                      className="troupe-input w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none"
                    />
                    {emailError && (
                      <p
                        id={emailErrId}
                        className="mt-1 flex items-center gap-1 text-[11px] font-medium text-rose-700"
                      >
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{emailError}</span>
                      </p>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={inviteLookupPending}
                    className="w-full rounded-xl bg-teal-700 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-teal-800 disabled:opacity-60"
                  >
                    Join Trip
                  </button>
                </form>
              </>
            )}
          </>
        ) : (
          <>
            {currentUser && (
              <section className="rounded-2xl border border-teal-200 bg-teal-50/70 p-3.5">
                <div className="flex items-center justify-between gap-2.5">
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
                          Locked to this device
                        </span>
                      </div>
                      <p className="truncate text-sm font-extrabold text-slate-900">
                        {currentUser.name}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-white px-2.5 py-0.5 text-[10px] font-bold capitalize text-teal-800 border border-teal-200">
                    {currentUser.role}
                  </span>
                </div>
              </section>
            )}

            {emailMissing && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                  aria-hidden="true"
                />
                <p>
                  <strong>Email is required</strong> for all trip members.
                  Please add your email address below.
                </p>
              </div>
            )}

            <form
              onSubmit={handleProfileSubmit}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3.5"
            >
              <div>
                <label
                  htmlFor={nameId}
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  Display Name{" "}
                  <span className="text-rose-600" aria-hidden="true">*</span>
                </label>
                <input
                  ref={nameInputRef}
                  id={nameId}
                  name="displayName"
                  type="text"
                  required
                  autoComplete="name"
                  aria-invalid={nameError ? "true" : "false"}
                  aria-describedby={nameError ? nameErrId : undefined}
                  value={nameDraft}
                  onChange={(e) => {
                    setNameDraft(e.target.value);
                    if (nameError) setNameError(null);
                  }}
                  onBlur={() => setNameError(validateName(nameDraft))}
                  placeholder="e.g., Alex Rivera"
                  className="troupe-input w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:bg-white"
                />
                {nameError && (
                  <p
                    id={nameErrId}
                    className="mt-1 flex items-center gap-1 text-[11px] font-medium text-rose-700"
                  >
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{nameError}</span>
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor={emailId}
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  Email Address{" "}
                  <span className="text-rose-600" aria-hidden="true">*</span>
                </label>
                <span
                  id={emailHintId}
                  className="mb-1 block text-[11px] text-slate-500"
                >
                  Required for all trip members (e.g., you@example.com).
                </span>
                <input
                  ref={emailInputRef}
                  id={emailId}
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-invalid={emailError ? "true" : "false"}
                  aria-describedby={
                    emailError ? `${emailHintId} ${emailErrId}` : emailHintId
                  }
                  value={emailDraft}
                  onChange={(e) => {
                    setEmailDraft(e.target.value);
                    if (emailError) setEmailError(null);
                  }}
                  onBlur={() => {
                    if (emailDraft.trim().length > 0) {
                      setEmailError(validateEmail(emailDraft));
                    }
                  }}
                  placeholder="you@example.com"
                  className="troupe-input w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:bg-white"
                />
                {emailError && (
                  <p
                    id={emailErrId}
                    className="mt-1 flex items-center gap-1 text-[11px] font-medium text-rose-700"
                  >
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{emailError}</span>
                  </p>
                )}
              </div>

              <button
                type="submit"
                className="w-full rounded-xl bg-teal-700 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-teal-800"
              >
                Save Profile
              </button>
            </form>

            <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-600">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              <p>
                Want to add a companion? Only the{" "}
                <strong className="text-slate-800">trip owner</strong> can
                invite new members via an invite link or{" "}
                <Mail className="inline h-3 w-3 text-slate-500" aria-hidden="true" />{" "}
                email from the <strong className="text-slate-800">Activity</strong> tab.
              </p>
            </div>
          </>
        )}
      </div>
    </ModalSheet>
  );
}
