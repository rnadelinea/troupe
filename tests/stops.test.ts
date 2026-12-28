import assert from "node:assert/strict";
import test from "node:test";
import { canHaveBackup, lockedDayTouched, stopPhotos, withBackupIn, withDayLocks, withoutStops, withSameLock } from "@/lib/stops";
import { apply, changesBetween, firstStamp, rebase, toTrip, undoEdit, type Cells } from "@/lib/sync/cells";
import type { ItineraryItem, Trip } from "@/types/trip";

const stop = (id: string, more: Partial<ItineraryItem> = {}) =>
  ({ id, dayId: "d1", startMinutes: 600, ...more }) as ItineraryItem;

test("removing a hotel's check-in removes its check-out", () => {
  const items = [stop("in", { stayId: "h1" }), stop("out", { stayId: "h1" }), stop("other", { stayId: "h2" }), stop("a")];
  assert.deepEqual(withoutStops(items, ["in"]).map((i) => i.id), ["other", "a"]);
  assert.deepEqual(withoutStops(items, ["a"]).map((i) => i.id), ["in", "out", "other"]);
});

test("a hotel's check-in and check-out are locked together", () => {
  const items = [stop("in", { stayId: "h1", locked: true }), stop("out", { stayId: "h1" }), stop("other", { stayId: "h2" })];
  const locked = withSameLock(items, "in");
  assert.deepEqual(locked.map((i) => Boolean(i.locked)), [true, true, false]);
  const opened = withSameLock(locked.map((i) => (i.id === "out" ? { ...i, locked: undefined } : i)), "out");
  assert.deepEqual(opened.map((i) => Boolean(i.locked)), [false, false, false]);
  assert.equal(withSameLock([stop("a")], "a").length, 1);
});

test("a locked day keeps its stops until it is unlocked", () => {
  const trip = {
    days: [{ id: "d1", locked: true }, { id: "d2" }],
    items: [stop("a"), stop("b", { locked: true }), stop("c", { dayId: "d2" })],
  } as unknown as Trip;
  const change = (id: string, more: Partial<ItineraryItem>): Trip =>
    ({ ...trip, items: trip.items.map((i) => (i.id === id ? { ...i, ...more } : i)) });
  const touched = (after: Trip) => lockedDayTouched(trip, after)?.id;

  assert.equal(touched(change("a", { startMinutes: 700 })), "d1");
  assert.equal(touched(change("a", { durationMinutes: 45 })), "d1");
  assert.equal(touched(change("a", { dayId: "d2" })), "d1");
  assert.equal(touched(change("c", { dayId: "d1" })), "d1");
  assert.equal(touched({ ...trip, items: trip.items.slice(1) }), "d1");
  assert.equal(touched({ ...trip, items: [...trip.items, stop("new")] }), "d1");
  // What a stop says can still change, and so can the other days
  assert.equal(touched(change("a", { notes: "Bring cash" })), undefined);
  assert.equal(touched(change("c", { startMinutes: 700 })), undefined);
  // An edit that unlocks the day is let through
  const open = { ...change("a", { startMinutes: 700 }), days: trip.days.map((d) => ({ ...d, locked: undefined })) };
  assert.equal(touched(open), undefined);

  assert.deepEqual(withDayLocks(trip).items.map((i) => Boolean(i.locked)), [true, true, false]);
  assert.deepEqual(trip.items.map((i) => Boolean(i.locked)), [false, true, false]);
  assert.equal(withDayLocks(open), open);
});

const place = (title: string, more = {}) => ({
  title, category: "sight", notes: "", location: { auto: { city: "Kyoto" } }, budget: { auto: null }, ...more,
});

test("a stop and its backup trade places, and trade back without losing anything", () => {
  const item = {
    ...stop("a", { durationMinutes: 75, notes: "Go early", savedPlaceId: "sp-1", guideId: "g-1", klookUrl: "https://www.klook.com/activity/1/" }),
    ...place("Bamboo Grove", { notes: "Go early" }),
    checklist: [{ id: "c1", text: "Umbrella", done: true }],
    attachments: [{ id: "p1" }],
    backup: place("Railway Museum", { savedPlaceId: "sp-2" }),
  } as unknown as ItineraryItem;

  const swapped = withBackupIn(item);
  assert.equal(swapped.title, "Railway Museum");
  assert.deepEqual([swapped.id, swapped.startMinutes, swapped.durationMinutes], ["a", 600, 75]);
  assert.equal(swapped.savedPlaceId, "sp-2");
  // Nothing of the first place is left on the second
  assert.deepEqual([swapped.guideId, swapped.klookUrl, swapped.checklist, swapped.notes], [undefined, undefined, undefined, ""]);
  assert.equal(swapped.backup?.original, true);
  assert.deepEqual(stopPhotos(swapped).map((p) => p.id), ["p1"]);

  const plain = (value: unknown) => JSON.parse(JSON.stringify(value));
  assert.deepEqual(plain(withBackupIn(swapped)), plain(item));
  assert.equal(withBackupIn(stop("b")).backup, undefined);
});

