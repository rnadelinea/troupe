"use client";

import { useEffect, useRef, useState } from "react";
import { Globe, Loader2, ZoomIn } from "lucide-react";
import { Download, ImagePlus, Search, Trash2 } from "@/components/icons";
import {
  deleteTripImage,
  getTripImageDataUrl,
  importInternetPhotoToTrip,
  searchInternetPhotosClient,
  uploadTripImage,
  type InternetPhotoCandidate,
} from "@/lib/image-store";
import { Field } from "@/components/Field";
import { useCanEdit } from "@/lib/can-edit";
import { ModalSheet } from "@/components/ModalSheet";
import { IconButton } from "@/components/Shell";
import type { ImageAttachment } from "@/types/trip";

interface ImageAttachmentsPanelProps {
  tripId: string;
  firebaseUid: string | null;
  currentUserId: string;
  attachments: ImageAttachment[];
  onChange: (next: ImageAttachment[], addedLabel?: string) => void;
  /** The pictures just saved, at full size */
  onAdded?: (files: File[]) => void;
  uploadButtonLabel?: string;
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
  onAdded,
  uploadButtonLabel = "Upload",
  searchQuery,
  searchCity,
  enableWebSearch = false,
  compact = false,
  maxImages = 12,
}: ImageAttachmentsPanelProps) {
  const canEdit = useCanEdit();
  const fileInputRef = useRef<HTMLInputElement>(null);


  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resolvedUrls, setResolvedUrls] = useState<Record<string, string>>({});
  const resolved = useRef(resolvedUrls);
  resolved.current = resolvedUrls;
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
        if (cancelled) return;
        if (resolved.current[att.id]) continue;
        const url = await getTripImageDataUrl(
          tripId,
          att.id,
          att.localDataUrl,
          att.cloud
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
    // Not again after each one arrives, which would ask for the next one twice
  }, [attachments, tripId]);

  async function processFiles(files: File[]) {
    if (files.length === 0 || !canEdit) return;
    setUploading(true);
    setErrorMsg(null);

    try {
      const remaining = Math.max(0, maxImages - attachments.length);
      const toUpload = files.slice(0, remaining);
      const newlyUploaded: ImageAttachment[] = [];
      const saved: File[] = [];

      for (const file of toUpload) {
        if (!file.type.startsWith("image/")) continue;
        const att = await uploadTripImage({
          tripId,
          firebaseUid,
          file,
          uploadedBy: currentUserId,
        });
        newlyUploaded.push(att);
        saved.push(file);
        if (att.localDataUrl) {
          setResolvedUrls((prev) => ({ ...prev, [att.id]: att.localDataUrl! }));
        }
      }

      if (newlyUploaded.length > 0) {
        onChange(
          [...attachments, ...newlyUploaded],
          newlyUploaded.length === 1
            ? newlyUploaded[0].label
            : `${newlyUploaded.length} images`
        );
        onAdded?.(saved);
      }
    } catch {
      setErrorMsg("Use a JPG, PNG or WebP image");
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
        setErrorMsg("No photos found");
      }
    } catch {
      setErrorMsg("Search isn’t working right now");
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
        label: searchQuery?.trim() || candidate.title,
        uploadedBy: currentUserId,
      });
      if (att.localDataUrl) {
        setResolvedUrls((prev) => ({ ...prev, [att.id]: att.localDataUrl! }));
      }
      setWebSearchOpen(false);
      onChange([...attachments, att], att.label);
    } catch {
      setErrorMsg("That photo can’t be saved. Pick another.");
    } finally {
      setImportingId(null);
    }
  }

  function handleRename(att: ImageAttachment, name: string) {
    const label = name.trim();
    if (!label || label === att.label) return;
    onChange(attachments.map((a) => (a.id === att.id ? { ...a, label } : a)));
  }

  function handleDelete(att: ImageAttachment) {
    void deleteTripImage(tripId, att.id, att.cloud);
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
                className={`group relative overflow-hidden rounded-lg border border-line bg-wash ${
                  compact ? "h-16 w-20" : "aspect-[4/3]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setLightboxImg(att)}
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
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-hint">
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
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
      {canEdit && attachments.length < maxImages && (
        <div className="flex flex-wrap items-center gap-x-5">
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
              aria-expanded={webSearchOpen}
              className="text-action"
            >
              <Globe aria-hidden="true" />
              <span>{webSearchOpen ? "Close search" : "Find online"}</span>
            </button>
          )}
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="text-action"
          >
            {uploading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{uploading ? "Saving…" : uploadButtonLabel}</span>
          </button>
        </div>
      )}

      {/* Internet Photo Finder Drawer */}
      {webSearchOpen && (
        <div className="space-y-2.5">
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
              placeholder="Search photos"
              className="sheet-field flex-1"
            />
            <button
              type="button"
              disabled={webSearching}
              onClick={() => void runWebPhotoSearch(webQuery)}
              className="primary disabled:opacity-60"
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
            <div className="flex items-center justify-center gap-2 py-5 text-sm text-accent">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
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
                    disabled={Boolean(importingId)}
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

        </div>
      )}

      {errorMsg && (
        <p className="text-sm font-medium text-danger">{errorMsg}</p>
      )}

      <ModalSheet
        open={Boolean(lightboxImg)}
        onClose={() => setLightboxImg(null)}
        title="Image preview"
        actions={
          lightboxImg && (
            <>
              <IconButton icon={Download} label="Download" onClick={() => handleDownload(lightboxImg)} />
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
                defaultValue={lightboxImg.label}
                readOnly={!canEdit}
                onBlur={(e) => handleRename(lightboxImg, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  e.currentTarget.blur();
                }}
                className="sheet-field w-full"
              />
            </Field>
            </div>
            <div className="flex items-center justify-center rounded-lg bg-wash p-3">
              {resolvedUrls[lightboxImg.id] ?? lightboxImg.localDataUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={resolvedUrls[lightboxImg.id] ?? lightboxImg.localDataUrl}
                  alt={lightboxImg.label}
                  className="max-h-[70dvh] w-auto rounded-lg object-contain"
                />
              ) : (
                <div className="flex flex-col items-center gap-2 py-16 text-muted">
                  <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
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
