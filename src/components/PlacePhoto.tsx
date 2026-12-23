"use client";

import { memo, useEffect, useRef, useState } from "react";
import { PlaceIcon } from "@/components/PlaceIcon";
import { railwayLogo } from "@/lib/brands";
import { findGuide, guidePhotoUrl } from "@/lib/guide";
import { useLocalMedia } from "./TripMedia";
import { getTripImageDataUrl } from "@/lib/image-store";
import { placeArt, plainArt } from "@/lib/place-art";
import { checkedPhoto } from "@/lib/place-photos";
import type { ImageAttachment, PlaceCategory } from "@/types/trip";

const decoded = (url: string) => {
  const image = new Image();
  image.src = url;
  return image.decode().catch(() => {});
};
/** A photo fades in when it has loaded. One that's already here shows at once. */
const hideUntilLoaded = (img: HTMLImageElement | null) => {
  if (img && !img.complete) img.dataset.loading = "";
};
const showLoaded = (e: React.SyntheticEvent<HTMLImageElement>) => {
  delete e.currentTarget.dataset.loading;
};

interface PlacePhotoProps {
  tripId: string;
  name: string;
  city?: string;
  category: PlaceCategory;
  guideId?: string;
  /** Personal photos take priority over the downloaded guide. */
  attachment?: ImageAttachment;
  thumbnail?: "small" | "card";
}

export const PlacePhoto = memo(function PlacePhoto({
  tripId,
  name,
  city,
  category,
  guideId,
  attachment,
  thumbnail,
}: PlacePhotoProps) {
  const ref = useRef<HTMLElement | null>(null);
  const checked = checkedPhoto(name, city);
  const original = guidePhotoUrl(findGuide({ guideId, name })) ?? checked?.url ?? null;
  const guideUrl = thumbnail && original
    ? original.replace(/\/(guide|places)\/([^/]+\.webp)$/, `/thumbs/${thumbnail}/$1/$2`)
    : original;
  const [found, setFound] = useState<string | null>(null);
  const local = useLocalMedia(attachment ? null : guideUrl);

  useEffect(() => {
    setFound(attachment?.localDataUrl ?? null);
    if (!attachment || attachment.localDataUrl || !ref.current) return;
    // Only look a photo up once its card is about to be seen
    let cancelled = false;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        const lookup = getTripImageDataUrl(tripId, attachment.id);
        void lookup
          .then(async (url) => {
            // Shown only once it can be drawn at once, so it fades in whole
            if (url) await decoded(url);
            if (!cancelled) setFound(url);
          })
          .catch(() => {});
      },
      { rootMargin: "300px" }
    );
    observer.observe(ref.current);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [tripId, name, city, category, attachment]);

  const src = found ?? local;
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return (
      <img
        ref={image => {
          ref.current = image;
          hideUntilLoaded(image);
        }}
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        className={found && !attachment?.localDataUrl ? "photo arrived" : "photo"}
        onLoad={showLoaded}
        onError={showLoaded}
      />
    );
  }
  const railway = category === "transit" ? railwayLogo(name, thumbnail === "small") : undefined;
  if (railway) {
    return (
      <span ref={node => { ref.current = node; }} className="placeholder-photo with-logo">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={railway} alt="" />
      </span>
    );
  }
  // Until there's a photo, a well-known place has its own drawing, and any other the one for its type
  const art = (category === "stay" ? null : placeArt(name)) ?? plainArt(category);
  return (
    <span ref={node => { ref.current = node; }} className="placeholder-photo">
      <PlaceIcon art={art} />
    </span>
  );
});
