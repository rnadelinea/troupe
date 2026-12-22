"use client";

import type { ReactNode } from "react";
import { Bookmark } from "lucide-react";
import { PlacePhoto } from "@/components/PlacePhoto";
import { getEffectiveField, type SavedPlace } from "@/types/trip";

export function SaveButton({
  place,
  saved,
  onToggle,
  onPhoto = false,
}: {
  place: SavedPlace;
  saved: boolean;
  onToggle: () => void;
  onPhoto?: boolean;
}) {
  const label = saved ? `Remove ${place.name} from Saved` : `Save ${place.name}`;
  return (
    <button
      type="button"
      className={`icon-button save-button ${onPhoto ? "on-photo" : ""}`}
      aria-pressed={saved}
      aria-label={label}
      title={label}
      onClick={onToggle}
    >
      <Bookmark aria-hidden="true" fill={saved ? "currentColor" : "none"} />
    </button>
  );
}

interface PlaceCardProps {
  tripId: string;
  place: SavedPlace;
  saved: boolean;
  /** What to know at a glance, under the name */
  meta: ReactNode;
  onOpen: () => void;
  onToggleSave: () => void;
}

export function PlaceCard({
  tripId,
  place,
  saved,
  meta,
  onOpen,
  onToggleSave,
}: PlaceCardProps) {
  return (
    <article className="guide-item">
      <div className="guide-image">
        <button type="button" className="cover" aria-label={`Open ${place.name}`} onClick={onOpen}>
          <PlacePhoto
            tripId={tripId}
            name={place.name}
            city={getEffectiveField(place.location)?.city}
            category={place.category}
            guideId={place.guideId}
            attachment={place.attachments?.[0]}
          />
        </button>
        <SaveButton place={place} saved={saved} onToggle={onToggleSave} onPhoto />
      </div>
      <div className="guide-caption">
        <button type="button" aria-haspopup="dialog" onClick={onOpen}>
          <strong>{place.name}</strong>
          <span className="meta">{meta}</span>
        </button>
      </div>
    </article>
  );
}