test("hotels, flights and rides have no backup", () => {
  assert.equal(canHaveBackup({ category: "sight" }), true);
  assert.equal(canHaveBackup({ category: "stay" }), false);
  assert.equal(canHaveBackup({ category: "transit" }), false);
  assert.equal(canHaveBackup({ category: "other", flightPart: "in" }), false);
});

test("rebase and undoEdit handle concurrent swap + edit cleanly", () => {
  const baseItem = {
    ...stop("s1", { durationMinutes: 60 }),
    ...place("Original", { savedPlaceId: "sp-1", notes: "Early" }),
    backup: place("Rainy Backup", { savedPlaceId: "sp-2", notes: "Indoor" }),
  } as unknown as ItineraryItem;
  const base = {
    id: "t1",
    title: "Test",
    days: [{ id: "d1", dayNumber: 1, date: "2026-12-01", city: "Kyoto" }],
    members: [],
    placeLists: [],
    savedPlaces: [],
    items: [baseItem],
    activityLog: [],
    travelSegments: {},
    details: { flights: [], links: [], checklist: [], generalNotes: "" },
  } as unknown as Trip;

  // Companion swapped; local edited original stop's notes -> rebase keeps swap AND puts note on original
  const theirs = { ...base, items: [withBackupIn(baseItem)] };
  const mine = { ...base, items: [{ ...baseItem, notes: "Updated original note" }] };
  const rebased = rebase(theirs, base, mine);
  assert.equal(rebased.items[0].title, "Rainy Backup");
  assert.equal(rebased.items[0].backup?.original, true);
  assert.equal(rebased.items[0].backup?.title, "Original");
  assert.equal(rebased.items[0].backup?.notes, "Updated original note");
  assert.equal(rebased.items[0].savedPlaceId, "sp-2");
  assert.equal(rebased.items[0].backup?.savedPlaceId, "sp-1");

  // undoEdit undoes the swap while preserving a concurrent edit to the original slot
  const swapped = withBackupIn(baseItem);
  const now = {
    ...base,
    items: [{ ...swapped, backup: { ...swapped.backup!, notes: "Companion note" } }],
  };
  const undone = undoEdit(now, base, theirs);
  assert.equal(undone.items[0].title, "Original");
  assert.equal(undone.items[0].notes, "Companion note");
  assert.equal(undone.items[0].backup?.title, "Rainy Backup");
  assert.equal(undone.items[0].backup?.original, undefined);

  // undoEdit undoes a scalar edit on the original slot even if someone swapped it since
  const editedOrig = { ...base, items: [{ ...baseItem, notes: "My edit" }] };
  const swappedAfterEdit = { ...base, items: [withBackupIn(editedOrig.items[0])] };
  const undoneEdit = undoEdit(swappedAfterEdit, base, editedOrig);
  assert.equal(undoneEdit.items[0].title, "Rainy Backup");
  assert.equal(undoneEdit.items[0].backup?.original, true);
  assert.equal(undoneEdit.items[0].backup?.notes, "Early");
});

