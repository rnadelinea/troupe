"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Globe, ZoomIn } from "lucide-react";
import { Dots } from "@/components/Dots";
import { Download, ImagePlus, Search, Trash2 } from "@/components/icons";
import {
  deleteTripImage,
  getTripImageDataUrl,
  importInternetPhotoToTrip,
  searchInternetPhotosClient,
  uploadTripImage,
  type InternetPhotoCandidate,
} from "@/lib/image-store";
import { isPdf, pdfPictures, ScanError } from "@/lib/scan";
import { Field } from "@/components/Field";
import { useCanEdit } from "@/lib/can-edit";
import type { PhotoChange } from "@/lib/edits/attachments";
import { useDraftField } from "@/lib/use-draft";
import { ModalSheet } from "@/components/ModalSheet";
import { IconButton } from "@/components/Shell";
import { StayBookingCard, StayBookingFacts } from "@/components/StayBookingCard";
import type { StayBooking } from "@/lib/stay-reader";
import type { ImageAttachment } from "@/types/trip";

interface ImageAttachmentsPanelProps {
  tripId: string;
  firebaseUid: string | null;
  currentUserId: string;
  attachments: ImageAttachment[];
  onChange: (edit: PhotoChange) => number;
  /** The pictures just saved, at full size */
  onAdded?: (files: File[], ids: string[]) => void;
  uploadButtonLabel?: string;
  /** Enables 1-tap "Fetch from Internet" photo search pre-filled with this query */
  searchQuery?: string;
  searchCity?: string;
  enableWebSearch?: boolean;
  compact?: boolean;
  maxImages?: number;
  kind?: "photo" | "pass";
  /** Also takes PDFs, saving each page as a picture */
  acceptPdf?: boolean;
  /** A PDF confirmed a hotel stay. The ids are its saved pages */
  onStay?: (stay: StayBooking, ids: string[]) => void;
}

