"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ChevronRight } from "lucide-react";
import { Dots } from "@/components/Dots";
import { Field } from "@/components/Field";
import { ModalSheet } from "@/components/ModalSheet";
import { PassUnlock } from "@/components/PassUnlock";
import { useCanEdit } from "@/lib/can-edit";
import {
  createPassLock,
  forgetPassKey,
  getCachedPassKeys,
  isCryptoAvailable,
  MIN_PASSPHRASE_LENGTH,
  normalizePassphrase,
  protectLockId,
  rememberPassKey,
  sealPassCode,
  tripLockIds,
  unprotectLockId,
  unsealPassCode,
} from "@/lib/pass-lock";
import type { PassLock, SavedPassCode, Trip } from "@/types/trip";

type Mode = "main" | "change" | "confirm_off" | "confirm_reset";

interface PassLockSheetProps {
  open: boolean;
  trip: Trip;
  unlocked: boolean;
  unlockedLockIds: Set<string>;
  onClose: () => void;
  onEnableLock: (lock: PassLock, sealed: SavedPassCode[], expectedCodes: SavedPassCode[]) => boolean;
  onChangeLock: (
    oldLockId: string,
    nextLock: PassLock,
    sealed: SavedPassCode[],
    expectedCodes: SavedPassCode[]
  ) => boolean;
  onDisableLock: (
    oldLockId: string,
    unsealed: SavedPassCode[],
    expectedCodes: SavedPassCode[]
  ) => boolean;
  onUnsealRemaining?: (unsealed: SavedPassCode[], expectedCodes: SavedPassCode[]) => boolean;
  onResetLock: (lostLockId: string) => void;
  onLockHere: () => void;
  onUnlocked: (key: CryptoKey, persisted: boolean) => void;
}

