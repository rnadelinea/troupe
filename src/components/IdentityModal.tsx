"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  LogOut,
} from "lucide-react";
import { FilterBar } from "@/components/Shell";
import { CurrencySelect } from "@/components/CurrencySelect";
import { InstallApp } from "@/components/InstallApp";
import { ModalSheet } from "@/components/ModalSheet";
import { IconButton } from "@/components/Shell";
import {
  formatAuthError,
  sendPasswordReset,
  signInWithEmailPassword,
  signInWithGoogle,
  signUpWithEmailPassword,
  toAuthSummary,
  type FirebaseAuthSummary,
} from "@/lib/firebase";
import { isValidEmail, loadSavedUserProfile } from "@/lib/invite";
import type { CurrencyCode, TripMember } from "@/types/trip";

interface IdentityModalProps {
  open: boolean;
  onClose: () => void;
  currentUser: TripMember | null;
  joinBannerCode?: string | null;
  inviteTripTitle?: string | null;
  inviteLookupPending?: boolean;
  inviteNotFound?: boolean;
  inviteOffline?: boolean;
  onRetryInvite?: () => void;
  prefillEmail?: string | null;
  firebaseEnabled?: boolean;
  authUser?: FirebaseAuthSummary | null;
  onAuthSuccess?: (user: FirebaseAuthSummary, upgradedAnonymous: boolean) => void;
  onSignOut?: () => Promise<void>;
  onJoinViaInvite: (name: string) => void;
  onUpdateCurrentUser: (name: string) => void;
  dark: boolean;
  onChangeTheme: (dark: boolean) => void;
  currency: CurrencyCode;
  onChangeCurrency: (currency: CurrencyCode) => void;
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
  currentUser,
  joinBannerCode,
  inviteTripTitle,
  inviteLookupPending = false,
  inviteNotFound = false,
  inviteOffline = false,
  onRetryInvite,
  prefillEmail = null,
  firebaseEnabled = false,
  authUser = null,
  onAuthSuccess,
  onSignOut,
  onJoinViaInvite,
  onUpdateCurrentUser,
  dark,
  onChangeTheme,
  currency,
  onChangeCurrency,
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
          loadSavedUserProfile()?.name ||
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
    return val.trim() ? null : "Enter your name";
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
        text: `If an account exists for ${trimmedEmail}, a password reset link has been sent. Check your inbox (and spam folder), or switch to Create account if you haven't signed up yet.`,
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
    if (inviteLookupPending || inviteNotFound || inviteOffline || needsSignIn) return;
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

  const formId = `${idPrefix}-identity`;
  const nameId = `${idPrefix}-name`;
  const nameErrId = `${idPrefix}-name-error`;
  const authNameId = `${idPrefix}-auth-name`;
  const authEmailId = `${idPrefix}-auth-email`;
  const authPasswordId = `${idPrefix}-auth-password`;

  const providerLabel = authUser?.providerIds.includes("google.com")
    ? "Google"
    : "Email & Password";

