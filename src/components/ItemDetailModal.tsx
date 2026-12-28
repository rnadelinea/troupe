"use client";

import { useEffect, useRef, useState } from "react";
import { safeUrl } from "@/lib/safe-url";
import { useDraftField, useDraftRows } from "@/lib/use-draft";
import { useCanEdit } from "@/lib/can-edit";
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
import { BackupPicker } from "@/components/BackupPicker";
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
import { usePlaceDetails } from "@/lib/place-details";
import { klookOptions } from "@/lib/place-klook";
import { canHaveBackup } from "@/lib/stops";
import { formatDuration, formatMinutesToTime } from "@/lib/travel";
import { formatDayShortDate } from "@/lib/trip-helpers";
import {
  getEffectiveField,
  type BudgetValue,
  type CurrencyCode,
  type ExchangeRatesState,
  type ItemChecklistEntry,
  type ItineraryItem,
  type KlookPackageOption,
  type LocationValue,
  type PlaceCategory,
  type SavedPlace,
  type StopBackup,
  type TripDay,
  type TripMember,
} from "@/types/trip";

interface ItemDetailModalProps {
  open: boolean;
  tripId: string;
  firebaseUid: string | null;
  item: ItineraryItem | null;
  removed?: boolean;
  earliestDay?: number;
  latestDay?: number;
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
  savedPlaces: SavedPlace[];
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
  removed = false,
  earliestDay = 0,
  latestDay,
  placeName,
  issues,
  guideInSeason,
  onWatchReel,
  days,
  members,
  savedPlaces,
  currentUserId,
  rates,
  onClose,
  onSave,
  onCopy,
  onDelete,
  nights: savedNights,
  checkOutStart,
}: ItemDetailModalProps) {
  const canEdit = useCanEdit();
  const key = open ? item?.id : undefined;
  const pin = item && getEffectiveField(item.location);
  const cityFallback = resolveCityMeta(pin?.city || days.find((d) => d.id === item?.dayId)?.city);
  const price = item && getEffectiveField(item.budget);
  const [title, setTitle, renamed] = useDraftField(key, item?.title ?? "");
  const [category, setCategory, retyped] = useDraftField<PlaceCategory>(key, item?.category ?? "activity");
  const [dayId, setDayId, moved] = useDraftField(key, item?.dayId ?? "");
  const [startTimeStr, setStartTimeStr, retimed] = useDraftField(key, formatMinutesToTime(item?.startMinutes ?? 540));
  const [durationMinutes, setDurationMinutes, resized] = useDraftField(key, item?.durationMinutes ?? 90);
  const [isAllDay, setIsAllDay, allDayChanged] = useDraftField(key, Boolean(item?.isAllDay));
  const [copying, setCopying] = useState(false);
  const [pickedNights, setNights, nightsChanged] = useDraftField(key, savedNights);
  const [checkOutTime, setCheckOutTime, checkOutTimeChanged] = useDraftField(key, formatMinutesToTime(checkOutStart ?? CHECK_OUT));
  const [locked, setLocked, lockChanged] = useDraftField(key, Boolean(item?.locked));

  const [amount, setAmount, amountChanged, clearAmount] = useDraftField(key, price?.amount ? String(price.amount) : "");
  const [currency, setCurrency, currencyChanged, clearCurrency] = useDraftField(key, price?.currency ?? cityFallback?.currency ?? rates.home);
  const [unit, setUnit, unitChanged, clearUnit] = useDraftField<BudgetValue["unit"]>(key, price?.unit ?? "per_person");
  const [klookUrl, setKlookUrl, urlChanged, clearUrl] = useDraftField(key, item?.klookUrl ?? item?.budget.sourceUrl ?? "");
  const [showOptionalKlookInput, setShowOptionalKlookInput] = useState(false);
  const budgetDirty = amountChanged || currencyChanged || unitChanged;
  const selectedPackageId = !budgetDirty && item?.klookPackages?.find(
    (pkg) => price && pkg.price === price.amount && pkg.currency === price.currency
  )?.id;
  const [budgetRefetching, setBudgetRefetching] = useState(false);
  const [freshBudgetOffer, setFreshBudgetOffer] = useState<{
    budget: BudgetValue;
    sourceUrl?: string;
    sourceLabel: string;
  } | null>(null);

  const [address, setAddress, addressChanged, clearAddress] = useDraftField(key, pin?.address ?? "");
  const [city, setCity, cityChanged, clearCity] = useDraftField(key, pin?.city ?? cityFallback?.city ?? "");
  const locationDirty = addressChanged || cityChanged;
  const [locationRefetching, setLocationRefetching] = useState(false);
  const [foundNone, setFoundNone] = useState<"price" | "address" | null>(null);
  const [freshLocationOffer, setFreshLocationOffer] = useState<LocationValue | null>(null);

  const [notes, setNotes, notesChanged] = useDraftField(key, item?.notes ?? "");
  const [checklist, setChecklist, checked] = useDraftRows(key, item?.checklist);
  const withTypedRef = useRef<(() => ItemChecklistEntry[]) | null>(null);
  const [checklistPending, setChecklistPending] = useState(false);
  const [attachments, setAttachments, photosChanged] = useDraftRows(key, item?.attachments);
  const [photoPending, setPhotoPending] = useState(false);
  const [backup, setBackup, backupChanged] = useDraftField<StopBackup | undefined>(key, item?.backup);
  const dirty = backupChanged || renamed || retyped || moved || retimed || resized || allDayChanged || nightsChanged ||
    checkOutTimeChanged || lockChanged ||
    budgetDirty || urlChanged || locationDirty || notesChanged || checked || photosChanged;

  useEffect(() => {
    setCopying(false);
    setShowOptionalKlookInput(false);
  }, [key]);

  // A lookup belongs to one stop and one query, including across a quick close and reopen.
  const lookup = useRef(0);
  useEffect(() => {
    setFoundNone(null);
    setFreshBudgetOffer(null);
    setFreshLocationOffer(null);
    setBudgetRefetching(false);
    setLocationRefetching(false);
    return () => { lookup.current++; };
  }, [key, title, city, dayId, klookUrl]);

  usePlaceDetails();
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

  /** Only the final Save includes the rest of the form. */
  function buildDraftItem(): ItineraryItem {
    const now = new Date().toISOString();
    const edit = { isOverridden: true, editedBy: currentUserId, editedAt: now };
    const cityMeta = resolveCityMeta(city.trim() || pin?.city);

    return {
      ...item!,
      title: title.trim() || item!.title,
      category,
      dayId,
      startMinutes,
      durationMinutes,
      isAllDay: allDayChanged ? isAllDay : item!.isAllDay,
      locked: locked || undefined,
      notes,
      checklist: withTypedRef.current?.() ?? checklist,
      attachments,
      backup,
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
              lat: (cityChanged ? undefined : pin?.lat) ?? cityMeta?.lat ?? 14.5995,
              lng: (cityChanged ? undefined : pin?.lng) ?? cityMeta?.lng ?? 120.9842,
            },
          }
        : item!.location,
      klookUrl: urlChanged ? klookUrl.trim() || undefined : item!.klookUrl,
      updatedBy: currentUserId,
      updatedAt: now,
    };
  }

  // --- Card 1 Handlers: Budget & Klook ---
  function handleSelectPackage(pkg: KlookPackageOption) {
    if (removed || !canEdit) return;
    clearAmount();
    clearCurrency();
    clearUnit();

    const now = new Date().toISOString();
    const updated: ItineraryItem = {
      ...item!,
      updatedAt: now,
      updatedBy: currentUserId,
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
    const request = lookup.current;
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
      if (request !== lookup.current) return;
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
      if (request === lookup.current) setFoundNone("price");
    } finally {
      if (request === lookup.current) setBudgetRefetching(false);
    }
  }

  function applyFreshBudget() {
    if (!freshBudgetOffer || removed || !canEdit) return;
    const now = new Date().toISOString();
    clearAmount();
    clearCurrency();
    clearUnit();
    if (freshBudgetOffer.sourceUrl) clearUrl();

    const updated: ItineraryItem = {
      ...item!,
      updatedAt: now,
      updatedBy: currentUserId,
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
    const request = lookup.current;
    setLocationRefetching(true);
    setFoundNone(null);
    setFreshLocationOffer(null);
    try {
      const data = await searchPlacesClient({ q: title, city });
      if (request !== lookup.current) return;
      const first = matchByName(title, city, data.results);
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
      if (request === lookup.current) setFoundNone("address");
    } finally {
      if (request === lookup.current) setLocationRefetching(false);
    }
  }

  function applyFreshLocation() {
    if (!freshLocationOffer || removed || !canEdit) return;
    const now = new Date().toISOString();
    clearAddress();
    clearCity();

    const updated: ItineraryItem = {
      ...item!,
      updatedAt: now,
      updatedBy: currentUserId,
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
  const maxNights = Math.max(0, days.length - 1 - dayIndex);
  const nights = Math.min(pickedNights, maxNights);
  const hasNights = category === "stay" && item.stay !== "out" && !copying && maxNights > 0;
  // A new check-in day is sent with its nights, or the check-out would move along with it
  const checkOutChanged = hasNights && nights > 0 && (
    nights !== savedNights || dayId !== item.dayId || checkOutTimeChanged
  );
  const dayLocked = Boolean(days.find((d) => d.id === item.dayId)?.locked);
  const settled = (locked || dayLocked) && !copying && !removed;

  /** A later check-in leaves the check-out on its date, unless that would be too early */
  function selectDay(next: string) {
    if (nights > 0 && dayIndex >= 0) setNights(Math.max(1, dayIndex + nights - days.findIndex((d) => d.id === next)));
    setDayId(next);
  }

  // Save overall schedule/notes/checklist
  function handleSaveAll(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit || photoPending || !validDay || sameDayCopy || !title.trim()) return;
    const draft = buildDraftItem();

    if (copying || removed) {
      onCopy(draft);
      onClose();
      return;
    }
    if (!dirty && !checklistPending && draft.checklist?.length === checklist.length) return onClose();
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
  const sameDayCopy = copying && !removed && dayId === item.dayId;
  const validDay = dayIndex >= 0 && (copying || removed || (dayIndex >= earliestDay && dayIndex <= (latestDay ?? days.length - 1)));
  const notices = !chosenDay
    ? ["This day was removed. Choose another day."]
    : !validDay
    ? [dayIndex < earliestDay ? "Choose a check-out day after check-in." : "Leave a day for check-out."]
    : removed
    ? ["This stop was removed. You can save a copy of your changes."]
    : sameDayCopy
    ? [`Already on ${dateLabel}. Choose another day.`]
    : dayId === item.dayId
      ? issues
      : [];

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title={!canEdit ? "Stop details" : copying ? "Copy stop" : "Edit stop"}
      dirty={dirty || photoPending || checklistPending}
      subtitle={copying ? item.title : undefined}
      cover={canEdit && <DayStrip days={days} dayId={dayId} onSelect={selectDay} disabled={settled} />}
      notice={
        notices.length > 0 &&
        notices.map((notice) => <p key={notice}>{notice}</p>)
      }
      done={canEdit && (
        <button
          type="submit"
          form="edit-stop"
          disabled={photoPending || sameDayCopy || !validDay || !title.trim()}
          aria-live="polite"
          className="sheet-done"
        >
          {photoPending ? "Saving photo…" : removed ? "Save a copy" : copying ? "Copy" : "Save"}
        </button>
      )}
    >
      <form id="edit-stop" onSubmit={handleSaveAll}>
        <fieldset disabled={!canEdit} className="min-w-0 space-y-3">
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
              onPending={setPhotoPending}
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
                        disabled={!canEdit || removed}
                        aria-pressed={isSelected}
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
                    }}
                    className="tabular-nums"
                  />
                </Field>
                <Field label="Currency">
                  <select
                    value={currency}
                    onChange={(e) => {
                      setCurrency(e.target.value as CurrencyCode);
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
                    disabled={budgetRefetching || removed}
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
                disabled={locationRefetching || removed}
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

        {canHaveBackup({ ...item, category }) && (canEdit || backup) && (
          <More label={backup?.original ? "Swapped with" : "Rainy-day backup"} value={backup?.title}>
            <BackupPicker
              key={item.id}
              item={item}
              city={city || days.find((d) => d.id === item.dayId)?.city || ""}
              tripCities={[...new Set(days.flatMap((d) => [d.city, d.transferToCity ?? ""]).filter(Boolean))]}
              savedPlaces={savedPlaces}
              memberId={currentUserId}
              home={rates.home}
              value={backup}
              disabled={!canEdit || removed}
              onChange={setBackup}
            />
          </More>
        )}

        {/* CARD 4: CHECKLIST */}
        <More
          label="Checklist"
          value={checklist.length > 0 ? String(checklist.length) : undefined}
        >
          {/* Per-Item Multi-Assignee Checklist */}
          <ChecklistSection
            key={item.id}
            items={checklist}
            members={members}
            currentUserId={currentUserId}
            placeholder="Add an item"
            onChange={setChecklist}
            withTypedRef={withTypedRef}
            onDraftChange={setChecklistPending}
          />

        </More>
        </div>
        </div>

        {canEdit && !removed && <div className="slip">
          {!copying && <LockSetting locked={locked} withDay={dayLocked} onChange={setLocked} />}
          {days.length > 1 && (
            <button
              type="button"
              className="sheet-row"
              disabled={photoPending}
              onClick={() => setCopying(!copying)}
            >
              {copying ? "Edit original instead" : "Copy to another day"}
            </button>
          )}
          {!copying && !settled && (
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
        </div>}
        </fieldset>
      </form>
    </ModalSheet>
  );
}
