"use client";

import { useEffect, useState } from "react";
import {
  Check,
  ExternalLink,
  Loader2,
  RefreshCw,
  Trash2,
  X,
  Minus,
  Plus,
} from "lucide-react";
import { ChecklistSection } from "@/components/ChecklistSection";
import { CoverPhotoBanner } from "@/components/CoverPhotoBanner";
import { GuideCard } from "@/components/GuideCard";
import { ImageAttachmentsPanel } from "@/components/ImageAttachmentsPanel";
import { More } from "@/components/More";
import { ModalSheet } from "@/components/ModalSheet";
import { resolveCityMeta } from "@/lib/city-catalog";
import {
  fetchTravelTimeClient,
  searchPlacesClient,
} from "@/lib/client-services";
import {
  convertToPhp,
  formatCurrency,
  formatPhp,
  getBudgetPhpGroupTotal,
  getBudgetPhpPerPerson,
  SUPPORTED_CURRENCIES,
} from "@/lib/currency";
import { buildSinglePlaceMapsUrl } from "@/lib/google-maps";
import { findGuide, guidePhotoUrl } from "@/lib/guide";
import { lookupKlookClient } from "@/lib/klook-client";
import { formatDuration, formatMinutesToTime } from "@/lib/travel";
import { formatDayShortDate } from "@/lib/trip-helpers";
import {
  getEffectiveField,
  type BudgetValue,
  type CurrencyCode,
  type ExchangeRatesState,
  type ImageAttachment,
  type ItemChecklistEntry,
  type ItemVoucherLink,
  type ItineraryItem,
  type KlookPackageOption,
  type LocationValue,
  type PlaceCategory,
  type TransportMode,
  type TravelSegment,
  type TravelTimeValue,
  type TripDay,
  type TripMember,
} from "@/types/trip";

interface ItemDetailModalProps {
  open: boolean;
  tripId: string;
  firebaseUid: string | null;
  item: ItineraryItem | null;
  previousItem: ItineraryItem | null;
  /** Closures, flights and last trains that clash with this stop */
  issues: string[];
  guideInSeason: boolean;
  onWatchReel: (code: string) => void;
  travelSegment: TravelSegment | null;
  days: TripDay[];
  members: TripMember[];
  currentUserId: string;
  rates: ExchangeRatesState;
  onClose: () => void;
  onSave: (
    updated: ItineraryItem,
    changeSummary: string,
    changeDetail?: string,
    isRefetch?: boolean
  ) => void;
  onSaveSegment: (
    segment: TravelSegment,
    summary: string,
    detail?: string,
    isRefetch?: boolean
  ) => void;
  onDelete: (item: ItineraryItem) => void;
}

const TRAVEL_MODES: Array<{ id: TransportMode; label: string }> = [
  { id: "transit", label: "Transit" },
  { id: "walk", label: "Walk" },
  { id: "drive", label: "Taxi" },
  { id: "shinkansen", label: "Shinkansen" },
  { id: "flight", label: "Flight" },
];

