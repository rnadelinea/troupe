"use client";

import { ExternalLink, RefreshCw } from "lucide-react";
import { Dots } from "@/components/Dots";
import { Field } from "@/components/Field";
import { More } from "@/components/More";
import { Offer } from "@/components/Offer";
import { buildSinglePlaceMapsUrl } from "@/lib/google-maps";
import type { LocationValue } from "@/types/trip";

interface ItemLocationSectionProps {
  title: string;
  address: string;
  onAddressChange: (value: string) => void;
  city: string;
  onCityChange: (value: string) => void;
  mapsLocation: LocationValue | null;
  removed: boolean;
  locationRefetching: boolean;
  foundNone: "price" | "address" | null;
  freshLocationOffer: LocationValue | null;
  onRefetchLocation: () => void;
  onApplyFreshLocation: () => void;
  onDismissFreshLocation: () => void;
}

export function ItemLocationSection({
  title,
  address,
  onAddressChange,
  city,
  onCityChange,
  mapsLocation,
  removed,
  locationRefetching,
  foundNone,
  freshLocationOffer,
  onRefetchLocation,
  onApplyFreshLocation,
  onDismissFreshLocation,
}: ItemLocationSectionProps) {
  return (
    <More label="Location" value={city || address}>
      <div className="space-y-1.5">
        {freshLocationOffer && (
          <Offer onUse={onApplyFreshLocation} onKeep={onDismissFreshLocation}>
            {freshLocationOffer.address}
          </Offer>
        )}

        <div className="slip">
          <Field label="Address">
            <input
              type="text"
              value={address}
              onChange={(e) => onAddressChange(e.target.value)}
              className="sheet-field w-full"
            />
          </Field>

          <Field label="City">
            <input
              type="text"
              value={city}
              onChange={(e) => onCityChange(e.target.value)}
              className="sheet-field w-full"
            />
          </Field>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <a
            href={buildSinglePlaceMapsUrl(title, mapsLocation)}
            target="_blank"
            rel="noreferrer"
            className="text-action"
          >
            <span>Google Maps</span>
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onRefetchLocation}
              disabled={locationRefetching || removed}
              className="text-action"
            >
              {locationRefetching ? (
                <Dots />
              ) : (
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
              )}
              <span role="status">
                {foundNone === "address" ? "No address found" : "Find address"}
              </span>
            </button>
          </div>
        </div>
      </div>
    </More>
  );
}
