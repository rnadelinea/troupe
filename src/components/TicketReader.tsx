"use client";

import { useEffect, useRef, useState } from "react";
import { ClipboardPaste, Loader2, ScanLine } from "lucide-react";
import { ScanError, scanTicket } from "@/lib/scan";
import { readTicket, type FoundFlight } from "@/lib/ticket";

/** Reads flights off a boarding pass, ticket or booking email, so nobody types them. */
export function TicketReader({
  near,
  label = "Scan boarding pass or ticket",
  onFound,
}: {
  /** Settles the year when a ticket leaves it out */
  near: string;
  label?: string;
  /** Says what is wrong when the ticket was no help */
  onFound: (flights: FoundFlight[]) => string | void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [error, setError] = useState("");
  // A scan that finishes after the sheet closed must not fill in the next one
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  async function read(file: File) {
    setReading(true);
    setError("");
    try {
      const found = await scanTicket(file, near);
      if (live.current) setError(onFound(found) || "");
    } catch (e) {
      if (live.current) {
        setError(e instanceof ScanError ? e.message : "Couldn’t read that. Check your connection and try again.");
      }
    } finally {
      if (live.current) setReading(false);
    }
  }

  function readText(text: string) {
    const found = readTicket(text, near);
    if (found.length > 0) {
      setError(onFound(found) || "");
      setPasting(false);
    } else setError("No flight number in that text. Copy the whole email and try again.");
    return found.length > 0;
  }

  async function paste() {
    setError("");
    const text = await navigator.clipboard?.readText().catch(() => "");
    if (!text?.trim() || !readText(text)) setPasting(true);
  }

  return (
    <div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*,application/pdf"
        className="hidden"
        aria-label="Boarding pass or ticket"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void read(file);
        }}
      />
      <div className="slip">
        <button
          type="button"
          className="sheet-row"
          disabled={reading}
          onClick={() => fileRef.current?.click()}
        >
          {reading ? (
            <Loader2 className="animate-spin" aria-hidden="true" />
          ) : (
            <ScanLine aria-hidden="true" />
          )}
          <span aria-live="polite">{reading ? "Reading ticket…" : label}</span>
        </button>
        {pasting ? (
          <textarea
            autoFocus
            rows={3}
            className="sheet-field w-full"
            aria-label="Booking email"
            placeholder="Paste the booking email here"
            onChange={(e) => {
              setError("");
              if (e.target.value.trim().length > 20) readText(e.target.value);
            }}
          />
        ) : (
          <button type="button" className="sheet-row" disabled={reading} onClick={() => void paste()}>
            <ClipboardPaste aria-hidden="true" />
            Paste booking email
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="ticket-note text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
