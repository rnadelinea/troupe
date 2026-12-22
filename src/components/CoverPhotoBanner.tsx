"use client";

import { useEffect, useRef, useState } from "react";
import {
  Camera,
  Download,
  Globe,
  Image as ImageIcon,
  Loader2,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  deleteTripImage,
  fetchAutoCoverPhotoUrl,
  formatFileSize,
  getTripImageDataUrl,
  importInternetPhotoToTrip,
  searchInternetPhotosClient,
  uploadTripImage,
  type InternetPhotoCandidate,
} from "@/lib/image-store";
import type { ImageAttachment } from "@/types/trip";

interface CoverPhotoBannerProps {
  tripId: string;
  firebaseUid: string | null;
  currentUserId: string;
  attachments: ImageAttachment[];
  searchQuery: string;
  searchCity?: string;
  /** The guide's own photo, used instead of a web search */
  guidePhotoUrl?: string | null;
  onChange: (next: ImageAttachment[], addedLabel?: string) => void;
  /** Height class, e.g. "h-36" for cards or "h-44" for detail modal */
  heightClass?: string;
  /** Optional rounded class (e.g. "rounded-t-2xl" for card header, "rounded-2xl" standalone) */
  roundedClass?: string;
  /** Optional top-left overlay content (e.g. category / Klook badges) */
  topLeftSlot?: React.ReactNode;
  /** Optional top-right overlay content (e.g. delete place button) */
  topRightSlot?: React.ReactNode;
}

