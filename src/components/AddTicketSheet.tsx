"use client";

import { useEffect, useRef, useState } from "react";
import { CameraScan } from "@/components/CameraScan";
import { Dots } from "@/components/Dots";
import { Field } from "@/components/Field";
import { ModalSheet } from "@/components/ModalSheet";
import { PassCode } from "@/components/PassCode";
import { PassUnlock } from "@/components/PassUnlock";
import { stopName } from "@/lib/day-route";
import { uploadTripImage } from "@/lib/image-store";
import {
  buildVerifiedPassCode,
  bytesToBase64,
  type EncodedCodeDraft,
} from "@/lib/pass-code";
import {
  getCachedPassKeys,
  getPassKey,
  sealPassCode,
  unsealPassCode,
} from "@/lib/pass-lock";
import { scanPassCodesFromFile, type ScannedPassCode } from "@/lib/scan";
import { readPass } from "@/lib/ticket";
import { formatDayShortDate } from "@/lib/trip-helpers";
import type { ImageAttachment, SavedPassCode, Trip } from "@/types/trip";

const MAX_BOOKING_PHOTOS = 40;

type Stage =
  | { kind: "checking_lock" }
  | { kind: "unlock" }
  | { kind: "pick" }
  | { kind: "camera" }
  | { kind: "reading" }
  | { kind: "choose"; codes: ScannedPassCode[]; file?: File }
  | { kind: "preview"; draft: EncodedCodeDraft; rawText: string; file?: File }
  | { kind: "unlock_before_save"; draft: EncodedCodeDraft; rawText: string; file?: File }
  | { kind: "duplicate"; existing: SavedPassCode }
  | { kind: "fallback"; message: string; file?: File };

interface AddTicketSheetProps {
  open: boolean;
  trip: Trip;
  firebaseUid: string | null;
  currentUserId: string;
  /** Pre-selected stop when opened from a stop's sheet */
  initialStopId?: string;
  /** Skips the first choice: the camera, or a picture already picked */
  start?: "camera" | File;
  onClose: () => void;
  onUnlocked: (key: CryptoKey, persisted: boolean) => void;
  onSaveCode: (code: SavedPassCode) => "added" | "limit" | "lock_changed";
  onSavePhoto: (photo: ImageAttachment) => number;
  onSaveFlightPhoto?: (flightId: string, photo: ImageAttachment) => number;
  onOpenExisting: (code: SavedPassCode) => void;
}

