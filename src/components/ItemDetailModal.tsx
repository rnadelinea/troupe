"use client";

import { useEffect, useState } from "react";
import {
  Check,
  Clock,
  ExternalLink,
  Link2,
  Loader2,
  MapPin,
  Pencil,
  RefreshCw,
  StickyNote,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { ChecklistSection } from "@/components/ChecklistSection";
import { CoverPhotoBanner } from "@/components/CoverPhotoBanner";
import { GuideCard } from "@/components/GuideCard";
import { ImageAttachmentsPanel } from "@/components/ImageAttachmentsPanel";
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
import { formatMinutes24h } from "@/lib/travel";
import { formatRelativeTime } from "@/lib/trip-helpers";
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
    setStartTimeStr(formatMinutes24h(item.startMinutes));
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

  const travelerCount = Math.max(1, members.length);
  const getMemberName = (id?: string) =>
    members.find((m) => m.id === id)?.name ?? "Companion";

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
  const origGroupTotal =
    unit === "per_person" ? parsedAmount * travelerCount : parsedAmount;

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

  function handleSaveManualBudget() {
    const now = new Date().toISOString();
    const updated: ItineraryItem = {
      ...buildDraftItem(),
      budget: {
        ...item!.budget,
        manual: { amount: parsedAmount, currency, unit },
        isOverridden: true,
        editedBy: currentUserId,
        editedAt: now,
      },
    };
    setBudgetDirty(false);
    setSelectedPackageId(null);
    onSave(
      updated,
      `Manually edited budget for ${updated.title}`,
      `${formatCurrency(parsedAmount, currency)} (${unit === "per_person" ? "per pax" : "group"}) · ≈ ${formatPhp(phpPerPax)}/pax`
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
  function handleSaveCustomLocation() {
    const now = new Date().toISOString();
    const parsedLat = Number(latStr);
    const parsedLng = Number(lngStr);
    const fallbackLoc = getEffectiveField(item!.location);
    const cityMeta = resolveCityMeta(city.trim() || fallbackLoc?.city);
    const nextLoc: LocationValue = {
      address: address.trim() || city.trim() || "Destination",
      city: city.trim() || fallbackLoc?.city || "Destination",
      lat: Number.isFinite(parsedLat)
        ? parsedLat
        : fallbackLoc?.lat ?? cityMeta?.lat ?? 14.5995,
      lng: Number.isFinite(parsedLng)
        ? parsedLng
        : fallbackLoc?.lng ?? cityMeta?.lng ?? 120.9842,
    };

    const updated: ItineraryItem = {
      ...buildDraftItem(),
      location: {
        ...item!.location,
        manual: nextLoc,
        isOverridden: true,
        editedBy: currentUserId,
        editedAt: now,
      },
    };
    setLocationDirty(false);
    onSave(
      updated,
      `Saved custom location for ${updated.title}`,
      `${nextLoc.address} (${nextLoc.lat.toFixed(4)}, ${nextLoc.lng.toFixed(4)})`
    );
  }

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
      subtitle={`Day ${
        days.find((d) => d.id === dayId)?.dayNumber ?? 1
      } · Edit schedule, budget, pin, travel & notes`}
    >
      <form onSubmit={handleSaveAll} className="space-y-4">
        {/* COVER PHOTO BANNER */}
        <div className="overflow-hidden rounded-2xl border border-slate-200/90 shadow-2xs">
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
          <ul className="space-y-1 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900">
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
        <section className="rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-2xs space-y-2.5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto]">
            <input
              type="text"
              required
              aria-label="Place or activity title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold text-slate-900 outline-none focus:border-teal-600 focus:bg-white"
            />
            <select
              aria-label="Category"
              value={category}
              onChange={(e) => setCategory(e.target.value as PlaceCategory)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-teal-600 focus:bg-white"
            >
              <option value="activity">Activity</option>
              <option value="food">Restaurant / Food</option>
              <option value="sight">Sight / Landmark</option>
              <option value="stay">Hotel / Stay</option>
              <option value="transit">Transit</option>
              <option value="other">Other</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label="Scheduled day"
              value={dayId}
              onChange={(e) => setDayId(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-teal-600 focus:bg-white"
            >
              {days.map((d) => (
                <option key={d.id} value={d.id}>
                  Day {d.dayNumber} · {d.city}
                  {d.transferToCity ? ` → ${d.transferToCity}` : ""}
                </option>
              ))}
            </select>

            <label className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={isAllDay}
                onChange={(e) => setIsAllDay(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-teal-700"
              />
              <span>All-day pin</span>
            </label>
          </div>

          {!isAllDay && (
            <div className="grid grid-cols-2 gap-2">
              <input
                type="time"
                aria-label="Start time"
                value={startTimeStr}
                onChange={(e) => setStartTimeStr(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold tabular-nums outline-none focus:border-teal-600 focus:bg-white"
              />
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    setDurationMinutes((d) => Math.max(15, d - 15))
                  }
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                >
                  −15m
                </button>
                <span className="flex-1 text-center text-xs font-bold text-slate-800 tabular-nums">
                  {durationMinutes} min
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setDurationMinutes((d) => Math.min(720, d + 15))
                  }
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                >
                  +15m
                </button>
              </div>
            </div>
          )}
        </section>

        {/* ============================================================ */}
        {/* CARD 1: BUDGET & PRICING (Category-Aware: Klook vs Non-Klook) */}
        {/* ============================================================ */}
        <section className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Tag
                className={`h-4 w-4 ${
                  hasKlookContext ? "text-[#ff5b00]" : "text-teal-700"
                }`}
                aria-hidden="true"
              />
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
                {hasKlookContext ? "Budget & Klook Pricing" : "Budget Estimate"}
              </h2>
            </div>

            {item.budget.isOverridden || budgetDirty ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-800">
                <Pencil className="h-2.5 w-2.5" aria-hidden="true" />
                Manual
              </span>
            ) : hasKlookContext && item.budget.source === "klook" ? (
              <span className="rounded-full bg-orange-50 px-2.5 py-0.5 text-[10px] font-bold text-[#c2410c]">
                Auto · Klook
              </span>
            ) : (
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-600">
                Estimate
              </span>
            )}
          </div>

          {/* Klook Packages (only when Klook applies & packages exist) */}
          {hasKlookContext &&
            item.klookPackages &&
            item.klookPackages.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#9a3412]">
                    Klook Packages (live reference)
                  </span>
                  {klookUrl && (
                    <a
                      href={klookUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-bold text-[#ea580c] hover:underline"
                    >
                      <span>Open on Klook</span>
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
                            ? "border-[#ea580c] bg-orange-50/40 ring-1 ring-[#ea580c]"
                            : "border-orange-200/70 bg-white hover:border-orange-300"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900">
                            {pkg.name}
                          </p>
                          {pkg.description && (
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              {pkg.description}
                            </p>
                          )}
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <p className="text-sm font-extrabold text-[#ea580c]">
                            {formatCurrency(pkg.price, pkg.currency)}
                          </p>
                          <p className="text-[10px] font-semibold text-slate-500">
                            ≈ {formatPhp(pkgPhp)} / pax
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
            <div className="rounded-xl border border-teal-200 bg-teal-50 p-3 text-xs">
              <p className="font-semibold text-teal-900">
                Fresh {freshBudgetOffer.sourceLabel} price:{" "}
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
                /pax)
              </p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={applyFreshBudget}
                  className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-teal-800"
                >
                  <Check className="h-3 w-3" aria-hidden="true" />
                  Apply Live Price
                </button>
                <button
                  type="button"
                  onClick={() => setFreshBudgetOffer(null)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-600"
                >
                  Keep Mine
                </button>
              </div>
            </div>
          )}

          {/* Price / Currency / Applies-To Inner Panel */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 space-y-3">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-[1fr_5.5rem_1fr]">
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-500">
                  Price ({currency})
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
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold tabular-nums outline-none focus:border-teal-600"
                />
              </div>

              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-500">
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
                  className="w-full rounded-xl border border-slate-200 bg-white px-2 py-2 text-sm font-semibold outline-none focus:border-teal-600"
                >
                  {SUPPORTED_CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="col-span-2 sm:col-span-1">
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-500">
                  Applies To
                </label>
                <select
                  aria-label="Applies to"
                  value={unit}
                  onChange={(e) => {
                    setUnit(e.target.value as "per_person" | "group_total");
                    setBudgetDirty(true);
                  }}
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold outline-none focus:border-teal-600"
                >
                  <option value="per_person">
                    Per person (× {travelerCount})
                  </option>
                  <option value="group_total">Group total</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <div className="text-xs tabular-nums">
                <span className="text-slate-500">Total: </span>
                <strong className="font-extrabold text-slate-900">
                  {formatPhp(phpGroupTotal)}
                </strong>
                <span className="ml-1 text-[11px] font-semibold text-teal-700">
                  ({formatPhp(phpPerPax)}/pax)
                </span>
                {currency !== "PHP" && origGroupTotal > 0 && (
                  <span className="block text-[10px] text-slate-400">
                    {formatCurrency(origGroupTotal, currency)} group
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleSaveManualBudget}
                  className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
                >
                  <Pencil className="h-3 w-3" aria-hidden="true" />
                  <span>Save Manual</span>
                </button>
                {hasKlookContext && (
                  <button
                    type="button"
                    onClick={() => void handleFetchFromKlook()}
                    disabled={budgetRefetching}
                    className="inline-flex items-center gap-1 rounded-xl border border-orange-300 bg-white px-3 py-1.5 text-xs font-bold text-[#c2410c] hover:bg-orange-50 disabled:opacity-60"
                  >
                    {budgetRefetching ? (
                      <Loader2
                        className="h-3 w-3 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <RefreshCw className="h-3 w-3" aria-hidden="true" />
                    )}
                    <span>Fetch from Klook</span>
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
                placeholder="Paste klook.com activity URL for live reference..."
                className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs outline-none focus:border-orange-500 focus:bg-white"
              />
              {klookUrl && (
                <a
                  href={klookUrl}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Open on Klook"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-[#ff5b00] hover:bg-orange-50"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowOptionalKlookInput(true)}
              className="text-[11px] font-semibold text-slate-400 hover:text-[#ea580c]"
            >
              + Have a Klook voucher for this spot? Attach Klook URL
            </button>
          )}
        </section>

        {/* ============================================================ */}
        {/* CARD 2: LOCATION & PIN                                       */}
        {/* ============================================================ */}
        <section className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <MapPin className="h-4 w-4 text-teal-700" aria-hidden="true" />
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
                Location &amp; Pin
              </h2>
            </div>

            {item.location.isOverridden || locationDirty ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-800">
                <Pencil className="h-2.5 w-2.5" aria-hidden="true" />
                Manual Pin
              </span>
            ) : (
              <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-[10px] font-bold text-teal-800">
                Auto · {item.location.sourceLabel || "OSM / Places"}
              </span>
            )}
          </div>

          {freshLocationOffer && (
            <div className="rounded-xl border border-teal-200 bg-teal-50 p-3 text-xs">
              <p className="font-semibold text-teal-900">
                Live lookup: {freshLocationOffer.address} (
                {freshLocationOffer.lat.toFixed(4)},{" "}
                {freshLocationOffer.lng.toFixed(4)})
              </p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={applyFreshLocation}
                  className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-[11px] font-bold text-white"
                >
                  <Check className="h-3 w-3" aria-hidden="true" />
                  Apply Location
                </button>
                <button
                  type="button"
                  onClick={() => setFreshLocationOffer(null)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-600"
                >
                  Keep Mine
                </button>
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-500">
              Address / Meeting Point
            </label>
            <input
              type="text"
              value={address}
              onChange={(e) => {
                setAddress(e.target.value);
                setLocationDirty(true);
              }}
              placeholder="Street address, station exit, or meeting spot"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium outline-none focus:border-teal-600 focus:bg-white"
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-500">
                City
              </label>
              <input
                type="text"
                value={city}
                onChange={(e) => {
                  setCity(e.target.value);
                  setLocationDirty(true);
                }}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium outline-none focus:border-teal-600 focus:bg-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-500">
                Lat
              </label>
              <input
                type="text"
                value={latStr}
                onChange={(e) => {
                  setLatStr(e.target.value);
                  setLocationDirty(true);
                }}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium tabular-nums outline-none focus:border-teal-600 focus:bg-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-500">
                Lng
              </label>
              <input
                type="text"
                value={lngStr}
                onChange={(e) => {
                  setLngStr(e.target.value);
                  setLocationDirty(true);
                }}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium tabular-nums outline-none focus:border-teal-600 focus:bg-white"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <a
              href={buildSinglePlaceMapsUrl(title || item.title, effLocForMaps)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-bold text-teal-700 hover:underline"
            >
              <span>Open in Google Maps</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleSaveCustomLocation}
                className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
              >
                <Pencil className="h-3 w-3" aria-hidden="true" />
                <span>Save Custom Location</span>
              </button>
              <button
                type="button"
                onClick={() => void handleRefetchLocation()}
                disabled={locationRefetching}
                className="inline-flex items-center gap-1 rounded-xl border border-teal-300 bg-white px-3 py-1.5 text-xs font-bold text-teal-800 hover:bg-teal-50 disabled:opacity-60"
              >
                {locationRefetching ? (
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                )}
                <span>Re-fetch Location</span>
              </button>
            </div>
          </div>
        </section>

        {/* ============================================================ */}
        {/* CARD 3: TRAVEL TIME FROM PREVIOUS                            */}
        {/* ============================================================ */}
        {previousItem && travelSegment && !isAllDay && (
          <section className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-1.5">
                <Clock
                  className="mt-0.5 h-4 w-4 shrink-0 text-violet-700"
                  aria-hidden="true"
                />
                <div>
                  <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
                    Travel Time From Previous
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    From: {previousItem.title}
                  </p>
                </div>
              </div>

              {travelSegment.travelTime.isOverridden ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-800">
                  <Pencil className="h-2.5 w-2.5" aria-hidden="true" />
                  Manual
                </span>
              ) : (
                <span className="rounded-full bg-violet-50 px-2.5 py-0.5 text-[10px] font-bold text-violet-700">
                  Auto · {travelSegment.travelTime.sourceLabel || "Routes"}
                </span>
              )}
            </div>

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
                      void handleRefetchTravel(m.id);
                    }}
                    className={`rounded-full border px-3 py-1 text-xs font-bold transition ${
                      selected
                        ? "border-violet-600 bg-violet-600 text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>

            {freshTravelOffer && (
              <div className="rounded-xl border border-violet-200 bg-violet-50 p-3 text-xs">
                <p className="font-semibold text-violet-900">
                  {freshTravelOffer.sourceLabel}:{" "}
                  {freshTravelOffer.travelTime.minutes} min (
                  {freshTravelOffer.travelTime.distanceKm} km ·{" "}
                  {freshTravelOffer.travelTime.mode})
                </p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={applyFreshTravel}
                    className="inline-flex items-center gap-1 rounded-lg bg-violet-700 px-3 py-1.5 text-[11px] font-bold text-white"
                  >
                    <Check className="h-3 w-3" aria-hidden="true" />
                    Apply Live Route
                  </button>
                  <button
                    type="button"
                    onClick={() => setFreshTravelOffer(null)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-600"
                  >
                    Keep Mine
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-500">
                  Duration (Minutes)
                </label>
                <input
                  type="number"
                  min="1"
                  max="1440"
                  value={travelMins}
                  onChange={(e) => setTravelMins(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold tabular-nums outline-none focus:border-violet-600 focus:bg-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-500">
                  Est. Fare ({travelFareCurr} / Pax)
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={travelFareAmt}
                    onChange={(e) => setTravelFareAmt(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm font-bold tabular-nums outline-none focus:border-violet-600 focus:bg-white"
                  />
                  <select
                    aria-label="Travel fare currency"
                    value={travelFareCurr}
                    onChange={(e) =>
                      setTravelFareCurr(e.target.value as CurrencyCode)
                    }
                    className="rounded-xl border border-slate-200 bg-slate-50 px-1.5 py-2 text-xs font-semibold outline-none focus:border-violet-600"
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
              <span className="text-xs text-slate-500 tabular-nums">
                {effTravel?.distanceKm ?? 0} km · Group transit:{" "}
                <strong className="font-bold text-slate-900">
                  {formatPhp(travelGroupPhp)}
                </strong>
              </span>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleSaveManualTravel}
                  className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
                >
                  <Pencil className="h-3 w-3" aria-hidden="true" />
                  <span>Save Manual</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleRefetchTravel(travelMode)}
                  disabled={travelRefetching}
                  className="inline-flex items-center gap-1 rounded-xl border border-violet-300 bg-white px-3 py-1.5 text-xs font-bold text-violet-700 hover:bg-violet-50 disabled:opacity-60"
                >
                  {travelRefetching ? (
                    <Loader2
                      className="h-3 w-3 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span>Re-fetch Route</span>
                </button>
              </div>
            </div>
          </section>
        )}

        {/* ============================================================ */}
        {/* CARD 4: ITINERARY NOTES, CHECKLIST & SAVED LINKS / VOUCHERS  */}
        {/* ============================================================ */}
        <section className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs space-y-3">
          <div className="flex items-center gap-1.5">
            <StickyNote
              className="h-4 w-4 text-amber-500"
              aria-hidden="true"
            />
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
              Itinerary Notes &amp; Checklist
            </h2>
          </div>

          <textarea
            rows={3}
            aria-label="Itinerary notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Booking confirmation, meet-up exit, tips for companions..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs leading-relaxed text-slate-800 outline-none focus:border-teal-600 focus:bg-white"
          />

          {/* Per-Item Multi-Assignee Checklist */}
          <ChecklistSection
            items={checklist}
            members={members}
            currentUserId={currentUserId}
            placeholder="Add checklist item (e.g., Buy Klook QR)..."
            onChange={setChecklist}
          />

          {/* Saved Links & Vouchers */}
          <div className="space-y-2 border-t border-slate-100 pt-3">
            <p className="flex items-center gap-1.5 text-xs font-bold text-slate-600">
              <Link2 className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <span>Saved Links &amp; Vouchers</span>
            </p>

            {savedLinks.map((lnk) => (
              <div
                key={lnk.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-orange-200/70 bg-orange-50/40 px-3 py-2"
              >
                <a
                  href={lnk.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex flex-1 items-center justify-between gap-2 text-xs font-bold text-[#9a3412] hover:underline min-w-0"
                >
                  <span className="truncate">{lnk.label}</span>
                  <ExternalLink
                    className="h-3.5 w-3.5 shrink-0 text-[#ea580c]"
                    aria-hidden="true"
                  />
                </a>
                <button
                  type="button"
                  onClick={() =>
                    setSavedLinks((prev) => prev.filter((l) => l.id !== lnk.id))
                  }
                  aria-label={`Remove link ${lnk.label}`}
                  className="text-slate-400 hover:text-rose-600"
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
                placeholder="Label"
                className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs outline-none focus:border-teal-600 focus:bg-white"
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
                placeholder="https://..."
                className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs outline-none focus:border-teal-600 focus:bg-white"
              />
              <button
                type="button"
                onClick={handleAddSavedLink}
                className="rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800"
              >
                Add
              </button>
            </div>
          </div>

          <div className="border-t border-slate-100 pt-3">
            <ImageAttachmentsPanel
              tripId={tripId}
              firebaseUid={firebaseUid}
              currentUserId={currentUserId}
              attachments={attachments}
              searchQuery={title || item.title}
              searchCity={city}
              enableWebSearch
              title="Vouchers, QR Codes & Photos"
              uploadButtonLabel="Upload Voucher / QR"
              placeholderLabel="Label (e.g., Klook QR, Entry Ticket)"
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
        </section>

        {/* FOOTER: ATTRIBUTION + REMOVE + SAVE */}
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-3">
          <p className="text-[11px] text-slate-500">
            Added by{" "}
            <strong className="font-semibold text-slate-700">
              {getMemberName(item.addedBy)}
            </strong>{" "}
            · Edited by{" "}
            <strong className="font-semibold text-slate-700">
              {getMemberName(item.updatedBy ?? item.addedBy)}
            </strong>{" "}
            ({formatRelativeTime(item.updatedAt)})
          </p>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onDelete(item);
                onClose();
              }}
              className="inline-flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-bold text-rose-600 hover:bg-rose-50"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Remove</span>
            </button>
            <button
              type="submit"
              className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-teal-800"
            >
              Save Changes
            </button>
          </div>
        </footer>
      </form>
    </ModalSheet>
  );
}
