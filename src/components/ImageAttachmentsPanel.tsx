"use client";

import { useEffect, useRef, useState } from "react";
import {
  Camera,
  Download,
  Globe,
  ImagePlus,
  Loader2,
  Search,
  Trash2,
  X,
  ZoomIn,
} from "lucide-react";
import {
  deleteTripImage,
  formatFileSize,
  getTripImageDataUrl,
  importInternetPhotoToTrip,
  searchInternetPhotosClient,
  uploadTripImage,
  type InternetPhotoCandidate,
} from "@/lib/image-store";
import type { ImageAttachment } from "@/types/trip";

interface ImageAttachmentsPanelProps {
  tripId: string;
  firebaseUid: string | null;
  currentUserId: string;
  attachments: ImageAttachment[];
  onChange: (next: ImageAttachment[], addedLabel?: string) => void;
  title?: string;
  uploadButtonLabel?: string;
  placeholderLabel?: string;
  /** Enables 1-tap "Fetch from Internet" photo search pre-filled with this query */
  searchQuery?: string;
  searchCity?: string;
  enableWebSearch?: boolean;
  compact?: boolean;
  maxImages?: number;
}

export function ImageAttachmentsPanel({
  tripId,
  firebaseUid,
  currentUserId,
  attachments,
  onChange,
  title,
  uploadButtonLabel = "Upload Photo",
  placeholderLabel = "Label (e.g., Klook QR, Hotel Voucher)",
  searchQuery,
  searchCity,
  enableWebSearch = false,
  compact = false,
  maxImages = 12,
}: ImageAttachmentsPanelProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [labelDraft, setLabelDraft] = useState("");
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resolvedUrls, setResolvedUrls] = useState<Record<string, string>>({});
  const [lightboxImg, setLightboxImg] = useState<ImageAttachment | null>(null);

  // Internet photo search state
  const [webSearchOpen, setWebSearchOpen] = useState(false);
  const [webQuery, setWebQuery] = useState(searchQuery ?? "");
  const [webSearching, setWebSearching] = useState(false);
  const [webResults, setWebResults] = useState<InternetPhotoCandidate[]>([]);
  const [importingId, setImportingId] = useState<string | null>(null);

  useEffect(() => {
    if (searchQuery) setWebQuery(searchQuery);
  }, [searchQuery]);

  // Lazily resolve thumbnails from memory / IndexedDB / Firestore subcollection
  useEffect(() => {
    let cancelled = false;

    async function loadMissing() {
      for (const att of attachments) {
        if (resolvedUrls[att.id]) continue;
        const url = await getTripImageDataUrl(
          tripId,
          att.id,
          att.localDataUrl
        );
        if (!cancelled && url) {
          setResolvedUrls((prev) =>
            prev[att.id] ? prev : { ...prev, [att.id]: url }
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
  }, [attachments, tripId, resolvedUrls]);

  // Sync native HTML <dialog> lightbox
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (lightboxImg) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [lightboxImg]);

  async function processFiles(files: File[]) {
    if (files.length === 0) return;
    setUploading(true);
    setErrorMsg(null);

    try {
      const remaining = Math.max(0, maxImages - attachments.length);
      const toUpload = files.slice(0, remaining);
      const newlyUploaded: ImageAttachment[] = [];

      for (const file of toUpload) {
        if (!file.type.startsWith("image/")) continue;
        const att = await uploadTripImage({
          tripId,
          firebaseUid,
          file,
          label: toUpload.length === 1 ? labelDraft : undefined,
          uploadedBy: currentUserId,
        });
        newlyUploaded.push(att);
        if (att.localDataUrl) {
          setResolvedUrls((prev) => ({ ...prev, [att.id]: att.localDataUrl! }));
        }
      }

      if (newlyUploaded.length > 0) {
        setLabelDraft("");
        onChange(
          [...attachments, ...newlyUploaded],
          newlyUploaded.length === 1
            ? newlyUploaded[0].label
            : `${newlyUploaded.length} images`
        );
      }
    } catch {
      setErrorMsg("Could not process image. Please try a JPG, PNG, or WebP.");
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
    const items = Array.from(e.clipboardData?.items ?? []);
    const imageFiles: File[] = [];
    for (const item of items) {
      if (item.type.startsWith("image/")) {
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
    if (!trimmed) return;
    setWebSearching(true);
    setErrorMsg(null);
    try {
      const results = await searchInternetPhotosClient(trimmed, searchCity);
      setWebResults(results);
      if (results.length === 0) {
        setErrorMsg("No web photos found for that query — try a broader landmark or upload your own.");
      }
    } catch {
      setErrorMsg("Could not search web photos right now.");
    } finally {
      setWebSearching(false);
    }
  }

  function handleToggleWebSearch() {
    if (webSearchOpen) {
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
    setImportingId(candidate.id);
    setErrorMsg(null);
    try {
      const att = await importInternetPhotoToTrip({
        tripId,
        firebaseUid,
        imageUrl: candidate.fullUrl,
        label: labelDraft.trim() || searchQuery?.trim() || candidate.title,
        uploadedBy: currentUserId,
      });
      if (att.localDataUrl) {
        setResolvedUrls((prev) => ({ ...prev, [att.id]: att.localDataUrl! }));
      }
      setLabelDraft("");
      setWebSearchOpen(false);
      onChange([...attachments, att], att.label);
    } catch {
      setErrorMsg("That photo blocked direct import — try another result or upload manually.");
    } finally {
      setImportingId(null);
    }
  }

  function handleDelete(att: ImageAttachment) {
    void deleteTripImage(tripId, att.id);
    if (lightboxImg?.id === att.id) {
      setLightboxImg(null);
    }
    onChange(attachments.filter((a) => a.id !== att.id));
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
      {title && (
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <Camera className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
            <span>{title}</span>
            {attachments.length > 0 && (
              <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 tabular-nums">
                {attachments.length}
              </span>
            )}
          </span>
          <span className="text-[10px] text-slate-400">
            Paste screenshot or upload · $0 sync
          </span>
        </div>
      )}

      {/* Thumbnails grid */}
      {attachments.length > 0 && (
        <div
          className={
            compact
              ? "flex flex-wrap gap-2"
              : "grid grid-cols-2 gap-2 sm:grid-cols-3"
          }
        >
          {attachments.map((att) => {
            const src = resolvedUrls[att.id] ?? att.localDataUrl;
            return (
              <div
                key={att.id}
                className={`group relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50 ${
                  compact ? "h-16 w-20" : "aspect-[4/3]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setLightboxImg(att)}
                  className="block h-full w-full text-left focus:outline-none focus:ring-2 focus:ring-teal-600"
                  title={`View ${att.label}`}
                >
                  {src ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={src}
                      alt={att.label}
                      className="h-full w-full object-cover transition group-hover:scale-[1.03]"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-slate-400">
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    </div>
                  )}
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/80 via-slate-950/35 to-transparent px-2 py-1.5">
                    <p className="truncate text-[10px] font-semibold text-white">
                      {att.label}
                    </p>
                  </div>
                  <span className="pointer-events-none absolute right-1.5 top-1.5 rounded-full bg-slate-950/55 p-1 text-white opacity-0 transition group-hover:opacity-100">
                    <ZoomIn className="h-3 w-3" aria-hidden="true" />
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Upload + Fetch from Internet row */}
      {attachments.length < maxImages && (
        <div className="flex flex-wrap items-center gap-1.5">
          {!compact && (
            <input
              type="text"
              value={labelDraft}
              onChange={(e) => setLabelDraft(e.target.value)}
              placeholder={placeholderLabel}
              className="min-w-[10rem] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs outline-none focus:border-teal-600 focus:bg-white"
            />
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={(e) => void handleFilePicked(e)}
            className="hidden"
          />
          {showWebButton && (
            <button
              type="button"
              onClick={handleToggleWebSearch}
              className={`inline-flex items-center gap-1.5 rounded-xl border font-semibold transition ${
                webSearchOpen
                  ? "border-teal-600 bg-teal-700 text-white"
                  : compact
                    ? "border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-teal-700 hover:border-teal-400 hover:bg-teal-50/60"
                    : "border-slate-200 bg-white px-3 py-2 text-xs text-teal-700 hover:border-teal-400 hover:bg-teal-50/60"
              } ${compact ? "px-2.5 py-1.5 text-[11px]" : "px-3 py-2 text-xs"}`}
            >
              <Globe className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{webSearchOpen ? "Close Search" : "Fetch Photo"}</span>
            </button>
          )}
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className={`inline-flex items-center gap-1.5 rounded-xl border font-semibold transition disabled:opacity-60 ${
              compact
                ? "border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-700 hover:border-teal-400 hover:bg-teal-50/60 hover:text-teal-800"
                : "border-teal-200 bg-teal-50/70 px-3 py-2 text-xs text-teal-800 hover:bg-teal-100"
            }`}
          >
            {uploading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{uploading ? "Compressing..." : uploadButtonLabel}</span>
          </button>
        </div>
      )}

      {/* Internet Photo Finder Drawer */}
      {webSearchOpen && (
        <div className="rounded-2xl border border-teal-200/80 bg-teal-50/40 p-3 space-y-2.5">
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={webQuery}
              onChange={(e) => setWebQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void runWebPhotoSearch(webQuery);
                }
              }}
              placeholder="Search place or landmark photo..."
              className="flex-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-teal-600"
            />
            <button
              type="button"
              disabled={webSearching}
              onClick={() => void runWebPhotoSearch(webQuery)}
              className="inline-flex items-center gap-1 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {webSearching ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Search</span>
            </button>
          </div>

          {webSearching ? (
            <div className="flex items-center justify-center gap-2 py-5 text-xs text-teal-800">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Fetching photos from Wikipedia &amp; Wikimedia...</span>
            </div>
          ) : webResults.length > 0 ? (
            <div className="grid grid-cols-3 gap-2">
              {webResults.map((cand) => {
                const isImporting = importingId === cand.id;
                return (
                  <button
                    key={cand.id}
                    type="button"
                    disabled={Boolean(importingId)}
                    onClick={() => void handlePickInternetPhoto(cand)}
                    className="group relative aspect-[4/3] overflow-hidden rounded-xl border border-slate-200 bg-white text-left hover:border-teal-500 disabled:opacity-60"
                    title={`Tap to save: ${cand.title} (${cand.source})`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={cand.thumbUrl}
                      alt={cand.title}
                      loading="lazy"
                      className="h-full w-full object-cover transition group-hover:scale-105"
                    />
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/80 to-transparent px-1.5 py-1">
                      <p className="truncate text-[9px] font-semibold text-white">
                        {isImporting ? "Saving..." : cand.title}
                      </p>
                    </div>
                    {isImporting && (
                      <div className="absolute inset-0 flex items-center justify-center bg-slate-950/40 text-white">
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          ) : null}

          <p className="text-[10px] text-slate-500">
            Tap any photo to save &amp; sync offline, or use <strong>{uploadButtonLabel}</strong> for your own photos &amp; QR codes.
          </p>
        </div>
      )}

      {errorMsg && (
        <p className="text-[11px] font-medium text-rose-600">{errorMsg}</p>
      )}

      {/* Native HTML <dialog> Full-Screen Lightbox */}
      <dialog
        ref={dialogRef}
        onClose={() => setLightboxImg(null)}
        onClick={(e) => {
          if (e.target === dialogRef.current) setLightboxImg(null);
        }}
        className="m-auto w-[min(94vw,42rem)] max-h-[90dvh] rounded-3xl border border-slate-200 bg-white p-0 shadow-2xl backdrop:bg-slate-950/75 backdrop:backdrop-blur-xs"
      >
        {lightboxImg && (
          <div className="flex flex-col">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-slate-900">
                  {lightboxImg.label}
                </p>
                <p className="text-[11px] text-slate-500">
                  {lightboxImg.width}×{lightboxImg.height} ·{" "}
                  {formatFileSize(lightboxImg.sizeBytes)}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleDownload(lightboxImg)}
                  className="inline-flex h-8 items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Save</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(lightboxImg)}
                  className="inline-flex h-8 items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Delete</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxImg(null)}
                  aria-label="Close image preview"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="flex max-h-[75dvh] items-center justify-center overflow-auto bg-slate-950/5 p-3">
              {resolvedUrls[lightboxImg.id] ?? lightboxImg.localDataUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={resolvedUrls[lightboxImg.id] ?? lightboxImg.localDataUrl}
                  alt={lightboxImg.label}
                  className="max-h-[70dvh] w-auto rounded-xl object-contain shadow-sm"
                />
              ) : (
                <div className="flex flex-col items-center gap-2 py-16 text-slate-500">
                  <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
                  <span className="text-xs">Loading image...</span>
                </div>
              )}
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
