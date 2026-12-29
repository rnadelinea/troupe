import { withDates } from "@/lib/bookings";
import { applyPassCryptoPatches, type PassCodeCryptoPatch } from "@/lib/pass-lock";
import { MAX_PASS_CODES_PER_TRIP } from "@/lib/pass-code";
import { updateFromPass, type FoundFlight, type PassUpdate } from "@/lib/ticket";
import { createActivityEvent } from "@/lib/trip-helpers";
import { withRoute } from "@/lib/trip-route";
import type { FlightDetail, ItemChecklistEntry, PassLock, SavedPassCode, SharedLink, Trip } from "@/types/trip";
import type { EditContext } from "./context";

export type ApplyPass = (original: FlightDetail, found: FoundFlight[], photoIds: string[]) =>
  PassUpdate | null | "changed" | "unavailable";

/** Flights, links, notes and the rest of the Trip page */
export function detailEdits({ activeTrip, currentUser, mutateActiveTrip, showToast }: EditContext) {
  function handleUpdateTrip(title: string, startDate: string, dayCount: number) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "trip_updated",
      summary: "edited the trip",
    });
    mutateActiveTrip((t) => ({
      ...withRoute(t, withDates(t, startDate, dayCount)),
      title,
      activityLog: [event, ...t.activityLog],
    }));
    showToast("Trip updated", true);
  }

  function handleAddFlight(flight: FlightDetail) {
    // Scanning the boarding pass of a flight that is already here updates it
    if (activeTrip.details?.flights.some((f) => f.id === flight.id)) {
      handleUpdateFlight(flight);
      return;
    }
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "flight_added",
      entityTitle: `${flight.airline} ${flight.flightNumber}`.trim(),
      summary: `added the flight ${flight.fromCode} to ${flight.toCode}`,
      detail: `${flight.airline} ${flight.flightNumber}`.trim(),
    });
    mutateActiveTrip((t) => ({
      ...t,
      details: {
        ...(t.details ?? { flights: [], links: [], generalNotes: "", checklist: [] }),
        flights: [...(t.details?.flights ?? []), flight],
      },
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Added ${flight.fromCode} to ${flight.toCode}`, true);
  }

  function withFlight(t: Trip, flight: FlightDetail, pushed?: Map<string, number>): Trip {
    if (!t.details?.flights.some((f) => f.id === flight.id)) return t;
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "flight_updated",
      entityTitle: `${flight.airline} ${flight.flightNumber}`.trim(),
      summary: `edited the flight ${flight.fromCode} to ${flight.toCode}`,
    });
    return {
      ...t,
      items: pushed?.size
        ? t.items.map((i) =>
            pushed.has(i.id) ? { ...i, startMinutes: pushed.get(i.id)! } : i
          )
        : t.items,
      details: {
        ...t.details,
        flights: t.details.flights.map((f) =>
          f.id === flight.id ? { ...flight, attachments: f.attachments } : f
        ),
      },
      activityLog: [event, ...t.activityLog],
    };
  }

  function handleUpdateFlight(
    flight: FlightDetail,
    message = "Flight updated",
    /** Later stops that make room for it */
    pushed?: Map<string, number>
  ) {
    const saved = mutateActiveTrip((t) => withFlight(t, flight, pushed));
    if (saved?.details?.flights.some((f) => f.id === flight.id)) showToast(message, true);
  }

  // A scan may finish after a sheet closes. Reconcile it with the current flight
  // and leave a later correction or a removed boarding pass alone.
  const handleReadPass: ApplyPass = (original, found, photoIds) => {
    let result: ReturnType<ApplyPass> = "unavailable";
    let applied = false;
    mutateActiveTrip((t) => {
      const live = t.details?.flights.find((f) => f.id === original.id);
      if (!live || !photoIds.every((id) => live.attachments?.some((a) => a.id === id))) return t;
      const update = updateFromPass(live, found, t.details.flights);
      result = update;
      if (!update?.changed.length) return t;
      const keys = ["flightNumber", "airline", "fromCode", "toCode", "date", "departTime", "arriveTime", "bookingRef"] as const;
      if (keys.some((key) => live[key] !== original[key] && live[key] !== update.flight[key])) {
        result = "changed";
        return t;
      }
      applied = true;
      return withFlight(t, update.flight);
    });
    if (applied) showToast("Updated flight from boarding pass", true);
    return result;
  };

  function handleRemoveFlight(flight: FlightDetail) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "flight_removed",
      summary: `removed the flight ${flight.fromCode} to ${flight.toCode}`,
    });
    mutateActiveTrip((t) => {
      const details = t.details ?? { flights: [], links: [], generalNotes: "", checklist: [] };
      const savedCodes = details.savedCodes?.map((c) =>
        c.flightId === flight.id ? { ...c, flightId: undefined } : c
      );
      return {
        ...t,
        details: {
          ...details,
          flights: (details.flights ?? []).filter((f) => f.id !== flight.id),
          ...(savedCodes ? { savedCodes } : {}),
        },
        activityLog: [event, ...t.activityLog],
      };
    });
    showToast(`Removed ${flight.fromCode} to ${flight.toCode}`, true);
  }

  function handleAddPassCode(code: SavedPassCode): "added" | "limit" | "lock_changed" {
    const result: { status: "added" | "limit" | "lock_changed" } = { status: "lock_changed" };
    mutateActiveTrip((t) => {
      // Recheck lock inside the updater so a concurrent lock change never saves plain or mismatched code
      if (t.passLock) {
        if (code.sealed?.lockId !== t.passLock.id) {
          result.status = "lock_changed";
          return t;
        }
      } else if (code.sealed) {
        result.status = "lock_changed";
        return t;
      }
      const details = t.details ?? { flights: [], links: [], generalNotes: "", checklist: [] };
      const existing = details.savedCodes ?? [];
      if (existing.length >= MAX_PASS_CODES_PER_TRIP) {
        result.status = "limit";
        return t;
      }
      result.status = "added";
      const event = createActivityEvent({
        tripId: t.id,
        actorId: currentUser.id,
        actionType: "trip_notes_updated",
        entityTitle: code.label,
        summary: `added ticket ${code.label}`,
      });
      return {
        ...t,
        details: { ...details, savedCodes: [...existing, code] },
        activityLog: [event, ...t.activityLog],
      };
    });
    if (result.status === "limit") {
      showToast(`Trips can have up to ${MAX_PASS_CODES_PER_TRIP} saved codes.`);
    } else if (result.status === "added") {
      showToast(`Added “${code.label}”`, true);
    }
    return result.status;
  }

  function handleUpdatePassCode(
    codeId: string,
    patch: { label: string; stopId?: string; flightId?: string }
  ) {
    const clean = patch.label.trim().slice(0, 120) || "Ticket";
    let changed = false;
    mutateActiveTrip((t) => {
      const details = t.details ?? { flights: [], links: [], generalNotes: "", checklist: [] };
      const list = details.savedCodes ?? [];
      if (!list.some((c) => c.id === codeId)) return t;
      changed = true;
      return {
        ...t,
        details: {
          ...details,
          savedCodes: list.map((c) =>
            c.id === codeId
              ? {
                  ...c,
                  label: clean,
                  stopId: patch.stopId || undefined,
                  flightId: patch.stopId ? undefined : patch.flightId || undefined,
                }
              : c
          ),
        },
      };
    });
    if (changed) showToast("Ticket updated", true);
  }

  function handleRemovePassCode(codeId: string) {
    let label = "";
    mutateActiveTrip((t) => {
      const details = t.details ?? { flights: [], links: [], generalNotes: "", checklist: [] };
      const list = details.savedCodes ?? [];
      const found = list.find((c) => c.id === codeId);
      if (!found) return t;
      label = found.label;
      const event = createActivityEvent({
        tripId: t.id,
        actorId: currentUser.id,
        actionType: "trip_notes_updated",
        entityTitle: found.label,
        summary: `removed ticket ${found.label}`,
      });
      return {
        ...t,
        details: { ...details, savedCodes: list.filter((c) => c.id !== codeId) },
        activityLog: [event, ...t.activityLog],
      };
    });
    if (label) showToast(`Removed “${label}”`, true);
  }

  function sameCodesSnapshot(current: SavedPassCode[], expected: SavedPassCode[]): boolean {
    if (current.length !== expected.length) return false;
    for (let i = 0; i < current.length; i++) {
      const a = current[i];
      const b = expected[i];
      if (a.id !== b.id || a.data !== b.data || a.sealed?.ct !== b.sealed?.ct || a.sealed?.lockId !== b.sealed?.lockId) {
        return false;
      }
    }
    return true;
  }

  /** Turns on the pass lock atomically without adding an undo step that could restore plaintext. */
  function handleEnablePassLock(
    nextLock: PassLock,
    sealed: SavedPassCode[],
    expectedCodes: SavedPassCode[]
  ): boolean {
    let applied = false;
    mutateActiveTrip((t) => {
      if (t.passLock) return t;
      const details = t.details ?? { flights: [], links: [], generalNotes: "", checklist: [] };
      const current = details.savedCodes ?? [];
      if (!sameCodesSnapshot(current, expectedCodes)) return t;
      applied = true;
      const event = createActivityEvent({
        tripId: t.id,
        actorId: currentUser.id,
        actionType: "trip_updated",
        summary: "turned on the pass lock",
      });
      return {
        ...t,
        passLock: nextLock,
        details: { ...details, savedCodes: sealed },
        activityLog: [event, ...t.activityLog],
      };
    }, false);
    if (applied) showToast("Pass lock is on");
    return applied;
  }

  /** Rotates the pass lock atomically without undo so the old passphrase cannot be restored via undo. */
  function handleChangePassLock(
    oldLockId: string,
    nextLock: PassLock,
    resealed: SavedPassCode[],
    expectedCodes: SavedPassCode[]
  ): boolean {
    let applied = false;
    mutateActiveTrip((t) => {
      if (t.passLock?.id !== oldLockId) return t;
      const details = t.details ?? { flights: [], links: [], generalNotes: "", checklist: [] };
      const current = details.savedCodes ?? [];
      if (!sameCodesSnapshot(current, expectedCodes)) return t;
      applied = true;
      const event = createActivityEvent({
        tripId: t.id,
        actorId: currentUser.id,
        actionType: "trip_updated",
        summary: "changed the pass lock",
      });
      return {
        ...t,
        passLock: nextLock,
        details: { ...details, savedCodes: resealed },
        activityLog: [event, ...t.activityLog],
      };
    }, false);
    if (applied) showToast("Passphrase changed");
    return applied;
  }

  /** Turns off the pass lock atomically without undo. */
  function handleDisablePassLock(
    oldLockId: string,
    unsealed: SavedPassCode[],
    expectedCodes: SavedPassCode[]
  ): boolean {
    let applied = false;
    mutateActiveTrip((t) => {
      if (t.passLock?.id !== oldLockId) return t;
      const details = t.details ?? { flights: [], links: [], generalNotes: "", checklist: [] };
      const current = details.savedCodes ?? [];
      if (!sameCodesSnapshot(current, expectedCodes)) return t;
      applied = true;
      const event = createActivityEvent({
        tripId: t.id,
        actorId: currentUser.id,
        actionType: "trip_updated",
        summary: "turned off the pass lock",
      });
      const { passLock: _removed, ...rest } = t;
      return {
        ...rest,
        details: { ...details, savedCodes: unsealed },
        activityLog: [event, ...t.activityLog],
      };
    }, false);
    if (applied) showToast("Pass lock is off");
    return applied;
  }

  /** Resets a forgotten pass lock, removing locked tickets for that lock; Undo restores only encrypted data. */
  function handleResetPassLock(lostLockId: string) {
    let applied = false;
    mutateActiveTrip((t) => {
      if (t.passLock?.id !== lostLockId) return t;
      applied = true;
      const details = t.details ?? { flights: [], links: [], generalNotes: "", checklist: [] };
      const remaining = (details.savedCodes ?? []).filter((c) => c.sealed?.lockId !== lostLockId);
      const event = createActivityEvent({
        tripId: t.id,
        actorId: currentUser.id,
        actionType: "trip_updated",
        summary: "reset the pass lock",
      });
      const { passLock: _removed, ...rest } = t;
      return {
        ...rest,
        details: { ...details, savedCodes: remaining },
        activityLog: [event, ...t.activityLog],
      };
    }, true);
    if (applied) showToast("Pass lock reset", true);
  }

  /** Applies minimal per-code crypto patches without overwriting concurrent label/stop/flight edits. */
  function handleApplyReconciledPatches(
    expectedLockId: string | undefined,
    patches: PassCodeCryptoPatch[]
  ) {
    if (!patches.length) return;
    mutateActiveTrip((t) => {
      if (t.passLock?.id !== expectedLockId) return t;
      const details = t.details ?? { flights: [], links: [], generalNotes: "", checklist: [] };
      const next = applyPassCryptoPatches(details.savedCodes ?? [], patches);
      if (!next) return t;
      return {
        ...t,
        details: { ...details, savedCodes: next },
      };
    }, false);
  }

  /** Explicitly unseals remaining sealed codes when lock is already off (editor confirmed only). */
  function handleUnsealRemainingCodes(
    unsealed: SavedPassCode[],
    expectedCodes: SavedPassCode[]
  ): boolean {
    let applied = false;
    mutateActiveTrip((t) => {
      if (t.passLock) return t;
      const details = t.details ?? { flights: [], links: [], generalNotes: "", checklist: [] };
      if (!sameCodesSnapshot(details.savedCodes ?? [], expectedCodes)) return t;
      applied = true;
      return { ...t, details: { ...details, savedCodes: unsealed } };
    }, false);
    if (applied) showToast("Unlocked for everyone");
    return applied;
  }

  function handleAddLink(link: SharedLink): boolean {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "link_shared",
      entityTitle: link.title,
      summary: `shared ${link.title}`,
      detail: link.note,
    });
    let added = false;
    const saved = mutateActiveTrip((t) => {
      added = true;
      return {
        ...t,
        details: {
          ...(t.details ?? { flights: [], links: [], generalNotes: "", checklist: [] }),
          links: [link, ...(t.details?.links ?? [])],
        },
        activityLog: [event, ...t.activityLog],
      };
    });
    if (!added || !saved) return false;
    showToast(`Shared "${link.title}"`, true);
    return true;
  }

  function handleRemoveLink(link: SharedLink) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "link_removed",
      entityTitle: link.title,
      summary: `removed the link ${link.title}`,
    });
    mutateActiveTrip((t) => ({
      ...t,
      details: {
        ...(t.details ?? { flights: [], links: [], generalNotes: "", checklist: [] }),
        links: (t.details?.links ?? []).filter((l) => l.id !== link.id),
      },
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Removed "${link.title}"`, true);
  }

  function handleUpdateGeneralNotes(notes: string) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "trip_notes_updated",
      summary: "edited the notes",
    });
    // One line in the history for a stretch of writing, not one for each pause
    mutateActiveTrip((t) => {
      const last = t.activityLog[0];
      const same = last?.actionType === event.actionType && last.actorId === event.actorId &&
        Date.now() - Date.parse(last.createdAt) < 600_000;
      return {
        ...t,
        details: {
          ...(t.details ?? { flights: [], links: [], generalNotes: "", checklist: [] }),
          generalNotes: notes,
        },
        activityLog: same ? t.activityLog : [event, ...t.activityLog],
      };
    });
  }

  function handleUpdatePreTripChecklist(nextItems: ItemChecklistEntry[]) {
    const removed = activeTrip.details?.checklist.find((c) => !nextItems.some((n) => n.id === c.id));
    mutateActiveTrip(
      (t) => ({
        ...t,
        details: {
          ...(t.details ?? {
            flights: [],
            links: [],
            generalNotes: "",
            checklist: [],
          }),
          checklist: nextItems.map((c) => ({
            ...c,
            addedBy: c.addedBy ?? currentUser.id,
          })),
        },
      }),
      Boolean(removed)
    );
    if (removed) showToast(`Removed ${removed.text}`, true);
  }

  return {
    handleUpdateTrip,
    handleAddFlight,
    handleUpdateFlight,
    handleReadPass,
    handleRemoveFlight,
    handleAddPassCode,
    handleUpdatePassCode,
    handleRemovePassCode,
    handleEnablePassLock,
    handleChangePassLock,
    handleDisablePassLock,
    handleResetPassLock,
    handleApplyReconciledPatches,
    handleUnsealRemainingCodes,
    handleAddLink,
    handleRemoveLink,
    handleUpdateGeneralNotes,
    handleUpdatePreTripChecklist,
  };
}