export function ItemDetailModal({
  open,
  tripId,
  firebaseUid,
  item,
  previousItem,
  issues,
  guideInSeason,
  onWatchReel,
  travelSegment,
  days,
  members,
  currentUserId,
  rates,
  onClose,
  onSave,
  onSaveSegment,
  onDelete,
}: ItemDetailModalProps) {
  // Schedule & core fields
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<PlaceCategory>("activity");
  const [dayId, setDayId] = useState("");
  const [startTimeStr, setStartTimeStr] = useState("09:00");
  const [durationMinutes, setDurationMinutes] = useState(90);
  const [isAllDay, setIsAllDay] = useState(false);

  // Card 1: Budget & Klook Pricing
  const [amount, setAmount] = useState("0");
  const [currency, setCurrency] = useState<CurrencyCode>("JPY");
  const [unit, setUnit] = useState<"per_person" | "group_total">("per_person");
  const [klookUrl, setKlookUrl] = useState("");
  const [showOptionalKlookInput, setShowOptionalKlookInput] = useState(false);
  const [selectedPackageId, setSelectedPackageId] = useState<string | null>(
    null
  );
  const [budgetDirty, setBudgetDirty] = useState(false);
  const [budgetRefetching, setBudgetRefetching] = useState(false);
  const [freshBudgetOffer, setFreshBudgetOffer] = useState<{
    budget: BudgetValue;
    sourceUrl?: string;
    sourceLabel: string;
  } | null>(null);

  // Card 2: Location & Pin
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [latStr, setLatStr] = useState("35.6762");
  const [lngStr, setLngStr] = useState("139.6503");
  const [locationDirty, setLocationDirty] = useState(false);
  const [locationRefetching, setLocationRefetching] = useState(false);
  const [freshLocationOffer, setFreshLocationOffer] =
    useState<LocationValue | null>(null);

  // Card 3: Travel Time From Previous
  const [travelMode, setTravelMode] = useState<TransportMode>("transit");
  const [travelMins, setTravelMins] = useState("15");
  const [travelFareAmt, setTravelFareAmt] = useState("0");
  const [travelFareCurr, setTravelFareCurr] = useState<CurrencyCode>("JPY");
  const [travelDirty, setTravelDirty] = useState(false);
  const [travelRefetching, setTravelRefetching] = useState(false);
  const [freshTravelOffer, setFreshTravelOffer] = useState<{
    travelTime: TravelTimeValue;
    estimatedFare?: { amount: number; currency: CurrencyCode };
    sourceLabel: string;
  } | null>(null);

  // Card 4: Notes, Checklist & Saved Links/Vouchers
  const [notes, setNotes] = useState("");
  const [checklist, setChecklist] = useState<ItemChecklistEntry[]>([]);
  const [savedLinks, setSavedLinks] = useState<ItemVoucherLink[]>([]);
  const [attachments, setAttachments] = useState<ImageAttachment[]>([]);
  const [newLinkLabel, setNewLinkLabel] = useState("");
  const [newLinkUrl, setNewLinkUrl] = useState("");

  useEffect(() => {
    if (!item || !open) return;
    setTitle(item.title);
    setCategory(item.category);
    setDayId(item.dayId);
    setStartTimeStr(formatMinutesToTime(item.startMinutes));
    setDurationMinutes(item.durationMinutes);
    setIsAllDay(Boolean(item.isAllDay));

    const effLoc = getEffectiveField(item.location);
    const cityFallback = resolveCityMeta(
      effLoc?.city || days.find((d) => d.id === item.dayId)?.city
    );
    const effBudget = getEffectiveField(item.budget);
    setAmount(effBudget ? String(effBudget.amount) : "0");
    setCurrency(effBudget?.currency ?? cityFallback?.currency ?? "PHP");
    setUnit(effBudget?.unit ?? "per_person");
    const url = item.klookUrl ?? item.budget.sourceUrl ?? "";
    setKlookUrl(url);
    setShowOptionalKlookInput(Boolean(url));
    const matchedPkg = item.klookPackages?.find(
      (p) =>
        effBudget &&
        p.price === effBudget.amount &&
        p.currency === effBudget.currency
    );
    setSelectedPackageId(matchedPkg?.id ?? null);
    setBudgetDirty(false);
    setFreshBudgetOffer(null);

    setAddress(effLoc?.address ?? "");
    setCity(effLoc?.city ?? cityFallback?.city ?? "");
    setLatStr(
      effLoc
        ? String(Number(effLoc.lat.toFixed(4)))
        : String(cityFallback?.lat ?? 14.5995)
    );
    setLngStr(
      effLoc
        ? String(Number(effLoc.lng.toFixed(4)))
        : String(cityFallback?.lng ?? 120.9842)
    );
    setLocationDirty(false);
    setFreshLocationOffer(null);

    if (travelSegment) {
      const tt = getEffectiveField(travelSegment.travelTime);
      setTravelMode(tt?.mode ?? "transit");
      setTravelMins(String(tt?.minutes ?? 15));
      const tf = travelSegment.transitFare
        ? getEffectiveField(travelSegment.transitFare)
        : null;
      setTravelFareAmt(tf ? String(tf.amount) : "0");
      setTravelFareCurr(tf?.currency ?? cityFallback?.currency ?? "PHP");
    }
    setTravelDirty(false);
    setFreshTravelOffer(null);

    setNotes(item.notes ?? "");
    setChecklist(item.checklist ?? []);
    setSavedLinks(
      item.savedLinks ??
        (url
          ? [{ id: "auto-klook", label: "Book on Klook", url }]
          : [])
    );
    setAttachments(item.attachments ?? []);
    setNewLinkLabel("");
    setNewLinkUrl("");
  }, [item, travelSegment, open]);

  if (!item) return null;

  const startMins = startTimeStr
    .split(":")
    .reduce((sum, part) => sum * 60 + (Number(part) || 0), 0);
  const travelerCount = Math.max(1, members.length);
  // Category-aware Klook logic:
  // Only show full Klook pricing UI when item has a Klook URL/packages OR is an activity/transit
  const hasKlookContext =
    Boolean(klookUrl.trim()) ||
    Boolean(item.klookPackages && item.klookPackages.length > 0) ||
    item.budget.source === "klook" ||
    category === "activity" ||
    category === "transit";

  const parsedAmount = Math.max(0, Number(amount) || 0);
  const effectiveDraftBudget: BudgetValue = {
    amount: parsedAmount,
    currency,
    unit,
  };
  const phpPerPax = getBudgetPhpPerPerson(
    effectiveDraftBudget,
    travelerCount,
    rates.toPhp
  );
  const phpGroupTotal = getBudgetPhpGroupTotal(
    effectiveDraftBudget,
    travelerCount,
    rates.toPhp
  );
  function buildDraftItem(): ItineraryItem {
    const now = new Date().toISOString();
    const [hh, mm] = startTimeStr.split(":").map(Number);
    const startMinutes =
      (Number.isFinite(hh) ? hh : 9) * 60 + (Number.isFinite(mm) ? mm : 0);

    return {
      ...item!,
      title: title.trim() || item!.title,
      category,
      dayId,
      startMinutes,
      durationMinutes,
      isAllDay,
      notes,
      checklist,
      savedLinks,
      attachments,
      klookUrl: klookUrl.trim() || undefined,
      updatedBy: currentUserId,
      updatedAt: now,
    };
  }

  // --- Card 1 Handlers: Budget & Klook ---
  function handleSelectPackage(pkg: KlookPackageOption) {
    setSelectedPackageId(pkg.id);
    setAmount(String(pkg.price));
    setCurrency(pkg.currency);
    setUnit("per_person");
    setBudgetDirty(false);

    const now = new Date().toISOString();
    const updated: ItineraryItem = {
      ...buildDraftItem(),
      budget: {
        ...item!.budget,
        auto: { amount: pkg.price, currency: pkg.currency, unit: "per_person" },
        manual: null,
        isOverridden: false,
        source: "klook",
        sourceLabel: `Klook · ${pkg.name}`,
        fetchedAt: now,
      },
    };
    onSave(
      updated,
      `Selected Klook package "${pkg.name}" for ${updated.title}`,
      `${formatCurrency(pkg.price, pkg.currency)}/pax`
    );
  }

  async function handleFetchFromKlook() {
    setBudgetRefetching(true);
    setFreshBudgetOffer(null);
    try {
      const targetUrl =
        klookUrl.trim() || item!.klookUrl || item!.budget.sourceUrl;
      const tripCities = Array.from(
        new Set(
          days
            .flatMap((d) => [d.city, d.transferToCity])
            .map((c) => (c ?? "").trim())
            .filter(Boolean)
        )
      );
      const activeDayCity =
        days.find((d) => d.id === dayId)?.city ?? tripCities[0] ?? "";
      const data = await lookupKlookClient(
        targetUrl
          ? { url: targetUrl, cityHint: city || activeDayCity, tripCities }
          : { query: title, cityHint: city || activeDayCity, tripCities }
      );
      const match = data.result ?? data.results?.[0];
      if (match) {
        setFreshBudgetOffer({
          budget: {
            amount: match.price,
            currency: match.currency,
            unit: "per_person",
          },
          sourceUrl: match.klookUrl,
          sourceLabel: "Klook",
        });
      } else if (item!.budget.auto) {
        setFreshBudgetOffer({
          budget: item!.budget.auto,
          sourceUrl: item!.budget.sourceUrl,
          sourceLabel: item!.budget.sourceLabel ?? "Auto Source",
        });
      }
    } finally {
      setBudgetRefetching(false);
    }
  }

  function applyFreshBudget() {
    if (!freshBudgetOffer) return;
    const now = new Date().toISOString();
    setAmount(String(freshBudgetOffer.budget.amount));
    setCurrency(freshBudgetOffer.budget.currency);
    setUnit(freshBudgetOffer.budget.unit);
    if (freshBudgetOffer.sourceUrl) setKlookUrl(freshBudgetOffer.sourceUrl);
    setBudgetDirty(false);

    const updated: ItineraryItem = {
      ...buildDraftItem(),
      klookUrl: freshBudgetOffer.sourceUrl ?? item!.klookUrl,
      budget: {
        auto: freshBudgetOffer.budget,
        manual: null,
        isOverridden: false,
        source: "klook",
        sourceLabel: freshBudgetOffer.sourceLabel,
        sourceUrl: freshBudgetOffer.sourceUrl ?? item!.budget.sourceUrl,
        fetchedAt: now,
      },
    };
    onSave(
      updated,
      `Re-fetched Klook price for ${updated.title}`,
      `${formatCurrency(
        freshBudgetOffer.budget.amount,
        freshBudgetOffer.budget.currency
      )} (≈ ${formatPhp(
        convertToPhp(
          freshBudgetOffer.budget.amount,
          freshBudgetOffer.budget.currency,
          rates.toPhp
        )
      )}/pax)`,
      true
    );
    setFreshBudgetOffer(null);
  }

  // --- Card 2 Handlers: Location & Pin ---
  async function handleRefetchLocation() {
    setLocationRefetching(true);
    setFreshLocationOffer(null);
    try {
      const data = await searchPlacesClient({ q: title, city });
      const first = data.results?.[0];
      if (first) {
        setFreshLocationOffer({
          address: first.address,
          city: first.city,
          lat: first.lat,
          lng: first.lng,
        });
      } else if (item!.location.auto) {
        setFreshLocationOffer(item!.location.auto);
      }
    } finally {
      setLocationRefetching(false);
    }
  }

  function applyFreshLocation() {
    if (!freshLocationOffer) return;
    const now = new Date().toISOString();
    setAddress(freshLocationOffer.address);
    setCity(freshLocationOffer.city);
    setLatStr(String(Number(freshLocationOffer.lat.toFixed(4))));
    setLngStr(String(Number(freshLocationOffer.lng.toFixed(4))));
    setLocationDirty(false);

    const updated: ItineraryItem = {
      ...buildDraftItem(),
      location: {
        auto: freshLocationOffer,
        manual: null,
        isOverridden: false,
        source: "nominatim",
        sourceLabel: "OSM / Web",
        fetchedAt: now,
      },
    };
    onSave(
      updated,
      `Re-fetched location for ${updated.title}`,
      freshLocationOffer.address,
      true
    );
    setFreshLocationOffer(null);
  }

  // --- Card 3 Handlers: Travel Time From Previous ---
  async function handleRefetchTravel(targetMode: TransportMode = travelMode) {
    if (!previousItem) return;
    const fromLoc = getEffectiveField(previousItem.location);
    const toLoc = getEffectiveField(item!.location);
    if (!fromLoc || !toLoc) return;

    setTravelRefetching(true);
    setFreshTravelOffer(null);
    try {
      const data = await fetchTravelTimeClient({
        from: fromLoc,
        to: toLoc,
        mode: targetMode,
      });
      if (data.travelTime) {
        setFreshTravelOffer({
          travelTime: data.travelTime,
          estimatedFare: data.estimatedFare,
          sourceLabel: data.sourceLabel ?? "Auto Route",
        });
      }
    } finally {
      setTravelRefetching(false);
    }
  }

  function handleSaveManualTravel() {
    if (!previousItem || !travelSegment) return;
    const now = new Date().toISOString();
    const mins = Math.max(1, Number(travelMins) || 15);
    const fare = Math.max(0, Number(travelFareAmt) || 0);

    const updatedSeg: TravelSegment = {
      ...travelSegment,
      travelTime: {
        ...travelSegment.travelTime,
        manual: {
          minutes: mins,
          distanceKm: travelSegment.travelTime.auto?.distanceKm ?? 2.5,
          mode: travelMode,
          summary: `${mins} min (${travelMode})`,
        },
        isOverridden: true,
        editedBy: currentUserId,
        editedAt: now,
      },
      transitFare:
        fare > 0
          ? {
              auto: travelSegment.transitFare?.auto ?? null,
              manual: {
                amount: fare,
                currency: travelFareCurr,
                unit: "per_person",
              },
              isOverridden: true,
              source: "manual",
              editedBy: currentUserId,
              editedAt: now,
            }
          : undefined,
    };

    onSaveSegment(
      updatedSeg,
      `Manually edited travel (${previousItem.title} → ${item!.title})`,
      `${mins} min via ${travelMode}${fare > 0 ? ` · ${formatCurrency(fare, travelFareCurr)}/pax` : ""}`
    );
  }

  function applyFreshTravel() {
    if (!freshTravelOffer || !previousItem || !travelSegment) return;
    const now = new Date().toISOString();
    setTravelMode(freshTravelOffer.travelTime.mode);
    setTravelMins(String(freshTravelOffer.travelTime.minutes));
    setTravelDirty(false);
    if (freshTravelOffer.estimatedFare) {
      setTravelFareAmt(String(freshTravelOffer.estimatedFare.amount));
      setTravelFareCurr(freshTravelOffer.estimatedFare.currency);
    }

    const updatedSeg: TravelSegment = {
      ...travelSegment,
      travelTime: {
        auto: freshTravelOffer.travelTime,
        manual: null,
        isOverridden: false,
        source: "maps",
        sourceLabel: freshTravelOffer.sourceLabel,
        fetchedAt: now,
      },
      transitFare: freshTravelOffer.estimatedFare
        ? {
            auto: {
              amount: freshTravelOffer.estimatedFare.amount,
              currency: freshTravelOffer.estimatedFare.currency,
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

    onSaveSegment(
      updatedSeg,
      `Re-fetched route (${previousItem.title} → ${item!.title})`,
      `${freshTravelOffer.travelTime.minutes} min via ${freshTravelOffer.travelTime.mode}`,
      true
    );
    setFreshTravelOffer(null);
  }

  // --- Card 4 Handlers: Links ---
  function handleAddSavedLink() {
    const raw = newLinkUrl.trim();
    if (!raw) return;
    const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    setSavedLinks((prev) => [
      ...prev,
      {
        id: `vl-${Date.now()}`,
        label: newLinkLabel.trim() || normalized.replace(/^https?:\/\/(www\.)?/, "").split("/")[0],
        url: normalized,
      },
    ]);
    setNewLinkLabel("");
    setNewLinkUrl("");
  }

  // Save overall schedule/notes/checklist/links
  function handleSaveAll(e: React.FormEvent) {
    e.preventDefault();
    const now = new Date().toISOString();
    let draft = buildDraftItem();

    if (budgetDirty) {
      draft = {
        ...draft,
        budget: {
          ...item!.budget,
          manual: { amount: parsedAmount, currency, unit },
          isOverridden: true,
          editedBy: currentUserId,
          editedAt: now,
        },
      };
    }

    if (locationDirty) {
      const parsedLat = Number(latStr);
      const parsedLng = Number(lngStr);
      const fallbackLoc = getEffectiveField(item!.location);
      const cityMeta = resolveCityMeta(city.trim() || fallbackLoc?.city);
      draft = {
        ...draft,
        location: {
          ...item!.location,
          manual: {
            address: address.trim() || city.trim(),
            city: city.trim() || fallbackLoc?.city || "Destination",
            lat: Number.isFinite(parsedLat)
              ? parsedLat
              : fallbackLoc?.lat ?? cityMeta?.lat ?? 14.5995,
            lng: Number.isFinite(parsedLng)
              ? parsedLng
              : fallbackLoc?.lng ?? cityMeta?.lng ?? 120.9842,
          },
          isOverridden: true,
          editedBy: currentUserId,
          editedAt: now,
        },
      };
    }

    onSave(draft, `Updated ${draft.title}`);
    if (travelDirty) handleSaveManualTravel();
    onClose();
  }

  const effTravel = travelSegment
    ? getEffectiveField(travelSegment.travelTime)
    : null;
  const travelFareNum = Math.max(0, Number(travelFareAmt) || 0);
  const travelGroupPhp =
    convertToPhp(travelFareNum, travelFareCurr, rates.toPhp) * travelerCount;
  const effLocForMaps = getEffectiveField(item.location);
  const guide = findGuide({ guideId: item.guideId, name: item.title });

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title={item.title}
      footer={
        <>
          <button
            type="button"
            className="icon-button hover:text-danger"
            aria-label={`Remove ${item.title}`}
            title="Remove"
            onClick={() => {
              onDelete(item);
              onClose();
            }}
          >
            <Trash2 aria-hidden="true" />
          </button>
          <button type="submit" form="edit-stop" className="primary flex-1">
            Save
          </button>
        </>
      }
    >
      <form id="edit-stop" onSubmit={handleSaveAll} className="space-y-4">
        {/* COVER PHOTO BANNER */}
        <div className="overflow-hidden rounded-lg">
          <CoverPhotoBanner
            tripId={tripId}
            firebaseUid={firebaseUid}
            currentUserId={currentUserId}
            attachments={attachments}
            searchQuery={title || item.title}
            searchCity={city}
            guidePhotoUrl={guidePhotoUrl(guide)}
            heightClass="h-44"
            roundedClass="rounded-none"
            onChange={(next, addedLabel) => {
              setAttachments(next);
              onSave(
                { ...buildDraftItem(), attachments: next },
                addedLabel
                  ? `Updated cover photo "${addedLabel}" for ${title.trim() || item.title}`
                  : `Updated cover photo for ${title.trim() || item.title}`
              );
            }}
          />
        </div>

        {issues.length > 0 && (
          <ul className="space-y-1 rounded-2xl border border-warning/25 bg-warning-fill px-3.5 py-2.5 text-xs font-semibold text-warning">
            {issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        )}

        {guide && (
          <GuideCard
            guide={guide}
            inSeason={guideInSeason}
            onWatchReel={onWatchReel}
          />
        )}

        {/* COMPACT SCHEDULE CARD */}
        <section className="space-y-2.5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto]">
            <input
              type="text"
              required
              aria-label="Place or activity title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-xl border border-line bg-wash px-3 py-2 text-sm font-bold text-ink outline-none focus:border-accent focus:bg-surface"
            />
            <select
              aria-label="Category"
              value={category}
              onChange={(e) => setCategory(e.target.value as PlaceCategory)}
              className="rounded-xl border border-line bg-wash px-3 py-2 text-xs font-semibold text-ink outline-none focus:border-accent focus:bg-surface"
            >
              <option value="activity">Activity</option>
              <option value="food">Food</option>
              <option value="sight">Sight</option>
              <option value="stay">Stay</option>
              <option value="transit">Transit</option>
              <option value="other">Other</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label="Scheduled day"
              value={dayId}
              onChange={(e) => setDayId(e.target.value)}
              className="rounded-xl border border-line bg-wash px-2.5 py-2 text-xs font-semibold text-ink outline-none focus:border-accent focus:bg-surface"
            >
              {days.map((d) => (
                <option key={d.id} value={d.id}>
                  {formatDayShortDate(d.date)}
                  {d.transferToCity ? ` → ${d.transferToCity}` : ""}
                </option>
              ))}
            </select>

            <label className="flex items-center justify-center gap-1.5 rounded-xl border border-line bg-wash px-2.5 py-2 text-xs font-semibold text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={isAllDay}
                onChange={(e) => setIsAllDay(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-accent"
              />
              <span>All day</span>
            </label>
          </div>

          {!isAllDay && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs font-semibold text-muted">
                  Starts
                  <input
                    type="time"
                    required
                    value={startTimeStr}
                    onChange={(e) => setStartTimeStr(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-line bg-wash px-3 py-2 text-sm font-semibold text-ink tabular-nums outline-none focus:border-accent focus:bg-surface"
                  />
                </label>
                <label className="text-xs font-semibold text-muted">
                  Ends
                  <input
                    type="time"
                    value={formatMinutesToTime((startMins + durationMinutes) % 1440)}
                    onChange={(e) => {
                      if (!e.target.value) return;
                      const [h, m] = e.target.value.split(":").map(Number);
                      // An end before the start is the next morning
                      setDurationMinutes((h * 60 + m - startMins + 1440) % 1440 || 1440);
                    }}
                    className="mt-1 w-full rounded-xl border border-line bg-wash px-3 py-2 text-sm font-semibold text-ink tabular-nums outline-none focus:border-accent focus:bg-surface"
                  />
                </label>
              </div>
              <div
                role="group"
                aria-label="Length"
                className="flex items-center justify-between gap-2"
              >
                <span className="text-xs font-semibold text-muted">Length</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="15 minutes shorter"
                    disabled={durationMinutes <= 15}
                    onClick={() => setDurationMinutes((d) => Math.max(15, d - 15))}
                    className="icon-button"
                  >
                    <Minus aria-hidden="true" />
                  </button>
                  <output className="min-w-16 text-center text-sm font-bold text-ink tabular-nums">
                    {formatDuration(durationMinutes)}
                  </output>
                  <button
                    type="button"
                    aria-label="15 minutes longer"
                    disabled={durationMinutes >= 1440}
                    onClick={() => setDurationMinutes((d) => Math.min(1440, d + 15))}
                    className="icon-button"
                  >
                    <Plus aria-hidden="true" />
                  </button>
                </div>
              </div>
            </>
          )}
        </section>

        {/* ============================================================ */}
        {/* CARD 1: BUDGET & PRICING (Category-Aware: Klook vs Non-Klook) */}
        {/* ============================================================ */}
        <div>
        <More
          label="Cost"
          value={parsedAmount > 0 ? `${formatPhp(phpPerPax)} per person` : undefined}
        >
          <div className="space-y-3">
          {/* Klook Packages (only when Klook applies & packages exist) */}
          {hasKlookContext &&
            item.klookPackages &&
            item.klookPackages.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-accent">
                    Klook packages
                  </span>
                  {klookUrl && (
                    <a
                      href={klookUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-bold text-accent hover:underline"
                    >
                      <span>Klook</span>
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  )}
                </div>

                <div className="space-y-2">
                  {item.klookPackages.map((pkg) => {
                    const isSelected = selectedPackageId === pkg.id;
                    const pkgPhp = convertToPhp(
                      pkg.price,
                      pkg.currency,
                      rates.toPhp
                    );
                    return (
                      <button
                        key={pkg.id}
                        type="button"
                        onClick={() => handleSelectPackage(pkg)}
                        className={`flex w-full items-center justify-between gap-3 rounded-xl border p-3 text-left transition ${
                          isSelected
                            ? "border-accent bg-wash ring-1 ring-accent"
                            : "border-line bg-surface hover:border-line"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-ink">
                            {pkg.name}
                          </p>
                          {pkg.description && (
                            <p className="mt-0.5 text-xs text-muted">
                              {pkg.description}
                            </p>
                          )}
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <p className="text-sm font-bold text-accent">
                            {formatCurrency(pkg.price, pkg.currency)}
                          </p>
                          <p className="text-xs font-semibold text-muted">
                            {formatPhp(pkgPhp)} each
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

          {/* Fresh Klook Comparison Banner */}
          {freshBudgetOffer && (
            <div className="rounded-xl border border-line bg-selected p-3 text-xs">
              <p className="font-semibold text-accent">
                {freshBudgetOffer.sourceLabel}:{" "}
                <span className="tabular-nums">
                  {formatCurrency(
                    freshBudgetOffer.budget.amount,
                    freshBudgetOffer.budget.currency
                  )}
                </span>{" "}
                (≈{" "}
                {formatPhp(
                  convertToPhp(
                    freshBudgetOffer.budget.amount,
                    freshBudgetOffer.budget.currency,
                    rates.toPhp
                  )
                )}
                )
              </p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={applyFreshBudget}
                  className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-bold text-on-accent hover:bg-ink"
                >
                  <Check className="h-3 w-3" aria-hidden="true" />
                  Use this
                </button>
                <button
                  type="button"
                  onClick={() => setFreshBudgetOffer(null)}
                  className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-muted"
                >
                  Keep mine
                </button>
              </div>
            </div>
          )}

          {/* Price / Currency / Applies-To Inner Panel */}
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-[1fr_5.5rem_1fr]">
              <div>
                <label className="mb-1 block text-xs font-bold text-muted">
                  Price
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={amount}
                  onChange={(e) => {
                    setAmount(e.target.value);
                    setSelectedPackageId(null);
                    setBudgetDirty(true);
                  }}
                  className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm font-bold tabular-nums outline-none focus:border-accent"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-muted">
                  Currency
                </label>
                <select
                  aria-label="Budget currency"
                  value={currency}
                  onChange={(e) => {
                    setCurrency(e.target.value as CurrencyCode);
                    setSelectedPackageId(null);
                    setBudgetDirty(true);
                  }}
                  className="w-full rounded-xl border border-line bg-surface px-2 py-2 text-sm font-semibold outline-none focus:border-accent"
                >
                  {SUPPORTED_CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="col-span-2 sm:col-span-1">
                <label className="mb-1 block text-xs font-bold text-muted">
                  For
                </label>
                <select
                  aria-label="Applies to"
                  value={unit}
                  onChange={(e) => {
                    setUnit(e.target.value as "per_person" | "group_total");
                    setBudgetDirty(true);
                  }}
                  className="w-full rounded-xl border border-line bg-surface px-2.5 py-2 text-xs font-semibold outline-none focus:border-accent"
                >
                  <option value="per_person">
                    Per person (× {travelerCount})
                  </option>
                  <option value="group_total">Group total</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <p className="text-xs text-muted tabular-nums">
                {formatPhp(phpGroupTotal)} for the group
              </p>

              <div className="flex flex-wrap items-center gap-1.5">
                {hasKlookContext && (
                  <button
                    type="button"
                    onClick={() => void handleFetchFromKlook()}
                    disabled={budgetRefetching}
                    className="inline-flex items-center gap-1 rounded-xl border border-line bg-surface px-3 py-1.5 text-xs font-bold text-accent hover:bg-wash disabled:opacity-60"
                  >
                    {budgetRefetching ? (
                      <Loader2
                        className="h-3 w-3 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <RefreshCw className="h-3 w-3" aria-hidden="true" />
                    )}
                    <span>Update from Klook</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Klook URL field: shown cleanly for Klook items, or opt-in toggle for restaurants/sights */}
          {hasKlookContext || showOptionalKlookInput ? (
            <div className="flex items-center gap-1.5">
              <input
                type="url"
                value={klookUrl}
                onChange={(e) => setKlookUrl(e.target.value)}
                placeholder="Klook link"
                className="flex-1 rounded-xl border border-line bg-wash px-3 py-1.5 text-xs outline-none focus:border-line focus:bg-surface"
              />
              {klookUrl && (
                <a
                  href={klookUrl}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Open on Klook"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-line text-accent hover:bg-wash"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowOptionalKlookInput(true)}
              className="text-xs font-semibold text-hint hover:text-accent"
            >
              Add a Klook link
            </button>
          )}
        </div>
        </More>

        {/* ============================================================ */}
        {/* CARD 2: LOCATION & PIN                                       */}
        {/* ============================================================ */}
        <More label="Location" value={address || city}>
          <div className="space-y-3">
          {freshLocationOffer && (
            <div className="rounded-xl border border-line bg-selected p-3 text-xs">
              <p className="font-semibold text-accent">
                {freshLocationOffer.address} (
                {freshLocationOffer.lat.toFixed(4)},{" "}
                {freshLocationOffer.lng.toFixed(4)})
              </p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={applyFreshLocation}
                  className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-bold text-on-accent"
                >
                  <Check className="h-3 w-3" aria-hidden="true" />
                  Use this
                </button>
                <button
                  type="button"
                  onClick={() => setFreshLocationOffer(null)}
                  className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-muted"
                >
                  Keep mine
                </button>
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-bold text-muted">
              Address
            </label>
            <input
              type="text"
              value={address}
              onChange={(e) => {
                setAddress(e.target.value);
                setLocationDirty(true);
              }}
              className="w-full rounded-xl border border-line bg-wash px-3 py-2 text-xs font-medium outline-none focus:border-accent focus:bg-surface"
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-muted">
                City
              </label>
              <input
                type="text"
                value={city}
                onChange={(e) => {
                  setCity(e.target.value);
                  setLocationDirty(true);
                }}
                className="w-full rounded-xl border border-line bg-wash px-2.5 py-2 text-xs font-medium outline-none focus:border-accent focus:bg-surface"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-muted">
                Lat
              </label>
              <input
                type="text"
                value={latStr}
                onChange={(e) => {
                  setLatStr(e.target.value);
                  setLocationDirty(true);
                }}
                className="w-full rounded-xl border border-line bg-wash px-2.5 py-2 text-xs font-medium tabular-nums outline-none focus:border-accent focus:bg-surface"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-muted">
                Lng
              </label>
              <input
                type="text"
                value={lngStr}
                onChange={(e) => {
                  setLngStr(e.target.value);
                  setLocationDirty(true);
                }}
                className="w-full rounded-xl border border-line bg-wash px-2.5 py-2 text-xs font-medium tabular-nums outline-none focus:border-accent focus:bg-surface"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <a
              href={buildSinglePlaceMapsUrl(title || item.title, effLocForMaps)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-bold text-accent hover:underline"
            >
              <span>Google Maps</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleRefetchLocation()}
                disabled={locationRefetching}
                className="inline-flex items-center gap-1 rounded-xl border border-line bg-surface px-3 py-1.5 text-xs font-bold text-accent hover:bg-selected disabled:opacity-60"
              >
                {locationRefetching ? (
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                )}
                <span>Look up again</span>
              </button>
            </div>
          </div>
        </div>
        </More>

        {/* ============================================================ */}
        {/* CARD 3: TRAVEL TIME FROM PREVIOUS                            */}
        {/* ============================================================ */}
        {previousItem && travelSegment && !isAllDay && (
          <More label="Getting there" value={formatDuration(Number(travelMins) || 0)}>
            <div className="space-y-3">
            {/* 5 Transport Mode Pills */}
            <div className="flex flex-wrap gap-1.5">
              {TRAVEL_MODES.map((m) => {
                const selected = travelMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setTravelMode(m.id);
                      setTravelDirty(true);
                      void handleRefetchTravel(m.id);
                    }}
                    className={`rounded-md border px-3 py-1 text-xs font-bold transition ${
                      selected
                        ? "border-line bg-accent text-on-accent"
                        : "border-line bg-surface text-muted hover:bg-wash"
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>

            {freshTravelOffer && (
              <div className="rounded-xl border border-line bg-wash p-3 text-xs">
                <p className="font-semibold text-accent">
                  {freshTravelOffer.sourceLabel}:{" "}
                  {freshTravelOffer.travelTime.minutes} min (
                  {freshTravelOffer.travelTime.distanceKm} km ·{" "}
                  {freshTravelOffer.travelTime.mode})
                </p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={applyFreshTravel}
                    className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-bold text-on-accent"
                  >
                    <Check className="h-3 w-3" aria-hidden="true" />
                    Use this
                  </button>
                  <button
                    type="button"
                    onClick={() => setFreshTravelOffer(null)}
                    className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-muted"
                  >
                    Keep mine
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs font-bold text-muted">
                  Minutes
                </label>
                <input
                  type="number"
                  min="1"
                  max="1440"
                  value={travelMins}
                  onChange={(e) => {
                    setTravelMins(e.target.value);
                    setTravelDirty(true);
                  }}
                  className="w-full rounded-xl border border-line bg-wash px-3 py-2 text-sm font-bold tabular-nums outline-none focus:border-line focus:bg-surface"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-muted">
                  Fare per person
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={travelFareAmt}
                    onChange={(e) => {
                      setTravelFareAmt(e.target.value);
                      setTravelDirty(true);
                    }}
                    className="w-full rounded-xl border border-line bg-wash px-2.5 py-2 text-sm font-bold tabular-nums outline-none focus:border-line focus:bg-surface"
                  />
                  <select
                    aria-label="Travel fare currency"
                    value={travelFareCurr}
                    onChange={(e) => {
                      setTravelFareCurr(e.target.value as CurrencyCode);
                      setTravelDirty(true);
                    }}
                    className="rounded-xl border border-line bg-wash px-1.5 py-2 text-xs font-semibold outline-none focus:border-line"
                  >
                    {SUPPORTED_CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <span className="text-xs text-muted tabular-nums">
                {effTravel?.distanceKm ?? 0} km · Group{" "}
                <strong className="font-bold text-ink">
                  {formatPhp(travelGroupPhp)}
                </strong>
              </span>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleRefetchTravel(travelMode)}
                  disabled={travelRefetching}
                  className="inline-flex items-center gap-1 rounded-xl border border-line bg-surface px-3 py-1.5 text-xs font-bold text-accent hover:bg-wash disabled:opacity-60"
                >
                  {travelRefetching ? (
                    <Loader2
                      className="h-3 w-3 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span>Look up again</span>
                </button>
              </div>
            </div>
          </div>
        </More>
        )}

        {/* ============================================================ */}
        {/* CARD 4: ITINERARY NOTES, CHECKLIST & SAVED LINKS / VOUCHERS  */}
        {/* ============================================================ */}
        <More label="Notes" value={notes}>
          <div className="space-y-3">
          <textarea
            rows={3}
            aria-label="Itinerary notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-xl border border-line bg-wash px-3 py-2.5 text-xs leading-relaxed text-ink outline-none focus:border-accent focus:bg-surface"
          />

          </div>
        </More>

        <More
          label="Checklist"
          value={checklist.length > 0 ? String(checklist.length) : undefined}
        >
          {/* Per-Item Multi-Assignee Checklist */}
          <ChecklistSection
            items={checklist}
            members={members}
            currentUserId={currentUserId}
            placeholder="Add an item"
            onChange={setChecklist}
          />

        </More>

        <More
          label="Links"
          value={savedLinks.length > 0 ? String(savedLinks.length) : undefined}
        >
          <div className="space-y-2">
            {savedLinks.map((lnk) => (
              <div
                key={lnk.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-line bg-wash px-3 py-2"
              >
                <a
                  href={lnk.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex flex-1 items-center justify-between gap-2 text-xs font-bold text-accent hover:underline min-w-0"
                >
                  <span className="truncate">{lnk.label}</span>
                  <ExternalLink
                    className="h-3.5 w-3.5 shrink-0 text-accent"
                    aria-hidden="true"
                  />
                </a>
                <button
                  type="button"
                  onClick={() =>
                    setSavedLinks((prev) => prev.filter((l) => l.id !== lnk.id))
                  }
                  aria-label={`Remove link ${lnk.label}`}
                  className="text-hint hover:text-danger"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}

            <div className="grid grid-cols-[1fr_1.4fr_auto] gap-1.5">
              <input
                type="text"
                value={newLinkLabel}
                onChange={(e) => setNewLinkLabel(e.target.value)}
                placeholder="Name"
                className="rounded-xl border border-line bg-wash px-2.5 py-2 text-xs outline-none focus:border-accent focus:bg-surface"
              />
              <input
                type="text"
                value={newLinkUrl}
                onChange={(e) => setNewLinkUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddSavedLink();
                  }
                }}
                placeholder="Link"
                className="rounded-xl border border-line bg-wash px-2.5 py-2 text-xs outline-none focus:border-accent focus:bg-surface"
              />
              <button
                type="button"
                onClick={handleAddSavedLink}
                className="rounded-xl bg-accent px-3 py-2 text-xs font-bold text-on-accent hover:bg-accent"
              >
                Add
              </button>
            </div>
          </div>

        </More>

        <More
          label="Photos and tickets"
          value={attachments.length > 0 ? String(attachments.length) : undefined}
        >
          <div>
            <ImageAttachmentsPanel
              tripId={tripId}
              firebaseUid={firebaseUid}
              currentUserId={currentUserId}
              attachments={attachments}
              searchQuery={title || item.title}
              searchCity={city}
              enableWebSearch
              onChange={(next, addedLabel) => {
                setAttachments(next);
                onSave(
                  { ...buildDraftItem(), attachments: next },
                  addedLabel
                    ? `Uploaded "${addedLabel}" to ${title.trim() || item.title}`
                    : `Updated voucher images on ${title.trim() || item.title}`
                );
              }}
            />
          </div>
        </More>
        </div>
      </form>
    </ModalSheet>
  );
}
