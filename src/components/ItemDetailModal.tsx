"use client";

import { useEffect, useRef, useState } from "react";
import { safeUrl } from "@/lib/safe-url";
import {
  ExternalLink,
  RefreshCw,
  X,
} from "lucide-react";
import { Dots } from "@/components/Dots";
import { DayStrip } from "@/components/DayStrip";
import { ChecklistSection } from "@/components/ChecklistSection";
import { KlookMark } from "@/components/KlookMark";
import { KlookOptions } from "@/components/KlookOptions";
import { GuideCard } from "@/components/GuideCard";
import { LockSetting } from "@/components/Lock";
import { More } from "@/components/More";
import { CheckOutFields } from "@/components/CheckOutFields";
import { Field } from "@/components/Field";
import { PhotoPicker } from "@/components/PhotoPicker";
import { ModalSheet } from "@/components/ModalSheet";
import { TypePicker } from "@/components/TypePicker";
import { Offer } from "@/components/Offer";
import { FilterBar, IconButton } from "@/components/Shell";
import { CHECK_OUT } from "@/lib/bookings";
import { resolveCityMeta } from "@/lib/city-catalog";
import { toMinutes } from "@/lib/day-plan";
import {
  searchPlacesClient,
} from "@/lib/client-services";
import { matchByName } from "@/lib/day-route";
import {
  convertToPhp,
  formatCurrency,
  formatHome,
  getBudgetPhpGroupTotal,
  getBudgetPhpPerPerson,
  SUPPORTED_CURRENCIES,
} from "@/lib/currency";
import { buildSinglePlaceMapsUrl } from "@/lib/google-maps";
import { findGuide } from "@/lib/guide";
import { lookupKlookClient } from "@/lib/klook-client";
import { klookOptions } from "@/lib/place-klook";
import { formatDuration, formatMinutesToTime } from "@/lib/travel";
import { formatDayShortDate } from "@/lib/trip-helpers";
import {
  getEffectiveField,
  type BudgetValue,
  type CurrencyCode,
  type ExchangeRatesState,
  type ImageAttachment,
  type ItemChecklistEntry,
  type ItineraryItem,
  type KlookPackageOption,
  type LocationValue,
  type PlaceCategory,
  type TripDay,
  type TripMember,
} from "@/types/trip";

interface ItemDetailModalProps {
  open: boolean;
  tripId: string;
  firebaseUid: string | null;
  item: ItineraryItem | null;
  /** The saved place it came from, which keeps its name if the stop is renamed */
  placeName?: string;
  /** Closures, flights and last trains that clash with this stop */
  issues: string[];
  guideInSeason: boolean;
  onWatchReel: (code: string) => void;
  days: TripDay[];
  /** From check-in to check-out, or 0 without a check-out */
  nights: number;
  checkOutStart?: number;
  members: TripMember[];
  currentUserId: string;
  rates: ExchangeRatesState;
  onClose: () => void;
  onSave: (
    updated: ItineraryItem,
    changeSummary: string,
    changeDetail?: string,
    isRefetch?: boolean,
    nights?: number,
    checkOutStart?: number
  ) => void;
  /** Adds the stop to another day and leaves the original alone */
  onCopy: (copy: ItineraryItem) => void;
  onDelete: (item: ItineraryItem) => void;
}

const LENGTHS = [
  15, 30, 45, 60, 90, 120, 150, 180, 240, 300, 360, 480, 600, 720, 1080, 1440,
];