export function PassLockSheet({
  open,
  trip,
  unlocked,
  unlockedLockIds,
  onClose,
  onEnableLock,
  onChangeLock,
  onDisableLock,
  onUnsealRemaining,
  onResetLock,
  onLockHere,
  onUnlocked,
}: PassLockSheetProps) {
  const canEdit = useCanEdit();
  const lock = trip.passLock;
  const cryptoOk = isCryptoAvailable();
  const errorId = useId();
  const sessionRef = useRef(0);

  const [mode, setMode] = useState<Mode>("main");
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    sessionRef.current++;
    if (!open) return;
    setMode("main");
    setFirst("");
    setSecond("");
    setShow(false);
    setBusy(false);
    setError(null);
  }, [open]);

  // If another tab locks/unlocks/removes the lock mid-step, return safely to main
  useEffect(() => {
    if (!open) return;
    if ((mode === "change" || mode === "confirm_off") && (!lock || !unlocked || !canEdit)) {
      setMode("main");
      setFirst("");
      setSecond("");
      setError(null);
    } else if (mode === "confirm_reset" && (!lock || unlocked || !canEdit)) {
      setMode("main");
      setError(null);
    }
  }, [open, mode, lock, unlocked, canEdit]);

  const savedCodes = trip.details?.savedCodes ?? [];
  const sealedWithoutLock = !lock && savedCodes.some((c) => Boolean(c.sealed));
  const canUnsealRemaining =
    sealedWithoutLock &&
    canEdit &&
    Boolean(onUnsealRemaining) &&
    savedCodes.some((c) => c.sealed && unlockedLockIds.has(c.sealed.lockId));

  const lostTicketCount = lock
    ? savedCodes.filter((c) => c.sealed?.lockId === lock.id).length
    : 0;
  const ticketWord = (n: number) => `${n} ${n === 1 ? "ticket" : "tickets"}`;

  const isSetup = !lock && !sealedWithoutLock && canEdit && cryptoOk;
  const isChange = Boolean(lock && unlocked && mode === "change" && canEdit);
  const showPassphraseForm = isSetup || isChange;
  const dirty = showPassphraseForm && Boolean(first || second);
  const nested = mode !== "main";

  async function handleSubmitPassphrase(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    const normA = normalizePassphrase(first);
    const normB = normalizePassphrase(second);
    if (normA.length < MIN_PASSPHRASE_LENGTH) {
      setError("Use at least 10 characters. A few words work well.");
      return;
    }
    if (normA !== normB) {
      setError("The passphrases don’t match.");
      return;
    }

    const session = sessionRef.current;
    setBusy(true);
    setError(null);
    let createdLockId: string | null = null;
    try {
      const { passLock: nextLock, key: nextKey } = await createPassLock(normA);
      if (sessionRef.current !== session) return;
      createdLockId = nextLock.id;
      protectLockId(createdLockId);

      const snapshot = trip.details?.savedCodes ?? [];
      if (!lock) {
        const sealed: SavedPassCode[] = [];
        for (const c of snapshot) {
          if (c.sealed) {
            sealed.push(c);
            continue;
          }
          try {
            sealed.push(await sealPassCode(c, nextLock.id, nextKey));
          } catch {
            setError(`“${c.label}” can’t be locked. Remove it and try again.`);
            return;
          }
        }
        if (sessionRef.current !== session) return;
        await rememberPassKey(nextLock.id, nextKey);
        if (sessionRef.current !== session) {
          await forgetPassKey(nextLock.id);
          return;
        }
        if (onEnableLock(nextLock, sealed, snapshot)) {
          setFirst("");
          setSecond("");
          onClose();
        } else {
          await forgetPassKey(nextLock.id);
          setError("Tickets changed while locking. Try again.");
        }
      } else {
        const cached = await getCachedPassKeys(tripLockIds(trip));
        const activeKey = cached.get(lock.id);
        if (!activeKey) {
          setError("This phone is locked now. Unlock first and try again.");
          return;
        }
        const resealed: SavedPassCode[] = [];
        for (const code of snapshot) {
          if (code.sealed) {
            const oldKey = cached.get(code.sealed.lockId);
            if (!oldKey) {
              setError(`“${code.label}” can’t be opened on this phone yet. Open it where it was added first.`);
              return;
            }
            const opened = await unsealPassCode(code, oldKey);
            if (!opened.ok) {
              setError(`“${code.label}” can’t be opened. Remove it and try again.`);
              return;
            }
            try {
              resealed.push(await sealPassCode(opened.code, nextLock.id, nextKey));
            } catch {
              setError(`“${code.label}” can’t be locked. Remove it and try again.`);
              return;
            }
          } else {
            try {
              resealed.push(await sealPassCode(code, nextLock.id, nextKey));
            } catch {
              setError(`“${code.label}” can’t be locked. Remove it and try again.`);
              return;
            }
          }
        }
        if (sessionRef.current !== session) return;
        await rememberPassKey(nextLock.id, nextKey);
        if (sessionRef.current !== session) {
          await forgetPassKey(nextLock.id);
          return;
        }
        if (onChangeLock(lock.id, nextLock, resealed, snapshot)) {
          setFirst("");
          setSecond("");
          onClose();
        } else {
          await forgetPassKey(nextLock.id);
          setError("Tickets changed while updating. Try again.");
        }
      }
    } catch {
      if (sessionRef.current === session) {
        setError("Couldn’t update the pass lock. Try again.");
      }
    } finally {
      if (createdLockId) unprotectLockId(createdLockId);
      if (sessionRef.current === session) setBusy(false);
    }
  }

  async function handleConfirmTurnOff() {
    if (!lock || busy) return;
    const session = sessionRef.current;
    setBusy(true);
    setError(null);
    try {
      const snapshot = trip.details?.savedCodes ?? [];
      const cached = await getCachedPassKeys(tripLockIds(trip));
      if (!cached.get(lock.id)) {
        setError("This phone is locked now. Unlock first and try again.");
        return;
      }
      const unsealed: SavedPassCode[] = [];
      for (const code of snapshot) {
        if (!code.sealed) {
          unsealed.push(code);
          continue;
        }
        const codeKey = cached.get(code.sealed.lockId);
        if (!codeKey) {
          setError(`“${code.label}” can’t be opened on this phone yet. Open it where it was added first.`);
          return;
        }
        const opened = await unsealPassCode(code, codeKey);
        if (!opened.ok) {
          setError(`“${code.label}” can’t be opened. Remove it and try again.`);
          return;
        }
        unsealed.push(opened.code);
      }
      if (sessionRef.current !== session) return;
      if (onDisableLock(lock.id, unsealed, snapshot)) {
        onClose();
      } else {
        setError("Tickets changed while unlocking. Try again.");
      }
    } catch {
      if (sessionRef.current === session) {
        setError("Couldn’t turn off the pass lock. Try again.");
      }
    } finally {
      if (sessionRef.current === session) setBusy(false);
    }
  }

  async function handleUnlockForEveryone() {
    if (busy || !onUnsealRemaining) return;
    const session = sessionRef.current;
    setBusy(true);
    setError(null);
    try {
      const snapshot = trip.details?.savedCodes ?? [];
      const cached = await getCachedPassKeys(tripLockIds(trip));
      const next: SavedPassCode[] = [];
      let changed = false;
      for (const c of snapshot) {
        if (!c.sealed) {
          next.push(c);
          continue;
        }
        const key = cached.get(c.sealed.lockId);
        if (!key) {
          next.push(c);
          continue;
        }
        const opened = await unsealPassCode(c, key);
        if (opened.ok) {
          next.push(opened.code);
          changed = true;
        } else {
          next.push(c);
        }
      }
      if (sessionRef.current !== session) return;
      if (changed && onUnsealRemaining(next, snapshot)) onClose();
    } finally {
      if (sessionRef.current === session) setBusy(false);
    }
  }

  const footer =
    lock && unlocked && mode === "confirm_off" ? (
      <>
        <button
          type="button"
          className="secondary flex-1"
          disabled={busy}
          onClick={() => setMode("main")}
        >
          Keep
        </button>
        <button
          type="button"
          className="primary sheet-danger flex-1"
          disabled={busy}
          onClick={() => void handleConfirmTurnOff()}
        >
          {busy ? (
            <>
              <Dots />
              <span className="sr-only">Turning off</span>
            </>
          ) : (
            "Turn off"
          )}
        </button>
      </>
    ) : lock && !unlocked && mode === "confirm_reset" ? (
      <>
        <button
          type="button"
          className="secondary flex-1"
          onClick={() => setMode("main")}
        >
          Keep
        </button>
        <button
          type="button"
          className="primary sheet-danger flex-1"
          onClick={() => {
            onResetLock(lock.id);
            onClose();
          }}
        >
          {lostTicketCount > 0 ? `Remove ${ticketWord(lostTicketCount)} and reset` : "Reset pass lock"}
        </button>
      </>
    ) : undefined;

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      onBack={
        nested
          ? () => {
              setMode("main");
              setFirst("");
              setSecond("");
              setError(null);
            }
          : undefined
      }
      title="Pass lock"
      dirty={dirty}
      done={
        showPassphraseForm ? (
          <button
            type="submit"
            form="pass-lock-form"
            className="sheet-done"
            disabled={busy || !first || !second}
          >
            {busy ? (
              <>
                <Dots />
                <span className="sr-only">{isChange ? "Changing" : "Turning on"}</span>
              </>
            ) : isChange ? (
              "Change"
            ) : (
              "Turn on"
            )}
          </button>
        ) : undefined
      }
      footer={footer}
    >
      {showPassphraseForm && (
        <form
          id="pass-lock-form"
          className="space-y-4"
          aria-busy={busy || undefined}
          onSubmit={(e) => void handleSubmitPassphrase(e)}
        >
          <input
            type="text"
            name="username"
            autoComplete="username"
            value={trip.title}
            readOnly
            tabIndex={-1}
            className="sr-only"
            aria-hidden="true"
          />
          <div className="slip">
            <div className="pass-lock-input-row">
              <div className="flex-1 min-w-0">
                <Field label="Passphrase">
                  <input
                    type={show ? "text" : "password"}
                    className="sheet-field w-full"
                    autoComplete="new-password"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? errorId : undefined}
                    value={first}
                    readOnly={busy}
                    onChange={(e) => {
                      setFirst(e.target.value);
                      if (error) setError(null);
                    }}
                  />
                </Field>
              </div>
              <button
                type="button"
                className="pass-unlock-show"
                aria-label="Show passphrase"
                aria-pressed={show}
                onClick={() => setShow((s) => !s)}
              >
                {show ? "Hide" : "Show"}
              </button>
            </div>
            <Field label="Type it again">
              <input
                type={show ? "text" : "password"}
                className="sheet-field w-full"
                autoComplete="new-password"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? errorId : undefined}
                value={second}
                readOnly={busy}
                onChange={(e) => {
                  setSecond(e.target.value);
                  if (error) setError(null);
                }}
              />
            </Field>
          </div>

          {error && (
            <p id={errorId} className="pass-unlock-error" role="alert">
              {error}
            </p>
          )}

          {isChange ? (
            <p className="pass-lock-note">
              Everyone will need the new passphrase.
            </p>
          ) : (
            <div className="pass-lock-notes">
              <p className="pass-lock-note">
                Locks saved QR and barcode passes. Everyone on the trip needs the passphrase once on each phone.
              </p>
              <p className="pass-lock-note">
                Photos and flight booking codes aren’t locked. Older backups and exports aren’t changed.
              </p>
              <p className="pass-lock-note">
                Troupe can’t recover the passphrase.
              </p>
            </div>
          )}
        </form>
      )}

      {!lock && sealedWithoutLock && (
        <div className="space-y-4">
          <p className="pass-lock-note">
            Pass lock was turned off, but some tickets are still encrypted.
          </p>
          {canUnsealRemaining && (
            <button
              type="button"
              className="primary w-full"
              disabled={busy}
              onClick={() => void handleUnlockForEveryone()}
            >
              {busy ? (
                <>
                  <Dots />
                  <span className="sr-only">Unlocking</span>
                </>
              ) : (
                "Unlock for everyone"
              )}
            </button>
          )}
        </div>
      )}

      {!lock && !sealedWithoutLock && !isSetup && (
        <p className="pass-lock-note">
          {cryptoOk
            ? "Pass lock is off."
            : "Open Troupe over https to turn on pass lock."}
        </p>
      )}

      {lock && unlocked && mode === "main" && (
        <div className="space-y-4">
          <div className="slip">
            <button
              type="button"
              className="sheet-row"
              onClick={() => {
                onLockHere();
                onClose();
              }}
            >
              <span>Lock on this phone</span>
            </button>
          </div>

          {canEdit && (
            <div className="slip">
              {cryptoOk && (
                <button
                  type="button"
                  className="sheet-row"
                  onClick={() => {
                    setFirst("");
                    setSecond("");
                    setError(null);
                    setMode("change");
                  }}
                >
                  <span className="flex-1 text-left">Change passphrase</span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                className="sheet-row sheet-remove"
                onClick={() => {
                  setError(null);
                  setMode("confirm_off");
                }}
              >
                <span>Turn off</span>
              </button>
            </div>
          )}
        </div>
      )}

      {lock && unlocked && mode === "confirm_off" && (
        <div className="space-y-3">
          <p className="pass-lock-note">
            Turn off the lock? Everyone on the trip will be able to open saved codes.
          </p>
          {error && (
            <p className="pass-unlock-error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}

      {lock && !unlocked && mode === "main" && (
        <div className="space-y-5">
          <PassUnlock
            tripTitle={trip.title}
            passLock={lock}
            onUnlocked={(key, persisted) => {
              onUnlocked(key, persisted);
              onClose();
            }}
          />
          {canEdit && (
            <div className="text-center">
              <button
                type="button"
                className="text-action text-muted"
                onClick={() => setMode("confirm_reset")}
              >
                Forgot passphrase?
              </button>
            </div>
          )}
        </div>
      )}

      {lock && !unlocked && mode === "confirm_reset" && (
        <div className="pass-lock-notes">
          <p className="pass-lock-note">
            Try a phone where passes still open. You can set a new passphrase there.
          </p>
          <p className="pass-lock-note">
            {lostTicketCount > 0
              ? `Resetting removes ${ticketWord(lostTicketCount)} from the trip for everyone. You’ll need to add them again.`
              : "Resetting turns off the lock for everyone."}
          </p>
        </div>
      )}
    </ModalSheet>
  );
}
