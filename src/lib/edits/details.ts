import { withDates } from "@/lib/bookings";
import { createActivityEvent } from "@/lib/trip-helpers";
import type { FlightDetail, ImageAttachment, ItemChecklistEntry, SharedLink } from "@/types/trip";
import type { EditContext } from "./context";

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
      ...withDates(t, startDate, dayCount),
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

  function handleUpdateFlight(
    flight: FlightDetail,
    message = "Flight updated",
    /** Later stops that make room for it */
    pushed?: Map<string, number>
  ) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "flight_updated",
      entityTitle: `${flight.airline} ${flight.flightNumber}`.trim(),
      summary: `edited the flight ${flight.fromCode} to ${flight.toCode}`,
    });
    mutateActiveTrip((t) => ({
      ...t,
      items: pushed?.size
        ? t.items.map((i) =>
            pushed.has(i.id) ? { ...i, startMinutes: pushed.get(i.id)! } : i
          )
        : t.items,
      details: {
        ...(t.details ?? { flights: [], links: [], generalNotes: "", checklist: [] }),
        flights: (t.details?.flights ?? []).map((f) =>
          f.id === flight.id ? { ...flight, attachments: f.attachments } : f
        ),
      },
      activityLog: [event, ...t.activityLog],
    }));
    showToast(message, true);
  }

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

  function handleUpdateFlightAttachments(
    flightId: string,
    attachments: ImageAttachment[],
    addedLabel?: string
  ) {
    const flt = activeTrip.details?.flights.find((f) => f.id === flightId);
    const event = addedLabel
      ? createActivityEvent({
          tripId: activeTrip.id,
          actorId: currentUser.id,
          actionType: "flight_added",
          entityTitle: flt ? `${flt.airline} ${flt.flightNumber}` : undefined,
          summary: `added a photo to the flight ${flt?.fromCode ?? ""} to ${flt?.toCode ?? ""}`,
        })
      : null;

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
          flights: (t.details?.flights ?? []).map((f) =>
            f.id === flightId ? { ...f, attachments } : f
          ),
        },
        activityLog: event ? [event, ...t.activityLog] : t.activityLog,
      }),
      false
    );
    if (addedLabel) showToast(`Attached "${addedLabel}" to flight`);
  }

  function handleUpdateBookingScreenshots(
    attachments: ImageAttachment[],
    addedLabel?: string
  ) {
    const event = addedLabel
      ? createActivityEvent({
          tripId: activeTrip.id,
          actorId: currentUser.id,
          actionType: "trip_notes_updated",
          summary: "added a booking photo",
        })
      : null;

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
          bookingScreenshots: attachments,
        },
        activityLog: event ? [event, ...t.activityLog] : t.activityLog,
      }),
      false
    );
    if (addedLabel) showToast(`Uploaded "${addedLabel}"`);
  }

  function handleAddLink(link: SharedLink) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "link_shared",
      entityTitle: link.title,
      summary: `shared ${link.title}`,
      detail: link.note,
    });
    mutateActiveTrip((t) => ({
      ...t,
      details: {
        ...(t.details ?? { flights: [], links: [], generalNotes: "", checklist: [] }),
        links: [link, ...(t.details?.links ?? [])],
      },
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Shared "${link.title}"`, true);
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
    handleRemoveFlight,
    handleUpdateFlightAttachments,
    handleUpdateBookingScreenshots,
    handleAddLink,
    handleRemoveLink,
    handleUpdateGeneralNotes,
    handleUpdatePreTripChecklist,
  };
}