  function renderSignInPanel() {
    return (
      <section className="space-y-3">
        <button
          type="button"
          disabled={authBusy !== null}
          onClick={() => void handleGoogleAuth()}
          className="secondary w-full"
        >
          {authBusy === "google" ? (
            <Loader2
              className="h-4 w-4 animate-spin text-accent"
              aria-hidden="true"
            />
          ) : (
            <GoogleIcon />
          )}
          <span>Continue with Google</span>
        </button>

        <button
          type="button"
          aria-expanded={showEmailAuth}
          onClick={() => {
            setShowEmailAuth((prev) => !prev);
            setAuthFeedback(null);
          }}
          className="secondary w-full"
        >
          {showEmailAuth ? "Hide email" : "Use email"}
        </button>

        {showEmailAuth && (
          <form
            id={formId}
            onSubmit={(e) => void handleEmailAuthSubmit(e)}
            className="space-y-4"
          >
            <div className="slip">
            <FilterBar
              label="Sign in or create an account"
              options={[
                { id: "signin", label: "Sign in" },
                { id: "signup", label: "Create account" },
              ]}
              value={emailAuthMode}
              onChange={(mode) => {
                setEmailAuthMode(mode);
                setAuthFeedback(null);
              }}
            />

            {emailAuthMode === "signup" && (
              <div className="cell">
                <label
                  htmlFor={authNameId}
                  className="cell-label"
                >
                  Name
                </label>
                <input
                  id={authNameId}
                  name="authName"
                  type="text"
                  required
                  autoComplete="name"
                  value={authName}
                  onChange={(e) => setAuthName(e.target.value)}
                  className="sheet-field w-full"
                />
              </div>
            )}

            <div className="cell">
              <label
                htmlFor={authEmailId}
                className="cell-label"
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
                className="sheet-field w-full"
              />
            </div>

            <div className="cell">
              <label htmlFor={authPasswordId} className="cell-label">
                Password
              </label>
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
                  className="sheet-field w-full"
                />
                <IconButton
                  icon={showPassword ? EyeOff : Eye}
                  label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((prev) => !prev)}
                />
            </div>
            </div>
            {emailAuthMode === "signin" && (
              <button
                type="button"
                disabled={authBusy !== null}
                onClick={() => void handlePasswordReset()}
                className="text-action"
              >
                Forgot password?
              </button>
            )}
          </form>
        )}

        {authFeedback && (
          <div
            role="status"
            aria-live="polite"
            className={`rounded-lg border p-2.5 text-sm font-medium ${
              authFeedback.kind === "error"
                ? "border-danger/30 bg-danger/10 text-danger"
                : "border-line bg-wash text-accent"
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
          ? inviteTripTitle ? `Join ${inviteTripTitle}` : "Join trip"
          : needsSignIn
            ? "Sign in to Troupe"
            : "Account"
      }
      done={
        isInviteMode && (inviteLookupPending || inviteNotFound || inviteOffline) ? null : needsSignIn ? (
          showEmailAuth && (
            <button
              type="submit"
              form={formId}
              disabled={authBusy !== null}
              className="sheet-done"
            >
              {authBusy === "email" && (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin"
                  aria-hidden="true"
                />
              )}
              <span>
                {emailAuthMode === "signup"
                  ? "Create account"
                  : "Sign in"}
              </span>
            </button>
          )
        ) : (
          <button type="submit" form={formId} className="sheet-done">
            {isInviteMode ? "Join" : "Save"}
          </button>
        )
      }
    >
      <div className="space-y-4">
        {isInviteMode ? (
          <>
            {inviteLookupPending && (
              <div className="flex items-center gap-2.5 rounded-lg border border-line bg-selected p-3.5 text-sm text-accent">
                <Loader2
                  className="h-4 w-4 shrink-0 animate-spin text-accent"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-medium">
                    Checking the invite…
                  </p>
                </div>
              </div>
            )}

            {!inviteLookupPending && inviteNotFound && (
              <div className="space-y-3 rounded-lg border border-danger/30 bg-danger/10 p-4 text-sm text-danger">
                <div className="flex items-start gap-2.5">
                  <AlertCircle
                    className="mt-0.5 h-4 w-4 shrink-0 text-danger"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-medium">
                      This invite doesn’t work
                    </p>
                    <p className="mt-1 leading-relaxed text-danger">
                      Ask for a new link.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full rounded-lg bg-surface py-2 text-sm font-medium text-danger border border-danger/30 hover:bg-danger/10"
                >
                  Close
                </button>
              </div>
            )}

            {inviteOffline && (
              <div className="space-y-3">
                <p className="text-muted">Can’t reach Troupe. Check your connection.</p>
                <button type="button" className="secondary w-full" onClick={onRetryInvite}>
                  Try again
                </button>
              </div>
            )}

            {!inviteLookupPending && !inviteNotFound && !inviteOffline && (
              <>
                {needsSignIn ? (
                  renderSignInPanel()
                ) : (
                  <form
                    id={formId}
                    onSubmit={handleJoinSubmit}
                    className="slip"
                  >
                    {authUser?.email && (
                      <div className="flex items-center gap-2 py-2 text-sm font-medium">
                        <CheckCircle2
                          className="h-3.5 w-3.5 shrink-0 text-accent"
                          aria-hidden="true"
                        />
                        <span className="truncate">
                          Joining as {authUser.email}
                        </span>
                      </div>
                    )}

                    <div className="cell">
                      <label
                        htmlFor={nameId}
                        className="cell-label"
                      >
                        Name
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
                        className="sheet-field w-full"
                      />
                      {nameError && (
                        <p
                          id={nameErrId}
                          className="flex items-center gap-1 text-sm font-medium text-danger"
                        >
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>{nameError}</span>
                        </p>
                      )}
                    </div>
                  </form>
                )}
              </>
            )}
          </>
        ) : needsSignIn ? (
          renderSignInPanel()
        ) : (
          <>
            {firebaseEnabled && isSignedIn && (
              <section className="flex items-center justify-between gap-2.5 border-b border-line py-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2
                      className="h-3.5 w-3.5 shrink-0 text-accent"
                      aria-hidden="true"
                    />
                    <span className="text-sm font-medium text-accent">
                      {providerLabel}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-sm font-medium text-ink">
                    {authUser?.email ?? authUser?.displayName}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={authBusy !== null}
                  onClick={() => void handleSignOutClick()}
                  className="inline-flex shrink-0 items-center gap-1 px-1 py-2 text-sm font-medium text-accent disabled:opacity-60"
                >
                  {authBusy === "signout" ? (
                    <Loader2
                      className="h-3.5 w-3.5 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>Sign out</span>
                </button>
              </section>
            )}

            <form
              id={formId}
              onSubmit={handleProfileSubmit}
              className="slip"
            >
              <div className="cell">
                <label
                  htmlFor={nameId}
                  className="cell-label"
                >
                  Name{" "}
                  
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
                  className="sheet-field w-full"
                />
                {nameError && (
                  <p
                    id={nameErrId}
                    className="flex items-center gap-1 text-sm font-medium text-danger"
                  >
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{nameError}</span>
                  </p>
                )}
              </div>
              <div className="cell">
                <label htmlFor={`${idPrefix}-currency`} className="cell-label">Currency</label>
                <CurrencySelect id={`${idPrefix}-currency`} className="sheet-field" value={currency} onChange={onChangeCurrency} />
              </div>
              <div className="winter slip-line">
              <span id={`${idPrefix}-dark`}>Dark mode</span>
              <button
                type="button"
                role="switch"
                aria-checked={dark}
                aria-labelledby={`${idPrefix}-dark`}
                data-checked={dark ? "" : undefined}
                className="theme-switch"
                onClick={() => onChangeTheme(!dark)}
              >
                <span />
              </button>
              </div>
              <InstallApp />
            </form>
          </>
        )}
      </div>
    </ModalSheet>
  );
}
