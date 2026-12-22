"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  Mail,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import { ModalSheet } from "@/components/ModalSheet";
import {
  formatAuthError,
  sendPasswordReset,
  signInWithEmailPassword,
  signInWithGoogle,
  signUpWithEmailPassword,
  toAuthSummary,
  type FirebaseAuthSummary,
} from "@/lib/firebase";
import { isValidEmail } from "@/lib/invite";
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
  firebaseEnabled?: boolean;
  authUser?: FirebaseAuthSummary | null;
  onAuthSuccess?: (user: FirebaseAuthSummary, upgradedAnonymous: boolean) => void;
  onSignOut?: () => Promise<void>;
  onJoinViaInvite: (name: string) => void;
  onUpdateCurrentUser: (name: string) => void;
}

function GoogleIcon() {
  return (
    <svg
      className="h-4 w-4 shrink-0"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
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
  firebaseEnabled = false,
  authUser = null,
  onAuthSuccess,
  onSignOut,
  onJoinViaInvite,
  onUpdateCurrentUser,
}: IdentityModalProps) {
  const idPrefix = useId();
  const nameInputRef = useRef<HTMLInputElement>(null);

  const [nameDraft, setNameDraft] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);

  // Firebase Auth UI state
  const [showEmailAuth, setShowEmailAuth] = useState(false);
  const [emailAuthMode, setEmailAuthMode] = useState<"signin" | "signup">(
    "signin"
  );
  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [authBusy, setAuthBusy] = useState<
    null | "google" | "email" | "reset" | "signout"
  >(null);
  const [authFeedback, setAuthFeedback] = useState<{
    kind: "error" | "success";
    text: string;
  } | null>(null);

  const isInviteMode = Boolean(joinBannerCode);
  const isSignedIn = Boolean(authUser && !authUser.isAnonymous);
  const needsSignIn = firebaseEnabled && !isSignedIn;

  useEffect(() => {
    if (!open) return;
    setNameError(null);
    setAuthFeedback(null);
    setAuthPassword("");
    setShowPassword(false);
    setShowEmailAuth(false);
    if (isInviteMode) {
      setNameDraft(
        (isSignedIn &&
          (authUser?.displayName || authUser?.email?.split("@")[0])) ||
          ""
      );
      setAuthEmail(prefillEmail?.trim() || "");
    } else {
      setNameDraft(
        (isSignedIn && authUser?.displayName) || currentUser?.name || ""
      );
      setAuthName("");
      setAuthEmail("");
    }
  }, [
    open,
    isInviteMode,
    isSignedIn,
    authUser?.displayName,
    authUser?.email,
    prefillEmail,
    currentUser?.name,
  ]);

  function validateName(val: string): string | null {
    return val.trim() ? null : "Please enter your display name.";
  }

  async function handleGoogleAuth() {
    if (authBusy) return;
    setAuthFeedback(null);
    setAuthBusy("google");
    try {
      const { user, upgradedAnonymous } = await signInWithGoogle();
      const summary = toAuthSummary(user);
      if (summary.displayName) setNameDraft(summary.displayName);
      setAuthFeedback({
        kind: "success",
        text: `Signed in as ${summary.email ?? summary.displayName ?? "your Google account"}.`,
      });
      onAuthSuccess?.(summary, upgradedAnonymous);
    } catch (err) {
      setAuthFeedback({ kind: "error", text: formatAuthError(err) });
    } finally {
      setAuthBusy(null);
    }
  }

  async function handleEmailAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (authBusy) return;
    setAuthFeedback(null);

    const trimmedEmail = authEmail.trim();
    if (!isValidEmail(trimmedEmail)) {
      setAuthFeedback({
        kind: "error",
        text: "Please enter a valid email address.",
      });
      return;
    }
    if (emailAuthMode === "signup" && !authName.trim()) {
      setAuthFeedback({
        kind: "error",
        text: "Please enter your display name to create an account.",
      });
      return;
    }
    if (authPassword.length < 6) {
      setAuthFeedback({
        kind: "error",
        text: "Password must be at least 6 characters long.",
      });
      return;
    }

    setAuthBusy("email");
    try {
      if (emailAuthMode === "signup") {
        const { user, upgradedAnonymous } = await signUpWithEmailPassword(
          authName.trim(),
          trimmedEmail,
          authPassword
        );
        const summary = toAuthSummary(user);
        setNameDraft(summary.displayName || authName.trim());
        setAuthPassword("");
        setShowEmailAuth(false);
        setAuthFeedback({
          kind: "success",
          text: `Account created for ${summary.email ?? trimmedEmail}!`,
        });
        onAuthSuccess?.(summary, upgradedAnonymous);
      } else {
        const user = await signInWithEmailPassword(trimmedEmail, authPassword);
        const summary = toAuthSummary(user);
        if (summary.displayName) setNameDraft(summary.displayName);
        setAuthPassword("");
        setShowEmailAuth(false);
        setAuthFeedback({
          kind: "success",
          text: `Signed in as ${summary.email ?? trimmedEmail}.`,
        });
        onAuthSuccess?.(summary, false);
      }
    } catch (err) {
      setAuthFeedback({ kind: "error", text: formatAuthError(err) });
    } finally {
      setAuthBusy(null);
    }
  }

  async function handlePasswordReset() {
    if (authBusy) return;
    setAuthFeedback(null);
    const trimmedEmail = authEmail.trim();
    if (!isValidEmail(trimmedEmail)) {
      setAuthFeedback({
        kind: "error",
        text: "Enter your email address above first, then tap Forgot password?",
      });
      return;
    }
    setAuthBusy("reset");
    try {
      await sendPasswordReset(trimmedEmail);
      setAuthFeedback({
        kind: "success",
        text: `If an account exists for ${trimmedEmail}, a password reset link has been sent. Check your inbox (and spam folder), or switch to Create Account if you haven't signed up yet.`,
      });
    } catch (err) {
      setAuthFeedback({ kind: "error", text: formatAuthError(err) });
    } finally {
      setAuthBusy(null);
    }
  }

  async function handleSignOutClick() {
    if (!onSignOut || authBusy) return;
    setAuthFeedback(null);
    setAuthBusy("signout");
    try {
      await onSignOut();
      onClose();
    } catch (err) {
      setAuthFeedback({ kind: "error", text: formatAuthError(err) });
    } finally {
      setAuthBusy(null);
    }
  }

  function handleJoinSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (inviteLookupPending || inviteNotFound || needsSignIn) return;
    const nErr = validateName(nameDraft);
    setNameError(nErr);
    if (nErr) {
      nameInputRef.current?.focus();
      return;
    }
    onJoinViaInvite(nameDraft.trim());
    onClose();
  }

  function handleProfileSubmit(e: React.FormEvent) {
    e.preventDefault();
    const nErr = validateName(nameDraft);
    setNameError(nErr);
    if (nErr) {
      nameInputRef.current?.focus();
      return;
    }
    onUpdateCurrentUser(nameDraft.trim());
    onClose();
  }

  const nameId = `${idPrefix}-name`;
  const nameErrId = `${idPrefix}-name-error`;
  const authNameId = `${idPrefix}-auth-name`;
  const authEmailId = `${idPrefix}-auth-email`;
  const authPasswordId = `${idPrefix}-auth-password`;

  const providerLabel = authUser?.providerIds.includes("google.com")
    ? "Google"
    : "Email & Password";

  function renderSignInPanel(heading: string, description: string) {
    return (
      <section className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5">
        <div>
          <p className="text-xs font-bold text-slate-900">{heading}</p>
          <p className="mt-0.5 text-[11px] text-slate-500">{description}</p>
        </div>

        <button
          type="button"
          disabled={authBusy !== null}
          onClick={() => void handleGoogleAuth()}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-bold text-slate-800 shadow-2xs transition hover:bg-slate-50 disabled:opacity-60"
        >
          {authBusy === "google" ? (
            <Loader2
              className="h-4 w-4 animate-spin text-teal-700"
              aria-hidden="true"
            />
          ) : (
            <GoogleIcon />
          )}
          <span>Continue with Google</span>
        </button>

        <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          <span className="h-px flex-1 bg-slate-200" />
          <button
            type="button"
            onClick={() => {
              setShowEmailAuth((prev) => !prev);
              setAuthFeedback(null);
            }}
            className="rounded-md px-1.5 py-0.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-800"
          >
            {showEmailAuth
              ? "Hide email sign-in"
              : "Or use email & password"}
          </button>
          <span className="h-px flex-1 bg-slate-200" />
        </div>

        {showEmailAuth && (
          <form
            onSubmit={(e) => void handleEmailAuthSubmit(e)}
            className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3"
          >
            <div
              role="tablist"
              aria-label="Email authentication mode"
              className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={emailAuthMode === "signin"}
                onClick={() => {
                  setEmailAuthMode("signin");
                  setAuthFeedback(null);
                }}
                className={`rounded-md py-1.5 text-[11px] font-bold transition ${
                  emailAuthMode === "signin"
                    ? "bg-white text-teal-800 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={emailAuthMode === "signup"}
                onClick={() => {
                  setEmailAuthMode("signup");
                  setAuthFeedback(null);
                }}
                className={`rounded-md py-1.5 text-[11px] font-bold transition ${
                  emailAuthMode === "signup"
                    ? "bg-white text-teal-800 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Create Account
              </button>
            </div>

            {emailAuthMode === "signup" && (
              <div>
                <label
                  htmlFor={authNameId}
                  className="mb-1 block text-[11px] font-semibold text-slate-700"
                >
                  Display Name
                </label>
                <input
                  id={authNameId}
                  name="authName"
                  type="text"
                  required
                  autoComplete="name"
                  value={authName}
                  onChange={(e) => setAuthName(e.target.value)}
                  placeholder="e.g., Alex Rivera"
                  className="troupe-input w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none focus:bg-white"
                />
              </div>
            )}

            <div>
              <label
                htmlFor={authEmailId}
                className="mb-1 block text-[11px] font-semibold text-slate-700"
              >
                Email
              </label>
              <input
                id={authEmailId}
                name="authEmail"
                type="email"
                required
                autoComplete="email"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                placeholder="you@example.com"
                className="troupe-input w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none focus:bg-white"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label
                  htmlFor={authPasswordId}
                  className="text-[11px] font-semibold text-slate-700"
                >
                  Password
                </label>
                {emailAuthMode === "signin" && (
                  <button
                    type="button"
                    disabled={authBusy !== null}
                    onClick={() => void handlePasswordReset()}
                    className="text-[10px] font-bold text-teal-700 hover:underline disabled:opacity-60"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  id={authPasswordId}
                  name="authPassword"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={6}
                  autoComplete={
                    emailAuthMode === "signup"
                      ? "new-password"
                      : "current-password"
                  }
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder={
                    emailAuthMode === "signup"
                      ? "At least 6 characters"
                      : "Your password"
                  }
                  className="troupe-input w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-3 pr-9 text-xs outline-none focus:bg-white"
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute inset-y-0 right-0 flex items-center px-2.5 text-slate-400 hover:text-slate-700"
                >
                  {showPassword ? (
                    <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={authBusy !== null}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {authBusy === "email" && (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin"
                  aria-hidden="true"
                />
              )}
              <span>
                {emailAuthMode === "signup"
                  ? "Create Account"
                  : "Sign In with Email"}
              </span>
            </button>
          </form>
        )}

        {authFeedback && (
          <div
            role="status"
            aria-live="polite"
            className={`rounded-xl border p-2.5 text-[11px] font-medium ${
              authFeedback.kind === "error"
                ? "border-rose-200 bg-rose-50 text-rose-800"
                : "border-emerald-200 bg-emerald-50 text-emerald-800"
            }`}
          >
            {authFeedback.text}
          </div>
        )}
      </section>
    );
  }

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title={
        isInviteMode
          ? `Join "${inviteTripTitle ?? tripTitle}"`
          : needsSignIn
            ? "Sign in to Troupe"
            : "Account & Profile Settings"
      }
      subtitle={
        isInviteMode
          ? needsSignIn
            ? "Sign in with Google or email to join this trip"
            : "Confirm your display name to join this trip"
          : needsSignIn
            ? "Sign in to access your trips across all your devices"
            : "Manage your synced account and display name"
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
                    Verifying your trip invitation.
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
                      . Please ask a trip owner or editor to send you a new
                      invite link or email invitation.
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
                    Sign in to sync this trip across all your devices.
                  </p>
                </div>

                {needsSignIn ? (
                  renderSignInPanel(
                    "Sign in to accept this invite",
                    "Your verified account email will be used automatically."
                  )
                ) : (
                  <form
                    onSubmit={handleJoinSubmit}
                    className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5"
                  >
                    {authUser?.email && (
                      <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-semibold text-emerald-900">
                        <CheckCircle2
                          className="h-3.5 w-3.5 shrink-0 text-emerald-600"
                          aria-hidden="true"
                        />
                        <span className="truncate">
                          Joining as {authUser.email}
                        </span>
                      </div>
                    )}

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

                    <button
                      type="submit"
                      disabled={inviteLookupPending}
                      className="w-full rounded-xl bg-teal-700 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-teal-800 disabled:opacity-60"
                    >
                      Join Trip
                    </button>
                  </form>
                )}
              </>
            )}
          </>
        ) : needsSignIn ? (
          renderSignInPanel(
            "Sign in required",
            "Use Google or email & password to create trips, join invites, and sync across your phone and computer."
          )
        ) : (
          <>
            {firebaseEnabled && isSignedIn && (
              <section className="flex items-center justify-between gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2
                      className="h-3.5 w-3.5 shrink-0 text-emerald-600"
                      aria-hidden="true"
                    />
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">
                      Synced via {providerLabel}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-xs font-bold text-slate-900">
                    {authUser?.email ?? authUser?.displayName}
                  </p>
                  <p className="text-[10px] text-slate-500">
                    Your trips automatically appear on any device you sign in to.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={authBusy !== null}
                  onClick={() => void handleSignOutClick()}
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                >
                  {authBusy === "signout" ? (
                    <Loader2
                      className="h-3.5 w-3.5 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>Sign Out</span>
                </button>
              </section>
            )}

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
                          Profile on this trip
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

              <button
                type="submit"
                className="w-full rounded-xl bg-teal-700 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-teal-800"
              >
                Save Display Name
              </button>
            </form>

            <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-600">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              <p>
                Want to add a companion? Trip owners and editors can share an
                invite link or send an{" "}
                <Mail className="inline h-3 w-3 text-slate-500" aria-hidden="true" />{" "}
                email invitation from the <strong className="text-slate-800">Activity</strong> tab.
              </p>
            </div>
          </>
        )}
      </div>
    </ModalSheet>
  );
}
