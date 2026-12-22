"use client";

import { useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { ModalSheet } from "@/components/ModalSheet";
import { suggestPlacesForTripClient } from "@/lib/client-services";
import { PLACE_LIST_TEMPLATES } from "@/lib/list-templates";
import type { SavedPlace, Trip, TripDay } from "@/types/trip";

interface NewTripModalProps {
  open: boolean;
  onClose: () => void;
  onCreateTrip: (trip: Trip) => void;
}

export function NewTripModal({
  open,
  onClose,
  onCreateTrip,
}: NewTripModalProps) {
  const [title, setTitle] = useState("");
  const [citiesRaw, setCitiesRaw] = useState("Hanoi, Da Nang");
  const [startDate, setStartDate] = useState("2026-12-28");
  const [dayCount, setDayCount] = useState(4);
  const [yourName, setYourName] = useState("You (Nad)");
  const [autoSuggest, setAutoSuggest] = useState(true);
  const [creating, setCreating] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || creating) return;
    setCreating(true);

    try {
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
      const initials = yourName
        .split(/\s+/)
        .map((p) => p[0])
        .join("")
        .slice(0, 2)
        .toUpperCase();

      const starterLists = PLACE_LIST_TEMPLATES.filter(
        (t) => t.isEssential
      ).map((tpl, idx) => ({
        id: `list-${tpl.key}-${Date.now() + idx}`,
        name: tpl.name,
        description: tpl.description,
        color: tpl.color,
        createdBy: "u-you",
        createdAt: now,
      }));

      let suggestedPlaces: SavedPlace[] = [];
      if (autoSuggest && baseCities.length > 0) {
        try {
          suggestedPlaces = await suggestPlacesForTripClient({
            cities: baseCities,
            memberId: "u-you",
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
            id: "u-you",
            name: yourName.trim() || "You",
            initials: initials || "YO",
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
            actorId: "u-you",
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

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title="Create New Trip"
      subtitle="Each trip gets its own separate places pool, lists, and PHP budget summary"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Trip Name
          </label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g., Vietnam Barkada Trip"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-teal-600 focus:bg-white"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Cities or Country (comma-separated for multi-city)
          </label>
          <input
            type="text"
            value={citiesRaw}
            onChange={(e) => setCitiesRaw(e.target.value)}
            placeholder="Hanoi, Da Nang, Hoi An"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-teal-600 focus:bg-white"
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Start Date
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-teal-600 focus:bg-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Number of Days
            </label>
            <input
              type="number"
              min="1"
              max="14"
              value={dayCount}
              onChange={(e) => setDayCount(Number(e.target.value) || 3)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm tabular-nums outline-none focus:border-teal-600 focus:bg-white"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Your Display Name
          </label>
          <input
            type="text"
            value={yourName}
            onChange={(e) => setYourName(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-teal-600 focus:bg-white"
          />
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
