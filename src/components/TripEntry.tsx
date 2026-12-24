"use client";

import { isRoomKey } from "@/lib/sync/room";
import { useRef, useState } from "react";

export function ImportTripButton({ onFile }: { onFile: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className="min-h-11 text-accent" onClick={() => input.current?.click()}>
        Import a trip file
      </button>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          // So the same file can be picked again
          e.target.value = "";
          if (file) onFile(file);
        }}
      />
    </>
  );
}

/** For an invite that opened in the browser instead of the app on the home screen. */
export function JoinField({ onJoin }: { onJoin: (code: string) => void }) {
  const [open, setOpen] = useState(false);
  const [wrong, setWrong] = useState(false);
  if (!open) {
    return (
      <button type="button" className="secondary w-full" onClick={() => setOpen(true)}>
        Join with a link
      </button>
    );
  }
  const read = (text: string) => {
    const code = (/[?&]join=([^&\s]+)/.exec(text)?.[1] ?? text).trim().toUpperCase();
    // With accounts, codes are shorter, so only a whole link counts
    if (isRoomKey(code) || /[?&]join=TROUPE-\w{3,}/i.test(text)) onJoin(code);
    else setWrong(Boolean(text.trim()));
  };
  return (
    <div>
      <input
        autoFocus
        type="text"
        inputMode="url"
        autoComplete="off"
        aria-label="Invite link"
        aria-invalid={wrong}
        placeholder="Paste the invite link"
        className="sheet-field w-full"
        onChange={(e) => read(e.target.value)}
      />
      {wrong && <p role="alert" className="text-sm text-danger">That isn’t a Troupe invite link</p>}
    </div>
  );
}