export function ImageAttachmentsPanel({
  tripId,
  firebaseUid,
  currentUserId,
  attachments,
  onChange,
  onAdded,
  uploadButtonLabel = "Upload",
  searchQuery,
  searchCity,
  enableWebSearch = false,
  compact = false,
  maxImages = 12,
  kind = "photo",
  acceptPdf = false,
  onStay,
}: ImageAttachmentsPanelProps) {
  const canEdit = useCanEdit();
  const fileInputRef = useRef<HTMLInputElement>(null);


  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resolvedUrls, setResolvedUrls] = useState<Record<string, string | null>>({});
  const resolved = useRef(resolvedUrls);
  resolved.current = resolvedUrls;
  const [previewId, setPreviewId] = useState<string | null>(null);
  const lightboxImg = attachments.find((a) => a.id === previewId);
  const [label, setLabel, renamed, resetLabel] = useDraftField(lightboxImg?.id, lightboxImg?.label ?? "");

  // Internet photo search state
  const [webSearchOpen, setWebSearchOpen] = useState(false);
  const [webQuery, setWebQuery] = useState(searchQuery ?? "");
  const [webSearching, setWebSearching] = useState(false);
  const [webResults, setWebResults] = useState<InternetPhotoCandidate[]>([]);
  const [importingId, setImportingId] = useState<string | null>(null);
  const saving = uploading || Boolean(importingId);
  /** Those not drawn as a ticket */
  const pictures = compact ? attachments : attachments.filter((a) => !a.booking);
  const canAdd = canEdit && attachments.length < maxImages;
  const search = useRef(0);

  useLayoutEffect(() => {
    setWebQuery(searchQuery ?? "");
    setWebResults([]);
    setWebSearching(false);
    return () => { search.current++; };
  }, [searchQuery, searchCity, tripId]);

  // Lazily resolve thumbnails from memory / IndexedDB / Firestore subcollection
  useEffect(() => {
    let cancelled = false;

    async function loadMissing() {
      for (const att of attachments) {
        if (cancelled) return;
        if (resolved.current[att.id]) continue;
        const url = await getTripImageDataUrl(
          tripId,
          att.id,
          att.localDataUrl,
          att.cloud
        ).catch(() => null);
        if (!cancelled) {
          setResolvedUrls((prev) =>
            prev[att.id] || prev[att.id] === url ? prev : { ...prev, [att.id]: url }
          );
        }
      }
    }

    if (attachments.length > 0) {
      void loadMissing();
    }

    return () => {
      cancelled = true;
    };
    // Not again after each one arrives, which would ask for the next one twice
  }, [attachments, tripId]);

  async function retry(att: ImageAttachment) {
    setResolvedUrls((prev) => {
      const copy = { ...prev };
      delete copy[att.id];
      return copy;
    });
    const url = await getTripImageDataUrl(tripId, att.id, att.localDataUrl, att.cloud, true).catch(() => null);
    setResolvedUrls((prev) => ({ ...prev, [att.id]: url }));
  }

  async function processFiles(files: File[]) {
    if (!files.length || !canAdd || saving) return;
    setUploading(true);
    setErrorMsg(null);

    try {
      const remaining = Math.max(0, maxImages - attachments.length);
      const newlyUploaded: ImageAttachment[] = [];
      const saved: File[] = [];
      let failed = 0;
      let problem = "";
      const pictures: File[] = [];
      const stays: Array<{ stay: StayBooking; pictures: File[] }> = [];
      for (const file of files) {
        if (!acceptPdf || !isPdf(file)) {
          pictures.push(file);
          continue;
        }
        try {
          const pdf = await pdfPictures(file);
          pictures.push(...pdf.pictures);
          if (pdf.stay) stays.push({ stay: pdf.stay, pictures: pdf.pictures });
          if (pdf.left) problem = `Only the first ${pdf.pictures.length} pages of that PDF were added.`;
        } catch (e) {
          problem = e instanceof ScanError ? e.message : "Couldn’t read that PDF. Check your connection and try again.";
        }
      }
      for (const file of pictures) {
        if (newlyUploaded.length >= remaining) break;
        if (!file.type.startsWith("image/")) {
          failed++;
          continue;
        }
        const att = await uploadTripImage({
          tripId,
          firebaseUid,
          file,
          uploadedBy: currentUserId,
          kind,
        }).catch(() => null);
        if (!att) {
          failed++;
          continue;
        }
        // The first page carries what the booking says
        const booking = stays.find((s) => s.pictures[0] === file)?.stay;
        newlyUploaded.push(booking ? { ...att, booking } : att);
        saved.push(file);
        if (att.localDataUrl) {
          setResolvedUrls((prev) => ({ ...prev, [att.id]: att.localDataUrl! }));
        }
      }

      const count = saved.length ? onChange({ kind: "add", photos: newlyUploaded, limit: maxImages }) : 0;
      for (const rejected of newlyUploaded.slice(count)) {
        void deleteTripImage(tripId, rejected.id, rejected.cloud);
      }
      if (count) onAdded?.(saved.slice(0, count), newlyUploaded.slice(0, count).map((a) => a.id));
      // One at a time: each opens a sheet to check
      const first = stays[0];
      if (first) {
        const ids = newlyUploaded.slice(0, count).filter((_, i) => first.pictures.includes(saved[i])).map((a) => a.id);
        if (ids.length) onStay?.(first.stay, ids);
      }
      if (problem) setErrorMsg(problem);
      else if (failed) setErrorMsg(`${failed === 1 ? "One photo" : `${failed} photos`} couldn’t be saved. Try JPG, PNG or WebP.`);
      else if (count < pictures.length) setErrorMsg(`You can add up to ${maxImages} photos here.`);
    } finally {
      setUploading(false);
    }
  }

  async function handleFilePicked(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    await processFiles(files);
  }

  function handlePaste(e: React.ClipboardEvent) {
    if (!canAdd || saving) return;
    const items = Array.from(e.clipboardData?.items ?? []);
    const imageFiles: File[] = [];
    for (const item of items) {
      if (item.type.startsWith("image/") || (acceptPdf && item.type === "application/pdf")) {
        const f = item.getAsFile();
        if (f) imageFiles.push(f);
      }
    }
    if (imageFiles.length > 0) {
      e.preventDefault();
      void processFiles(imageFiles);
    }
  }

  async function runWebPhotoSearch(q: string) {
    const trimmed = q.trim();
    if (!trimmed || !canAdd || saving) return;
    const request = ++search.current;
    setWebSearching(true);
    setErrorMsg(null);
    try {
      const results = await searchInternetPhotosClient(trimmed, searchCity);
      if (request !== search.current) return;
      setWebResults(results);
      if (results.length === 0) {
        setErrorMsg("No photos found");
      }
    } catch {
      if (request === search.current) setErrorMsg("Search isn’t working right now");
    } finally {
      if (request === search.current) setWebSearching(false);
    }
  }

  function clearSearch() {
    search.current++;
    setWebSearching(false);
    setWebResults([]);
    setErrorMsg(null);
  }

  function handleToggleWebSearch() {
    if (webSearchOpen) {
      clearSearch();
      setWebSearchOpen(false);
      return;
    }
    setWebSearchOpen(true);
    const initial = webQuery.trim() || searchQuery?.trim() || "";
    if (initial && webResults.length === 0) {
      void runWebPhotoSearch(initial);
    }
  }

  async function handlePickInternetPhoto(candidate: InternetPhotoCandidate) {
    if (!canAdd || saving) return;
    setImportingId(candidate.id);
    setErrorMsg(null);
    try {
      const att = await importInternetPhotoToTrip({
        tripId,
        firebaseUid,
        imageUrl: candidate.fullUrl,
        label: webQuery.trim() || candidate.title,
        uploadedBy: currentUserId,
      });
      if (att.localDataUrl) {
        setResolvedUrls((prev) => ({ ...prev, [att.id]: att.localDataUrl! }));
      }
      setWebSearchOpen(false);
      if (!onChange({ kind: "add", photos: [att], limit: maxImages })) {
        void deleteTripImage(tripId, att.id, att.cloud);
        setErrorMsg("That photo couldn’t be added.");
      }
    } catch {
      setErrorMsg("That photo can’t be saved. Pick another.");
    } finally {
      setImportingId(null);
    }
  }

  function handleRename(att: ImageAttachment) {
    if (canEdit && renamed && label.trim()) onChange({ kind: "rename", id: att.id, label: label.trim() });
    resetLabel();
  }

  function handleDelete(att: ImageAttachment) {
    if (!canEdit) return;
    setPreviewId(null);
    onChange({ kind: "remove", id: att.id });
  }

  function handleDownload(att: ImageAttachment) {
    const url = resolvedUrls[att.id] ?? att.localDataUrl;
    if (!url) return;
    const ext =
      att.mimeType === "image/webp"
        ? "webp"
        : att.mimeType === "image/png"
          ? "png"
          : "jpg";
    const a = document.createElement("a");
    a.href = url;
    a.download = `${att.label.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "troupe-photo"}.${ext}`;
    a.click();
  }

  const showWebButton = enableWebSearch || Boolean(searchQuery);

  return (
    <div className="space-y-2.5" onPaste={handlePaste}>
      {attachments.map((att) => att.booking && !compact && (
        <StayBookingCard key={att.id} stay={att.booking} onOpen={() => setPreviewId(att.id)} />
      ))}
      {/* Thumbnails grid */}
      {pictures.length > 0 && (
        <div
          className={
            compact
              ? "flex flex-wrap gap-2"
              : "grid grid-cols-2 gap-2 sm:grid-cols-3"
          }
        >
          {pictures.map((att) => {
            const src = resolvedUrls[att.id] ?? att.localDataUrl;
            return (
              <div
                key={att.id}
                className={`group relative overflow-hidden rounded-lg border border-line bg-wash ${
                  compact ? "h-16 w-20" : "aspect-[4/3]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setPreviewId(att.id)}
                  aria-haspopup="dialog"
                  className="block h-full w-full text-left focus:outline-none focus:ring-2 focus:ring-accent"
                  title={`View ${att.label}`}
                >
                  {src ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={src}
                      alt={att.label}
                      decoding="async"
                      className="h-full w-full object-cover transition group-hover:scale-[1.03]"
                    />
                  ) : resolvedUrls[att.id] === null ? (
                    <span className="block text-center text-xs text-muted">Unavailable</span>
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-hint">
                      <Dots />
                    </div>
                  )}
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/80 via-slate-950/35 to-transparent px-2 py-1.5">
                    <p className="truncate text-xs font-semibold text-white">
                      {att.label}
                    </p>
                  </div>
                  <span className="pointer-events-none absolute right-1.5 top-1.5 rounded-md bg-slate-950/55 p-1 text-white opacity-0 transition group-hover:opacity-100">
                    <ZoomIn className="h-3 w-3" aria-hidden="true" />
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Upload + Fetch from Internet row */}
      {canAdd && (
        <div className="flex flex-wrap items-center gap-x-5">
          <input
            ref={fileInputRef}
            type="file"
            accept={acceptPdf ? "image/*,application/pdf" : "image/*"}
            multiple
            onChange={(e) => void handleFilePicked(e)}
            className="hidden"
          />
          {showWebButton && (
            <button
              type="button"
              onClick={handleToggleWebSearch}
              disabled={saving}
              aria-expanded={webSearchOpen}
              className="text-action"
            >
              <Globe aria-hidden="true" />
              <span>{webSearchOpen ? "Close search" : "Find online"}</span>
            </button>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={() => fileInputRef.current?.click()}
            className="text-action"
          >
            {uploading ? (
              <Dots />
            ) : (
              <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span aria-live="polite">{uploading ? "Saving…" : uploadButtonLabel}</span>
          </button>
        </div>
      )}

      {/* Internet Photo Finder Drawer */}
      {webSearchOpen && canAdd && (
        <div className="space-y-2.5">
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={webQuery}
              onChange={(e) => {
                clearSearch();
                setWebQuery(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void runWebPhotoSearch(webQuery);
                }
              }}
              placeholder="Search photos"
              aria-label="Search photos"
              className="sheet-field min-w-0 flex-1"
            />
            <button
              type="button"
              disabled={webSearching || saving || !webQuery.trim()}
              onClick={() => void runWebPhotoSearch(webQuery)}
              className="primary disabled:opacity-60"
            >
              {webSearching ? (
                <Dots />
              ) : (
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Search</span>
            </button>
          </div>

          {webSearching ? (
            <div role="status" className="flex items-center justify-center gap-2 py-5 text-sm text-accent">
              <Dots />
              <span>Searching…</span>
            </div>
          ) : webResults.length > 0 ? (
            <div className="grid grid-cols-3 gap-2">
              {webResults.map((cand) => {
                const isImporting = importingId === cand.id;
                return (
                  <button
                    key={cand.id}
                    type="button"
                    disabled={saving}
                    onClick={() => void handlePickInternetPhoto(cand)}
                    className="group relative aspect-[4/3] overflow-hidden rounded-lg border border-line bg-surface text-left hover:border-accent disabled:opacity-60"
                    title={`Tap to save: ${cand.title} (${cand.source})`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={cand.thumbUrl}
                      alt={cand.title}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover transition group-hover:scale-105"
                    />
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/80 to-transparent px-1.5 py-1">
                      <p className="truncate text-xs font-semibold text-white">
                        {isImporting ? "Saving…" : cand.title}
                      </p>
                    </div>
                    {isImporting && (
                      <div className="absolute inset-0 flex items-center justify-center bg-slate-950/40 text-white">
                        <Dots />
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          ) : null}

        </div>
      )}

      {errorMsg && (
        <p role="alert" className="text-sm font-medium text-danger">{errorMsg}</p>
      )}

      <ModalSheet
        open={Boolean(lightboxImg)}
        onClose={() => setPreviewId(null)}
        title={lightboxImg?.booking ? "Booking" : "Image preview"}
        actions={
          lightboxImg && (
            <>
              <IconButton icon={Download} label="Download" disabled={!resolvedUrls[lightboxImg.id] && !lightboxImg.localDataUrl} onClick={() => handleDownload(lightboxImg)} />
              {canEdit && (
                <IconButton icon={Trash2} label="Delete" className="text-danger" onClick={() => handleDelete(lightboxImg)} />
              )}
            </>
          )
        }
      >
        {lightboxImg && (
          <div className="space-y-4">
            <div className="slip">
            <Field label="Name">
              <input
                key={lightboxImg.id}
                type="text"
                value={label}
                maxLength={120}
                onChange={(e) => setLabel(e.target.value)}
                readOnly={!canEdit}
                onBlur={() => handleRename(lightboxImg)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                  e.preventDefault();
                  e.currentTarget.blur();
                }}
                className="sheet-field w-full"
              />
            </Field>
            </div>
            {lightboxImg.booking && <StayBookingFacts stay={lightboxImg.booking} />}
            {lightboxImg.booking && !lightboxImg.stopId && canEdit && onStay && (
              <button type="button" className="primary w-full" onClick={() => {
                setPreviewId(null);
                onStay(lightboxImg.booking!, [lightboxImg.id]);
              }}>Add to plan</button>
            )}
            <div className="flex items-center justify-center rounded-lg bg-wash p-3">
              {resolvedUrls[lightboxImg.id] || lightboxImg.localDataUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={resolvedUrls[lightboxImg.id] || lightboxImg.localDataUrl}
                  alt={lightboxImg.label}
                  className="max-h-[70dvh] w-auto rounded-lg object-contain"
                />
              ) : resolvedUrls[lightboxImg.id] === null ? (
                <div className="py-16 text-center text-sm text-muted" role="status">
                  <p>This photo couldn’t load.</p>
                  <button type="button" className="text-action" onClick={() => void retry(lightboxImg)}>Try again</button>
                </div>
              ) : (
                <div role="status" className="flex flex-col items-center gap-2 py-16 text-muted">
                  <Dots />
                  <span className="text-sm">Loading…</span>
                </div>
              )}
            </div>
          </div>
        )}
      </ModalSheet>
    </div>
  );
}
