import assert from "node:assert/strict";
import { test } from "node:test";
import { SEED_TRIPS } from "@/data/seed";
import type { EditContext } from "@/lib/edits/context";
import { detailEdits } from "@/lib/edits/details";
import { planEdits } from "@/lib/edits/plan";
import type { ItineraryItem, SharedLink, Trip } from "@/types/trip";

const makeBaseTrip = (): Trip => structuredClone(SEED_TRIPS[0]);

function makeHarness(initialTrip: Trip, options: { viewer?: boolean } = {}) {
  let trip = initialTrip;
  const toasts: Array<{ message: string; canUndo?: boolean }> = [];
  const ctx: EditContext = {
    activeTrip: trip,
    activeDay: trip.days[0],
    currentUser: trip.members[0],
    isOwner: !options.viewer,
    mutateActiveTrip(updater) {
      if (options.viewer) return null;
      const next = updater(trip);
      if (next === trip) return trip;
      trip = next;
      return next;
    },
    setActiveDayId() {},
    showToast(message, canUndo) {
      toasts.push({ message, canUndo });
    },
  };
  return {
    ctx,
    getTrip: () => trip,
    setLiveTrip: (next: Trip) => { trip = next; },
    toasts,
  };
}

const backupOf = (title: string) => ({
  title,
  category: "sight" as const,
  notes: "Indoor option",
  location: { auto: { address: "Kyoto", city: "Kyoto", lat: 35, lng: 135 }, manual: null, isOverridden: false, source: "estimate" as const },
  budget: { auto: null, manual: null, isOverridden: false, source: "estimate" as const },
});

test("handleSwapBackup checks live state for stale, missing backup, locked stop/day, and viewer calls", () => {
  const base = makeBaseTrip();
  const target = { ...base.items[0], backup: backupOf("Rainy Museum"), locked: undefined };
  base.items = [target, ...base.items.slice(1)];
  const logLen = base.activityLog.length;

  // 1. Live stop removed since render (activeTrip is stale)
  {
    const h = makeHarness(base);
    h.setLiveTrip({ ...base, items: base.items.slice(1) });
    planEdits(h.ctx).handleSwapBackup(target.id);
    assert.equal(h.getTrip().activityLog.length, logLen);
    assert.deepEqual(h.toasts, [{ message: "That stop was removed.", canUndo: undefined }]);
  }

  // 2. Backup removed concurrently before updater ran
  {
    const h = makeHarness(base);
    h.setLiveTrip({ ...base, items: [{ ...target, backup: undefined }, ...base.items.slice(1)] });
    planEdits(h.ctx).handleSwapBackup(target.id);
    assert.equal(h.getTrip().activityLog.length, logLen);
    assert.deepEqual(h.toasts, [{ message: "That backup was removed.", canUndo: undefined }]);
  }

  // 3. Stop locked concurrently before updater ran
  {
    const h = makeHarness(base);
    h.setLiveTrip({ ...base, items: [{ ...target, locked: true }, ...base.items.slice(1)] });
    planEdits(h.ctx).handleSwapBackup(target.id);
    assert.equal(h.getTrip().activityLog.length, logLen);
    assert.deepEqual(h.toasts, [{ message: `Unlock ${target.title} to swap it`, canUndo: undefined }]);
  }

  // 4. Day locked concurrently before updater ran
  {
    const h = makeHarness(base);
    h.setLiveTrip({
      ...base,
      days: base.days.map((d) => (d.id === target.dayId ? { ...d, locked: true } : d)),
    });
    planEdits(h.ctx).handleSwapBackup(target.id);
    assert.equal(h.getTrip().activityLog.length, logLen);
    assert.deepEqual(h.toasts, [{ message: "Unlock the day to swap it", canUndo: undefined }]);
  }

  // 5. Viewer call is silently refused without logging or toasting
  {
    const h = makeHarness(base, { viewer: true });
    planEdits(h.ctx).handleSwapBackup(target.id);
    assert.equal(h.getTrip().activityLog.length, logLen);
    assert.equal(h.toasts.length, 0);
  }
});

test("handleSwapBackup handles all-day stops without bogus ride warnings", () => {
  const base = makeBaseTrip();
  const dayId = base.days[0].id;
  const allDayStop: ItineraryItem = {
    ...base.items[0],
    id: "all-day-1",
    dayId,
    isAllDay: true,
    title: "Festival",
    backup: backupOf("Indoor Expo"),
  };
  const rideStop: ItineraryItem = {
    ...base.items[0],
    id: "ride-1",
    dayId,
    isAllDay: false,
    startMinutes: 540,
    durationMinutes: 20,
    category: "transit",
    ride: { mode: "rail", from: "A", to: "B" },
  };
  base.items = [allDayStop, rideStop];

  const h = makeHarness(base);
  planEdits(h.ctx).handleSwapBackup("all-day-1");
  assert.equal(h.getTrip().items.find((i) => i.id === "all-day-1")?.title, "Indoor Expo");
  assert.equal(h.toasts.length, 1);
  assert.equal(h.toasts[0].message, "Swapped to Indoor Expo");
  assert.equal(h.toasts[0].canUndo, true);
});

