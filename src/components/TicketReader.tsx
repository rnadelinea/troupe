"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { ClipboardPaste, ScanLine } from "lucide-react";
import { Dots } from "@/components/Dots";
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
  // A scan can outlast the sheet or the values that were in it when it started.
  const deliver = useRef<typeof onFound | null>(onFound);
  useLayoutEffect(() => {
    deliver.current = onFound;
    return () => {
      deliver.current = null;
    };
  }, [onFound]);

  async function read(file: File) {
    setReading(true);
    setError("");
    try {
      const found = await scanTicket(file, near);
      if (deliver.current) setError(deliver.current(found) || "");
    } catch (e) {
      if (deliver.current) {
        setError(e instanceof ScanError ? e.message : "Couldn’t read that. Check your connection and try again.");
      }
    } finally {
      if (deliver.current) setReading(false);
    }
  }

  function readText(text: string) {
    const found = readTicket(text, near);
    if (found.length > 0) {
      setError(deliver.current?.(found) || "");
      setPasting(false);
    } else setError("No flight number in that text. Copy the whole email and try again.");
    return found.length > 0;
  }

  async function paste() {
    setError("");
    setReading(true);
    let text = "";
    try {
      text = await navigator.clipboard.readText();
    } catch {
      // Offer a paste field when the browser doesn't allow clipboard access.
    }
    if (!deliver.current) return;
    setReading(false);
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
            <Dots />
          ) : (
            <ScanLine aria-hidden="true" />
          )}
          <span aria-live="polite">{reading ? "Reading ticket…" : label}</span>
        </button>
        {pasting ? (
          <textarea
            autoFocus
            disabled={reading}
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
