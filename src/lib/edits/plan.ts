import { MAX_DAYS, moveStay, newDayId, stayDayBounds } from "@/lib/bookings";
import { resolveCityMeta } from "@/lib/city-catalog";
import { searchPlacesClient } from "@/lib/client-services";
import { kmBetween, matchByAddress, matchByName, sameName, spotOf, stopName } from "@/lib/day-route";
import { lostRide, withRideNote } from "@/lib/ride-ends";
import { rideKey, type RideSuggestion } from "@/lib/suggest-ride";
import { withStayDetails, withStaySpot, type StayBooking } from "@/lib/stay-reader";
import { withBackupIn, withoutStops, withSameBooked, withSameLock } from "@/lib/stops";
import { formatMinutesToTime } from "@/lib/travel";
import { createActivityEvent, formatDayShortDate, getSortedDayTimedItems } from "@/lib/trip-helpers";
import { withRoute } from "@/lib/trip-route";
import { type ItineraryItem, type LocationValue, type OverridableField, type Trip, type TripDay, getEffectiveField } from "@/types/trip";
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
              suggested: undefined,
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
      withRideNote(
        movedDay
          ? `Moved to ${formatDayShortDate(targetDay?.date ?? "")} at ${formatMinutesToTime(newStartMinutes)}`
          : `Moved to ${formatMinutesToTime(newStartMinutes)}`,
        activeTrip, changed
      ),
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
    const saved = mutateActiveTrip((t) => ({
      ...t,
      items: t.items.map((i) => {
        const startMinutes = startTimes.get(i.id);
        return startMinutes === undefined
          // A ride left at its time was left there on purpose
          ? i.suggested && i.dayId === activeDay.id ? { ...i, suggested: undefined } : i
          : { ...i, startMinutes, updatedBy: currentUser.id, updatedAt: now };
      }),
      activityLog: [event, ...t.activityLog],
    }));
    showToast(withRideNote(`Moved ${count} by ${delayMinutes} min`, activeTrip, saved), true);
  }

  function handleSaveItemDetail(
    updated: ItineraryItem,
    changeSummary: string,
    changeDetail?: string,
    isRefetch = false,
    /** Moves a hotel's check-out, or adds one */
    nights?: number,
    checkOutStart?: number,
    /** Later stops that make room for an edited ride */
    moved?: Map<string, number>
  ): boolean {
    const original = activeTrip.items.find((i) => i.id === updated.id);
    if (!original) {
      showToast("That stop was removed.");
      return false;
    }
    if (!canSchedule(original, updated.dayId)) return false;
    const movedNames = moved?.size
      ? moved.size > 1
        ? `${moved.size} stops`
        : activeTrip.items.find((i) => moved.has(i.id))?.title
      : undefined;
    const detail = [changeDetail, movedNames ? `moved ${movedNames} back` : undefined]
      .filter(Boolean)
      .join(" · ") || undefined;
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: isRefetch ? "field_refetched" : "item_updated",
      dayId: updated.dayId,
      entityTitle: updated.title,
      summary: changeSummary,
      detail,
    });

    const now = new Date().toISOString();
    const saved = mutateActiveTrip((t) => {
      const next: Trip = {
        ...t,
        items: t.items.map((i) =>
          i.id === updated.id
            ? { ...updated, suggested: undefined }
            : moved?.has(i.id) && !i.locked
              ? { ...i, startMinutes: moved.get(i.id)!, updatedBy: currentUser.id, updatedAt: now }
              : i
        ),
        activityLog: [event, ...t.activityLog],
      };
      const booked = moveStay(t, next, updated.id, nights, checkOutStart);
      return booked === t ? t : { ...booked, items: withSameBooked(withSameLock(booked.items, updated.id), updated.id) };
    });

    const toastSummary = movedNames ? `${changeSummary} and moved ${movedNames} back` : changeSummary;
    showToast(withRideNote(toastSummary, activeTrip, saved), true);
    if (!saved) return false;
    if (updated.ride) return true;
    // Now it's somewhere else, and a ride there needs to know where
    const renamed = stopName(updated) !== stopName(original);
    const by = updated.location === original.location ? renamed && !updated.stay && "newName"
      : updated.location.isOverridden && !spotOf(updated.location.manual) && (renamed ? "both" : "address");
    if (by) void handleFindSpot(updated, by).catch(() => false);
    return true;
  }

  /** Trades a stop with its backup. Doing it again trades them back */
  function handleSwapBackup(itemId: string) {
    let beforeTrip: Trip | null = null;
    let swappedTo: string | null = null;
    let swappedDayId: string | null = null;
    let blocked: string | null = null;
    const saved = mutateActiveTrip((t) => {
      const live = t.items.find((i) => i.id === itemId);
      if (!live) {
        blocked = "That stop was removed.";
        return t;
      }
      if (!live.backup) {
        blocked = "That backup was removed.";
        return t;
      }
      if (live.locked || t.days.find((d) => d.id === live.dayId)?.locked) {
        blocked = `Unlock ${live.locked ? live.title : "the day"} to swap it`;
        return t;
      }
      beforeTrip = t;
      swappedTo = live.backup.title;
      swappedDayId = live.dayId;
      const event = createActivityEvent({
        tripId: t.id,
        actorId: currentUser.id,
        actionType: "item_updated",
        dayId: live.dayId,
        entityTitle: swappedTo,
        summary: `swapped ${live.title} for ${swappedTo}`,
      });
      return {
        ...t,
        items: t.items.map((i) => i.id === itemId
          ? { ...withBackupIn(i), updatedBy: currentUser.id, updatedAt: new Date().toISOString() }
          : i),
        activityLog: [event, ...t.activityLog],
      };
    });
    if (blocked) return showToast(blocked);
    if (!saved || !swappedTo || !swappedDayId || !beforeTrip) return;
    // A planned ride keeps going to the place that was there before
    const day = getSortedDayTimedItems(saved, swappedDayId);
    const at = day.findIndex((i) => i.id === itemId);
    const rides = at >= 0 && [day[at - 1], day[at + 1]].some((i) => i?.ride);
    showToast(rides ? "Swapped. Check your rides" : withRideNote(`Swapped to ${swappedTo}`, beforeTrip, saved), true);
  }

  /** Looks up where a stop typed by hand is, so it can go on the map. An address typed for it says more than its name */
  async function handleFindSpot(item: ItineraryItem, by: "both" | "address" | "newName" = "both"): Promise<boolean> {
    const original = getEffectiveField(item.location);
    const city = original?.city || activeTrip.days.find((d) => d.id === item.dayId)?.city || "";
    const center = resolveCityMeta(city);
    // Someone's "Lunch" could be a cafe's name, so a new name only counts when it's a place we know
    const renamed = by === "newName";
    const search = async (q: string) => (await searchPlacesClient({ q, city, skipLive: renamed })).results
      .filter((place) => spotOf(place) && (!center || kmBetween(center, place) < 100));
    const typed = !renamed && item.location.isOverridden && original?.address !== city ? original?.address : undefined;
    const at = typed && matchByAddress(typed, city, await search(typed));
    const named = at || by === "address" ? [] : await search(stopName(item));
    const found = at || (renamed ? named.find((place) => sameName(place.name, stopName(item))) : matchByName(stopName(item), city, named));
    if (!found) return false;
    const was = spotOf(original);
    if (renamed && was && kmBetween(was, found) < 0.1) return false;
    const { address, lat, lng } = found;
    let applied = false;
    mutateActiveTrip((t) => {
      const live = t.items.find((i) => i.id === item.id);
      if (!live || live.dayId !== item.dayId || stopName(live) !== stopName(item)) return t;
      const location = getEffectiveField(live.location);
      const nowCity = location?.city || t.days.find((d) => d.id === live.dayId)?.city || "";
      if (nowCity !== city || location?.address !== original?.address) return t;
      const pin = spotOf(location);
      if (renamed ? pin?.lat !== was?.lat || pin?.lng !== was?.lng : pin) return t;
      applied = true;
      return {
        ...t,
        items: t.items.map((i) => i !== live ? i : {
          ...i,
          location: at && location ? { ...i.location, manual: { ...location, lat, lng } } : {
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

  /** A check-in gets what its booking says, and its place on the map */
  function handleFillStay(itemId: string, stay: StayBooking, photoIds: string[]) {
    // Part of adding the stay or the booking, so it isn't a step of its own to undo
    const saved = mutateActiveTrip((t) => withStayDetails(t, itemId, stay, photoIds), false);
    const item = saved?.items.find((i) => i.id === itemId);
    const at = item && getEffectiveField(item.location);
    if (at && !spotOf(at)) void findStay(stay, at.city).then((spot) => {
      if (spot) mutateActiveTrip((t) => withStaySpot(t, itemId, spot), false);
    }).catch(() => {});
  }

  /** Maps may know a hotel by either name. Its street is the next best */
  async function findStay(stay: StayBooking, city: string) {
    const center = resolveCityMeta(city);
    const names = [stay.name, stay.localName].filter((n): n is string => Boolean(n));
    for (const q of [...names, stay.address]) {
      if (!q) continue;
      const results = (await searchPlacesClient({ q, city })).results
        .filter((place) => spotOf(place) && (!center || kmBetween(center, place) < 100));
      const found = results.find((r) => names.some((n) => sameName(r.name, n)))
        ?? (q === stay.address ? matchByAddress(q, city, results) : matchByName(q, city, results));
      if (found) return { lat: found.lat, lng: found.lng };
    }
    return null;
  }

  function scheduleItem(
    draft: ItineraryItem,
    addingRide: boolean,
    /** Later stops that make room for a ride */
    moved: Map<string, number> = new Map()
  ): boolean {
    const day = activeTrip.days.find((d) => d.id === draft.dayId);
    if (!day) return false;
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
    const movedNames = moved.size > 1 ? `${moved.size} stops` : activeTrip.items.find((i) => moved.has(i.id))?.title;
    if (!addingRide) delete copy.locked;
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "item_scheduled",
      dayId: day.id,
      entityTitle: copy.title,
      summary: `${addingRide ? "added" : "copied"} ${copy.title} to ${formatDayShortDate(day.date)}`,
      detail: moved.size ? `moved ${movedNames} back` : undefined,
    });
    const now = new Date().toISOString();
    const saved = mutateActiveTrip((t) => ({
      ...t,
      items: [
        ...t.items.map((i) => moved.has(i.id) && !i.locked
          ? { ...i, startMinutes: moved.get(i.id)!, updatedBy: currentUser.id, updatedAt: now }
          : i),
        copy,
      ],
      activityLog: [event, ...t.activityLog],
    }));
    if (saved) {
      showToast(moved.size ? `Added transit and moved ${movedNames} back`
        : `${addingRide ? "Added" : "Copied"} ${copy.title} to ${formatDayShortDate(day.date)}`, true);
      return true;
    }
    return false;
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
    const saved = mutateActiveTrip((t) => {
      const remaining = withoutStops(t.items, [item.id]);
      const keptIds = new Set(remaining.map((i) => i.id));
      const details = t.details ?? { flights: [], links: [], generalNotes: "", checklist: [] };
      const bookingScreenshots = details.bookingScreenshots?.map((a) =>
        a.stopId && !keptIds.has(a.stopId) ? { ...a, stopId: undefined } : a
      );
      const savedCodes = details.savedCodes?.map((c) =>
        c.stopId && !keptIds.has(c.stopId) ? { ...c, stopId: undefined } : c
      );
      return {
        ...t,
        items: remaining,
        details: {
          ...details,
          ...(bookingScreenshots ? { bookingScreenshots } : {}),
          ...(savedCodes ? { savedCodes } : {}),
        },
        activityLog: [event, ...t.activityLog],
      };
    });
    if (saved) showToast(`Removed ${item.title}${!item.ride && lostRide(activeTrip, saved) ? " and its transit" : ""}`, true);
  }

  function handleHideRide(ride: Pick<RideSuggestion, "dayId" | "fromId" | "toId" | "from" | "to">) {
    const day = activeTrip.days.find((d) => d.id === ride.dayId);
    if (!day) return showToast("That day was removed.");
    if (day.locked) return showToast(`Unlock ${formatDayShortDate(day.date)} to change it`);
    const key = rideKey(ride);
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "day_city_updated",
      dayId: day.id,
      summary: `hid suggested transit on ${formatDayShortDate(day.date)}`,
      detail: `${ride.from} to ${ride.to}`,
    });
    const saved = mutateActiveTrip((t) => ({
      ...t,
      days: t.days.map((d) => (d.id === day.id ? { ...d, hiddenRides: [...new Set([...(d.hiddenRides ?? []), key])] } : d)),
      activityLog: [event, ...t.activityLog],
    }));
    if (saved) showToast("Suggestion hidden", true);
  }

  /** Saves a typed local name and address on a stop or saved place without flipping isOverridden. */
  function handleSaveLocalName(
    target: { kind: "stop" | "place"; id: string },
    localName: string,
    localAddress: string
  ) {
    const cleanName = localName.trim().slice(0, 140) || undefined;
    const cleanAddr = localAddress.trim().slice(0, 240) || undefined;
    const patchField = (
      field: OverridableField<LocationValue>
    ): OverridableField<LocationValue> | null => {
      const patchLoc = (loc: LocationValue | null): LocationValue | null => {
        if (!loc) return null;
        if (loc.localName === cleanName && loc.localAddress === cleanAddr) return null;
        return { ...loc, localName: cleanName, localAddress: cleanAddr };
      };
      if (field.isOverridden && field.manual) {
        const next = patchLoc(field.manual);
        return next ? { ...field, manual: next } : null;
      }
      if (field.auto) {
        const next = patchLoc(field.auto);
        return next ? { ...field, auto: next } : null;
      }
      if (field.manual) {
        const next = patchLoc(field.manual);
        return next ? { ...field, manual: next } : null;
      }
      return null;
    };

    const now = new Date().toISOString();
    let changed = false;
    const saved = mutateActiveTrip((t) => {
      if (target.kind === "stop") {
        const stop = t.items.find((i) => i.id === target.id);
        if (!stop) return t;
        const patchedStop = patchField(stop.location);
        if (patchedStop) {
          changed = true;
          const event = createActivityEvent({
            tripId: t.id,
            actorId: currentUser.id,
            actionType: "item_updated",
            dayId: stop.dayId,
            entityTitle: stop.title,
            summary: `updated local name for ${stop.title}`,
          });
          return {
            ...t,
            items: t.items.map((i) =>
              i.id === target.id
                ? { ...i, location: patchedStop, updatedBy: currentUser.id, updatedAt: now }
                : i
            ),
            activityLog: [event, ...t.activityLog],
          };
        }
        // Fallback: if the stop inherits its location from a saved place (e.g. a hotel), update that place
        const linked = stop.savedPlaceId
          ? t.savedPlaces.find((p) => p.id === stop.savedPlaceId)
          : undefined;
        const patchedPlace = linked ? patchField(linked.location) : null;
        if (!linked || !patchedPlace) return t;
        changed = true;
        const event = createActivityEvent({
          tripId: t.id,
          actorId: currentUser.id,
          actionType: "place_list_updated",
          entityTitle: linked.name,
          summary: `updated local name for ${linked.name}`,
        });
        return {
          ...t,
          savedPlaces: t.savedPlaces.map((p) =>
            p.id === linked.id ? { ...p, location: patchedPlace } : p
          ),
          activityLog: [event, ...t.activityLog],
        };
      }
      const place = t.savedPlaces.find((p) => p.id === target.id);
      if (!place) return t;
      const patched = patchField(place.location);
      if (!patched) return t;
      changed = true;
      const event = createActivityEvent({
        tripId: t.id,
        actorId: currentUser.id,
        actionType: "place_list_updated",
        entityTitle: place.name,
        summary: `updated local name for ${place.name}`,
      });
      return {
        ...t,
        savedPlaces: t.savedPlaces.map((p) =>
          p.id === target.id ? { ...p, location: patched } : p
        ),
        activityLog: [event, ...t.activityLog],
      };
    });
    if (saved && changed) showToast("Saved local name", true);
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
    handleFillStay,
    handleFindSpot,
    scheduleItem,
    handleDeleteItem,
    handleHideRide,
    handleSaveLocalName,
    handleAddDay,
    handleUpdateDay,
  };
}
