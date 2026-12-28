"use client";

import { memo } from "react";
import { useCanEdit } from "@/lib/can-edit";
import { flyToSaved, rememberPicture } from "@/lib/flight";
import { calm, ease } from "@/lib/motion";
import type { MouseEvent, ReactNode } from "react";
import { Bookmark } from "@/components/icons";
import { KlookBadge } from "@/components/KlookOptions";
import { PlacePhoto } from "@/components/PlacePhoto";
import { getEffectiveField, type SavedPlace } from "@/types/trip";

export const plainName = (name: string) => name.replace(/\s*\(.*?\)/g, "").trim() || name;

/** The photo or drawing on the card around a button */
export const pictureNear = (button: HTMLElement) =>
  button.closest("article")?.querySelector<HTMLElement>("img.photo, .place-icon") ?? null;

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
  const canEdit = useCanEdit();
  if (!canEdit) return null;
  const label = saved ? `Remove ${place.name} from Saved` : `Save ${place.name}`;
  return (
    <button
      type="button"
      className={`icon-button save-button ${onPhoto ? "on-photo" : ""}`}
      aria-pressed={saved}
      aria-label={label}
      title={label}
      onClick={(e) => {
        // The ribbon unfurls from its top edge as it fills
        if (!saved && !calm())
          e.currentTarget.querySelector("svg")?.animate(
            [
              { transformOrigin: "50% 15%", transform: "scaleY(0.4)" },
              { transformOrigin: "50% 15%", transform: "scaleY(1.14)", offset: 0.5 },
              { transformOrigin: "50% 15%", transform: "none" },
            ],
            { duration: 380, easing: ease }
          );
        const picture = !saved && pictureNear(e.currentTarget);
        if (picture) flyToSaved(picture);
        onToggle();
      }}
    >
      <Bookmark aria-hidden="true" fill={saved ? "currentColor" : "none"} />
    </button>
  );
}

export type PlaceLook = "normal" | "list" | "icons" | "shop";

interface PlaceCardProps {
  tripId: string;
  place: SavedPlace;
  saved: boolean;
  /** One short line under the name */
  meta?: ReactNode;
  /** One of Explore's views */
  look?: PlaceLook;
  onOpen: (place: SavedPlace) => void;
  onToggleSave: (place: SavedPlace) => void;
}

export const PlaceCard = memo(function PlaceCard({
  tripId,
  place,
  saved,
  meta,
  look,
  onOpen,
  onToggleSave,
}: PlaceCardProps) {
  // The small views stay quiet: a place is saved from its sheet, and only saved ones are marked
  const save = look !== "icons" && (look !== "list" || saved) && (
    <SaveButton place={place} saved={saved} onToggle={() => onToggleSave(place)} onPhoto={look !== "list"} />
  );
  const open = (e: MouseEvent<HTMLElement>) => {
    const picture = pictureNear(e.currentTarget);
    if (picture) rememberPicture(picture);
    onOpen(place);
  };
  const name = look ? plainName(place.name) : place.name;
  return (
    <article className={`guide-item ${look === "list" ? "compact" : ""}`}>
      <div className="guide-image">
        <button type="button" className="cover" aria-label={`Open ${place.name}`} onClick={open}>
          <PlacePhoto thumbnail={look === "list" || look === "icons" ? "small" : "card"}
            tripId={tripId}
            name={place.name}
            city={getEffectiveField(place.location)?.city}
            category={place.category}
            guideId={place.guideId}
            attachment={place.attachments?.[0]}
          />
          <KlookBadge names={[place.name]} url={place.klookUrl} />
        </button>
        {look !== "list" && save}
      </div>
      <div className="guide-caption">
        <button type="button" aria-haspopup="dialog" onClick={open}>
          <strong>{name}</strong>
          {meta && <span className="meta">{meta}</span>}
        </button>
      </div>
      {look === "list" && save}
    </article>
  );
});
