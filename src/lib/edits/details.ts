import { withDates } from "@/lib/bookings";
import { updateFromPass, type FoundFlight, type PassUpdate } from "@/lib/ticket";
import { createActivityEvent } from "@/lib/trip-helpers";
import { withRoute } from "@/lib/trip-route";
import type { FlightDetail, ItemChecklistEntry, SharedLink, Trip } from "@/types/trip";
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
    mutateActiveTrip((t) => ({
      ...t,
      details: {
        ...(t.details ?? { flights: [], links: [], generalNotes: "", checklist: [] }),
        flights: (t.details?.flights ?? []).filter((f) => f.id !== flight.id),
      },
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Removed ${flight.fromCode} to ${flight.toCode}`, true);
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
    handleAddLink,
    handleRemoveLink,
    handleUpdateGeneralNotes,
    handleUpdatePreTripChecklist,
  };
}
