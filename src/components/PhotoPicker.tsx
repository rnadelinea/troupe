"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Dots } from "@/components/Dots";
import { ImagePlus } from "@/components/icons";
import { PlacePhoto } from "@/components/PlacePhoto";
import {
  deleteTripImage,
  importInternetPhotoToTrip,
  searchInternetPhotosClient,
  uploadTripImage,
  type InternetPhotoCandidate,
} from "@/lib/image-store";
import { useCanEdit } from "@/lib/can-edit";
import type { ImageAttachment, PlaceCategory } from "@/types/trip";

interface PhotoPickerProps {
  tripId: string;
  firebaseUid: string | null;
  currentUserId: string;
  name: string;
  city?: string;
  category: PlaceCategory;
  guideId?: string;
  /** The first one is the photo that shows */
  attachments: ImageAttachment[];
  onChange: (next: ImageAttachment[]) => void;
  onPending: (pending: boolean) => void;
  /** What sits beside the photo */
  children: React.ReactNode;
}

/** A small photo. Tapping it opens a row of others to swap in. */
export function PhotoPicker({
  tripId,
  firebaseUid,
  currentUserId,
  name,
  city,
  category,
  guideId,
  attachments,
  onChange,
  onPending,
  children,
}: PhotoPickerProps) {
  const canEdit = useCanEdit();
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState<InternetPhotoCandidate[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const latest = useRef({ attachments, onChange, canEdit });
  const request = useRef(0);
  useLayoutEffect(() => {
    latest.current = { attachments, onChange, canEdit };
  });
  useLayoutEffect(() => () => {
    request.current++;
    onPending(false);
  }, [onPending]);

  useEffect(() => {
    if (!open || found) return;
    let cancelled = false;
    searchInternetPhotosClient(name, city)
      .catch(() => [])
      .then((photos) => {
        if (!cancelled) setFound(photos);
      });
    return () => {
      cancelled = true;
    };
  }, [open, found, name, city]);

  async function choose(id: string, load: () => Promise<ImageAttachment>, failed: string) {
    if (busy || !canEdit) return;
    const turn = ++request.current;
    onPending(true);
    setBusy(id);
    setError("");
    try {
      const photo = await load();
      if (turn !== request.current || !latest.current.canEdit) {
        void deleteTripImage(tripId, photo.id, photo.cloud);
        return;
      }
      latest.current.onChange([photo, ...latest.current.attachments]);
      setOpen(false);
    } catch {
      if (turn === request.current) setError(failed);
    } finally {
      if (turn === request.current) {
        setBusy(null);
        onPending(false);
      }
    }
  }

  return (
    <div>
      <div className="photo-row">
        <button
          type="button"
          className="photo-swap"
          aria-label="Change photo"
          title="Change photo"
          aria-expanded={open}
          disabled={!canEdit || Boolean(busy)}
          onClick={() => setOpen(!open)}
        >
          <PlacePhoto thumbnail="small"
            key={attachments[0]?.id ?? "auto"}
            tripId={tripId}
            name={name}
            city={city}
            category={category}
            guideId={guideId}
            attachment={attachments[0]}
          />
        </button>
        {children}
      </div>

      {open && canEdit && (
        <div className="photo-choices no-scrollbar" role="group" aria-label="Choose a photo">
          <button
            type="button"
            aria-label="Upload a photo"
            title="Upload a photo"
            disabled={Boolean(busy)}
            onClick={() => fileRef.current?.click()}
          >
            {busy === "upload" ? (
              <Dots />
            ) : (
              <ImagePlus aria-hidden="true" />
            )}
            Upload
          </button>
          {attachments.slice(1).map((photo) => (
            <button
              key={photo.id}
              type="button"
              aria-label={`Use ${photo.label}`}
              disabled={Boolean(busy)}
              onClick={() => {
                onChange([photo, ...attachments.filter((a) => a.id !== photo.id)]);
                setOpen(false);
              }}
            >
              <PlacePhoto tripId={tripId} name={photo.label} category={category} attachment={photo} />
            </button>
          ))}
          {!found && <Dots label="Finding photos" />}
          {found?.map((photo) => (
            <button
              key={photo.id}
              type="button"
              aria-label={`Use ${photo.title}`}
              disabled={Boolean(busy)}
              onClick={() =>
                void choose(
                  photo.id,
                  () =>
                    importInternetPhotoToTrip({
                      tripId,
                      firebaseUid,
                      imageUrl: photo.fullUrl,
                      label: name,
                      uploadedBy: currentUserId,
                    }),
                  "That photo can’t be saved. Pick another."
                )
              }
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo.thumbUrl} alt="" loading="lazy" />
              {busy === photo.id && <Dots />}
            </button>
          ))}
        </div>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          void choose(
            "upload",
            () => uploadTripImage({ tripId, firebaseUid, file, uploadedBy: currentUserId }),
            "Use a JPG, PNG or WebP image"
          );
        }}
      />
      {error && (
        <p role="alert" className="pb-2 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