test("toTrip reads legacy backup blobs and migrates them to alt/swapped on next write", () => {
  const item = {
    ...stop("s1", { durationMinutes: 60 }),
    ...place("Original"),
  } as unknown as ItineraryItem;
  const legacyBackup = place("Legacy Backup", { savedPlaceId: "sp-old" });
  const trip = {
    id: "t1",
    title: "Test",
    days: [{ id: "d1", dayNumber: 1, date: "2026-12-01", city: "Kyoto" }],
    members: [],
    placeLists: [],
    savedPlaces: [],
    items: [item],
    activityLog: [],
    travelSegments: {},
    details: { flights: [], links: [], checklist: [], generalNotes: "" },
  } as unknown as Trip;

  const cells: Cells = new Map();
  apply(cells, changesBetween(null, trip, cells), firstStamp("a"));
  cells.set("items/s1/backup", [legacyBackup, firstStamp("a")]);

  const loaded = toTrip(cells);
  assert.equal(loaded.items[0].title, "Original");
  assert.equal(loaded.items[0].backup?.title, "Legacy Backup");
  assert.equal(loaded.items[0].backup?.savedPlaceId, "sp-old");

  // Swapping writes canonical alt + swapped and clears legacy backup blob
  const afterSwap = { ...loaded, items: [withBackupIn(loaded.items[0])] };
  const changes = changesBetween(loaded, afterSwap, cells);
  assert.equal(changes.get("items/s1/backup"), null);
  assert.equal(changes.get("items/s1/swapped"), true);
  assert.equal(changes.get("items/s1/alt/title"), "Legacy Backup");
  assert.equal(changes.get("items/s1/alt/savedPlaceId"), "sp-old");
  apply(cells, changes, "000000001-a");
  const migrated = toTrip(cells);
  assert.equal(migrated.items[0].title, "Legacy Backup");
  assert.equal(migrated.items[0].savedPlaceId, "sp-old");
  assert.equal(migrated.items[0].backup?.title, "Original");
  assert.equal(migrated.items[0].backup?.original, true);
});

