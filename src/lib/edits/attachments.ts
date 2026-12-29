import { deleteTripImage } from "@/lib/image-store";
import { stopPhotos } from "@/lib/stops";
import { createActivityEvent } from "@/lib/trip-helpers";
import type { ImageAttachment, Trip } from "@/types/trip";
import type { EditContext } from "./context";

export type PhotoChange =
  | { kind: "add"; photos: ImageAttachment[]; limit: number }
  | { kind: "rename"; id: string; label: string }
  | { kind: "update"; id: string; label: string; stopId?: string }
  | { kind: "markNotBoardingPass"; ids: string[] }
  | { kind: "link"; ids: string[]; stopId: string }
  | { kind: "remove"; id: string };

type Album = { kind: "flight" | "place"; id: string } | { kind: "bookings" };

/** A place and its scheduled stops can use the same photo. */
function stillUsed(trip: Trip, id: string) {
  const has = (photos?: ImageAttachment[]) => photos?.some((photo) => photo.id === id);
  return has(trip.details?.bookingScreenshots) || trip.details?.flights.some((f) => has(f.attachments)) ||
    trip.savedPlaces.some((p) => has(p.attachments)) || trip.items.some((i) => has(stopPhotos(i)));
}

/** Apply just this change to the album as it stands when the upload finishes.
    The count tells the ticket reader which files were actually attached. */
export function attachmentEdits({ currentUser, mutateActiveTrip, showToast }: EditContext) {
  function change(album: Album, edit: PhotoChange): number {
    let added = 0;
    let removed: ImageAttachment | undefined;
    const updated = mutateActiveTrip((t) => {
      const details = t.details ?? { flights: [], links: [], generalNotes: "", checklist: [] };
      const flight = album.kind === "flight" && details.flights.find((f) => f.id === album.id);
      const place = album.kind === "place" && t.savedPlaces.find((p) => p.id === album.id);
      if (!flight && !place && album.kind !== "bookings") return t;
      const photos = (flight ? flight.attachments : place ? place.attachments : details.bookingScreenshots) ?? [];
      let next: ImageAttachment[];
      let activityLog = t.activityLog;
      if (edit.kind === "add") {
        const fresh = edit.photos.slice(0, Math.max(0, edit.limit - photos.length));
        if (!fresh.length) return t;
        added = fresh.length;
        next = [...photos, ...fresh];
        const event = createActivityEvent({
          tripId: t.id,
          actorId: currentUser.id,
          actionType: flight ? "flight_updated" : place ? "place_list_updated" : "trip_notes_updated",
          entityTitle: flight ? `${flight.airline} ${flight.flightNumber}` : place ? place.name : undefined,
          summary: flight ? `added a photo to the flight ${flight.fromCode} to ${flight.toCode}`
            : place ? `added a photo to ${place.name}` : "added a booking photo",
        });
        activityLog = [event, ...activityLog];
      } else if (edit.kind === "markNotBoardingPass") {
        const flagged = new Set(edit.ids);
        let changed = false;
        next = photos.map((p) => {
          if (!flagged.has(p.id) || p.notBoardingPass) return p;
          changed = true;
          return { ...p, notBoardingPass: true };
        });
        if (!changed) return t;
      } else if (edit.kind === "link") {
        if (!photos.some((p) => edit.ids.includes(p.id))) return t;
        next = photos.map((p) => edit.ids.includes(p.id) ? { ...p, stopId: edit.stopId } : p);
      } else {
        const photo = photos.find((p) => p.id === edit.id);
        if (!photo) return t;
        if (edit.kind === "rename") {
          if (!edit.label || photo.label === edit.label) return t;
          next = photos.map((p) => p === photo ? { ...p, label: edit.label } : p);
        } else if (edit.kind === "update") {
          const cleanLabel = edit.label.trim().slice(0, 120) || photo.label;
          const stopId = edit.stopId || undefined;
          if (photo.label === cleanLabel && photo.stopId === stopId) return t;
          next = photos.map((p) => p === photo ? { ...p, label: cleanLabel, stopId } : p);
        } else {
          removed = photo;
          next = photos.filter((p) => p !== photo);
        }
      }
      if (place) {
        const savedPlaces = t.savedPlaces.map((p) => p === place ? { ...p, attachments: next } : p);
        return { ...t, savedPlaces, activityLog };
      }
      if (flight) {
        const flights = details.flights.map((f) => f === flight ? { ...f, attachments: next } : f);
        return { ...t, details: { ...details, flights }, activityLog };
      }
      return { ...t, details: { ...details, bookingScreenshots: next }, activityLog };
    }, false);
    if (!updated) return 0;
    if (removed && !stillUsed(updated, removed.id)) {
      void deleteTripImage(updated.id, removed.id, removed.cloud);
    }
    if (edit.kind === "add" && added) {
      showToast(added === 1 ? `Added “${edit.photos[0].label}”` : `Added ${added} photos`);
    }
    return added;
  }

  return {
    handleUpdatePlaceAttachments: (id: string, edit: PhotoChange) => change({ kind: "place", id }, edit),
    handleUpdateFlightAttachments: (id: string, edit: PhotoChange) => change({ kind: "flight", id }, edit),
    handleUpdateBookingScreenshots: (edit: PhotoChange) => change({ kind: "bookings" }, edit),
  };
}
