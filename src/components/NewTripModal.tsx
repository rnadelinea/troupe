"use client";

import { newInviteCode } from "@/lib/members";
import { addCity, namedCities, spreadCities, suggestCities } from "@/lib/city-suggest";
import { useEffect, useId, useRef, useState } from "react";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { Dots } from "@/components/Dots";
import { ModalSheet } from "@/components/ModalSheet";
import { suggestPlacesForTripClient } from "@/lib/client-services";
import {
  computeInitials,
  saveUserProfile,
  type SavedUserProfile,
} from "@/lib/invite";
import { PLACE_LIST_TEMPLATES } from "@/lib/list-templates";
import { TicketReader } from "@/components/TicketReader";
import { AIRPORT_CITY } from "@/lib/carriers";
import { MAX_DAYS } from "@/lib/bookings";
import { calm, ease } from "@/lib/motion";
import type { FoundFlight } from "@/lib/ticket";
import type { SavedPlace, Trip, TripDay } from "@/types/trip";

interface NewTripModalProps {
  open: boolean;
  onClose: () => void;
  onCreateTrip: (trip: Trip) => void;
  firebaseUid?: string | null;
  authEmail?: string | null;
  defaultProfile?: SavedUserProfile | null;
}

export function NewTripModal({
  open,
  onClose,
  onCreateTrip,
  firebaseUid = null,
  authEmail = null,
  defaultProfile = null,
}: NewTripModalProps) {
  const idPrefix = useId();
  const nameInputRef = useRef<HTMLInputElement>(null);
  const dayCountRef = useRef<HTMLInputElement>(null);

  const [title, setTitle] = useState("");
  const [citiesRaw, setCitiesRaw] = useState("");
  const suggestions = suggestCities(citiesRaw);
  const [startDate, setStartDate] = useState("");
  const [dayCount, setDayCount] = useState("4");
  const [found, setFound] = useState<FoundFlight | null>(null);
  const [yourName, setYourName] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [autoSuggest, setAutoSuggest] = useState(true);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!open) return;
    setYourName(
      defaultProfile?.name || authEmail?.split("@")[0] || ""
    );
    setNameError(null);
  }, [open, defaultProfile?.name, authEmail]);

  /** There's at least a day for each city, which can still be lowered after */
  function changeCities(raw: string) {
    setCitiesRaw(raw);
    const count = namedCities(raw).length;
    if (!dayCount || count <= Number(dayCount) || Number(dayCount) >= MAX_DAYS) return;
    setDayCount(String(Math.min(MAX_DAYS, count)));
    // It changed by itself, so it shows that it did
    if (!calm())
      dayCountRef.current?.animate(
        [{ transform: "none" }, { transform: "translateY(-4px)", offset: 0.4 }, { transform: "none" }],
        { duration: 260, easing: ease }
      );
  }

  /** Every flight on the ticket helps set the city and dates, but only the first is added. */
  function fillFromTicket(flights: FoundFlight[]) {
    setFound(flights[0]);
    const home = flights[0]?.fromCode;
    const cities = flights
      .filter((f) => f.toCode && f.toCode !== home)
      .map((f) => AIRPORT_CITY[f.toCode!] ?? f.toCode!);
    if (cities.length > 0) setCitiesRaw([...new Set(cities)].join(", "));
    const dates = flights.flatMap((f) => (f.date ? [f.date] : [])).sort();
    if (dates.length === 0) return;
    setStartDate(dates[0]);
    const days = (Date.parse(dates[dates.length - 1]) - Date.parse(dates[0])) / 86_400_000 + 1;
    if (days > 1) setDayCount(String(Math.min(MAX_DAYS, days)));
  }

  function validateName(val: string): string | null {
    return val.trim() ? null : "Enter your name";
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!startDate || creating) return;

    const nErr = validateName(yourName);
    setNameError(nErr);
    if (nErr) {
      nameInputRef.current?.focus();
      return;
    }

    const trimmedName = yourName.trim();
    const resolvedEmail = authEmail?.trim() || defaultProfile?.email?.trim() || "";
    setCreating(true);

    try {
      saveUserProfile({ name: trimmedName, email: resolvedEmail });

      const cities = namedCities(citiesRaw);
      const baseCities = cities.length > 0 ? cities : ["Destination"];
      const tripTitle = title.trim() || `${baseCities[0]} trip`;
      const start = new Date(`${startDate}T00:00:00Z`);
      const days: TripDay[] = [];

      const safeCount = Math.max(1, Math.min(MAX_DAYS, Number(dayCount) || 1));
      for (const [i, stay] of spreadCities(baseCities, safeCount).entries()) {
        const d = new Date(start);
        d.setUTCDate(start.getUTCDate() + i);
        const iso = d.toISOString().slice(0, 10);
        days.push({
          id: `day-${Date.now()}-${i + 1}`,
          dayNumber: i + 1,
          date: iso,
          ...stay,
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
            dates: { startDate: days[0].date, endDate: days[days.length - 1].date },
            memberId: ownerMemberId,
            placeLists: starterLists,
          });
        } catch {
          // Graceful fallback: create trip with empty pool if offline
        }
      }

      const newTrip: Trip = {
        id: tripId,
        title: tripTitle,
        subtitle: baseCities.join(" → "),
        startDate: days[0].date,
        endDate: days[days.length - 1].date,
        summaryCurrency: "PHP",
        inviteCode: newInviteCode(),
        members: [
          {
            id: ownerMemberId,
            ...(firebaseUid ? { uid: firebaseUid } : {}),
            name: trimmedName,
            email: resolvedEmail,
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
          flights: (found ? [found] : []).map((f) => ({
            id: `flt-${Date.now()}`,
            label: "Outbound",
            airline: f.airline ?? "Flight",
            flightNumber: f.flightNumber ?? "",
            fromCode: f.fromCode ?? "",
            toCode: f.toCode ?? "",
            date: f.date ?? startDate,
            departTime: f.departTime ?? "",
            arriveTime: f.arriveTime ?? "",
            ...(f.bookingRef ? { bookingRef: f.bookingRef } : {}),
            addedBy: ownerMemberId,
            addedAt: now,
          })),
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
            summary: "created the trip",
            createdAt: now,
          },
        ],
      };

      onCreateTrip(newTrip);
      setTitle("");
      setCitiesRaw("");
      setStartDate("");
      setDayCount("4");
      setFound(null);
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

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title="New trip"
      done={
          <button
            type="submit"
            form={`${idPrefix}-trip`}
            disabled={creating}
            className="sheet-done"
          >
            {creating ? (
              <>
                <Dots />
                <span className="sr-only">Finding places…</span>
              </>
            ) : (
              <span>Create</span>
            )}
          </button>
      }
    >
        <form
          id={`${idPrefix}-trip`}
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-3"
        >
          {open && !found && (
            <TicketReader near={new Date().toISOString().slice(0, 10)} onFound={fillFromTicket} />
          )}
          {found && (
            <p role="status" className="ticket-note text-muted">
              {`Adding ${found.flightNumber ?? `${found.fromCode ?? "?"} to ${found.toCode ?? "?"}`}. `}
              {(!found.departTime || !found.arriveTime) && "Add the missing times under Trip. "}
              <button type="button" className="text-action" onClick={() => setFound(null)}>
                Don’t add
              </button>
            </p>
          )}
          <div className="slip">
          <div className="cell">
            <label
              htmlFor={titleId}
              className="cell-label"
            >
              Name
            </label>
            <input
              id={titleId}
              name="tripTitle"
              type="text"
              placeholder={citiesRaw.trim() ? `${citiesRaw.split(",")[0].trim()} trip` : "Optional"}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="sheet-field w-full"
            />
          </div>

          <div className="cell">
            <label
              htmlFor={citiesId}
              className="cell-label"
            >
              Cities
            </label>
            <input
              id={citiesId}
              name="cities"
              type="text"
              required
              value={citiesRaw}
              onChange={(e) => changeCities(e.target.value)}
              onBlur={() => setCitiesRaw((raw) => raw.replace(/[,\s]+$/, ""))}
              placeholder="Anywhere"
              autoComplete="off"
              className="sheet-field w-full"
            />
            {suggestions.length > 0 && (
              <div className="city-picks no-scrollbar" role="group" aria-label="Suggested cities">
                {suggestions.map((city) => (
                  <button key={city} type="button" onClick={() => changeCities(addCity(citiesRaw, city))}>
                    {city}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="slip-row">
            <div className="cell">
              <label
                htmlFor={startDateId}
                className="cell-label"
              >
                Starts
              </label>
              <input
                id={startDateId}
                name="startDate"
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="sheet-field w-full"
              />
            </div>
            <div className="cell">
              <label
                htmlFor={dayCountId}
                className="cell-label"
              >
                Days
              </label>
              <input
                ref={dayCountRef}
                id={dayCountId}
                name="dayCount"
                type="number"
                inputMode="numeric"
                required
                min="1"
                max={MAX_DAYS}
                value={dayCount}
                onChange={(e) => setDayCount(e.target.value)}
                className="sheet-field w-full tabular-nums"
              />
            </div>
          </div>

          <div className="cell">
            <label
              htmlFor={ownerNameId}
              className="cell-label"
            >
              Your name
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
              className="sheet-field w-full"
            />
            {nameError && (
              <p
                id={ownerNameErrId}
                className="flex items-center gap-1 text-sm font-medium text-danger"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{nameError}</span>
              </p>
            )}
            {authEmail && (
              <p className="flex items-center gap-1.5 text-sm font-medium text-accent">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{authEmail}</span>
              </p>
            )}
          </div>

          <label className="sheet-setting">
            <span className="py-2">
              Suggest places
              <small id={`${idPrefix}-suggest`} className="block text-sm text-muted">Adds popular places to Saved</small>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={autoSuggest}
              aria-describedby={`${idPrefix}-suggest`}
              onChange={(e) => setAutoSuggest(e.target.checked)}
              className="sheet-switch"
            />
          </label>
          </div>
        </form>
    </ModalSheet>
  );
}
