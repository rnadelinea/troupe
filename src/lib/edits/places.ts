import { nextStart, usualNights, withNights } from "@/lib/bookings";
import { minutesIfToday } from "@/lib/day-plan";
import { withRank, withRanksOf } from "@/lib/place-tiers";
import { formatMinutesToTime } from "@/lib/travel";
import { createActivityEvent, formatDayShortDate } from "@/lib/trip-helpers";
import { type ImageAttachment, type ItineraryItem, type PlaceList, type Rank, type SavedPlace, type Trip, type TripMember, getEffectiveField } from "@/types/trip";
import type { EditContext } from "./context";

/** Saved places, their tiers and their lists */
export function placeEdits({ activeTrip, activeDay, currentUser, mutateActiveTrip, showToast }: EditContext) {
  function handleRank(place: string, rank?: Rank) {
    mutateActiveTrip((t) => withRank(t, currentUser.id, place, rank), false, true);
  }

  /** They ranked places under this name before they signed in */
  function handleTakeRanks(member: TripMember) {
    mutateActiveTrip((t) => withRanksOf(t, member.id, currentUser.id), true, true);
    showToast(`${member.name}’s ranks are yours now`, true);
  }

  function handleSavePlace(
    place: SavedPlace,
    scheduleDayId?: string | null | boolean,
    explicitStartMinutes?: number,
    /** For a hotel */
    nights?: number,
    checkOutStart?: number
  ) {
    const resolvedDayId =
      typeof scheduleDayId === "string" && scheduleDayId.trim()
        ? scheduleDayId
        : scheduleDayId === true
          ? activeDay.id
          : null;

    const existingPlace = activeTrip.savedPlaces.find(
      (p) =>
        p.id === place.id ||
        p.name.trim().toLowerCase() === place.name.trim().toLowerCase()
    );
    // One you typed in yourself keeps what you typed, though its name was used before
    const typed = existingPlace && place.id !== existingPlace.id && place.location.source === "manual" ? place : null;
    const elsewhere = typed?.location.manual && (
      typed.location.manual.address !== typed.location.manual.city ||
      typed.location.manual.city !== getEffectiveField(existingPlace!.location)?.city
    );
    const placeToUse: SavedPlace = typed
      ? {
          ...existingPlace!,
          category: typed.category,
          defaultDurationMinutes: typed.defaultDurationMinutes,
          ...(typed.notes ? { notes: typed.notes } : {}),
          ...(typed.budget.manual?.amount ? { budget: typed.budget } : {}),
          ...(elsewhere ? { location: typed.location } : {}),
        }
      : existingPlace ?? place;

    const saveEvent = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "place_saved",
      entityTitle: placeToUse.name,
      summary: `saved ${placeToUse.name}`,
      detail: placeToUse.klookUrl ? "Source: Klook" : undefined,
    });

    if (!resolvedDayId) {
      if (existingPlace) {
        showToast(`${existingPlace.name} is already saved`);
        return;
      }
      mutateActiveTrip((t) => ({
        ...t,
        savedPlaces: [placeToUse, ...t.savedPlaces],
        activityLog: [saveEvent, ...t.activityLog],
      }));
      showToast(`Saved ${placeToUse.name}`, true);
      return;
    }

    const targetDay =
      activeTrip.days.find((d) => d.id === resolvedDayId) ?? activeDay;

    // Save (if new) + schedule onto the chosen day in one atomic step
    const startMinutes =
      explicitStartMinutes ?? nextStart(activeTrip, targetDay, minutesIfToday(targetDay));

    const isStay = placeToUse.category === "stay";
    const now = new Date().toISOString();
    const newItem: ItineraryItem = {
      id: `it-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      dayId: targetDay.id,
      savedPlaceId: placeToUse.id,
      ...(placeToUse.guideId ? { guideId: placeToUse.guideId } : {}),
      title: placeToUse.name,
      category: placeToUse.category,
      startMinutes,
      durationMinutes: placeToUse.defaultDurationMinutes,
      // Without a chosen time, a hotel's check-in finds its own
      ...(isStay && explicitStartMinutes === undefined ? { isAllDay: true } : {}),
      // Only what someone wrote. The guide's own words stay on the place
      notes: placeToUse.location.source === "manual" ? placeToUse.notes ?? "" : "",
      checklist: placeToUse.checklist ? [...placeToUse.checklist] : [],
      savedLinks: placeToUse.savedLinks
        ? [...placeToUse.savedLinks]
        : placeToUse.klookUrl
          ? [{ id: `vl-${Date.now()}`, label: "Book on Klook", url: placeToUse.klookUrl }]
          : [],
      attachments: placeToUse.attachments ? [...placeToUse.attachments] : [],
      location: { ...placeToUse.location },
      budget: { ...placeToUse.budget },
      klookUrl: placeToUse.klookUrl,
      klookPackages: placeToUse.klookPackages
        ? [...placeToUse.klookPackages]
        : undefined,
      addedBy: currentUser.id,
      updatedBy: currentUser.id,
      updatedAt: now,
    };

    const schedEvent = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "item_scheduled",
      dayId: targetDay.id,
      entityTitle: newItem.title,
      summary: `added ${newItem.title} to ${formatDayShortDate(targetDay.date)}`,
      detail: isStay ? targetDay.city : `${formatMinutesToTime(startMinutes)} · ${targetDay.city}`,
    });

    const snap = mutateActiveTrip((t) => {
      const next: Trip = {
        ...t,
        savedPlaces: existingPlace ? t.savedPlaces : [placeToUse, ...t.savedPlaces],
        items: [...t.items, newItem],
        activityLog: existingPlace
          ? [schedEvent, ...t.activityLog]
          : [schedEvent, saveEvent, ...t.activityLog],
      };
      return isStay
        ? withNights(next, newItem.id, nights ?? usualNights(next, targetDay.id), checkOutStart)
        : next;
    });

    const checkOut = snap?.items.find((i) => i.stayId === newItem.id && i.stay === "out");
    const outDay = snap?.days.find((d) => d.id === checkOut?.dayId);
    showToast(
      outDay
        ? `Added check-in ${formatDayShortDate(targetDay.date)}, check-out ${formatDayShortDate(outDay.date)}`
        : `Added ${placeToUse.name} on ${formatDayShortDate(targetDay.date)}`,
      true
    );
  }

  const findSaved = (place: SavedPlace) =>
    activeTrip.savedPlaces.find(
      (p) =>
        p.id === place.id ||
        p.name.trim().toLowerCase() === place.name.trim().toLowerCase()
    );

  function handleToggleSave(place: SavedPlace) {
    const saved = findSaved(place);
    if (saved) handleRemovePlace(saved);
    else handleSavePlace(place);
  }

  function handleRemovePlace(place: SavedPlace) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "place_removed",
      entityTitle: place.name,
      summary: `removed ${place.name} from Saved`,
    });
    mutateActiveTrip((t) => ({
      ...t,
      savedPlaces: t.savedPlaces.filter((p) => p.id !== place.id),
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Removed ${place.name}`, true);
  }

  function handleTogglePlaceList(placeId: string, listId: string) {
    const place = activeTrip.savedPlaces.find((p) => p.id === placeId);
    const list = (activeTrip.placeLists ?? []).find((l) => l.id === listId);
    if (!place || !list) return;

    const hasIt = Boolean(place.listIds?.includes(listId));
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "place_list_updated",
      entityTitle: place.name,
      summary: hasIt
        ? `took ${place.name} out of ${list.name}`
        : `put ${place.name} in ${list.name}`,
    });

    mutateActiveTrip((t) => ({
      ...t,
      savedPlaces: t.savedPlaces.map((p) => {
        if (p.id !== placeId) return p;
        const current = p.listIds ?? [];
        return {
          ...p,
          listIds: hasIt
            ? current.filter((id) => id !== listId)
            : [...current, listId],
        };
      }),
      activityLog: [event, ...t.activityLog],
    }));
  }

  function handleUpdatePlaceAttachments(
    placeId: string,
    attachments: ImageAttachment[],
    addedLabel?: string
  ) {
    const place = activeTrip.savedPlaces.find((p) => p.id === placeId);
    const event = addedLabel
      ? createActivityEvent({
          tripId: activeTrip.id,
          actorId: currentUser.id,
          actionType: "place_list_updated",
          entityTitle: place?.name,
          summary: `added a photo to ${place?.name ?? "a place"}`,
        })
      : null;

    mutateActiveTrip(
      (t) => ({
        ...t,
        savedPlaces: t.savedPlaces.map((p) =>
          p.id === placeId ? { ...p, attachments } : p
        ),
        activityLog: event ? [event, ...t.activityLog] : t.activityLog,
      }),
      false
    );
    if (addedLabel) showToast(`Added photo "${addedLabel}"`);
  }

  function handleCreateList(name: string, description: string, color: string) {
    const now = new Date().toISOString();
    const newList: PlaceList = {
      id: `list-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name,
      description: description || undefined,
      color,
      createdBy: currentUser.id,
      createdAt: now,
    };
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "list_created",
      entityTitle: name,
      summary: `made the list ${name}`,
    });
    mutateActiveTrip((t) => ({
      ...t,
      placeLists: [...(t.placeLists ?? []), newList],
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Created list "${name}"`, true);
  }

  function handleCreateListsBatch(
    entries: Array<{ name: string; description: string; color: string }>
  ) {
    if (entries.length === 0) return;
    const now = new Date().toISOString();
    const created: PlaceList[] = entries.map((e, i) => ({
      id: `list-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`,
      name: e.name,
      description: e.description || undefined,
      color: e.color,
      createdBy: currentUser.id,
      createdAt: now,
    }));
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "list_created",
      summary: `added ${created.length} lists`,
      detail: created.map((c) => c.name).join(", "),
    });
    mutateActiveTrip((t) => ({
      ...t,
      placeLists: [...(t.placeLists ?? []), ...created],
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Added ${created.length} lists`, true);
  }

  function handleUpdateList(updatedList: PlaceList) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "list_updated",
      entityTitle: updatedList.name,
      summary: `edited the list ${updatedList.name}`,
    });
    mutateActiveTrip((t) => ({
      ...t,
      placeLists: (t.placeLists ?? []).map((l) =>
        l.id === updatedList.id ? updatedList : l
      ),
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Updated list "${updatedList.name}"`, true);
  }

  function handleDeleteList(list: PlaceList) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "list_deleted",
      entityTitle: list.name,
      summary: `deleted the list ${list.name}`,
    });
    mutateActiveTrip((t) => ({
      ...t,
      placeLists: (t.placeLists ?? []).filter((l) => l.id !== list.id),
      savedPlaces: t.savedPlaces.map((p) => ({
        ...p,
        listIds: (p.listIds ?? []).filter((id) => id !== list.id),
      })),
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Deleted list "${list.name}"`, true);
  }

  return {
    handleRank,
    handleTakeRanks,
    handleSavePlace,
    findSaved,
    handleToggleSave,
    handleRemovePlace,
    handleTogglePlaceList,
    handleUpdatePlaceAttachments,
    handleCreateList,
    handleCreateListsBatch,
    handleUpdateList,
    handleDeleteList,
  };
}