export function ItemDetailModal({
  open,
  tripId,
  firebaseUid,
  item,
  placeName,
  issues,
  guideInSeason,
  onWatchReel,
  days,
  members,
  currentUserId,
  rates,
  onClose,
  onSave,
  onCopy,
  onDelete,
  nights: savedNights,
  checkOutStart,
}: ItemDetailModalProps) {
  // Schedule & core fields
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<PlaceCategory>("activity");
  const [dayId, setDayId] = useState("");
  const [startTimeStr, setStartTimeStr] = useState("09:00");
  const [durationMinutes, setDurationMinutes] = useState(90);
  const [isAllDay, setIsAllDay] = useState(false);
  const [copying, setCopying] = useState(false);
  const [nights, setNights] = useState(0);
  const [checkOutTime, setCheckOutTime] = useState("");
  const [locked, setLocked] = useState(false);

  // Card 1: Budget & Klook Pricing
  const [amount, setAmount] = useState("");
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
  const [locationDirty, setLocationDirty] = useState(false);
  const [locationRefetching, setLocationRefetching] = useState(false);
  /** The lookup that came back empty, said on its own button */
  const [foundNone, setFoundNone] = useState<"price" | "address" | null>(null);
  const [freshLocationOffer, setFreshLocationOffer] =
    useState<LocationValue | null>(null);

  // Card 4: Notes, checklist and photo
  const [notes, setNotes] = useState("");
  const [checklist, setChecklist] = useState<ItemChecklistEntry[]>([]);
  const withTypedRef = useRef<(() => ItemChecklistEntry[]) | null>(null);
  const [attachments, setAttachments] = useState<ImageAttachment[]>([]);

  const itemId = item?.id;
  useEffect(() => {
    setCopying(false);
    setFoundNone(null);
    setNights(savedNights);
    setCheckOutTime(formatMinutesToTime(checkOutStart ?? CHECK_OUT));
    setLocked(Boolean(item?.locked));
  }, [itemId, open]);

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
    // Nothing to delete first when there's no price yet
    setAmount(effBudget?.amount ? String(effBudget.amount) : "");
    setCurrency(effBudget?.currency ?? cityFallback?.currency ?? rates.home);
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
    setLocationDirty(false);
    setFreshLocationOffer(null);

    setNotes(item.notes ?? "");
    setChecklist(item.checklist ?? []);
    setAttachments(item.attachments ?? []);
  }, [item, open]);

  if (!item) return null;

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
  const [hh, mm] = startTimeStr.split(":").map(Number);
  const startMinutes =
    (Number.isFinite(hh) ? hh : 9) * 60 + (Number.isFinite(mm) ? mm : 0);

  /** Everything typed so far. Saving part of the form starts the rest of it over from this */
  function buildDraftItem(): ItineraryItem {
    const now = new Date().toISOString();
    const edit = { isOverridden: true, editedBy: currentUserId, editedAt: now };
    const pin = getEffectiveField(item!.location);
    const cityMeta = resolveCityMeta(city.trim() || pin?.city);

    return {
      ...item!,
      title: title.trim() || item!.title,
      category,
      dayId,
      startMinutes,
      durationMinutes,
      isAllDay,
      locked: locked || undefined,
      notes,
      checklist: withTypedRef.current?.() ?? checklist,
      attachments,
      budget: budgetDirty
        ? { ...item!.budget, ...edit, manual: { amount: parsedAmount, currency, unit } }
        : item!.budget,
      location: locationDirty
        ? {
            ...item!.location,
            ...edit,
            manual: {
              address: address.trim() || city.trim(),
              city: city.trim() || pin?.city || "Destination",
              lat: pin?.lat ?? cityMeta?.lat ?? 14.5995,
              lng: pin?.lng ?? cityMeta?.lng ?? 120.9842,
            },
          }
        : item!.location,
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
    setFoundNone(null);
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
      const match = data.fetchStatus === "slug-parse" ? undefined : data.result ?? data.results?.[0];
      if (match && match.price != null) {
        setFreshBudgetOffer({
          budget: {
            amount: match.price,
            currency: match.currency,
            unit: match.group ? "group_total" : "per_person",
          },
          sourceUrl: match.klookUrl,
          sourceLabel: match.checked ? `Klook estimate (${match.checked})` : "Klook estimate",
        });
      } else if (item!.budget.auto) {
        setFreshBudgetOffer({
          budget: item!.budget.auto,
          sourceUrl: item!.budget.sourceUrl,
          sourceLabel: item!.budget.sourceLabel ?? "Auto Source",
        });
      } else setFoundNone("price");
    } catch {
      setFoundNone("price");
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
      )} (≈ ${formatHome(
        convertToPhp(
          freshBudgetOffer.budget.amount,
          freshBudgetOffer.budget.currency,
          rates.toPhp
        ),
        rates
      )}/pax)`,
      true
    );
    setFreshBudgetOffer(null);
  }

  // --- Card 2 Handlers: Location & Pin ---
  async function handleRefetchLocation() {
    setLocationRefetching(true);
    setFoundNone(null);
    setFreshLocationOffer(null);
    try {
      const data = await searchPlacesClient({ q: title, city });
      const first = matchByName(title, city, data.results) ?? data.results[0];
      if (first) {
        setFreshLocationOffer({
          address: first.address,
          city: first.city,
          lat: first.lat,
          lng: first.lng,
        });
      } else if (item!.location.auto) {
        setFreshLocationOffer(item!.location.auto);
      } else setFoundNone("address");
    } catch {
      setFoundNone("address");
    } finally {
      setLocationRefetching(false);
    }
  }

  function applyFreshLocation() {
    if (!freshLocationOffer) return;
    const now = new Date().toISOString();
    setAddress(freshLocationOffer.address);
    setCity(freshLocationOffer.city);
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

  const dayIndex = days.findIndex((d) => d.id === dayId);
  const hasNights = category === "stay" && item.stay !== "out" && !copying && dayIndex < days.length - 1;
  const savedOutIndex = days.findIndex((d) => d.id === item.dayId) + savedNights;
  const checkOutChanged = hasNights && nights > 0 && (
    !savedNights || dayIndex + nights !== savedOutIndex || toMinutes(checkOutTime) !== checkOutStart
  );
  const settled = locked && !copying;

  /** A later check-in leaves the check-out on its date, unless that would be too early */
  function selectDay(next: string) {
    if (nights > 0) setNights(Math.max(1, dayIndex + nights - days.findIndex((d) => d.id === next)));
    setDayId(next);
  }

  // Save overall schedule/notes/checklist
  function handleSaveAll(e: React.FormEvent) {
    e.preventDefault();
    const draft = buildDraftItem();

    if (copying) {
      if (dayId === item!.dayId) return;
      onCopy(draft);
      onClose();
      return;
    }
    onSave(
      draft,
      `${locked === Boolean(item!.locked) ? "Updated" : locked ? "Locked" : "Unlocked"} ${draft.title}`,
      undefined,
      false,
      ...(checkOutChanged ? [nights, toMinutes(checkOutTime)] : [])
    );
    onClose();
  }

  const effLocForMaps = getEffectiveField(item.location);
  const guide = findGuide({ guideId: item.guideId, name: item.title });
  const bookable = klookOptions([item.title, placeName], klookUrl);
  const chosenDay = days.find((d) => d.id === dayId);
  const dateLabel = chosenDay ? formatDayShortDate(chosenDay.date) : "";
  const durations = LENGTHS.includes(durationMinutes)
    ? LENGTHS
    : [...LENGTHS, durationMinutes].sort((a, b) => a - b);
  const sameDayCopy = copying && dayId === item.dayId;
  const notices = sameDayCopy
    ? [`Already on ${dateLabel}. Choose another day.`]
    : dayId === item.dayId
      ? issues
      : [];

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title={copying ? "Copy stop" : "Edit stop"}
      subtitle={copying ? item.title : undefined}
      cover={<DayStrip days={days} dayId={dayId} onSelect={selectDay} disabled={settled} />}
      notice={
        notices.length > 0 &&
        notices.map((notice) => <p key={notice}>{notice}</p>)
      }
      done={
        <button
          type="submit"
          form="edit-stop"
          disabled={sameDayCopy}
          className="sheet-done"
        >
          {copying ? "Copy" : "Save"}
        </button>
      }
    >
      <form id="edit-stop" onSubmit={handleSaveAll} className="space-y-3">
        {!copying && (
          <div className="slip">
            <PhotoPicker
              key={`${item.id}-${open}`}
              tripId={tripId}
              firebaseUid={firebaseUid}
              currentUserId={currentUserId}
              name={item.title}
              city={getEffectiveField(item.location)?.city}
              category={category}
              guideId={item.guideId}
              attachments={attachments}
              onChange={setAttachments}
            >
              <input
                type="text"
                required
                aria-label="Name"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </PhotoPicker>
            <TypePicker value={category} onChange={setCategory} />
          </div>
        )}
        <div className="slip">
          <div className="slip-row">
            <div className="cell">
              <label htmlFor="stop-start" className="cell-label">
                Starts
              </label>
              {isAllDay ? (
                <button
                  type="button"
                  id="stop-start"
                  className="cell-value"
                  title="Set a time"
                  disabled={settled}
                  onClick={() => {
                    setIsAllDay(false);
                    if (!startTimeStr) setStartTimeStr("09:00");
                  }}
                >
                  All day
                </button>
              ) : (
                <>
                  <input
                    id="stop-start"
                    type="time"
                    required
                    disabled={settled}
                    value={startTimeStr}
                    onChange={(e) => setStartTimeStr(e.target.value)}
                  />
                  {!settled && <IconButton
                    icon={X}
                    label="Clear time, make it all day"
                    onClick={() => setIsAllDay(true)}
                  />}
                </>
              )}
            </div>
            {!isAllDay && (
              <Field
                label="Duration"
              >
                <select
                  disabled={settled}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                >
                  {durations.map((minutes) => (
                    <option key={minutes} value={minutes}>
                      {formatDuration(minutes)}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {hasNights && (
              <CheckOutFields
                days={days}
                checkIn={dayIndex}
                nights={nights}
                time={checkOutTime}
                optional={savedNights === 0}
                disabled={settled}
                onNights={setNights}
                onTime={setCheckOutTime}
              />
            )}
          </div>
          <Field label="Notes">
            <textarea
              rows={1}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Meeting point, what to bring…"
            />
          </Field>
        </div>

        {/* A copy only needs its day, time and note */}
        <div hidden={copying} className="space-y-3">
        <div className="slip">
        {/* CARD 1: BUDGET & PRICING (Category-Aware: Klook vs Non-Klook) */}
        <More
          label="Budget"
          value={parsedAmount > 0 ? `${formatHome(phpPerPax, rates)} per person` : undefined}
        >
          <div className="space-y-1.5">
          {/* Klook Packages (only when Klook applies & packages exist) */}
          {hasKlookContext &&
            item.klookPackages &&
            item.klookPackages.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-accent">
                    Packages
                  </span>
                  {safeUrl(klookUrl) && (
                    <a
                      href={safeUrl(klookUrl)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
                    >
                      <KlookMark label="Open on Klook" />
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
                        className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition ${
                          isSelected
                            ? "bg-selected"
                            : "bg-wash"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-ink">
                            {pkg.name}
                          </p>
                          {pkg.description && (
                            <p className="mt-0.5 text-sm text-muted">
                              {pkg.description}
                            </p>
                          )}
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <p className="text-sm font-medium text-accent">
                            {formatCurrency(pkg.price, pkg.currency)}
                          </p>
                          <p className="text-sm font-medium text-muted">
                            {formatHome(pkgPhp, rates)} per person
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
            <Offer onUse={applyFreshBudget} onKeep={() => setFreshBudgetOffer(null)}>
                {freshBudgetOffer.sourceLabel}:{" "}
                <span className="tabular-nums">
                  {formatCurrency(
                    freshBudgetOffer.budget.amount,
                    freshBudgetOffer.budget.currency
                  )}
                </span>{" "}
                (≈{" "}
                {formatHome(
                  convertToPhp(
                    freshBudgetOffer.budget.amount,
                    freshBudgetOffer.budget.currency,
                    rates.toPhp
                  ),
                  rates
                )}
                )
            </Offer>
          )}

          <div className="space-y-1.5">
            <div className="slip">
              <div className="slip-row slip-money">
                <Field label="Amount">
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    placeholder="0"
                    value={amount}
                    onChange={(e) => {
                      setAmount(e.target.value);
                      setSelectedPackageId(null);
                      setBudgetDirty(true);
                    }}
                    className="tabular-nums"
                  />
                </Field>
                <Field label="Currency">
                  <select
                    value={currency}
                    onChange={(e) => {
                      setCurrency(e.target.value as CurrencyCode);
                      setSelectedPackageId(null);
                      setBudgetDirty(true);
                    }}
                  >
                    {SUPPORTED_CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <FilterBar
                label="Price is"
                options={[
                  { id: "per_person", label: "Per person" },
                  { id: "group_total", label: "Whole group" },
                ]}
                value={unit}
                onChange={(scope) => {
                  setUnit(scope);
                  setBudgetDirty(true);
                }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted tabular-nums">
                <strong className="text-ink">{formatHome(phpGroupTotal, rates)}</strong>{" "}
                for {travelerCount} {travelerCount === 1 ? "traveler" : "travelers"}
              </p>

              <div className="flex flex-wrap items-center gap-1.5">
                {hasKlookContext && (
                  <button
                    type="button"
                    onClick={() => void handleFetchFromKlook()}
                    disabled={budgetRefetching}
                    className="text-action"
                  >
                    {budgetRefetching ? (
                      <Dots />
                    ) : (
                      <RefreshCw className="h-3 w-3" aria-hidden="true" />
                    )}
                    <span role="status">{foundNone === "price" ? "No price found" : "Compare estimate"}</span>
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
                className="sheet-field flex-1"
              />
              {safeUrl(klookUrl) && (
                <a
                  href={safeUrl(klookUrl)}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Open on Klook"
                  className="icon-button"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowOptionalKlookInput(true)}
              className="text-action"
            >
              <KlookMark label="" /> Add a Klook link
            </button>
          )}
        </div>
        </More>

        {bookable.length > 0 && (
          <More label="Klook" value={bookable[0].label}>
            <KlookOptions options={bookable} rates={rates} />
          </More>
        )}

        {/* ============================================================ */}
        {/* CARD 2: LOCATION & PIN                                       */}
        {/* ============================================================ */}
        <More label="Location" value={city || address}>
          <div className="space-y-1.5">
          {freshLocationOffer && (
            <Offer onUse={applyFreshLocation} onKeep={() => setFreshLocationOffer(null)}>
                {freshLocationOffer.address}
            </Offer>
          )}

          <div className="slip">
          <Field label="Address">
            <input
              type="text"
              value={address}
              onChange={(e) => {
                setAddress(e.target.value);
                setLocationDirty(true);
              }}
              className="sheet-field w-full"
            />
          </Field>

          <Field label="City">
            <input
              type="text"
              value={city}
              onChange={(e) => {
                setCity(e.target.value);
                setLocationDirty(true);
              }}
              className="sheet-field w-full"
            />
          </Field>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <a
              href={buildSinglePlaceMapsUrl(title || item.title, effLocForMaps)}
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
                onClick={() => void handleRefetchLocation()}
                disabled={locationRefetching}
                className="text-action"
              >
                {locationRefetching ? (
                  <Dots />
                ) : (
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                )}
                <span role="status">{foundNone === "address" ? "No address found" : "Find address"}</span>
              </button>
            </div>
          </div>
        </div>
        </More>

        {guide && (
          <GuideCard
            guide={guide}
            inSeason={guideInSeason}
            onWatchReel={onWatchReel}
          />
        )}

        {/* CARD 4: CHECKLIST */}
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
            withTypedRef={withTypedRef}
          />

        </More>
        </div>
        </div>

        <div className="slip">
          {!copying && <LockSetting locked={locked} onChange={setLocked} />}
          {days.length > 1 && (
            <button
              type="button"
              className="sheet-row"
              onClick={() => setCopying(!copying)}
            >
              {copying ? "Edit original instead" : "Copy to another day"}
            </button>
          )}
          {!copying && !locked && (
            <button
              type="button"
              className="sheet-row sheet-remove"
              onClick={() => {
                onDelete({ ...item, locked });
                onClose();
              }}
            >
              Remove stop
            </button>
          )}
        </div>
      </form>
    </ModalSheet>
  );
}
