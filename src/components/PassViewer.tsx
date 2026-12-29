"use client";

import { ChevronRight } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Dots } from "@/components/Dots";
import { Field } from "@/components/Field";
import { BookingCode } from "@/components/BookingCode";
import { Lock } from "@/components/icons";
import { ModalSheet } from "@/components/ModalSheet";
import { CodeCard, CodeHint } from "@/components/PassCode";
import { PassUnlock } from "@/components/PassUnlock";
import { PlaceIcon } from "@/components/PlaceIcon";
import { tintStyle } from "@/components/WalletCards";
import { useCanEdit } from "@/lib/can-edit";
import { liftInto } from "@/lib/card-lift";
import { stopName } from "@/lib/day-route";
import { getTripImageDataUrl } from "@/lib/image-store";
import { calm } from "@/lib/motion";
import {
  getCachedPassKeys,
  subscribePassKeyChanges,
  unsealPassCode,
} from "@/lib/pass-lock";
import type { PassTicket } from "@/lib/passes";
import { formatDayShortDate } from "@/lib/trip-helpers";
import { useCardLook } from "@/lib/use-card-look";
import { useWakeLock } from "@/lib/use-wake-lock";
import { passFacts, ticketArt, ticketSeason, ticketTitle, type PassFact } from "@/lib/wallet";
import type { SavedPassCode, Trip } from "@/types/trip";

type DecodedState =
  | { status: "plain"; code: SavedPassCode }
  | { status: "unlocked"; code: SavedPassCode }
  | { status: "locked" }
  | { status: "older_lock" }
  | { status: "damaged" };

