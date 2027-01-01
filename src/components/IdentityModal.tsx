"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  LogOut,
} from "lucide-react";
import { Dots } from "@/components/Dots";
import { CurrencySelect } from "@/components/CurrencySelect";
import { InstallApp } from "@/components/InstallApp";
import { ModalSheet } from "@/components/ModalSheet";
import { formatAuthError, type FirebaseAuthSummary } from "@/lib/firebase";
import { loadSavedUserProfile } from "@/lib/invite";
import { showBooked, useBookedShown } from "@/lib/booked";
import { showWeather, useWeatherShown } from "@/lib/use-weather";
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
  authUser?: FirebaseAuthSummary | null;
  onSignOut?: () => Promise<void>;
  /** False when it didn't work and is worth trying again */
  onJoinViaInvite: (name: string) => Promise<boolean | void>;
  onUpdateCurrentUser: (name: string) => void;
  dark: boolean;
  onChangeTheme: (dark: boolean) => void;
  currency: CurrencyCode;
  onChangeCurrency: (currency: CurrencyCode) => void;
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
  authUser = null,
  onSignOut,
  onJoinViaInvite,
  onUpdateCurrentUser,
  dark,
  onChangeTheme,
  currency,
  onChangeCurrency,
}: IdentityModalProps) {
  const idPrefix = useId();
  const weather = useWeatherShown();
  const booked = useBookedShown();
  const nameInputRef = useRef<HTMLInputElement>(null);

  const [nameDraft, setNameDraft] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);

  const [joining, setJoining] = useState(false);
  const [joinFailed, setJoinFailed] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  const isInviteMode = Boolean(joinBannerCode);

  useEffect(() => {
    if (!open) return;
    setNameError(null);
    setJoinFailed(false);
    setSignOutError(null);
    setNameDraft(
      isInviteMode
        ? authUser?.displayName ||
            authUser?.email?.split("@")[0] ||
            loadSavedUserProfile()?.name ||
            ""
        // The name everyone on the trip sees, the same one a change here saves
          : currentUser?.name || authUser?.displayName || ""
    );
  }, [open, isInviteMode, authUser?.displayName, authUser?.email, currentUser?.name]);

  function validateName(val: string): string | null {
    return val.trim() ? null : "Enter your name";
  }

  async function handleSignOutClick() {
    if (!onSignOut || signingOut) return;
    setSignOutError(null);
    setSigningOut(true);
    try {
      await onSignOut();
      onClose();
    } catch (err) {
      setSignOutError(formatAuthError(err));
    } finally {
      setSigningOut(false);
    }
  }

  async function handleJoinSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (joining || inviteLookupPending || inviteNotFound || inviteOffline) return;
    const nErr = validateName(nameDraft);
    setNameError(nErr);
    if (nErr) {
      nameInputRef.current?.focus();
      return;
    }
    setJoinFailed(false);
    setJoining(true);
    const joined = await onJoinViaInvite(nameDraft.trim()).catch(() => false);
    setJoining(false);
    // The invite stays here until it has worked
    if (joined === false) setJoinFailed(true);
    else onClose();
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

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title={
        isInviteMode
          ? inviteTripTitle ? `Join ${inviteTripTitle}` : "Join trip"
          : "Account"
      }
      done={
        isInviteMode && (inviteLookupPending || inviteNotFound || inviteOffline) ? null : (
          <button type="submit" form={formId} disabled={joining} className="sheet-done">
            {joining ? "Joining…" : isInviteMode ? "Join" : "Save"}
          </button>
        )
      }
    >
      <div className="space-y-4">
        {isInviteMode ? (
          <>
            {inviteLookupPending && (
              <div className="flex items-center gap-2.5 rounded-lg border border-line bg-selected p-3.5 text-sm text-accent">
                <Dots />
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
                  <form
                    id={formId}
                    onSubmit={(e) => void handleJoinSubmit(e)}
                    className="slip"
                  >
                    {joinFailed && (
                      <p role="alert" className="py-2 text-sm text-danger">
                        Couldn’t join. Check your connection and tap Join again.
                      </p>
                    )}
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
              </>
            )}
          </>
        ) : (
          <>
            {authUser && (
              <section className="flex items-center justify-between gap-2.5 border-b border-line py-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2
                      className="h-3.5 w-3.5 shrink-0 text-accent"
                      aria-hidden="true"
                    />
                    <span className="text-sm font-medium text-accent">
                      Google
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-sm font-medium text-ink">
                    {authUser.email ?? authUser.displayName}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={signingOut}
                  onClick={() => void handleSignOutClick()}
                  className="inline-flex shrink-0 items-center gap-1 px-1 py-2 text-sm font-medium text-accent disabled:opacity-60"
                >
                  {signingOut ? (
                    <Dots />
                  ) : (
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>Sign out</span>
                </button>
              </section>
            )}
            {signOutError && (
              <p role="alert" className="text-sm font-medium text-danger">{signOutError}</p>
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
              <div className="winter slip-line">
              <span id={`${idPrefix}-weather`}>Weather in the plan</span>
              <button
                type="button"
                role="switch"
                aria-checked={weather}
                aria-labelledby={`${idPrefix}-weather`}
                data-checked={weather ? "" : undefined}
                className="theme-switch"
                onClick={() => showWeather(!weather)}
              >
                <span />
              </button>
              </div>
              <div className="winter slip-line">
              <span id={`${idPrefix}-booked`}>Booked in the plan</span>
              <button
                type="button"
                role="switch"
                aria-checked={booked}
                aria-labelledby={`${idPrefix}-booked`}
                data-checked={booked ? "" : undefined}
                className="theme-switch"
                onClick={() => showBooked(!booked)}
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
