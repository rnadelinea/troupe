"use client";

import { memo, useEffect, useRef, useState } from "react";
import { PlaceIcon } from "@/components/PlaceIcon";
import { railwayLogo } from "@/lib/brands";
import { findGuide, guidePhotoUrl } from "@/lib/guide";
import { usePhoto } from "./TripMedia";
import { getTripImageDataUrl } from "@/lib/image-store";
import { plainArt } from "@/lib/plain-art";
import { usePlaceArt } from "@/lib/use-place-art";
import { usePlaceDetails } from "@/lib/place-details";
import { checkedPhoto } from "@/lib/place-photos";
import type { ImageAttachment, PlaceCategory } from "@/types/trip";

const decoded = (url: string) => {
  const image = new Image();
  image.src = url;
  return image.decode().catch(() => {});
};
/** A photo fades in when it has loaded. One that's already here shows at once. */
const hideUntilLoaded = (img: HTMLImageElement | null) => {
  if (img && !img.complete) img.dataset.loading = String(performance.now());
};
/** One kept on the phone takes a moment too, and fading in on every visit would look like loading */
const AT_ONCE_MS = 200;
const showLoaded = (e: React.SyntheticEvent<HTMLImageElement>) => {
  const img = e.currentTarget;
  const quick = performance.now() - Number(img.dataset.loading) < AT_ONCE_MS;
  if (quick) img.style.transition = "none";
  delete img.dataset.loading;
  if (!quick) return;
  void img.offsetWidth;
  img.style.transition = "";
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
  usePlaceDetails(city);
  const checked = checkedPhoto(name, city);
  const original = checked?.url ?? guidePhotoUrl(findGuide({ guideId, name })) ?? null;
  const guideUrl = thumbnail && original
    ? original.replace(/\/(guide|places|non-commercial-photos)\/([^/]+\.webp)$/, `/thumbs/${thumbnail}/$1/$2`)
    : original;
  const [found, setFound] = useState<string | null>(null);
  const photo = usePhoto(attachment ? null : guideUrl);
  /** The guide photo that has been drawn, or that turned out not to load */
  const [shown, setShown] = useState<string>();
  const [broken, setBroken] = useState<string>();
  const placeArt = usePlaceArt();

  useEffect(() => {
    setFound(attachment?.localDataUrl ?? null);
    if (!attachment || attachment.localDataUrl || !ref.current) return;
    // Only look a photo up once its card is about to be seen
    let cancelled = false;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        const lookup = getTripImageDataUrl(tripId, attachment.id, undefined, attachment.cloud);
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

  if (found) {
    // eslint-disable-next-line @next/next/no-img-element
    return (
      <img
        ref={image => {
          ref.current = image;
          hideUntilLoaded(image);
        }}
        src={found}
        alt=""
        loading="lazy"
        decoding="async"
        className={attachment?.localDataUrl ? "photo" : "photo arrived"}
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
  // Until its photo has loaded, a well-known place has its own drawing, and any other the one for its type
  const art = (category === "stay" ? null : placeArt(name)) ?? plainArt(category);
  return (
    <span ref={node => { ref.current = node; }} className="placeholder-photo">
      {(!photo || shown !== photo) && <PlaceIcon art={art} />}
      {photo && broken !== photo && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={photo}
          src={photo}
          alt=""
          loading="lazy"
          decoding="async"
          className="photo over-drawing"
          style={checked?.focus ? { objectPosition: checked.focus } : undefined}
          ref={hideUntilLoaded}
          onLoad={(e) => {
            const image = e.currentTarget;
            showLoaded(e);
            // The drawing goes once the photo has faded in over it
            setTimeout(() => image.isConnected && setShown(photo), 400);
          }}
          onError={() => setBroken(photo)}
        />
      )}
    </span>
  );
});
