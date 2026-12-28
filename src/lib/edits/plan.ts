import { MAX_DAYS, moveStay, newDayId, stayDayBounds } from "@/lib/bookings";
import { resolveCityMeta } from "@/lib/city-catalog";
import { searchPlacesClient } from "@/lib/client-services";
import { kmBetween, matchByName, spotOf, stopName } from "@/lib/day-route";
import { withBackupIn, withoutStops, withSameLock } from "@/lib/stops";
import { formatMinutesToTime } from "@/lib/travel";
import { createActivityEvent, formatDayShortDate, getSortedDayTimedItems } from "@/lib/trip-helpers";
import { withRoute } from "@/lib/trip-route";
import { type ItineraryItem, type Trip, type TripDay, getEffectiveField } from "@/types/trip";
import type { EditContext } from "./context";

/** Stops and days */
export function planEdits({ activeTrip, activeDay, currentUser, mutateActiveTrip, setActiveDayId, showToast }: EditContext) {
  function canSchedule(item: ItineraryItem, dayId: string) {
    const index = activeTrip.days.findIndex((d) => d.id === dayId);
    const { first, last } = stayDayBounds(activeTrip, item);
    if (index < 0) showToast("That day was removed. Choose another day.");
    else if (index < first) showToast("Check-out must be after check-in.");
    else if (index > last) showToast("Leave a day for check-out.");
    else return true;
    return false;
  }

  function handleMoveItemTime(
    itemId: string,
    newStartMinutes: number,
    newDayId?: string,
    /** Later stops that make room for it */
    pushed?: Map<string, number>
  ) {
    const existing = activeTrip.items.find((i) => i.id === itemId);
    if (!existing || existing.locked) return;

    const targetDayId = newDayId ?? existing.dayId;
    if (!canSchedule(existing, targetDayId)) return;
    const oldDay = activeTrip.days.find((d) => d.id === existing.dayId);
    const targetDay = activeTrip.days.find((d) => d.id === targetDayId);
    const movedDay = targetDayId !== existing.dayId;

    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "item_moved",
      dayId: targetDayId,
      entityTitle: existing.title,
      summary: movedDay
        ? `moved ${existing.title} to ${formatDayShortDate(targetDay?.date ?? "")}`
        : `moved ${existing.title}`,
      detail: movedDay
        ? `was ${formatDayShortDate(oldDay?.date ?? "")} at ${formatMinutesToTime(existing.startMinutes)}`
        : `${formatMinutesToTime(existing.startMinutes)} to ${formatMinutesToTime(newStartMinutes)}`,
    });

    const changed = mutateActiveTrip((t) => moveStay(t, {
      ...t,
      items: t.items.map((i) =>
        i.id === itemId
          ? {
              ...i,
              dayId: targetDayId,
              startMinutes: newStartMinutes,
              updatedBy: currentUser.id,
              updatedAt: new Date().toISOString(),
            }
          : pushed?.has(i.id)
            ? {
                ...i,
                startMinutes: pushed.get(i.id)!,
                updatedBy: currentUser.id,
                updatedAt: new Date().toISOString(),
              }
            : i
      ),
      activityLog: [event, ...t.activityLog],
    }, itemId));
    if (!changed) return;

    if (movedDay && targetDay) {
      setActiveDayId(targetDay.id);
    }
    showToast(
      movedDay
        ? `Moved to ${formatDayShortDate(targetDay?.date ?? "")} at ${formatMinutesToTime(newStartMinutes)}`
        : `Moved to ${formatMinutesToTime(newStartMinutes)}`,
      true
    );
  }

  function handleDelayDay(startTimes: Map<string, number>, delayMinutes: number) {
    const now = new Date().toISOString();
    const count = `${startTimes.size} ${startTimes.size === 1 ? "stop" : "stops"}`;
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "item_moved",
      dayId: activeDay.id,
      summary: `moved ${count} on ${formatDayShortDate(activeDay.date)} by ${delayMinutes} min`,
    });
    mutateActiveTrip((t) => ({
      ...t,
      items: t.items.map((i) => {
        const startMinutes = startTimes.get(i.id);
        return startMinutes === undefined
          ? i
          : { ...i, startMinutes, updatedBy: currentUser.id, updatedAt: now };
      }),
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Moved ${count} by ${delayMinutes} min`, true);
  }

  function handleSaveItemDetail(
    updated: ItineraryItem,
    changeSummary: string,
    changeDetail?: string,
    isRefetch = false,
    /** Moves a hotel's check-out, or adds one */
    nights?: number,
    checkOutStart?: number
  ) {
    const original = activeTrip.items.find((i) => i.id === updated.id);
    if (!original) return showToast("That stop was removed.");
    if (!canSchedule(original, updated.dayId)) return;
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: isRefetch ? "field_refetched" : "item_updated",
      dayId: updated.dayId,
      entityTitle: updated.title,
      summary: changeSummary,
      detail: changeDetail,
    });

    mutateActiveTrip((t) => {
      const next: Trip = {
        ...t,
        items: t.items.map((i) => (i.id === updated.id ? updated : i)),
        activityLog: [event, ...t.activityLog],
      };
      const booked = moveStay(t, next, updated.id, nights, checkOutStart);
      return booked === t ? t : { ...booked, items: withSameLock(booked.items, updated.id) };
    });

    showToast(changeSummary, true);
  }

  /** Trades a stop with its backup. Doing it again trades them back */
  function handleSwapBackup(itemId: string) {
    const item = activeTrip.items.find((i) => i.id === itemId);
    if (!item) return showToast("That stop was removed.");
    if (!item.backup) return showToast("That backup was removed.");
    if (item.locked || activeTrip.days.find((d) => d.id === item.dayId)?.locked) {
      return showToast(`Unlock ${item.locked ? item.title : "the day"} to swap it`);
    }
    const { title } = item.backup;
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "item_updated",
      dayId: item.dayId,
      entityTitle: title,
      summary: `swapped ${item.title} for ${title}`,
    });
    mutateActiveTrip((t) => ({
      ...t,
      items: t.items.map((i) => i.id === itemId
        ? { ...withBackupIn(i), updatedBy: currentUser.id, updatedAt: new Date().toISOString() }
        : i),
      activityLog: [event, ...t.activityLog],
    }));
    // A planned ride keeps going to the place that was there before
    const day = getSortedDayTimedItems(activeTrip, item.dayId);
    const at = day.findIndex((i) => i.id === itemId);
    const rides = [day[at - 1], day[at + 1]].some((i) => i?.ride);
    showToast(rides ? "Swapped. Check your rides" : `Swapped to ${title}`, true);
  }

  /** Looks up where a stop typed by hand is, so it can go on the map. */
  async function handleFindSpot(item: ItineraryItem): Promise<boolean> {
    const original = getEffectiveField(item.location);
    const city = original?.city || activeTrip.days.find((d) => d.id === item.dayId)?.city || "";
    const center = resolveCityMeta(city);
    const { results } = await searchPlacesClient({ q: stopName(item), city });
    const near = results.filter((place) => spotOf(place) && (!center || kmBetween(center, place) < 100));
    const found = matchByName(stopName(item), city, near);
    if (!found) return false;
    const { address, lat, lng } = found;
    let applied = false;
    mutateActiveTrip((t) => {
      const live = t.items.find((i) => i.id === item.id);
      if (!live || live.dayId !== item.dayId || stopName(live) !== stopName(item)) return t;
      const location = getEffectiveField(live.location);
      const nowCity = location?.city || t.days.find((d) => d.id === live.dayId)?.city || "";
      if (nowCity !== city || location?.address !== original?.address || spotOf(location)) return t;
      applied = true;
      return {
        ...t,
        items: t.items.map((i) => i !== live ? i : {
          ...i,
          location: {
            auto: { address, city: found.city, lat, lng },
            manual: null,
            isOverridden: false,
            source: "nominatim",
            sourceLabel: "OSM / Web",
            fetchedAt: new Date().toISOString(),
          },
          updatedBy: currentUser.id,
          updatedAt: new Date().toISOString(),
        }),
      };
    });
    if (!applied) return false;
    showToast(address || `Found ${stopName(item)}`, true);
    return true;
  }

  function scheduleItem(draft: ItineraryItem, addingRide: boolean) {
    const day = activeTrip.days.find((d) => d.id === draft.dayId);
    if (!day) return;
    const copy: ItineraryItem = addingRide ? draft : {
      ...draft,
      id: `it-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      checklist: draft.checklist?.map((entry) => ({
        ...entry,
        done: false,
        checkedByIds: [],
      })),
      addedBy: currentUser.id,
    };
    delete copy.stay;
    delete copy.stayId;
    if (!addingRide) delete copy.locked;
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "item_scheduled",
      dayId: day.id,
      entityTitle: copy.title,
      summary: `${addingRide ? "added" : "copied"} ${copy.title} to ${formatDayShortDate(day.date)}`,
    });
    mutateActiveTrip((t) => ({
      ...t,
      items: [...t.items, copy],
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`${addingRide ? "Added" : "Copied"} ${copy.title} to ${formatDayShortDate(day.date)}`, true);
  }

  function handleDeleteItem(item: ItineraryItem) {
    if (!activeTrip.items.some((i) => i.id === item.id)) return showToast("That stop was already removed.");
    if (item.locked) {
      showToast(`Unlock ${item.title} to remove it`);
      return;
    }
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "item_deleted",
      dayId: item.dayId,
      entityTitle: item.title,
      summary: `removed ${item.title} from the plan`,
    });
    mutateActiveTrip((t) => ({
      ...t,
      items: withoutStops(t.items, [item.id]),
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Removed ${item.title}`, true);
  }

  function handleAddDay() {
    if (activeTrip.days.length >= MAX_DAYS) return showToast(`Trips can have up to ${MAX_DAYS} days.`);
    const lastDay = activeTrip.days[activeTrip.days.length - 1];
    const nextDate = new Date(`${lastDay?.date ?? activeTrip.startDate}T00:00:00Z`);
    nextDate.setUTCDate(nextDate.getUTCDate() + 1);
    const iso = nextDate.toISOString().slice(0, 10);

    const newDay: TripDay = {
      id: newDayId(activeTrip.days, iso),
      dayNumber: activeTrip.days.length + 1,
      date: iso,
      city: lastDay?.transferToCity || lastDay?.city || "Destination",
    };

    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "day_city_updated",
      dayId: newDay.id,
      summary: `added ${formatDayShortDate(newDay.date)}`,
      detail: newDay.city,
    });

    mutateActiveTrip((t) => ({
      ...t,
      endDate: iso,
      days: [...t.days, newDay],
      activityLog: [event, ...t.activityLog],
    }));
    setActiveDayId(newDay.id);
    showToast(`Added ${formatDayShortDate(newDay.date)}`, true);
  }

  function handleUpdateDay(updatedDay: TripDay) {
    const before = activeTrip.days.find((d) => d.id === updatedDay.id);
    if (!before) return showToast("That day was removed.");
    const moved =
      before?.city !== updatedDay.city || before?.transferToCity !== updatedDay.transferToCity;
    const change = Boolean(before.locked) === Boolean(updatedDay.locked) ? "" : updatedDay.locked ? "Locked" : "Unlocked";
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "day_city_updated",
      dayId: updatedDay.id,
      summary: `${change.toLowerCase() || "edited"} ${formatDayShortDate(updatedDay.date)}`,
      detail: moved ? [updatedDay.city, updatedDay.transferToCity].filter(Boolean).join(" to ") : undefined,
    });

    mutateActiveTrip((t) => withRoute(t, {
      ...t,
      days: t.days.map((d) => (d.id === updatedDay.id ? updatedDay : d)),
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`${change || "Updated"} ${formatDayShortDate(updatedDay.date)}`, true);
  }

  return {
    handleMoveItemTime,
    handleDelayDay,
    handleSaveItemDetail,
    handleSwapBackup,
    handleFindSpot,
    scheduleItem,
    handleDeleteItem,
    handleAddDay,
    handleUpdateDay,
  };
}