/** One open pass: its name, what gets scanned, and the facts under it */
function PassPage({ pass, focusing, onOpen, children }: {
  pass: PassTicket;
  focusing?: boolean;
  onOpen: (what: NonNullable<PassFact["opens"]>) => void;
  children: ReactNode;
}) {
  const { art, tint } = useCardLook()(ticketArt(pass));
  const title = ticketTitle(pass);
  return (
    <article className="pass-slide" style={tintStyle(tint)} data-focusing={focusing ? "true" : undefined} aria-label={title}>
      <header className="pass-name">
        <PlaceIcon art={art} />
        <div>
          <h3>{title}</h3>
          {pass.label !== title && <p>{pass.label}</p>}
        </div>
      </header>
      <div className="pass-main">{children}</div>
      <dl className="pass-facts">
        {passFacts(pass).map(({ label, value, code, opens }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {code ? (
                <BookingCode value={value} />
              ) : opens ? (
                <button type="button" className="pass-opens" onClick={() => onOpen(opens)}>
                  <span>{value}</span>
                  <ChevronRight aria-hidden="true" />
                </button>
              ) : (
                <span>{value}</span>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

interface PassViewerProps {
  open: boolean;
  trip: Trip;
  passes: PassTicket[];
  initialIndex: number;
  onClose: () => void;
  onOpenStop: (stopId: string) => void;
  onOpenFlight: (flightId: string) => void;
  onUnlocked: (key: CryptoKey, persisted: boolean) => void;
  onUpdateCode?: (codeId: string, patch: { label: string; stopId?: string; flightId?: string }) => void;
  onRemoveCode?: (codeId: string) => void;
  onUpdatePhoto?: (photoId: string, label: string, stopId?: string) => void;
  onRemovePhoto?: (photoId: string) => void;
  onUpdateFlightPhoto?: (flightId: string, photoId: string, label: string) => void;
  onRemoveFlightPhoto?: (flightId: string, photoId: string) => void;
}

export function PassViewer({
  open,
  trip,
  passes,
  initialIndex,
  onClose,
  onOpenStop,
  onOpenFlight,
  onUnlocked,
  onUpdateCode,
  onRemoveCode,
  onUpdatePhoto,
  onRemovePhoto,
  onUpdateFlightPhoto,
  onRemoveFlightPhoto,
}: PassViewerProps) {
  useWakeLock(open);
  const canEdit = useCanEdit();
  const trackRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(initialIndex);
  const [editing, setEditing] = useState(false);
  /** The pass the friends climb up on: the one tapped, until it's swiped away or edited */
  const [climbId, setClimbId] = useState<string | null>(null);
  const [confirmRemovePhoto, setConfirmRemovePhoto] = useState(false);
  const [draftLabel, setDraftLabel] = useState("");
  const [draftLink, setDraftLink] = useState("");
  const [onlineTick, setOnlineTick] = useState(0);
  const [keyTick, setKeyTick] = useState(0);
  const [unlockFocused, setUnlockFocused] = useState(false);
  // Decoded codes live strictly in React memory, never in trip state or storage
  const [decodedMap, setDecodedMap] = useState<Record<string, DecodedState>>({});

  // Keep last passes while sheet slides out
  const [shown, setShown] = useState<PassTicket[]>(passes);
  if (open && passes.length > 0 && passes !== shown) setShown(passes);
  const list = open ? passes : shown;
  const clampedIndex = Math.max(0, Math.min(index, Math.max(0, list.length - 1)));
  const active = list[clampedIndex];

  // Clear decoded memory immediately when locked from any tab or closed
  useEffect(() => {
    return subscribePassKeyChanges(() => {
      setDecodedMap({});
      setKeyTick((n) => n + 1);
    });
  }, []);

  useEffect(() => {
    if (!open) setDecodedMap({});
  }, [open]);

  // Reset only when opening a new pass session
  const wasOpen = useRef(false);
  useEffect(() => {
    const justOpened = open && !wasOpen.current;
    wasOpen.current = open;
    if (!open) {
      setEditing(false);
      setConfirmRemovePhoto(false);
      setUnlockFocused(false);
      return;
    }
    if (justOpened) {
      const start = Math.max(0, Math.min(initialIndex, Math.max(0, passes.length - 1)));
      setIndex(start);
      setClimbId(passes[start]?.id ?? null);
      setEditing(false);
      setConfirmRemovePhoto(false);
      requestAnimationFrame(() => {
        const track = trackRef.current;
        if (!track) return;
        track.scrollTo({ left: start * track.clientWidth, behavior: "instant" });
        const panel = track.closest<HTMLElement>(".popup");
        if (panel) liftInto(panel);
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
    // Not when the index changes: that's a swipe under way, and this would cut it short
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing, list.length]);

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

  // Decrypt sealed codes using any keys already cached on this device
  useEffect(() => {
    if (!open) return;
    const codePasses = list.filter(
      (p): p is Extract<PassTicket, { kind: "code" }> => p.kind === "code"
    );
    if (!codePasses.length) return;
    let cancelled = false;
    void (async () => {
      const neededIds = [
        trip.passLock?.id ?? "",
        ...codePasses.map((p) => p.code.sealed?.lockId ?? ""),
      ].filter(Boolean);
      const keys = await getCachedPassKeys(neededIds);
      const next: Record<string, DecodedState> = {};
      for (const pass of codePasses) {
        if (!pass.code.sealed) {
          next[pass.id] = { status: "plain", code: pass.code };
          continue;
        }
        const lockId = pass.code.sealed.lockId;
        const key = keys.get(lockId);
        if (!key) {
          next[pass.id] =
            trip.passLock && lockId !== trip.passLock.id
              ? { status: "older_lock" }
              : { status: "locked" };
          continue;
        }
        const res = await unsealPassCode(pass.code, key);
        if (res.ok) next[pass.id] = { status: "unlocked", code: res.code };
        else next[pass.id] = { status: "damaged" };
      }
      if (!cancelled) setDecodedMap(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, list, trip.passLock, keyTick]);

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
    } else if (active.flight) {
      onUpdateFlightPhoto?.(active.flight.id, active.attachment.id, clean);
    } else {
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
    } else if (active.flight) {
      onRemoveFlightPhoto?.(active.flight.id, active.attachment.id);
    } else {
      onRemovePhoto?.(active.attachment.id);
    }
    setEditing(false);
    setConfirmRemovePhoto(false);
    if (list.length <= 1) onClose();
  }

  const activeDecoded = active?.kind === "code" ? decodedMap[active.id] : undefined;
  const activeIsLocked = Boolean(
    active?.kind === "code" &&
      active.code.sealed &&
      activeDecoded?.status !== "unlocked"
  );

  // Hide Edit while locked
  const canEditActive = Boolean(
    canEdit &&
      active &&
      !activeIsLocked &&
      (active.kind === "code"
        ? onUpdateCode
        : active.flight
          ? onUpdateFlightPhoto || onRemoveFlightPhoto
          : onUpdatePhoto)
  );
  const editDirty = Boolean(
    editing &&
      active &&
      (draftLabel.trim() !== active.label || draftLink !== initialLinkOf(active))
  );

  const pipsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (editing) setClimbId(null);
  }, [editing]);

  function openFact(what: NonNullable<PassFact["opens"]>) {
    if ("stop" in what) onOpenStop(what.stop);
    else onOpenFlight(what.flight);
  }

  function goTo(i: number) {
    const track = trackRef.current;
    track?.scrollTo({ left: i * track.clientWidth, behavior: calm() ? "instant" : "smooth" });
  }
  // With a keyboard, the arrows turn the passes
  useEffect(() => {
    if (!open || editing) return;
    const turn = (e: KeyboardEvent) => {
      const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!by || (e.target as Element).closest?.("input, select, textarea")) return;
      e.preventDefault();
      goTo(Math.max(0, Math.min(list.length - 1, clampedIndex + by)));
    };
    document.addEventListener("keydown", turn);
    return () => document.removeEventListener("keydown", turn);
  }, [open, editing, clampedIndex, list.length]);

  const look = useCardLook();
  // Up to four others wait at the bottom edge, one of each colour so every edge shows
  const colours = new Set(active && [look(ticketArt(active)).tint.bg]);
  const waiting = list
    .filter((p) => {
      const { bg } = look(ticketArt(p)).tint;
      return !colours.has(bg) && colours.add(bg);
    })
    .slice(0, 4);

  const dayById = new Map(trip.days.map((d) => [d.id, d]));
  const selectableStops = trip.items.filter((i) => !i.ride && !i.flightPart);
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      onBack={
        editing
          ? () => {
              setEditing(false);
              setConfirmRemovePhoto(false);
            }
          : undefined
      }
      title={editing ? "Edit ticket" : active?.label || "Pass"}
      tint={!editing && active ? look(ticketArt(active)).tint : undefined}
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
            {!(active.kind === "photo" && active.flight) && (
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
            )}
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
              // The pill reaches for the next dot before it lets go of the last
              const at = Math.max(0, Math.min(list.length - 1, el.scrollLeft / el.clientWidth));
              const part = at % 1;
              pipsRef.current?.style.setProperty("--from", String(Math.floor(at) + Math.max(0, part * 2 - 1)));
              pipsRef.current?.style.setProperty("--to", String(Math.floor(at) + Math.min(1, part * 2)));
              const next = Math.round(el.scrollLeft / el.clientWidth);
              if (next === index || next < 0 || next >= list.length) return;
              setIndex(next);
              setClimbId(null);
              navigator.vibrate?.(5);
            }}
          >
            {list.map((pass, i) => {
              if (pass.kind === "code") {
                const decoded = decodedMap[pass.id];
                const isCurrent = i === clampedIndex;
                if (!pass.code.sealed) {
                  return (
                    <PassPage key={pass.id} pass={pass} onOpen={openFact}>
                      <CodeCard code={pass.code} front={isCurrent} season={ticketSeason(pass, trip.days[0])} climb={pass.id === climbId} />
                      <CodeHint code={pass.code} />
                    </PassPage>
                  );
                }
                if (decoded?.status === "unlocked") {
                  return (
                    <PassPage key={pass.id} pass={pass} onOpen={openFact}>
                      <CodeCard code={decoded.code} front={isCurrent} season={ticketSeason(pass, trip.days[0])} climb={pass.id === climbId} fresh />
                      <CodeHint code={decoded.code} />
                    </PassPage>
                  );
                }
                const older =
                  decoded?.status === "older_lock" ||
                  Boolean(trip.passLock && pass.code.sealed.lockId !== trip.passLock.id && decoded?.status !== "damaged");
                return (
                  <PassPage key={pass.id} pass={pass} onOpen={openFact} focusing={isCurrent && unlockFocused}>
                      <div className="pass-sealed">
                        {!decoded ? (
                          <div className="pass-locked-placeholder">
                            <Dots />
                          </div>
                        ) : decoded.status === "damaged" ? (
                          <div className="pass-unlock">
                            <Lock className="pass-unlock-icon" aria-hidden="true" />
                            <p className="pass-unlock-meta">
                              This code can’t be opened. Remove it and scan the ticket again.
                            </p>
                            {canEdit && onRemoveCode && (
                              <button
                                type="button"
                                className="text-action text-danger"
                                onClick={() => {
                                  onRemoveCode(pass.code.id);
                                  if (list.length <= 1) onClose();
                                }}
                              >
                                Remove ticket
                              </button>
                            )}
                          </div>
                        ) : older ? (
                          <div className="pass-unlock">
                            <Lock className="pass-unlock-icon" aria-hidden="true" />
                            <p className="pass-unlock-meta">
                              This ticket uses an older passphrase. Open Passes on the phone that added it.
                            </p>
                            {canEdit && onRemoveCode && (
                              <button
                                type="button"
                                className="text-action text-danger"
                                onClick={() => {
                                  onRemoveCode(pass.code.id);
                                  if (list.length <= 1) onClose();
                                }}
                              >
                                Remove ticket
                              </button>
                            )}
                          </div>
                        ) : isCurrent && trip.passLock ? (
                          <PassUnlock
                            tripTitle={trip.title}
                            passLock={trip.passLock}
                            onFocusChange={setUnlockFocused}
                            onUnlocked={(key, persisted) => {
                              setKeyTick((n) => n + 1);
                              onUnlocked(key, persisted);
                            }}
                          />
                        ) : (
                          <div className="pass-locked-placeholder">
                            <Lock className="pass-unlock-icon" aria-hidden="true" />
                            <span>{trip.passLock ? "Locked" : "Pass lock was turned off"}</span>
                            {!trip.passLock && canEdit && onRemoveCode && (
                              <button
                                type="button"
                                className="text-action text-danger"
                                onClick={() => {
                                  onRemoveCode(pass.code.id);
                                  if (list.length <= 1) onClose();
                                }}
                              >
                                Remove ticket
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                  </PassPage>
                );
              }
              const state = urls[pass.id] ?? "loading";
              return (
                <PassPage key={pass.id} pass={pass} onOpen={openFact}>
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
                </PassPage>
              );
            })}
          </div>

          {list.length > 1 && list.length <= 12 && (
            <div ref={pipsRef} className="pips" role="group" aria-label="Passes">
              {list.map((p, i) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={i === clampedIndex}
                  aria-label={`Pass ${i + 1} of ${list.length}`}
                  onClick={() => goTo(i)}
                />
              ))}
            </div>
          )}

          {list.length > 12 && (
            <p className="pass-count">
              {clampedIndex + 1} of {list.length}
            </p>
          )}

          {waiting.length > 0 && (
            <button type="button" className="pass-waiting" aria-label="Show all passes" onClick={onClose}>
              {waiting.map((p) => (
                <span key={p.id} style={tintStyle(look(ticketArt(p)).tint)} />
              ))}
            </button>
          )}
        </div>
      )}
    </ModalSheet>
  );
}
