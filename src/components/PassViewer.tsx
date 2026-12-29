"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Dots } from "@/components/Dots";
import { Field } from "@/components/Field";
import { BookingCode } from "@/components/Flights";
import { ModalSheet } from "@/components/ModalSheet";
import { PassCode } from "@/components/PassCode";
import { useCanEdit } from "@/lib/can-edit";
import { stopName } from "@/lib/day-route";
import { getTripImageDataUrl } from "@/lib/image-store";
import { calm } from "@/lib/motion";
import { ticketStopMeta, type PassTicket } from "@/lib/passes";
import { formatDayShortDate } from "@/lib/trip-helpers";
import { useWakeLock } from "@/lib/use-wake-lock";
import type { Trip } from "@/types/trip";

interface PassViewerProps {
  open: boolean;
  trip: Trip;
  passes: PassTicket[];
  initialIndex: number;
  onClose: () => void;
  onUpdateCode?: (codeId: string, patch: { label: string; stopId?: string; flightId?: string }) => void;
  onRemoveCode?: (codeId: string) => void;
  onUpdatePhoto?: (photoId: string, label: string, stopId?: string) => void;
  onRemovePhoto?: (photoId: string) => void;
}

export function PassViewer({
  open,
  trip,
  passes,
  initialIndex,
  onClose,
  onUpdateCode,
  onRemoveCode,
  onUpdatePhoto,
  onRemovePhoto,
}: PassViewerProps) {
  useWakeLock(open);
  const canEdit = useCanEdit();
  const trackRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(initialIndex);
  const [editing, setEditing] = useState(false);
  const [confirmRemovePhoto, setConfirmRemovePhoto] = useState(false);
  const [draftLabel, setDraftLabel] = useState("");
  const [draftLink, setDraftLink] = useState("");
  const [onlineTick, setOnlineTick] = useState(0);

  // Keep last passes while sheet slides out
  const [shown, setShown] = useState<PassTicket[]>(passes);
  if (open && passes.length > 0 && passes !== shown) setShown(passes);
  const list = open ? passes : shown;
  const clampedIndex = Math.max(0, Math.min(index, Math.max(0, list.length - 1)));
  const active = list[clampedIndex];

  // Reset only when opening a new pass session
  const wasOpen = useRef(false);
  useEffect(() => {
    const justOpened = open && !wasOpen.current;
    wasOpen.current = open;
    if (!open) {
      setEditing(false);
      setConfirmRemovePhoto(false);
      return;
    }
    if (justOpened) {
      const start = Math.max(0, Math.min(initialIndex, Math.max(0, passes.length - 1)));
      setIndex(start);
      setEditing(false);
      setConfirmRemovePhoto(false);
      requestAnimationFrame(() => {
        const track = trackRef.current;
        if (track) track.scrollTo({ left: start * track.clientWidth, behavior: "instant" });
      });
    } else if (index >= passes.length && passes.length > 0) {
      setIndex(passes.length - 1);
    }
  }, [open, initialIndex, passes.length, index]);

  // Restore exact slide position when returning from Edit view
  useLayoutEffect(() => {
    if (!open || editing) return;
    const track = trackRef.current;
    if (track) {
      track.scrollTo({ left: clampedIndex * track.clientWidth, behavior: "instant" });
    }
  }, [open, editing, clampedIndex]);

  // Refresh offline state & reload missing photos automatically when connection returns
  useEffect(() => {
    if (!open) return;
    const bump = () => setOnlineTick((n) => n + 1);
    window.addEventListener("online", bump);
    window.addEventListener("offline", bump);
    return () => {
      window.removeEventListener("online", bump);
      window.removeEventListener("offline", bump);
    };
  }, [open]);

  const [urls, setUrls] = useState<Record<string, string | null | "loading">>({});
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    for (const p of list) {
      if (p.kind !== "photo") continue;
      setUrls((prev) => (prev[p.id] && prev[p.id] !== null ? prev : { ...prev, [p.id]: "loading" }));
      void getTripImageDataUrl(
        trip.id,
        p.attachment.id,
        p.attachment.localDataUrl,
        p.attachment.cloud,
        onlineTick > 0
      )
        .catch(() => null)
        .then((url) => {
          if (!cancelled) setUrls((prev) => ({ ...prev, [p.id]: url }));
        });
    }
    return () => {
      cancelled = true;
    };
  }, [open, list, trip.id, onlineTick]);

  async function retryPhoto(pass: Extract<PassTicket, { kind: "photo" }>) {
    setUrls((prev) => ({ ...prev, [pass.id]: "loading" }));
    const url = await getTripImageDataUrl(
      trip.id,
      pass.attachment.id,
      pass.attachment.localDataUrl,
      pass.attachment.cloud,
      true
    ).catch(() => null);
    setUrls((prev) => ({ ...prev, [pass.id]: url }));
  }

  function initialLinkOf(pass: PassTicket): string {
    if (pass.kind === "code") {
      return pass.code.stopId
        ? `stop:${pass.code.stopId}`
        : pass.code.flightId
          ? `flight:${pass.code.flightId}`
          : "";
    }
    return pass.attachment.stopId ? `stop:${pass.attachment.stopId}` : "";
  }

  function startEdit() {
    if (!active) return;
    setDraftLabel(active.label);
    setDraftLink(initialLinkOf(active));
    setConfirmRemovePhoto(false);
    setEditing(true);
  }

  function saveEdit() {
    if (!active) return;
    const clean = draftLabel.trim() || "Ticket";
    if (active.kind === "code") {
      const stopId = draftLink.startsWith("stop:") ? draftLink.slice(5) : undefined;
      const flightId = draftLink.startsWith("flight:") ? draftLink.slice(7) : undefined;
      onUpdateCode?.(active.code.id, { label: clean, stopId, flightId });
    } else if (!active.flight) {
      const stopId = draftLink.startsWith("stop:") ? draftLink.slice(5) : undefined;
      onUpdatePhoto?.(active.attachment.id, clean, stopId);
    }
    setEditing(false);
  }

  function removeActive() {
    if (!active) return;
    if (active.kind === "photo" && !confirmRemovePhoto) {
      setConfirmRemovePhoto(true);
      return;
    }
    if (active.kind === "code") {
      onRemoveCode?.(active.code.id);
    } else if (!active.flight) {
      onRemovePhoto?.(active.attachment.id);
    }
    setEditing(false);
    setConfirmRemovePhoto(false);
    if (list.length <= 1) onClose();
  }

  const canEditActive = Boolean(
    canEdit &&
      active &&
      (active.kind === "code" ? onUpdateCode : !active.flight && onUpdatePhoto)
  );
  const editDirty = Boolean(
    editing &&
      active &&
      (draftLabel.trim() !== active.label || draftLink !== initialLinkOf(active))
  );

  const dayById = new Map(trip.days.map((d) => [d.id, d]));
  const selectableStops = trip.items.filter((i) => !i.ride && !i.flightPart);
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;

  return (
    <ModalSheet
      open={open}
      onClose={() => {
        if (editing) {
          setEditing(false);
          setConfirmRemovePhoto(false);
          return;
        }
        onClose();
      }}
      title={editing ? "Edit ticket" : active?.label || "Pass"}
      dirty={editDirty}
      done={
        editing ? (
          <button type="button" className="sheet-done" onClick={saveEdit}>
            Save
          </button>
        ) : undefined
      }
      actions={
        !editing && canEditActive ? (
          <button type="button" className="text-action" onClick={startEdit}>
            Edit
          </button>
        ) : undefined
      }
      footer={
        !editing && active?.bookingRef ? (
          <div className="flex w-full items-center justify-between">
            <span className="text-sm text-muted">Booking code</span>
            <BookingCode value={active.bookingRef} />
          </div>
        ) : undefined
      }
    >
      {editing && active ? (
        <div className="space-y-4">
          <div className="slip">
            <Field label="Name">
              <input
                type="text"
                className="sheet-field w-full"
                value={draftLabel}
                onChange={(e) => setDraftLabel(e.target.value)}
                maxLength={120}
              />
            </Field>
            <Field label="For">
              <select
                className="sheet-field w-full"
                value={draftLink}
                onChange={(e) => setDraftLink(e.target.value)}
              >
                <option value="">Whole trip</option>
                {active.kind === "code" && trip.details.flights.length > 0 && (
                  <optgroup label="Flights">
                    {trip.details.flights.map((f) => (
                      <option key={f.id} value={`flight:${f.id}`}>
                        {f.fromCode} → {f.toCode} ({formatDayShortDate(f.date)})
                      </option>
                    ))}
                  </optgroup>
                )}
                {selectableStops.length > 0 && (
                  <optgroup label="Stops">
                    {selectableStops.map((s) => {
                      const d = dayById.get(s.dayId);
                      return (
                        <option key={s.id} value={`stop:${s.id}`}>
                          {stopName(s)}
                          {d ? ` · ${formatDayShortDate(d.date)}` : ""}
                        </option>
                      );
                    })}
                  </optgroup>
                )}
              </select>
            </Field>
          </div>
          {confirmRemovePhoto ? (
            <div className="slip space-y-2 py-3">
              <p className="text-sm text-muted">Remove this photo? This can’t be undone.</p>
              <div className="flex gap-3">
                <button
                  type="button"
                  className="text-action text-danger"
                  onClick={removeActive}
                >
                  Remove photo
                </button>
                <button
                  type="button"
                  className="text-action"
                  onClick={() => setConfirmRemovePhoto(false)}
                >
                  Keep
                </button>
              </div>
            </div>
          ) : (
            <div className="slip">
              <button
                type="button"
                className="sheet-row sheet-remove"
                onClick={removeActive}
              >
                Remove ticket
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="pass-view">
          <div
            ref={trackRef}
            className="pass-track"
            onScroll={(e) => {
              const el = e.currentTarget;
              if (!el.clientWidth) return;
              const next = Math.round(el.scrollLeft / el.clientWidth);
              if (next !== index && next >= 0 && next < list.length) setIndex(next);
            }}
          >
            {list.map((pass) => {
              const sub = ticketStopMeta(pass);
              if (pass.kind === "code") {
                return (
                  <div key={pass.id} className="pass-slide">
                    <PassCode code={pass.code} subtitle={sub || undefined} />
                  </div>
                );
              }
              const state = urls[pass.id] ?? "loading";
              return (
                <div key={pass.id} className="pass-slide">
                  <div className="pass-photo-frame">
                    {state === "loading" ? (
                      <Dots />
                    ) : state ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={state} alt={pass.label} />
                    ) : (
                      <div className="pass-missing">
                        <p>
                          {offline
                            ? "Not on this phone yet. Connect to the internet to load it."
                            : "This photo couldn’t load."}
                        </p>
                        {!offline && (
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => void retryPhoto(pass)}
                          >
                            Try again
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {list.length > 1 && (
            <div className="pips" role="group" aria-label="Passes">
              {list.map((p, i) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={i === clampedIndex}
                  aria-label={`Pass ${i + 1} of ${list.length}`}
                  onClick={() => {
                    setIndex(i);
                    const track = trackRef.current;
                    if (track) {
                      track.scrollTo({
                        left: i * track.clientWidth,
                        behavior: calm() ? "instant" : "smooth",
                      });
                    }
                  }}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </ModalSheet>
  );
}