test("handleAddLink returns true when applied and false when refused for viewers", () => {
  const base = makeBaseTrip();
  const link: SharedLink = {
    id: "link-1",
    title: "JR Pass",
    url: "https://example.com/jr",
    tag: "guide",
    addedBy: base.members[0].id,
    addedAt: "2026-01-01T00:00:00.000Z",
  };

  const editor = makeHarness(base);
  assert.equal(detailEdits(editor.ctx).handleAddLink(link), true);
  assert.equal(editor.getTrip().details.links[0].id, "link-1");
  assert.equal(editor.toasts.length, 1);

  const viewer = makeHarness(base, { viewer: true });
  assert.equal(detailEdits(viewer.ctx).handleAddLink(link), false);
  assert.equal(viewer.toasts.length, 0);
});

test("handleSaveItemDetail and scheduleItem return boolean reflecting whether the edit applied", () => {
  const base = makeBaseTrip();
  const item = base.items[0];
  const editedItem = { ...item, title: "Updated Stop" };

  const editor = makeHarness(base);
  assert.equal(planEdits(editor.ctx).handleSaveItemDetail(editedItem, "updated stop"), true);
  assert.equal(editor.getTrip().items[0].title, "Updated Stop");
  assert.equal(planEdits(editor.ctx).handleSaveItemDetail({ ...item, id: "missing" }, "missing"), false);

  const viewer = makeHarness(base, { viewer: true });
  assert.equal(planEdits(viewer.ctx).handleSaveItemDetail(editedItem, "updated stop"), false);

  const copyEditor = makeHarness(base);
  assert.equal(planEdits(copyEditor.ctx).scheduleItem(item, false), true);
  assert.equal(planEdits(copyEditor.ctx).scheduleItem({ ...item, dayId: "no-such-day" }, false), false);

  const copyViewer = makeHarness(base, { viewer: true });
  assert.equal(planEdits(copyViewer.ctx).scheduleItem(item, false), false);
});

test("handleHideRide remembers a ride once, can be undone, and leaves locked days and viewers alone", () => {
  const base = makeBaseTrip();
  const day = base.days[0] = { ...base.days[0], locked: undefined };
  const ride = { dayId: day.id, fromId: "a", toId: "b", from: "A Station", to: "B Station" };

  const editor = makeHarness(base);
  planEdits(editor.ctx).handleHideRide(ride);
  planEdits(editor.ctx).handleHideRide(ride);
  assert.deepEqual(editor.getTrip().days[0].hiddenRides, ["a>b"]);
  assert.deepEqual(editor.toasts[0], { message: "Suggestion hidden", canUndo: true });

  const locked = makeHarness({ ...base, days: [{ ...day, locked: true }, ...base.days.slice(1)] });
  planEdits(locked.ctx).handleHideRide(ride);
  assert.equal(locked.getTrip().days[0].hiddenRides, undefined);

  const viewer = makeHarness(base, { viewer: true });
  planEdits(viewer.ctx).handleHideRide(ride);
  assert.equal(viewer.toasts.length, 0);
});

test("handleSaveItemDetail shifts unlocked stops in moved map and leaves locked stops untouched", () => {
  const base = makeBaseTrip();
  const item = base.items[0];
  const unlocked = { ...item, id: "later-1", title: "Shibuya Sky", startMinutes: 630, locked: undefined };
  const locked = { ...item, id: "later-2", title: "Booked Dinner", startMinutes: 720, locked: true };
  const trip = { ...base, items: [item, unlocked, locked] };

  const editor = makeHarness(trip);
  const moved = new Map([["later-1", 660], ["later-2", 750]]);
  const ok = planEdits(editor.ctx).handleSaveItemDetail(
    { ...item, startMinutes: 600 },
    "Updated transit",
    undefined,
    false,
    undefined,
    undefined,
    moved
  );
  assert.equal(ok, true);
  assert.equal(editor.getTrip().items.find((i) => i.id === "later-1")?.startMinutes, 660);
  assert.equal(editor.getTrip().items.find((i) => i.id === "later-2")?.startMinutes, 720);
  assert.match(editor.toasts[0].message, /moved 2 stops back/);
});
