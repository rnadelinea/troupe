"use client";

import { useEffect, useState } from "react";
import {
  Check,
  ExternalLink,
  Loader2,
  Pencil,
  RefreshCw,
} from "lucide-react";
import { ModalSheet } from "@/components/ModalSheet";
import {
  convertToPhp,
  formatPhp,
  SUPPORTED_CURRENCIES,
} from "@/lib/currency";
import {
  getEffectiveField,
  type CurrencyCode,
  type ExchangeRatesState,
  type ItineraryItem,
  type TransportMode,
  type TravelSegment,
  type TravelTimeValue,
  type TripMember,
} from "@/types/trip";

interface TravelSegmentModalProps {
  open: boolean;
  fromItem: ItineraryItem | null;
  toItem: ItineraryItem | null;
  segment: TravelSegment | null;
  members: TripMember[];
  currentUserId: string;
  rates: ExchangeRatesState;
  onClose: () => void;
  onSave: (
    segment: TravelSegment,
    summary: string,
    detail?: string,
    isRefetch?: boolean
  ) => void;
}

export function TravelSegmentModal({
  open,
  fromItem,
  toItem,
  segment,
  members,
  currentUserId,
  rates,
  onClose,
  onSave,
}: TravelSegmentModalProps) {
  const [mode, setMode] = useState<TransportMode>("transit");
  const [minutes, setMinutes] = useState(20);
  const [noteSummary, setNoteSummary] = useState("");
  const [fareAmount, setFareAmount] = useState("0");
  const [fareCurrency, setFareCurrency] = useState<CurrencyCode>("JPY");
  const [dirty, setDirty] = useState(false);
  const [refetching, setRefetching] = useState(false);
  const [freshOffer, setFreshOffer] = useState<{
    travelTime: TravelTimeValue;
    estimatedFare?: { amount: number; currency: CurrencyCode };
    sourceLabel: string;
  } | null>(null);

  useEffect(() => {
    if (!open || !segment) return;
    const tt = getEffectiveField(segment.travelTime);
    setMode(tt?.mode ?? "transit");
    setMinutes(tt?.minutes ?? 20);
    setNoteSummary(tt?.summary ?? "");
    const fare = segment.transitFare
      ? getEffectiveField(segment.transitFare)
      : null;
    setFareAmount(fare ? String(fare.amount) : "0");
    setFareCurrency(fare?.currency ?? "JPY");
    setDirty(false);
    setFreshOffer(null);
  }, [open, segment]);

  if (!fromItem || !toItem || !segment) return null;

  const fromLoc = getEffectiveField(fromItem.location);
  const toLoc = getEffectiveField(toItem.location);

  const mapsDirUrl =
    fromLoc && toLoc
      ? `https://www.google.com/maps/dir/?api=1&hl=en&origin=${encodeURIComponent(
          `${fromLoc.lat},${fromLoc.lng}`
        )}&destination=${encodeURIComponent(
          `${toLoc.lat},${toLoc.lng}`
        )}&travelmode=${mode === "walk" ? "walking" : mode === "drive" ? "driving" : "transit"}`
      : null;

  async function handleRefetch(targetMode: TransportMode = mode) {
    if (!fromLoc || !toLoc) return;
    setRefetching(true);
    setFreshOffer(null);
    try {
      const res = await fetch("/api/travel-time", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          from: fromLoc,
          to: toLoc,
          mode: targetMode,
        }),
      });
      const data = (await res.json()) as {
        travelTime?: TravelTimeValue;
        estimatedFare?: { amount: number; currency: CurrencyCode };
        sourceLabel?: string;
      };
      if (data.travelTime) {
        setFreshOffer({
          travelTime: data.travelTime,
          estimatedFare: data.estimatedFare,
          sourceLabel: data.sourceLabel ?? "Live Route",
        });
      }
    } finally {
      setRefetching(false);
    }
  }

  function applyFreshRoute() {
    if (!freshOffer || !segment || !fromItem || !toItem) return;
    const now = new Date().toISOString();
    setMode(freshOffer.travelTime.mode);
    setMinutes(freshOffer.travelTime.minutes);
    setNoteSummary(freshOffer.travelTime.summary ?? "");
    if (freshOffer.estimatedFare) {
      setFareAmount(String(freshOffer.estimatedFare.amount));
      setFareCurrency(freshOffer.estimatedFare.currency);
    }
    setDirty(false);

    const updated: TravelSegment = {
      ...segment,
      travelTime: {
        auto: freshOffer.travelTime,
        manual: null,
        isOverridden: false,
        source: "maps",
        sourceLabel: freshOffer.sourceLabel,
        fetchedAt: now,
      },
      transitFare: freshOffer.estimatedFare
        ? {
            auto: {
              amount: freshOffer.estimatedFare.amount,
              currency: freshOffer.estimatedFare.currency,
              unit: "per_person",
            },
            manual: null,
            isOverridden: false,
            source: "maps",
            sourceLabel: "Transit Est.",
            fetchedAt: now,
          }
        : undefined,
    };

    onSave(
      updated,
      `Re-fetched travel time (${fromItem.title} → ${toItem.title})`,
      `${freshOffer.travelTime.minutes} min via ${freshOffer.travelTime.mode}`,
      true
    );
    setFreshOffer(null);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!segment || !fromItem || !toItem) return;
    const now = new Date().toISOString();
    const currentAuto = segment.travelTime.auto;
    const parsedFare = Math.max(0, Number(fareAmount) || 0);

    const updated: TravelSegment = {
      ...segment,
      travelTime: {
        ...segment.travelTime,
        manual: {
          minutes: Math.max(1, minutes),
          distanceKm: currentAuto?.distanceKm ?? 2.5,
          mode,
          summary: noteSummary.trim() || `${minutes} min ${mode}`,
        },
        isOverridden: true,
        editedBy: currentUserId,
        editedAt: now,
      },
      transitFare:
        parsedFare > 0
          ? {
              auto: segment.transitFare?.auto ?? null,
              manual: {
                amount: parsedFare,
                currency: fareCurrency,
                unit: "per_person",
              },
              isOverridden: true,
              source: "manual",
              editedBy: currentUserId,
              editedAt: now,
            }
          : undefined,
    };

    onSave(
      updated,
      `Manually edited travel time (${fromItem.title} → ${toItem.title})`,
      `${minutes} min (${mode})${parsedFare > 0 ? ` · ${fareCurrency} ${parsedFare}` : ""}`
    );
    onClose();
  }

  const editorName = members.find(
    (m) => m.id === segment.travelTime.editedBy
  )?.name;
  const phpFare = convertToPhp(
    Math.max(0, Number(fareAmount) || 0),
    fareCurrency,
    rates.toPhp
  );

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title="Travel Time & Transit"
      subtitle={`${fromItem.title} → ${toItem.title}`}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {segment.travelTime.isOverridden || dirty ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-800">
                <Pencil className="h-3 w-3" aria-hidden="true" />
                Edited manually{editorName ? ` by ${editorName}` : ""}
              </span>
            ) : (
              <span className="rounded-full bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-800">
                Auto-computed route
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => void handleRefetch(mode)}
            disabled={refetching}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50 disabled:opacity-60"
          >
            {refetching ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>Re-fetch from Internet</span>
          </button>
        </div>

        {freshOffer && (
          <div className="rounded-xl border border-teal-200 bg-teal-50 p-3 text-xs">
            <p className="font-semibold text-teal-900">
              {freshOffer.sourceLabel}: {freshOffer.travelTime.minutes} min (
              {freshOffer.travelTime.distanceKm} km · {freshOffer.travelTime.mode})
            </p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={applyFreshRoute}
                className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-[11px] font-semibold text-white"
              >
                <Check className="h-3 w-3" aria-hidden="true" />
                Apply Live Route
              </button>
              <button
                type="button"
                onClick={() => setFreshOffer(null)}
                className="rounded-lg bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-600 border border-slate-200"
              >
                Keep Mine
              </button>
            </div>
          </div>
        )}

        {/* Mode selector */}
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-700">
            Transport Mode
          </label>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: "transit", label: "Transit" },
                { id: "walk", label: "Walk" },
                { id: "drive", label: "Taxi" },
                { id: "shinkansen", label: "Shinkansen" },
                { id: "flight", label: "Flight" },
              ] as const
            ).map((opt) => {
              const selected = mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setMode(opt.id);
                    setDirty(true);
                    void handleRefetch(opt.id);
                  }}
                  className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                    selected
                      ? "border-violet-600 bg-violet-600 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Travel Time (minutes)
            </label>
            <input
              type="number"
              min="1"
              max="1440"
              value={minutes}
              onChange={(e) => {
                setMinutes(Number(e.target.value) || 0);
                setDirty(true);
              }}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold tabular-nums outline-none focus:border-teal-600 focus:bg-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Transit Fare / pax
            </label>
            <div className="flex gap-1.5">
              <input
                type="number"
                min="0"
                step="any"
                value={fareAmount}
                onChange={(e) => {
                  setFareAmount(e.target.value);
                  setDirty(true);
                }}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2.5 text-sm font-semibold tabular-nums outline-none focus:border-teal-600 focus:bg-white"
              />
              <select
                aria-label="Transit fare currency"
                value={fareCurrency}
                onChange={(e) => {
                  setFareCurrency(e.target.value as CurrencyCode);
                  setDirty(true);
                }}
                className="rounded-xl border border-slate-200 bg-slate-50 px-2 py-2 text-xs outline-none focus:border-teal-600"
              >
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            {phpFare > 0 && (
              <p className="mt-1 text-[11px] font-medium text-teal-700 tabular-nums">
                ≈ {formatPhp(phpFare)} / pax
              </p>
            )}
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Route Note (optional)
          </label>
          <input
            type="text"
            value={noteSummary}
            onChange={(e) => {
              setNoteSummary(e.target.value);
              setDirty(true);
            }}
            placeholder="e.g., Yurikamome Line from Shimbashi or private van"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-teal-600 focus:bg-white"
          />
        </div>

        <div className="flex items-center gap-2 pt-1">
          {mapsDirUrl && (
            <a
              href={mapsDirUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <span>Maps</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}
          <button
            type="submit"
            className="flex-1 rounded-xl bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
          >
            Save Travel Override
          </button>
        </div>
      </form>
    </ModalSheet>
  );
}
