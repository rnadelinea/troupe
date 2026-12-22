"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AlertCircle, Loader2, Sparkles } from "lucide-react";
import { ModalSheet } from "@/components/ModalSheet";
import { suggestPlacesForTripClient } from "@/lib/client-services";
import {
  computeInitials,
  isValidEmail,
  loadSavedUserProfile,
  saveUserProfile,
  type SavedUserProfile,
} from "@/lib/invite";
import { PLACE_LIST_TEMPLATES } from "@/lib/list-templates";
import type { SavedPlace, Trip, TripDay } from "@/types/trip";

interface NewTripModalProps {
  open: boolean;
  onClose: () => void;
  onCreateTrip: (trip: Trip) => void;
  firebaseUid?: string | null;
  defaultProfile?: SavedUserProfile | null;
}

export function NewTripModal({
  open,
  onClose,
  onCreateTrip,
  firebaseUid = null,
  defaultProfile = null,
}: NewTripModalProps) {
  const idPrefix = useId();
  const nameInputRef = useRef<HTMLInputElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);

  const [title, setTitle] = useState("");
  const [citiesRaw, setCitiesRaw] = useState("Hanoi, Da Nang");
  const [startDate, setStartDate] = useState("2026-12-28");
  const [dayCount, setDayCount] = useState(4);
  const [yourName, setYourName] = useState("");
  const [yourEmail, setYourEmail] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [autoSuggest, setAutoSuggest] = useState(true);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!open) return;
    const saved = loadSavedUserProfile();
    setYourName(defaultProfile?.name || saved?.name || "");
    setYourEmail(defaultProfile?.email || saved?.email || "");
    setNameError(null);
    setEmailError(null);
  }, [open, defaultProfile?.name, defaultProfile?.email]);

  function validateName(val: string): string | null {
    return val.trim() ? null : "Please enter your display name.";
  }

  function validateEmail(val: string): string | null {
    const trimmed = val.trim();
    if (!trimmed) return "Email is required for all users.";
    if (!isValidEmail(trimmed)) {
      return "Enter an email address in the format you@example.com.";
    }
    return null;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || creating) return;

    const nErr = validateName(yourName);
    const eErr = validateEmail(yourEmail);
    setNameError(nErr);
    setEmailError(eErr);

    if (nErr) {
      nameInputRef.current?.focus();
      return;
    }
    if (eErr) {
      emailInputRef.current?.focus();
      return;
    }

    const trimmedName = yourName.trim();
    const trimmedEmail = yourEmail.trim();
    setCreating(true);

    try {
      saveUserProfile({ name: trimmedName, email: trimmedEmail });

      const cities = citiesRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const baseCities = cities.length > 0 ? cities : ["Destination"];
      const start = new Date(`${startDate}T00:00:00`);
      const days: TripDay[] = [];

      const safeCount = Math.max(1, Math.min(14, dayCount));
      for (let i = 0; i < safeCount; i++) {
        const d = new Date(start);
        d.setDate(start.getDate() + i);
        const iso = d.toISOString().slice(0, 10);
        const cityIdx = Math.min(
          baseCities.length - 1,
          Math.floor((i / safeCount) * baseCities.length)
        );
        const nextCityIdx = Math.min(
          baseCities.length - 1,
          Math.floor(((i + 1) / safeCount) * baseCities.length)
        );
        const isTransfer = i < safeCount - 1 && nextCityIdx > cityIdx;

        days.push({
          id: `day-${Date.now()}-${i + 1}`,
          dayNumber: i + 1,
          date: iso,
          city: baseCities[cityIdx],
          transferToCity: isTransfer ? baseCities[nextCityIdx] : undefined,
        });
      }

      const randomSuffix =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID().replace(/-/g, "").slice(0, 12)
          : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const tripId = `trip-${randomSuffix}`;
      const now = new Date().toISOString();
      const ownerMemberId = firebaseUid
        ? `u-${firebaseUid.slice(0, 12)}`
        : `u-${Date.now()}`;

      const starterLists = PLACE_LIST_TEMPLATES.filter(
        (t) => t.isEssential
      ).map((tpl, idx) => ({
        id: `list-${tpl.key}-${Date.now() + idx}`,
        name: tpl.name,
        description: tpl.description,
        color: tpl.color,
        createdBy: ownerMemberId,
        createdAt: now,
      }));

      let suggestedPlaces: SavedPlace[] = [];
      if (autoSuggest && baseCities.length > 0) {
        try {
          suggestedPlaces = await suggestPlacesForTripClient({
            cities: baseCities,
            memberId: ownerMemberId,
            placeLists: starterLists,
          });
        } catch {
          // Graceful fallback: create trip with empty pool if offline
        }
      }

      const newTrip: Trip = {
        id: tripId,
        title: title.trim(),
        subtitle: baseCities.join(" → "),
        startDate: days[0].date,
        endDate: days[days.length - 1].date,
        summaryCurrency: "PHP",
        inviteCode: `TROUPE-${Math.random()
          .toString(36)
          .slice(2, 7)
          .toUpperCase()}`,
        members: [
          {
            id: ownerMemberId,
            ...(firebaseUid ? { uid: firebaseUid } : {}),
            name: trimmedName,
            email: trimmedEmail,
            initials: computeInitials(trimmedName, "TR"),
            color: "#0f766e",
            role: "owner",
            joinedAt: now,
          },
        ],
        days,
        placeLists: starterLists,
        savedPlaces: suggestedPlaces,
        items: [],
        travelSegments: {},
        details: {
          flights: [],
          links: [],
          generalNotes: "",
          checklist: [],
        },
        activityLog: [
          {
            id: `log-${Date.now()}`,
            tripId,
            actorId: ownerMemberId,
            actionType: "trip_created",
            summary: `Created trip ${title.trim()} (${baseCities.join(" → ")})`,
            detail:
              suggestedPlaces.length > 0
                ? `Added ${suggestedPlaces.length} starter place suggestions for ${baseCities.join(", ")}`
                : undefined,
            createdAt: now,
          },
        ],
      };

      onCreateTrip(newTrip);
      setTitle("");
      onClose();
    } finally {
      setCreating(false);
    }
  }

  const titleId = `${idPrefix}-title`;
  const citiesId = `${idPrefix}-cities`;
  const startDateId = `${idPrefix}-start`;
  const dayCountId = `${idPrefix}-days`;
  const ownerNameId = `${idPrefix}-owner-name`;
  const ownerNameErrId = `${idPrefix}-owner-name-error`;
  const ownerEmailId = `${idPrefix}-owner-email`;
  const ownerEmailErrId = `${idPrefix}-owner-email-error`;

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title="Create New Trip"
      subtitle="Each trip gets its own separate places pool, lists, and PHP budget summary"
    >
      <form
        noValidate={false}
        onSubmit={(e) => void handleSubmit(e)}
        className="space-y-3.5"
      >
        <div>
          <label
            htmlFor={titleId}
            className="mb-1 block text-xs font-semibold text-slate-700"
          >
            Trip Name <span className="text-rose-600" aria-hidden="true">*</span>
          </label>
          <input
            id={titleId}
            name="tripTitle"
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g., Vietnam Barkada Trip"
            className="troupe-input w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:bg-white"
          />
        </div>

        <div>
          <label
            htmlFor={citiesId}
            className="mb-1 block text-xs font-semibold text-slate-700"
          >
            Cities or Country (comma-separated for multi-city)
          </label>
          <input
            id={citiesId}
            name="cities"
            type="text"
            value={citiesRaw}
            onChange={(e) => setCitiesRaw(e.target.value)}
            placeholder="Hanoi, Da Nang, Hoi An"
            className="troupe-input w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:bg-white"
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label
              htmlFor={startDateId}
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Start Date
            </label>
            <input
              id={startDateId}
              name="startDate"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="troupe-input w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:bg-white"
            />
          </div>
          <div>
            <label
              htmlFor={dayCountId}
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Number of Days
            </label>
            <input
              id={dayCountId}
              name="dayCount"
              type="number"
              min="1"
              max="14"
              value={dayCount}
              onChange={(e) => setDayCount(Number(e.target.value) || 3)}
              className="troupe-input w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm tabular-nums outline-none focus:bg-white"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor={ownerNameId}
            className="mb-1 block text-xs font-semibold text-slate-700"
          >
            Your Display Name <span className="text-rose-600" aria-hidden="true">*</span>
          </label>
          <input
            ref={nameInputRef}
            id={ownerNameId}
            name="ownerName"
            type="text"
            required
            autoComplete="name"
            aria-invalid={nameError ? "true" : "false"}
            aria-describedby={nameError ? ownerNameErrId : undefined}
            value={yourName}
            onChange={(e) => {
              setYourName(e.target.value);
              if (nameError) setNameError(null);
            }}
            onBlur={() => setNameError(validateName(yourName))}
            placeholder="e.g., Alex Rivera"
            className="troupe-input w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:bg-white"
          />
          {nameError && (
            <p
              id={ownerNameErrId}
              className="mt-1 flex items-center gap-1 text-[11px] font-medium text-rose-700"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{nameError}</span>
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor={ownerEmailId}
            className="mb-1 block text-xs font-semibold text-slate-700"
          >
            Your Email <span className="text-rose-600" aria-hidden="true">*</span>
          </label>
          <input
            ref={emailInputRef}
            id={ownerEmailId}
            name="ownerEmail"
            type="email"
            required
            autoComplete="email"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-invalid={emailError ? "true" : "false"}
            aria-describedby={emailError ? ownerEmailErrId : undefined}
            value={yourEmail}
            onChange={(e) => {
              setYourEmail(e.target.value);
              if (emailError) setEmailError(null);
            }}
            onBlur={() => {
              if (yourEmail.trim().length > 0) {
                setEmailError(validateEmail(yourEmail));
              }
            }}
            placeholder="you@example.com"
            className="troupe-input w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:bg-white"
          />
          {emailError && (
            <p
              id={ownerEmailErrId}
              className="mt-1 flex items-center gap-1 text-[11px] font-medium text-rose-700"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{emailError}</span>
            </p>
          )}
        </div>

        <label className="flex items-start gap-2.5 rounded-xl border border-teal-200/80 bg-teal-50/60 p-3 cursor-pointer">
          <input
            type="checkbox"
            checked={autoSuggest}
            onChange={(e) => setAutoSuggest(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded accent-teal-700"
          />
          <div className="text-xs">
            <span className="inline-flex items-center gap-1 font-bold text-teal-900">
              <Sparkles className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
              Auto-populate starter places for these cities
            </span>
            <p className="mt-0.5 text-[11px] text-teal-800/80">
              Seeds this trip&apos;s own Places pool with sights, restaurants &amp;
              Klook activities tailored to your destinations.
            </p>
          </div>
        </label>

        <button
          type="submit"
          disabled={creating}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-70"
        >
          {creating ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Finding suggestions for {citiesRaw || "your trip"}...</span>
            </>
          ) : (
            <span>Create Trip</span>
          )}
        </button>
      </form>
    </ModalSheet>
  );
}