test("legacy swapped backup migrates cleanly on Place B edit, preserves existing alt cells, and omits broken swapped backup", () => {
  const makeTrip = (items: ItineraryItem[]) =>
    ({
      id: "t1",
      title: "Test",
      days: [{ id: "d1", dayNumber: 1, date: "2026-12-01", city: "Kyoto" }],
      members: [],
      placeLists: [],
      savedPlaces: [],
      items,
      activityLog: [],
      travelSegments: {},
      details: { flights: [], links: [], checklist: [], generalNotes: "" },
    }) as unknown as Trip;

  // (a) Legacy swapped item (Place B in slot 0, Place A in backup with original: true) edited on Place B
  const placeB = {
    ...stop("s1", { durationMinutes: 60 }),
    ...place("Place B", { savedPlaceId: "sp-b", notes: "Old B note" }),
  } as unknown as ItineraryItem;
  const legacyOrigA = place("Place A", { notes: "Original A note", original: true });
  const swappedCells: Cells = new Map();
  apply(swappedCells, changesBetween(null, makeTrip([placeB]), swappedCells), firstStamp("a"));
  swappedCells.set("items/s1/backup", [legacyOrigA, firstStamp("a")]);

  const loadedSwapped = toTrip(swappedCells);
  assert.equal(loadedSwapped.items[0].title, "Place B");
  assert.equal(loadedSwapped.items[0].backup?.original, true);
  assert.equal(loadedSwapped.items[0].backup?.title, "Place A");

  const editedB = {
    ...loadedSwapped,
    items: [{ ...loadedSwapped.items[0], notes: "Edited B note" }],
  };
  const swapChanges = changesBetween(loadedSwapped, editedB, swappedCells);
  assert.equal(swapChanges.get("items/s1/backup"), null);
  assert.equal(swapChanges.get("items/s1/swapped"), true);
  assert.equal(swapChanges.get("items/s1/savedPlaceId"), null);
  apply(swappedCells, swapChanges, "000000002-a");

  const afterMigration = toTrip(swappedCells);
  assert.equal(afterMigration.items[0].title, "Place B");
  assert.equal(afterMigration.items[0].notes, "Edited B note");
  assert.equal(afterMigration.items[0].savedPlaceId, "sp-b");
  assert.equal(afterMigration.items[0].backup?.original, true);
  assert.equal(afterMigration.items[0].backup?.title, "Place A");
  assert.equal(afterMigration.items[0].backup?.notes, "Original A note");
  assert.equal(afterMigration.items[0].backup?.savedPlaceId, undefined);

  // (b) Legacy non-swapped item with existing alt/notes cell must not overwrite alt/notes on Place A edit
  const placeA = {
    ...stop("s2", { durationMinutes: 60 }),
    ...place("Place A", { notes: "A note" }),
  } as unknown as ItineraryItem;
  const legacyB = place("Place B", { notes: "Stale B note" });
  const partialCells: Cells = new Map();
  apply(partialCells, changesBetween(null, makeTrip([placeA]), partialCells), firstStamp("a"));
  partialCells.set("items/s2/backup", [legacyB, firstStamp("a")]);
  partialCells.set("items/s2/alt/notes", ["Newer alt note", "000000005-b"]);

  const loadedPartial = toTrip(partialCells);
  const editedA = {
    ...loadedPartial,
    items: [{ ...loadedPartial.items[0], notes: "Updated A note" }],
  };
  const partialChanges = changesBetween(loadedPartial, editedA, partialCells);
  assert.equal(partialChanges.get("items/s2/backup"), null);
  assert.equal(partialChanges.has("items/s2/alt/notes"), false);
  assert.equal(partialChanges.get("items/s2/notes"), "Updated A note");
  assert.equal(partialChanges.get("items/s2/alt/title"), "Place B");
  apply(partialCells, partialChanges, "000000006-a");
  const afterPartial = toTrip(partialCells);
  assert.equal(afterPartial.items[0].title, "Place A");
  assert.equal(afterPartial.items[0].notes, "Updated A note");
  assert.equal(afterPartial.items[0].backup?.title, "Place B");
  assert.equal(afterPartial.items[0].backup?.notes, "Newer alt note");

  // (b2) Legacy swapped item with partial alt/notes preserves Place A in backup and Place B active
  const partialSwapped: Cells = new Map();
  apply(partialSwapped, changesBetween(null, makeTrip([place("Place B", { notes: "B note" }) as unknown as ItineraryItem].map((p) => ({ ...stop("s3", { durationMinutes: 60 }), ...p }) as ItineraryItem)), partialSwapped), firstStamp("a"));
  partialSwapped.set("items/s3/backup", [{ ...place("Place A", { notes: "A note" }), original: true }, firstStamp("a")]);
  partialSwapped.set("items/s3/alt/notes", ["Newer B alt note", "000000005-b"]);
  const loadedPartialSwapped = toTrip(partialSwapped);
  const editedPartialSwapped = {
    ...loadedPartialSwapped,
    items: [{ ...loadedPartialSwapped.items[0], notes: "Edited B note" }],
  };
  apply(partialSwapped, changesBetween(loadedPartialSwapped, editedPartialSwapped, partialSwapped), "000000006-a");
  const afterPartialSwapped = toTrip(partialSwapped);
  assert.equal(afterPartialSwapped.items[0].title, "Place B");
  assert.equal(afterPartialSwapped.items[0].notes, "Edited B note");
  assert.equal(afterPartialSwapped.items[0].backup?.title, "Place A");
  assert.equal(afterPartialSwapped.items[0].backup?.original, true);

  // (b3) Unswapping a legacy swapped item with partial alt/ and swapped=true clears swapped
  const unswapCells: Cells = new Map();
  apply(unswapCells, changesBetween(null, makeTrip([{ ...stop("s4", { durationMinutes: 60 }), ...place("Place B", { notes: "B note" }) } as ItineraryItem]), unswapCells), firstStamp("a"));
  unswapCells.set("items/s4/backup", [{ ...place("Place A", { notes: "A note" }), original: true }, firstStamp("a")]);
  unswapCells.set("items/s4/swapped", [true, "000000003-a"]);
  unswapCells.set("items/s4/alt/notes", ["Newer B alt note", "000000005-b"]);
  const loadedUnswap = toTrip(unswapCells);
  const unswappedTrip = {
    ...loadedUnswap,
    items: [withBackupIn(loadedUnswap.items[0])],
  };
  const unswapChanges = changesBetween(loadedUnswap, unswappedTrip, unswapCells);
  assert.equal(unswapChanges.get("items/s4/swapped"), null);
  apply(unswapCells, unswapChanges, "000000006-a");
  const afterUnswap = toTrip(unswapCells);
  assert.equal(afterUnswap.items[0].title, "Place A");
  assert.equal(afterUnswap.items[0].backup?.title, "Place B");
  assert.equal(afterUnswap.items[0].backup?.original, undefined);

  // (c) swapped === true with incomplete slot 0 omits broken backup
  const brokenCells: Cells = new Map();
  apply(brokenCells, changesBetween(null, makeTrip([placeA]), brokenCells), firstStamp("a"));
  brokenCells.delete("items/s2/location");
  brokenCells.set("items/s2/swapped", [true, "000000002-a"]);
  brokenCells.set("items/s2/alt/title", ["Place B", "000000002-a"]);
  brokenCells.set("items/s2/alt/category", ["sight", "000000002-a"]);
  brokenCells.set("items/s2/alt/notes", ["", "000000002-a"]);
  brokenCells.set("items/s2/alt/location", [{ auto: { city: "Kyoto" } }, "000000002-a"]);
  brokenCells.set("items/s2/alt/budget", [{ auto: null }, "000000002-a"]);

  const brokenLoaded = toTrip(brokenCells);
  assert.equal(brokenLoaded.items[0].title, "Place B");
  assert.equal(brokenLoaded.items[0].backup, undefined);
});
