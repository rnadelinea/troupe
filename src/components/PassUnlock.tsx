"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { Dots } from "@/components/Dots";
import { Lock } from "@/components/icons";
import { isCryptoAvailable, rememberPassKey, unlockPassLock } from "@/lib/pass-lock";
import type { PassLock } from "@/types/trip";

interface PassUnlockProps {
  tripTitle: string;
  passLock: PassLock;
  onUnlocked: (key: CryptoKey, persisted: boolean) => void;
  onFocusChange?: (focused: boolean) => void;
}

/** Inline passphrase prompt shared by PassViewer, AddTicketSheet, and PassLockSheet. */
export function PassUnlock({
  tripTitle,
  passLock,
  onUnlocked,
  onFocusChange,
}: PassUnlockProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const [value, setValue] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [memoryOnly, setMemoryOnly] = useState(false);

  if (!isCryptoAvailable()) {
    return (
      <div className="pass-unlock">
        <Lock className="pass-unlock-icon" aria-hidden="true" />
        <p className="pass-unlock-meta">Open Troupe over https to unlock passes.</p>
      </div>
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !value) return;
    setBusy(true);
    setError(null);
    const key = await unlockPassLock(value, passLock).catch(() => null);
    if (!key) {
      setBusy(false);
      setError("That passphrase didn’t work.");
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
      return;
    }
    const persisted = await rememberPassKey(passLock.id, key);
    setBusy(false);
    setMemoryOnly(!persisted);
    setValue("");
    onUnlocked(key, persisted);
  }

  return (
    <form className="pass-unlock" onSubmit={(e) => void submit(e)} aria-busy={busy || undefined}>
      <Lock className="pass-unlock-icon" aria-hidden="true" />
      <p className="pass-unlock-title">Enter the trip’s passphrase</p>
      <input
        type="text"
        name="username"
        autoComplete="username"
        value={tripTitle}
        readOnly
        tabIndex={-1}
        className="sr-only"
        aria-hidden="true"
      />
      <div className="pass-unlock-field">
        <input
          ref={inputRef}
          type={show ? "text" : "password"}
          className="sheet-field pass-unlock-input"
          placeholder="Passphrase"
          aria-label="Passphrase"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          autoComplete="current-password"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={value}
          readOnly={busy}
          onFocus={() => onFocusChange?.(true)}
          onBlur={() => onFocusChange?.(false)}
          onChange={(e) => {
            setValue(e.target.value);
            if (error) setError(null);
          }}
        />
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
      {error && (
        <p id={errorId} className="pass-unlock-error" role="alert">
          {error}
        </p>
      )}
      <button
        type="submit"
        className="primary pass-unlock-btn"
        disabled={busy || !value}
      >
        {busy ? (
          <>
            <Dots />
            <span className="sr-only">Unlocking</span>
          </>
        ) : (
          "Unlock"
        )}
      </button>
      <p className="pass-unlock-meta">
        {memoryOnly
          ? "Stays unlocked until you close Troupe."
          : "Stays unlocked on this phone."}
      </p>
    </form>
  );
}
