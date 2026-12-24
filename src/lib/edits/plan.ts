import { newDayId, withNights } from "@/lib/bookings";
import { resolveCityMeta } from "@/lib/city-catalog";
import { searchPlacesClient } from "@/lib/client-services";
import { kmBetween, matchByName, spotOf, stopName } from "@/lib/day-route";
import { moveStops, withoutStops } from "@/lib/stops";
import { formatDuration, formatMinutesToTime } from "@/lib/travel";
import { createActivityEvent, formatDayShortDate } from "@/lib/trip-helpers";
import { type ItineraryItem, type Trip, type TripDay, getEffectiveField } from "@/types/trip";
import type { EditContext } from "./context";

/** Stops and days */
export function planEdits({ activeTrip, activeDay, currentUser, mutateActiveTrip, setActiveDayId, showToast }: EditContext) {
  function handleMoveItemTime(
    itemId: string,
    newStartMinutes: number,
    newDayId?: string,
    /** Later stops that make room for it */
    pushed?: Map<string, number>
  ) {
    const existing = activeTrip.items.find((i) => i.id === itemId);
    if (!existing) return;

    const targetDayId = newDayId ?? existing.dayId;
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

    mutateActiveTrip((t) => ({
      ...t,
      items: t.items.map((i) =>
        i.id === itemId
          ? {
              ...i,
              dayId: targetDayId,
              startMinutes: newStartMinutes,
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
    }));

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

  function handleMoveStops(ids: string[], dayId: string, shift: number) {
    const day = activeTrip.days.find((d) => d.id === dayId);
    if (!day) return;
    const count = `${ids.length} ${ids.length === 1 ? "stop" : "stops"}`;
    const by = `${formatDuration(Math.abs(shift))} ${shift < 0 ? "earlier" : "later"}`;
    const what = dayId === activeDay.id ? `${count} ${by}` : `${count} to ${formatDayShortDate(day.date)}`;
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "item_moved",
      dayId,
      summary: `moved ${what}`,
      detail: dayId !== activeDay.id && shift ? by : undefined,
    });
    mutateActiveTrip((t) => ({
      ...t,
      items: moveStops(t.items, ids, { dayId, shift, by: currentUser.id, at: new Date().toISOString() }),
      activityLog: [event, ...t.activityLog],
    }));
    setActiveDayId(dayId);
    showToast(`Moved ${what}`, true);
  }

  function handleRemoveStops(ids: string[]) {
    const count = `${ids.length} ${ids.length === 1 ? "stop" : "stops"}`;
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "item_deleted",
      dayId: activeDay.id,
      summary: `removed ${count} from the plan`,
    });
    mutateActiveTrip((t) => ({
      ...t,
      items: withoutStops(t.items, ids),
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Removed ${count}`, true);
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
    nights?: number
  ) {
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
      return nights === undefined ? next : withNights(next, updated.id, nights);
    });

    showToast(changeSummary, true);
  }

  /** Looks up where a stop typed by hand is, so it can go on the map. */
  async function handleFindSpot(item: ItineraryItem): Promise<boolean> {
    const city = getEffectiveField(item.location)?.city || activeTrip.days.find((d) => d.id === item.dayId)?.city || "";
    const center = resolveCityMeta(city);
    const { results } = await searchPlacesClient({ q: stopName(item), city });
    const near = results.filter((place) => spotOf(place) && (!center || kmBetween(center, place) < 100));
    const found = matchByName(stopName(item), city, near);
    if (!found) return false;
    const { address, lat, lng } = found;
    mutateActiveTrip((t) => ({
      ...t,
      items: t.items.map((i) => i.id !== item.id ? i : {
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
    }));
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
    const moved =
      before?.city !== updatedDay.city || before?.transferToCity !== updatedDay.transferToCity;
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "day_city_updated",
      dayId: updatedDay.id,
      summary: `edited ${formatDayShortDate(updatedDay.date)}`,
      detail: moved ? [updatedDay.city, updatedDay.transferToCity].filter(Boolean).join(" to ") : undefined,
    });

    mutateActiveTrip((t) => ({
      ...t,
      days: t.days.map((d) => (d.id === updatedDay.id ? updatedDay : d)),
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Updated ${formatDayShortDate(updatedDay.date)}`, true);
  }

  return {
    handleMoveItemTime,
    handleMoveStops,
    handleRemoveStops,
    handleDelayDay,
    handleSaveItemDetail,
    handleFindSpot,
    scheduleItem,
    handleDeleteItem,
    handleAddDay,
    handleUpdateDay,
  };
}
