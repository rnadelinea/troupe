"use client";

import { useEffect, useRef, useState } from "react";
import {
  BedDouble,
  Landmark,
  MapPin,
  Ticket,
  TrainFront,
  Utensils,
  type LucideIcon,
} from "lucide-react";
import { railwayLogo } from "@/lib/brands";
import { findGuide, guidePhotoUrl } from "@/lib/guide";
import { fetchAutoCoverPhotoUrl, getTripImageDataUrl } from "@/lib/image-store";
import type { ImageAttachment, PlaceCategory } from "@/types/trip";

export const CATEGORY_ICON: Record<PlaceCategory, LucideIcon> = {
  activity: Ticket,
  food: Utensils,
  sight: Landmark,
  stay: BedDouble,
  transit: TrainFront,
  other: MapPin,
};

interface PlacePhotoProps {
  tripId: string;
  name: string;
  city?: string;
  category: PlaceCategory;
  guideId?: string;
  /** The group's own photo comes first, then the guide's, then one from the web */
  attachment?: ImageAttachment;
}

export function PlacePhoto({
  tripId,
  name,
  city,
  category,
  guideId,
  attachment,
}: PlacePhotoProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const guideUrl = guidePhotoUrl(findGuide({ guideId, name }));
  const [found, setFound] = useState<string | null>(null);
  const needsLookup = Boolean(attachment) || !guideUrl;

  useEffect(() => {
    setFound(attachment?.localDataUrl ?? null);
    if (!needsLookup || attachment?.localDataUrl || !ref.current) return;
    // Only look a photo up once its card is about to be seen
    let cancelled = false;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        const lookup = attachment
          ? getTripImageDataUrl(tripId, attachment.id)
          : category === "transit"
            ? Promise.resolve(null)
            : fetchAutoCoverPhotoUrl(name, city);
        void lookup
          .then((url) => {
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
  }, [tripId, name, city, category, attachment, needsLookup]);

  const src = found ?? guideUrl;
  const Icon = CATEGORY_ICON[category];
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" loading="lazy" decoding="async" />;
  }
  const railway = category === "transit" ? railwayLogo(name) : undefined;
  if (railway) {
    return (
      <span ref={ref} className="placeholder-photo with-logo">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={railway} alt="" />
      </span>
    );
  }
  return (
    <span ref={ref} className="placeholder-photo">
      <Icon aria-hidden="true" />
    </span>
  );
}