export function CoverPhotoBanner({
  tripId,
  firebaseUid,
  currentUserId,
  attachments,
  searchQuery,
  searchCity,
  guidePhotoUrl,
  onChange,
  heightClass = "h-36",
  roundedClass = "rounded-t-2xl",
  topLeftSlot,
  topRightSlot,
}: CoverPhotoBannerProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const primaryAttachment = attachments[0] ?? null;

  const [savedCoverUrl, setSavedCoverUrl] = useState<string | null>(
    primaryAttachment?.localDataUrl ?? null
  );
  const [autoCoverUrl, setAutoCoverUrl] = useState<string | null>(null);
  const [autoLoading, setAutoLoading] = useState(false);

  const [uploading, setUploading] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [webQuery, setWebQuery] = useState(searchQuery);
  const [webSearching, setWebSearching] = useState(false);
  const [webResults, setWebResults] = useState<InternetPhotoCandidate[]>([]);
  const [importingId, setImportingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  useEffect(() => {
    setWebQuery(searchQuery);
  }, [searchQuery]);

  // Resolve saved cover photo (if user uploaded or saved one)
  useEffect(() => {
    let cancelled = false;
    if (!primaryAttachment) {
      setSavedCoverUrl(null);
      return;
    }
    if (primaryAttachment.localDataUrl) {
      setSavedCoverUrl(primaryAttachment.localDataUrl);
      return;
    }
    void getTripImageDataUrl(tripId, primaryAttachment.id).then((url) => {
      if (!cancelled) setSavedCoverUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [tripId, primaryAttachment]);

  // Auto-fetch internet cover photo when no custom photo is attached yet
  useEffect(() => {
    let cancelled = false;
    if (primaryAttachment || guidePhotoUrl || !searchQuery.trim()) return;

    setAutoLoading(true);
    void fetchAutoCoverPhotoUrl(searchQuery, searchCity)
      .then((url) => {
        if (!cancelled) setAutoCoverUrl(url);
      })
      .finally(() => {
        if (!cancelled) setAutoLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [primaryAttachment, guidePhotoUrl, searchQuery, searchCity]);

  // Native <dialog> lightbox sync
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (lightboxOpen) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [lightboxOpen]);

  const activeCoverUrl = savedCoverUrl || guidePhotoUrl || autoCoverUrl;
  const isCustomCover = Boolean(primaryAttachment);

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !file.type.startsWith("image/")) return;

    setUploading(true);
    setErrorMsg(null);
    try {
      const att = await uploadTripImage({
        tripId,
        firebaseUid,
        file,
        label: searchQuery.trim() || "Cover Photo",
        uploadedBy: currentUserId,
      });
      if (att.localDataUrl) setSavedCoverUrl(att.localDataUrl);
      // Put newly uploaded cover photo at index 0 so it becomes the cover
      onChange([att, ...attachments], att.label);
    } catch {
      setErrorMsg("Could not process photo. Try a JPG, PNG, or WebP.");
    } finally {
      setUploading(false);
    }
  }

  async function runWebSearch(q: string) {
    const trimmed = q.trim();
    if (!trimmed) return;
    setWebSearching(true);
    setErrorMsg(null);
    try {
      const results = await searchInternetPhotosClient(trimmed, searchCity);
      setWebResults(results);
      if (results.length === 0) {
        setErrorMsg("No web photos found — try a broader name or upload your own.");
      }
    } catch {
      setErrorMsg("Could not search web photos right now.");
    } finally {
      setWebSearching(false);
    }
  }

  function handleTogglePicker() {
    if (pickerOpen) {
      setPickerOpen(false);
      return;
    }
    setPickerOpen(true);
    if (webResults.length === 0 && (webQuery.trim() || searchQuery.trim())) {
      void runWebSearch(webQuery.trim() || searchQuery.trim());
    }
  }

  async function handleSelectWebPhoto(cand: InternetPhotoCandidate) {
    setImportingId(cand.id);
    setErrorMsg(null);
    try {
      const att = await importInternetPhotoToTrip({
        tripId,
        firebaseUid,
        imageUrl: cand.fullUrl,
        label: searchQuery.trim() || cand.title,
        uploadedBy: currentUserId,
      });
      if (att.localDataUrl) setSavedCoverUrl(att.localDataUrl);
      setPickerOpen(false);
      onChange([att, ...attachments], att.label);
    } catch {
      setErrorMsg("That photo blocked direct import — try another or upload manually.");
    } finally {
      setImportingId(null);
    }
  }

  function handleRemoveCustomCover() {
    if (!primaryAttachment) return;
    void deleteTripImage(tripId, primaryAttachment.id);
    setLightboxOpen(false);
    onChange(attachments.slice(1));
  }

  function handleDownloadCover() {
    if (!activeCoverUrl) return;
    const a = document.createElement("a");
    a.href = activeCoverUrl;
    a.download = `${searchQuery.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "cover"}.webp`;
    a.click();
  }

  return (
    <div>
      <div
        className={`group relative ${heightClass} w-full overflow-hidden ${roundedClass} bg-gradient-to-br from-teal-900/15 via-slate-100 to-amber-500/15`}
      >
        {activeCoverUrl ? (
          <button
            type="button"
            onClick={() => setLightboxOpen(true)}
            className="block h-full w-full focus:outline-none"
            title={`View cover photo for ${searchQuery}`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={activeCoverUrl}
              alt={searchQuery}
              loading="lazy"
              className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/65 via-slate-950/10 to-slate-950/25" />
          </button>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-slate-400">
            {autoLoading ? (
              <Loader2 className="h-5 w-5 animate-spin text-teal-700/60" aria-hidden="true" />
            ) : (
              <ImageIcon className="h-6 w-6 opacity-40" aria-hidden="true" />
            )}
            <span className="text-[10px] font-medium text-slate-500/80">
              {autoLoading ? "Finding cover photo..." : "No cover photo yet"}
            </span>
          </div>
        )}

        {/* Top-left overlay slot (category / Klook / Day badges) */}
        {topLeftSlot && (
          <div className="absolute left-2.5 top-2.5 z-10 flex flex-wrap items-center gap-1">
            {topLeftSlot}
          </div>
        )}

        {/* Top-right overlay slot (e.g., delete place button) */}
        {topRightSlot && (
          <div className="absolute right-2.5 top-2.5 z-10">{topRightSlot}</div>
        )}

        {/* Bottom-left subtle source/count pill */}
        <div className="pointer-events-none absolute bottom-2 left-2.5 z-10 flex items-center gap-1">
          {isCustomCover ? (
            <span className="rounded-full bg-slate-950/60 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur-xs">
              {attachments.length > 1
                ? `${attachments.length} photos`
                : "Saved photo"}
            </span>
          ) : activeCoverUrl ? (
            <span className="rounded-full bg-slate-950/55 px-2 py-0.5 text-[10px] font-semibold text-white/90 backdrop-blur-xs">
              {guidePhotoUrl ? "Guide" : "Auto · Web"}
            </span>
          ) : null}
        </div>

        {/* Bottom-right quick cover controls: Fetch / Upload */}
        <div className="absolute bottom-2 right-2.5 z-10 flex items-center gap-1">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={(e) => void handleFileUpload(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={handleTogglePicker}
            title="Search & pick cover photo from the internet"
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold backdrop-blur-xs transition ${
              pickerOpen
                ? "bg-teal-600 text-white"
                : "bg-slate-950/60 text-white hover:bg-slate-950/80"
            }`}
          >
            <Globe className="h-3 w-3" aria-hidden="true" />
            <span>{pickerOpen ? "Close" : "Change"}</span>
          </button>
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            title="Upload your own cover photo"
            className="inline-flex items-center gap-1 rounded-full bg-slate-950/60 px-2.5 py-1 text-[10px] font-bold text-white backdrop-blur-xs transition hover:bg-slate-950/80 disabled:opacity-60"
          >
            {uploading ? (
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
            ) : (
              <Camera className="h-3 w-3" aria-hidden="true" />
            )}
            <span>{uploading ? "..." : "Upload"}</span>
          </button>
        </div>
      </div>

      {/* Inline Internet Cover Picker */}
      {pickerOpen && (
        <div className="border-b border-slate-200/80 bg-teal-50/45 p-3 space-y-2">
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={webQuery}
              onChange={(e) => setWebQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void runWebSearch(webQuery);
                }
              }}
              placeholder="Search internet photo..."
              className="flex-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-teal-600"
            />
            <button
              type="button"
              disabled={webSearching}
              onClick={() => void runWebSearch(webQuery)}
              className="inline-flex items-center gap-1 rounded-xl bg-teal-700 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {webSearching ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Find</span>
            </button>
          </div>

          {webSearching ? (
            <div className="flex items-center justify-center gap-2 py-4 text-xs text-teal-800">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              <span>Searching Wikipedia &amp; Wikimedia...</span>
            </div>
          ) : webResults.length > 0 ? (
            <div className="grid grid-cols-3 gap-1.5">
              {webResults.map((cand) => {
                const isImporting = importingId === cand.id;
                return (
                  <button
                    key={cand.id}
                    type="button"
                    disabled={Boolean(importingId)}
                    onClick={() => void handleSelectWebPhoto(cand)}
                    className="group relative aspect-[4/3] overflow-hidden rounded-lg border border-slate-200 bg-white hover:border-teal-500 disabled:opacity-60"
                    title={`Set as cover: ${cand.title}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={cand.thumbUrl}
                      alt={cand.title}
                      loading="lazy"
                      className="h-full w-full object-cover transition group-hover:scale-105"
                    />
                    {isImporting && (
                      <div className="absolute inset-0 flex items-center justify-center bg-slate-950/45 text-white">
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          ) : null}

          {errorMsg && (
            <p className="text-[11px] font-medium text-rose-600">{errorMsg}</p>
          )}
        </div>
      )}

      {/* Full-Screen Cover Lightbox */}
      <dialog
        ref={dialogRef}
        onClose={() => setLightboxOpen(false)}
        onClick={(e) => {
          if (e.target === dialogRef.current) setLightboxOpen(false);
        }}
        className="m-auto w-[min(94vw,42rem)] max-h-[90dvh] rounded-3xl border border-slate-200 bg-white p-0 shadow-2xl backdrop:bg-slate-950/75 backdrop:backdrop-blur-xs"
      >
        {lightboxOpen && activeCoverUrl && (
          <div className="flex flex-col">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-slate-900">
                  {primaryAttachment?.label || searchQuery}
                </p>
                <p className="text-[11px] text-slate-500">
                  {primaryAttachment
                    ? `${primaryAttachment.width}×${primaryAttachment.height} · ${formatFileSize(primaryAttachment.sizeBytes)}`
                    : guidePhotoUrl
                      ? "Photo from the trip guide"
                      : "Auto-fetched web cover photo"}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleDownloadCover}
                  className="inline-flex h-8 items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Save</span>
                </button>
                {primaryAttachment && (
                  <button
                    type="button"
                    onClick={handleRemoveCustomCover}
                    className="inline-flex h-8 items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Remove</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setLightboxOpen(false)}
                  aria-label="Close photo preview"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="flex max-h-[75dvh] items-center justify-center overflow-auto bg-slate-950/5 p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={activeCoverUrl}
                alt={searchQuery}
                className="max-h-[70dvh] w-auto rounded-xl object-contain shadow-sm"
              />
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
