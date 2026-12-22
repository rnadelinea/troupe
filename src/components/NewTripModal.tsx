"use client";

import { useState } from "react";
import { ModalSheet } from "@/components/ModalSheet";
import { PLACE_LIST_TEMPLATES } from "@/lib/list-templates";
import type { Trip, TripDay } from "@/types/trip";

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
  const [citiesRaw, setCitiesRaw] = useState("Seoul, Busan");
  const [startDate, setStartDate] = useState("2026-12-28");
  const [dayCount, setDayCount] = useState(4);
  const [yourName, setYourName] = useState("You (Nad)");

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;

    const cities = citiesRaw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const baseCities = cities.length > 0 ? cities : ["Destination"];
    const start = new Date(`${startDate}T00:00:00`);
    const days: TripDay[] = [];

    for (let i = 0; i < Math.max(1, Math.min(14, dayCount)); i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const iso = d.toISOString().slice(0, 10);
      const cityIdx = Math.min(
        baseCities.length - 1,
        Math.floor((i / dayCount) * baseCities.length)
      );
      const nextCityIdx = Math.min(
        baseCities.length - 1,
        Math.floor(((i + 1) / dayCount) * baseCities.length)
      );
      const isTransfer = i < dayCount - 1 && nextCityIdx > cityIdx;

      days.push({
        id: `day-${Date.now()}-${i + 1}`,
        dayNumber: i + 1,
        date: iso,
        city: baseCities[cityIdx],
        transferToCity: isTransfer ? baseCities[nextCityIdx] : undefined,
      });
    }

    const tripId = `trip-${Date.now()}`;
    const now = new Date().toISOString();
    const initials = yourName
      .split(/\s+/)
      .map((p) => p[0])
      .join("")
      .slice(0, 2)
      .toUpperCase();

    const newTrip: Trip = {
      id: tripId,
      title: title.trim(),
      subtitle: baseCities.join(" → "),
      startDate: days[0].date,
      endDate: days[days.length - 1].date,
      summaryCurrency: "PHP",
      inviteCode: `TROUPE-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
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
      placeLists: PLACE_LIST_TEMPLATES.filter((t) => t.isEssential).map(
        (tpl, idx) => ({
          id: `list-${tpl.key}-${Date.now() + idx}`,
          name: tpl.name,
          description: tpl.description,
          color: tpl.color,
          createdBy: "u-you",
          createdAt: now,
        })
      ),
      savedPlaces: [],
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
          createdAt: now,
        },
      ],
    };

    onCreateTrip(newTrip);
    setTitle("");
    onClose();
  }

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title="Create New Trip"
      subtitle="Multi-city itinerary summarized in PHP (₱)"
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Trip Name
          </label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g., Korea Winter Getaway"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-teal-600 focus:bg-white"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Cities (comma-separated for multi-city)
          </label>
          <input
            type="text"
            value={citiesRaw}
            onChange={(e) => setCitiesRaw(e.target.value)}
            placeholder="Tokyo, Kyoto, Osaka"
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

        <button
          type="submit"
          className="w-full rounded-xl bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
        >
          Create Trip
        </button>
      </form>
    </ModalSheet>
  );
}