export function AddTicketSheet({
  open,
  trip,
  firebaseUid,
  currentUserId,
  initialStopId,
  start,
  onClose,
  onUnlocked,
  onSaveCode,
  onSavePhoto,
  onSaveFlightPhoto,
  onOpenExisting,
}: AddTicketSheetProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const photoOnlyRef = useRef<HTMLInputElement>(null);
  const sessionRef = useRef(0);
  const savingCodeRef = useRef(false);
  const wasOpen = useRef(false);
  const handleFileRef = useRef<(file: File) => Promise<void>>(async () => {});

  const [stage, setStage] = useState<Stage>({ kind: "pick" });
  const [hasCamera, setHasCamera] = useState(false);
  const [canPaste, setCanPaste] = useState(false);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [savingCode, setSavingCode] = useState(false);
  const [label, setLabel] = useState("");
  const [link, setLink] = useState("");
  const labelRef = useRef("");
  const linkRef = useRef("");
  const updateLabel = (next: string) => {
    labelRef.current = next;
    setLabel(next);
  };
  const updateLink = (next: string) => {
    linkRef.current = next;
    setLink(next);
  };

  function begin() {
    if (start instanceof File) void handleFileRef.current(start);
    else setStage({ kind: start ?? "pick" });
  }

  // Initialize only when the sheet opens, so live teammate edits never discard a scan
  useEffect(() => {
    const justOpened = open && !wasOpen.current;
    wasOpen.current = open;
    if (!open) {
      sessionRef.current++;
      savingCodeRef.current = false;
      return;
    }
    if (!justOpened) return;
    sessionRef.current++;
    savingCodeRef.current = false;
    const session = sessionRef.current;
    setSavingPhoto(false);
    setSavingCode(false);
    setHasCamera(Boolean(navigator.mediaDevices?.getUserMedia));
    setCanPaste(Boolean(navigator.clipboard?.read));
    const stop = initialStopId ? trip.items.find((i) => i.id === initialStopId) : undefined;
    updateLabel(stop ? stopName(stop) : "Ticket");
    updateLink(stop ? `stop:${stop.id}` : "");

    if (trip.passLock) {
      // Show Dots briefly until IDB key check finishes (prevents flashing unlock form)
      setStage({ kind: "checking_lock" });
      void getPassKey(trip.passLock.id).then((key) => {
        if (sessionRef.current !== session) return;
        if (key) begin();
        else setStage({ kind: "unlock" });
      });
    } else {
      begin();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialStopId]);

  // If the pass lock disappears while on an unlock screen, advance cleanly
  useEffect(() => {
    if (!open || trip.passLock) return;
    if (stage.kind === "unlock" || stage.kind === "checking_lock") {
      setStage({ kind: "pick" });
    } else if (stage.kind === "unlock_before_save") {
      setStage({ kind: "preview", draft: stage.draft, rawText: stage.rawText, file: stage.file });
    }
  }, [open, trip.passLock, stage]);

  // Listen for document paste while on the pick screen so focus inside the sheet isn't required
  useEffect(() => {
    if (!open || stage.kind !== "pick") return;
    const onPaste = (e: ClipboardEvent) => {
      const item = Array.from(e.clipboardData?.items ?? []).find((i) =>
        i.type.startsWith("image/")
      );
      const file = item?.getAsFile();
      if (file) {
        e.preventDefault();
        void handleFileRef.current(file);
      }
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [open, stage.kind]);

  function nameOfLink(to: string): string {
    const id = to.slice(to.indexOf(":") + 1);
    const stop = to.startsWith("stop:") ? trip.items.find((i) => i.id === id) : undefined;
    const flight = to.startsWith("flight:") ? trip.details.flights.find((f) => f.id === id) : undefined;
    return stop ? stopName(stop) : flight ? `${flight.fromCode} → ${flight.toCode}` : "Ticket";
  }

  async function findDuplicate(format: string, dataB64: string): Promise<SavedPassCode | undefined> {
    const existingList = trip.details?.savedCodes ?? [];
    const keys = await getCachedPassKeys(
      existingList.map((c) => c.sealed?.lockId ?? "").filter(Boolean)
    );
    for (const c of existingList) {
      if (c.format !== format) continue;
      if (!c.sealed) {
        if (c.data === dataB64) return c;
        continue;
      }
      const key = keys.get(c.sealed.lockId);
      if (!key) continue;
      const opened = await unsealPassCode(c, key);
      if (opened.ok && opened.code.data === dataB64) return c;
    }
    return undefined;
  }

  async function processScannedCode(code: ScannedPassCode, file?: File) {
    const session = sessionRef.current;
    setStage({ kind: "reading" });
    const dataB64 = bytesToBase64(code.bytes);
    const existing = await findDuplicate(code.format, dataB64);
    if (sessionRef.current !== session) return;
    if (existing) {
      setStage({ kind: "duplicate", existing });
      return;
    }

    const draft = await buildVerifiedPassCode(code.format, code.bytes, undefined, {
      hasECI: code.hasECI,
      contentType: code.contentType,
      symbologyIdentifier: code.symbologyIdentifier,
    }).catch(() => null);
    if (sessionRef.current !== session) return;

    if (!draft) {
      setStage({
        kind: "fallback",
        message: "This code can’t be redrawn. Save the photo instead.",
        file,
      });
      return;
    }

    let nextLabel = labelRef.current || "Ticket";
    let nextLink = linkRef.current;
    if (!initialStopId && code.text) {
      const parsed = readPass(code.text, trip.startDate);
      const first = parsed[0];
      const flights = trip.details?.flights ?? [];
      const matched = first
        ? flights.find(
            (f) =>
              (!first.date || f.date === first.date) &&
              ((first.fromCode &&
                first.toCode &&
                f.fromCode.toUpperCase() === first.fromCode.toUpperCase() &&
                f.toCode.toUpperCase() === first.toCode.toUpperCase()) ||
                (first.flightNumber &&
                  f.flightNumber.replace(/\s+/g, "").toUpperCase() ===
                    first.flightNumber.replace(/\s+/g, "").toUpperCase()))
          )
        : undefined;
      if (matched) {
        nextLabel = `${matched.fromCode} → ${matched.toCode}`;
        nextLink = `flight:${matched.id}`;
      }
    }
    updateLabel(nextLabel);
    updateLink(nextLink);
    setStage({ kind: "preview", draft, rawText: code.text, file });
  }

  async function handleFile(file: File) {
    const session = sessionRef.current;
    setStage({ kind: "reading" });
    const found = await scanPassCodesFromFile(file).catch(() => []);
    if (sessionRef.current !== session) return;
    const imageFile = file.type.startsWith("image/") ? file : undefined;
    if (found.length === 0) {
      setStage({
        kind: "fallback",
        message: "No code found. Try a closer, sharper picture.",
        file: imageFile,
      });
      return;
    }
    if (found.length === 1) {
      await processScannedCode(found[0], imageFile);
      return;
    }
    setStage({ kind: "choose", codes: found, file: imageFile });
  }
  handleFileRef.current = handleFile;

  async function handlePasteClick() {
    const session = sessionRef.current;
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith("image/"));
        if (imgType) {
          const blob = await item.getType(imgType);
          const file = new File([blob], "ticket.png", { type: imgType });
          if (sessionRef.current === session) await handleFile(file);
          return;
        }
      }
      if (sessionRef.current === session) {
        setStage({ kind: "fallback", message: "No picture found on the clipboard." });
      }
    } catch {
      if (sessionRef.current === session) {
        setStage({ kind: "fallback", message: "Couldn’t read the clipboard. Choose a photo instead." });
      }
    }
  }

  async function saveAsPhoto(file: File) {
    if (savingPhoto) return;
    if ((trip.details?.bookingScreenshots?.length ?? 0) >= MAX_BOOKING_PHOTOS) {
      setStage({
        kind: "fallback",
        message: `You can keep up to ${MAX_BOOKING_PHOTOS} booking photos in a trip.`,
      });
      return;
    }
    const session = sessionRef.current;
    setSavingPhoto(true);
    try {
      const attachToFlight =
        stage.kind === "preview" && link.startsWith("flight:") && Boolean(onSaveFlightPhoto);
      const flightId = attachToFlight ? link.slice(7) : undefined;
      const stopId = link.startsWith("stop:") ? link.slice(5) : initialStopId;
      const att = await uploadTripImage({
        tripId: trip.id,
        firebaseUid,
        file,
        label: label.trim() || undefined,
        uploadedBy: currentUserId,
        kind: "pass",
        ...(flightId ? {} : { stopId }),
      });
      if (sessionRef.current !== session) return;
      const added = flightId ? onSaveFlightPhoto!(flightId, att) : onSavePhoto(att);
      if (added > 0) {
        onClose();
      } else {
        setStage({
          kind: "fallback",
          message: `You can keep up to ${MAX_BOOKING_PHOTOS} booking photos in a trip.`,
        });
      }
    } catch {
      if (sessionRef.current === session) {
        setStage({ kind: "fallback", message: "That photo couldn’t be saved. Try JPG, PNG or WebP." });
      }
    } finally {
      if (sessionRef.current === session) setSavingPhoto(false);
    }
  }

  async function confirmSaveCode() {
    if (stage.kind !== "preview" || savingCodeRef.current) return;
    savingCodeRef.current = true;
    const session = sessionRef.current;
    const stopId = link.startsWith("stop:") ? link.slice(5) : undefined;
    const flightId = link.startsWith("flight:") ? link.slice(7) : undefined;
    const baseCode: SavedPassCode = {
      id: `code-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: label.trim().slice(0, 120) || "Ticket",
      format: stage.draft.format,
      data: stage.draft.data,
      modules: stage.draft.modules,
      width: stage.draft.width,
      height: stage.draft.height,
      ...(stopId ? { stopId } : {}),
      ...(flightId ? { flightId } : {}),
      addedBy: currentUserId,
      addedAt: new Date().toISOString(),
    };

    try {
      let toSave = baseCode;
      if (trip.passLock) {
        const lock = trip.passLock;
        const key = await getPassKey(lock.id);
        if (sessionRef.current !== session) return;
        if (!key) {
          setStage({
            kind: "unlock_before_save",
            draft: stage.draft,
            rawText: stage.rawText,
            file: stage.file,
          });
          return;
        }
        setSavingCode(true);
        try {
          toSave = await sealPassCode(baseCode, lock.id, key);
        } catch {
          if (sessionRef.current === session) {
            setStage({
              kind: "fallback",
              message: "This code couldn’t be locked. Save the photo instead.",
              file: stage.file,
            });
          }
          return;
        }
        if (sessionRef.current !== session) return;
      }

      const outcome = onSaveCode(toSave);
      if (outcome === "added") {
        onClose();
      } else if (outcome === "lock_changed") {
        setStage({
          kind: "unlock_before_save",
          draft: stage.draft,
          rawText: stage.rawText,
          file: stage.file,
        });
      }
    } finally {
      savingCodeRef.current = false;
      if (sessionRef.current === session) setSavingCode(false);
    }
  }

  const dayById = new Map(trip.days.map((d) => [d.id, d]));
  const selectableStops = trip.items.filter((i) => !i.ride && !i.flightPart);
  const flightMismatch = (() => {
    if (stage.kind !== "preview" || !link.startsWith("flight:") || !stage.rawText) return null;
    const target = trip.details.flights.find((f) => f.id === link.slice(7));
    const parsed = readPass(stage.rawText, trip.startDate)[0];
    if (!target || !parsed) return null;
    const sameRoute =
      Boolean(parsed.fromCode && parsed.toCode) &&
      parsed.fromCode!.toUpperCase() === target.fromCode.toUpperCase() &&
      parsed.toCode!.toUpperCase() === target.toCode.toUpperCase();
    const sameNumber =
      Boolean(parsed.flightNumber && target.flightNumber) &&
      parsed.flightNumber!.replace(/\s+/g, "").toUpperCase() ===
        target.flightNumber.replace(/\s+/g, "").toUpperCase();
    if (sameRoute || sameNumber) return null;
    return parsed.fromCode && parsed.toCode
      ? `${parsed.fromCode} → ${parsed.toCode}`
      : parsed.flightNumber ?? "another flight";
  })();

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title="Add ticket"
      dirty={stage.kind === "preview" || stage.kind === "unlock_before_save"}
      done={
        stage.kind === "preview" ? (
          <button
            type="button"
            className="sheet-done"
            disabled={savingCode}
            onClick={() => void confirmSaveCode()}
          >
            {savingCode ? (
              <>
                <Dots />
                <span className="sr-only">Saving</span>
              </>
            ) : (
              "Save"
            )}
          </button>
        ) : undefined
      }
    >
      <input
        ref={fileRef}
        type="file"
        accept="image/*,application/pdf"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void handleFile(f);
        }}
      />
      <input
        ref={photoOnlyRef}
        type="file"
        accept="image/*"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void saveAsPhoto(f);
        }}
      />

      {stage.kind === "checking_lock" && (
        <div className="flex items-center justify-center py-10" aria-label="Checking pass lock">
          <Dots />
        </div>
      )}

      {stage.kind === "unlock" && trip.passLock && (
        <div className="flex justify-center py-4">
          <PassUnlock
            tripTitle={trip.title}
            passLock={trip.passLock}
            onUnlocked={(key, persisted) => {
              onUnlocked(key, persisted);
              begin();
            }}
          />
        </div>
      )}

      {stage.kind === "unlock_before_save" && trip.passLock && (
        <div className="flex flex-col items-center gap-3 py-4">
          <p className="pass-lock-note text-center">
            The pass lock changed. Enter the new passphrase to save this ticket.
          </p>
          <PassUnlock
            tripTitle={trip.title}
            passLock={trip.passLock}
            onUnlocked={(key, persisted) => {
              onUnlocked(key, persisted);
              setStage({
                kind: "preview",
                draft: stage.draft,
                rawText: stage.rawText,
                file: stage.file,
              });
            }}
          />
        </div>
      )}

      {stage.kind === "pick" && (
        <div className="space-y-3">
          <div className="slip">
            {hasCamera && (
              <button
                type="button"
                className="sheet-row"
                onClick={() => setStage({ kind: "camera" })}
              >
                <span>Scan code</span>
              </button>
            )}
            <button
              type="button"
              className="sheet-row"
              onClick={() => fileRef.current?.click()}
            >
              <span>Choose photo or PDF</span>
            </button>
            {canPaste && (
              <button
                type="button"
                className="sheet-row"
                onClick={() => void handlePasteClick()}
              >
                <span>Paste picture</span>
              </button>
            )}
          </div>
        </div>
      )}

      {stage.kind === "camera" && (
        <CameraScan
          active={open && stage.kind === "camera"}
          onDetected={(codes) => {
            if (codes.length === 1) void processScannedCode(codes[0]);
            else setStage({ kind: "choose", codes });
          }}
          onFallbackPhoto={() => {
            setStage({ kind: "pick" });
            fileRef.current?.click();
          }}
        />
      )}

      {stage.kind === "reading" && (
        <div className="flex flex-col items-center justify-center gap-3 py-10">
          <Dots />
          <p className="text-sm text-muted">Reading code</p>
        </div>
      )}

      {stage.kind === "choose" && (
        <div className="space-y-3">
          <p className="text-sm text-muted">Choose a code</p>
          <div className="slip">
            {stage.codes.map((c, i) => {
              const kind = c.format === "QRCode" ? "QR code" : "Barcode";
              return (
                <button
                  key={`${c.format}-${i}`}
                  type="button"
                  className="sheet-row"
                  onClick={() => void processScannedCode(c, stage.file)}
                >
                  <span>
                    {kind} {i + 1}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {stage.kind === "duplicate" && (
        <div className="space-y-4 py-4 text-center">
          <p className="text-sm text-muted">Already in Passes</p>
          <button
            type="button"
            className="primary"
            onClick={() => {
              onClose();
              onOpenExisting(stage.existing);
            }}
          >
            Open {stage.existing.label}
          </button>
        </div>
      )}

      {stage.kind === "fallback" && (
        <div className="space-y-4 py-4 text-center">
          <p className="text-sm text-muted">{stage.message}</p>
          {trip.passLock && (
            <p className="pass-lock-note">Photos aren’t locked.</p>
          )}
          <div className="flex flex-wrap justify-center gap-2">
            {stage.file ? (
              <button
                type="button"
                className="primary"
                disabled={savingPhoto}
                onClick={() => void saveAsPhoto(stage.file!)}
              >
                {savingPhoto ? "Saving…" : "Save as photo"}
              </button>
            ) : (
              <button
                type="button"
                className="primary"
                disabled={savingPhoto}
                onClick={() => photoOnlyRef.current?.click()}
              >
                {savingPhoto ? "Saving…" : "Choose a photo instead"}
              </button>
            )}
            <button
              type="button"
              className="secondary"
              onClick={() => setStage({ kind: "pick" })}
            >
              Try again
            </button>
          </div>
        </div>
      )}

      {stage.kind === "preview" && (
        <div className="space-y-4">
          <div className="flex justify-center">
            <PassCode
              code={{
                label: label.trim() || "Ticket",
                format: stage.draft.format,
                modules: stage.draft.modules,
                width: stage.draft.width,
                height: stage.draft.height,
              }}
            />
          </div>

          <div className="slip">
            <Field label="Name">
              <input
                type="text"
                className="sheet-field w-full"
                value={label}
                onChange={(e) => updateLabel(e.target.value)}
                maxLength={120}
              />
            </Field>
            <Field label="For">
              <select
                className="sheet-field w-full"
                value={link}
                onChange={(e) => {
                  const named = nameOfLink(e.target.value);
                  // A name nobody typed follows what the ticket is for
                  if (!labelRef.current.trim() || labelRef.current === "Ticket" || labelRef.current === nameOfLink(linkRef.current)) {
                    updateLabel(named);
                  }
                  updateLink(e.target.value);
                }}
              >
                <option value="">Whole trip</option>
                {trip.details.flights.length > 0 && (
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

          {flightMismatch && (
            <p className="pass-lock-note" role="status">
              This code looks like it’s for {flightMismatch}.
            </p>
          )}

          {stage.draft.dense && (
            <div className="space-y-1 text-sm text-muted">
              <div className="flex items-center justify-between gap-2">
                <span>This code is dense on small screens.</span>
                <button
                  type="button"
                  className="text-action"
                  disabled={savingPhoto}
                  onClick={() =>
                    stage.file ? void saveAsPhoto(stage.file) : photoOnlyRef.current?.click()
                  }
                >
                  {stage.file ? "Save as photo" : "Choose a photo instead"}
                </button>
              </div>
              {trip.passLock && (
                <p className="pass-lock-note">Photos aren’t locked.</p>
              )}
            </div>
          )}

          <p className="text-xs text-muted">
            If this code changes in its own app, use that app at the gate.
          </p>
        </div>
      )}
    </ModalSheet>
  );
}
