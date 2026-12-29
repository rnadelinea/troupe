import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  applyPassCryptoPatches,
  clearAllPassKeys,
  createPassLock,
  forgetPassKeys,
  getCachedPassKeys,
  getPassKey,
  packPassPlaintext,
  PASS_LOCK_ITERATIONS,
  protectLockId,
  pruneUnusedPassKeys,
  reconcilePasses,
  rememberPassKey,
  sealPassCode,
  subscribePassKeyChanges,
  unlockPassLock,
  unpackPassPlaintext,
  unprotectLockId,
  unsealPassCode,
} from "@/lib/pass-lock";
import { bytesToBase64 } from "@/lib/pass-code";
import { changesBetween, rebase } from "@/lib/sync/cells";
import { readTripFile, writeTripFile } from "@/lib/trip-import";
import { project, summary } from "../mcp/trips/view.mjs";
import type { PassCodeFormat, SavedPassCode, Trip } from "@/types/trip";

function makeTrip(overrides: Partial<Trip> = {}): Trip {
  return {
    id: "trip-lock-test",
    title: "Japan Winter",
    startDate: "2027-01-31",
    endDate: "2027-02-04",
    summaryCurrency: "PHP",
    inviteCode: "LOCK1234",
    members: [
      {
        id: "u-1",
        name: "Alex",
        initials: "AL",
        color: "#243a5e",
        role: "owner",
        email: "alex@example.com",
        joinedAt: "2026-12-01T00:00:00.000Z",
      },
    ],
    days: [{ id: "d-1", dayNumber: 1, date: "2027-01-31", city: "Kyoto" }],
    placeLists: [],
    savedPlaces: [],
    items: [],
    travelSegments: {},
    details: {
      flights: [],
      links: [],
      generalNotes: "",
      checklist: [],
      savedCodes: [],
    },
    activityLog: [],
    ...overrides,
  };
}

function makeCode(
  id: string,
  format: PassCodeFormat = "QRCode",
  payloadBytes?: Uint8Array
): SavedPassCode {
  const raw = payloadBytes ?? new TextEncoder().encode(`SECRET-PASS-${id}-998877`);
  const width = format === "PDF417" ? 60 : 21;
  const height = format === "PDF417" ? 12 : 21;
  const modBytes = new Uint8Array(Math.ceil((width * height) / 8));
  modBytes.fill(0xaa);
  return {
    id,
    label: `Ticket ${id}`,
    format,
    data: bytesToBase64(raw),
    modules: bytesToBase64(modBytes),
    width,
    height,
    addedBy: "u-1",
    addedAt: "2026-12-29T00:00:00.000Z",
  };
}

test("binary packer round-trips and rejects malformed lengths", () => {
  const code = makeCode("p1");
  const packed = packPassPlaintext(code);
  const unpacked = unpackPassPlaintext(packed);
  assert.equal(unpacked.data, code.data);
  assert.equal(unpacked.modules, code.modules);
  assert.equal(unpacked.width, code.width);
  assert.equal(unpacked.height, code.height);
  assert.throws(() => unpackPassPlaintext(packed.subarray(0, 4)));
  assert.throws(() => unpackPassPlaintext(packed.subarray(0, packed.length - 1)));
});

test("createPassLock validates length, normalizes NFKC + trim, and refuses tampered iterations", async () => {
  await assert.rejects(() => createPassLock("short"), /10 characters/);
  await assert.rejects(() => createPassLock("   123456789   "), /10 characters/);

  const { passLock, key } = await createPassLock("  Ｆｕｌｌ ｗｉｄｔｈ ｐａｓｓ  ");
  assert.equal(passLock.iterations, PASS_LOCK_ITERATIONS);
  assert.equal(key.extractable, false);

  const unlocked = await unlockPassLock("Full width pass", passLock);
  assert.ok(unlocked);
  assert.equal(unlocked.extractable, false);

  assert.equal(await unlockPassLock("wrong passphrase here", passLock), null);
  assert.equal(
    await unlockPassLock("Full width pass", { ...passLock, iterations: 1 as 600000 }),
    null
  );
  assert.equal(
    await unlockPassLock("Full width pass", { ...passLock, iterations: 9_000_000 as 600000 }),
    null
  );
});

test("AES-256-GCM seals/unseals all 4 formats + raw bytes and rejects swapped metadata or tampering", async () => {
  const { passLock, key } = await createPassLock("correct horse battery staple");
  const formats: Array<{ format: PassCodeFormat; bytes?: Uint8Array }> = [
    { format: "QRCode" },
    { format: "Aztec" },
    { format: "PDF417" },
    { format: "DataMatrix" },
    { format: "QRCode", bytes: new Uint8Array([0x00, 0x01, 0x7f, 0x80, 0xfe, 0xff]) },
  ];

  for (let i = 0; i < formats.length; i++) {
    const f = formats[i];
    const plain = makeCode(`c-${i}`, f.format, f.bytes);
    const sealed = await sealPassCode(plain, passLock.id, key);
    assert.equal(sealed.data, "");
    assert.equal(sealed.modules, "");
    assert.equal(sealed.width, 0);
    assert.equal(sealed.height, 0);
    assert.ok(sealed.sealed);

    const opened = await unsealPassCode(sealed, key);
    assert.equal(opened.ok, true);
    if (opened.ok) {
      assert.equal(opened.code.data, plain.data);
      assert.equal(opened.code.modules, plain.modules);
      assert.equal(opened.code.sealed, undefined);
    }

    assert.equal((await unsealPassCode({ ...sealed, id: "other-id" }, key)).ok, false);
    const otherFmt: PassCodeFormat = f.format === "QRCode" ? "Aztec" : "QRCode";
    assert.equal((await unsealPassCode({ ...sealed, format: otherFmt }, key)).ok, false);
    assert.equal(
      (await unsealPassCode({ ...sealed, sealed: { ...sealed.sealed!, lockId: "other-lock-id-1234" } }, key)).ok,
      false
    );
    const ctBytes = Buffer.from(sealed.sealed!.ct, "base64");
    ctBytes[0] ^= 0xff;
    assert.equal(
      (await unsealPassCode({ ...sealed, sealed: { ...sealed.sealed!, ct: ctBytes.toString("base64") } }, key)).ok,
      false
    );
  }
});

test("reconcilePasses handles offline additions, lock rotation, stray plaintext, malformed codes, and NEVER auto-unseals", async () => {
  const { passLock: lockA, key: keyA } = await createPassLock("alpha passphrase one");
  const { passLock: lockB, key: keyB } = await createPassLock("beta passphrase two");

  const plainOffline = makeCode("offline");
  const sealedUnderA = await sealPassCode(makeCode("from-a"), lockA.id, keyA);
  const straySealed = await sealPassCode(makeCode("stray"), lockA.id, keyA);
  const strayBoth = { ...straySealed, data: plainOffline.data };
  const malformed: SavedPassCode = {
    ...makeCode("bad"),
    modules: "AA==", // wrong length for 21x21
  };

  const tripLockedByB = makeTrip({
    passLock: lockB,
    details: {
      flights: [],
      links: [],
      generalNotes: "",
      checklist: [],
      savedCodes: [plainOffline, sealedUnderA, strayBoth, malformed],
    },
  });

  // Malformed ticket does not block the 3 good tickets
  const patches = await reconcilePasses(
    tripLockedByB,
    new Map([
      [lockA.id, keyA],
      [lockB.id, keyB],
    ])
  );
  assert.equal(patches.length, 3);

  // Concurrent label rename survives applyPassCryptoPatches
  const renamed = tripLockedByB.details.savedCodes!.map((c) =>
    c.id === "offline" ? { ...c, label: "Renamed USJ", stopId: "stop-9" } : c
  );
  const applied = applyPassCryptoPatches(renamed, patches);
  assert.ok(applied);
  assert.equal(applied[0].label, "Renamed USJ");
  assert.equal(applied[0].stopId, "stop-9");
  assert.equal(applied[0].data, "");
  assert.equal(applied[0].sealed?.lockId, lockB.id);
  assert.equal(applied[1].sealed?.lockId, lockB.id);
  assert.equal(applied[2].sealed?.lockId, lockB.id);
  assert.equal(applied[2].data, "");
  assert.equal(applied[3].id, "bad"); // left untouched

  // Stray plaintext is stripped even when NO keys are cached
  const strayOnlyPatches = await reconcilePasses(
    makeTrip({
      passLock: lockB,
      details: { ...makeTrip().details, savedCodes: [strayBoth] },
    }),
    new Map()
  );
  assert.equal(strayOnlyPatches.length, 1);
  assert.equal(strayOnlyPatches[0].data, "");

  // Security check: if someone removes passLock, reconcilePasses MUST NOT auto-unseal even when key is cached!
  const strippedTrip = makeTrip({
    passLock: undefined,
    details: { ...makeTrip().details, savedCodes: [applied[0]] },
  });
  const afterStrip = await reconcilePasses(strippedTrip, new Map([[lockB.id, keyB]]));
  assert.equal(afterStrip.length, 0);
});

test("concurrent Change + Turn off in both orders never strands unrecoverable codes or leaks plaintext", async () => {
  const { passLock: lockA, key: keyA } = await createPassLock("alpha passphrase one");
  const { passLock: lockB, key: keyB } = await createPassLock("beta passphrase two");
  const plain = makeCode("t1");
  const sealedA = await sealPassCode(plain, lockA.id, keyA);
  const base = makeTrip({
    passLock: lockA,
    details: { ...makeTrip().details, savedCodes: [sealedA] },
  });

  const turnedOff = makeTrip({
    passLock: undefined,
    details: { ...base.details, savedCodes: [plain] },
  });
  const sealedB = await sealPassCode(plain, lockB.id, keyB);
  const changedToB = makeTrip({
    passLock: lockB,
    details: { ...base.details, savedCodes: [sealedB] },
  });

  // Order 1: Change lands on top of Turn off -> lockB wins, reconcile strips stray plaintext
  const order1 = rebase(turnedOff, base, changedToB);
  assert.equal(order1.passLock?.id, lockB.id);
  const patches1 = await reconcilePasses(order1, new Map());
  assert.equal(patches1.length, 1);
  const cleaned1 = applyPassCryptoPatches(order1.details.savedCodes!, patches1)!;
  assert.equal(cleaned1[0].data, "");
  assert.equal(cleaned1[0].sealed?.lockId, lockB.id);

  // Order 2: Turn off lands on top of Change -> no lock, sealedB stays sealed (never auto-unsealed)
  const order2 = rebase(changedToB, base, turnedOff);
  assert.equal(order2.passLock, undefined);
  const patches2 = await reconcilePasses(order2, new Map([[lockB.id, keyB]]));
  assert.equal(patches2.length, 0);
});

test("two people turning lock on concurrently preserves both tickets and reseals via cached key", async () => {
  const { passLock: lockA, key: keyA } = await createPassLock("alpha passphrase one");
  const { passLock: lockB, key: keyB } = await createPassLock("beta passphrase two");
  const baseCode = makeCode("shared");
  const extraCode = makeCode("extra-on-a");
  const base = makeTrip({ details: { ...makeTrip().details, savedCodes: [baseCode] } });

  const sideA = makeTrip({
    passLock: lockA,
    details: {
      ...base.details,
      savedCodes: [
        await sealPassCode(baseCode, lockA.id, keyA),
        await sealPassCode(extraCode, lockA.id, keyA),
      ],
    },
  });
  const sideB = makeTrip({
    passLock: lockB,
    details: {
      ...base.details,
      savedCodes: [await sealPassCode(baseCode, lockB.id, keyB)],
    },
  });

  const merged = rebase(sideA, base, sideB);
  assert.equal(merged.passLock?.id, lockB.id);
  assert.equal(merged.details.savedCodes?.length, 2);
  const patches = await reconcilePasses(
    merged,
    new Map([
      [lockA.id, keyA],
      [lockB.id, keyB],
    ])
  );
  const finalCodes = applyPassCryptoPatches(merged.details.savedCodes!, patches)!;
  assert.ok(finalCodes.every((c) => c.sealed?.lockId === lockB.id && c.data === ""));
});

test("rebase preserves top-level passLock when an older client edits a flight without knowing passLock", async () => {
  const { passLock, key } = await createPassLock("winter kyoto secret");
  const sealed = await sealPassCode(makeCode("f1"), passLock.id, key);
  const base = makeTrip();
  const mineLocked = makeTrip({
    passLock,
    details: { ...base.details, savedCodes: [sealed] },
  });
  const oldClientFlight = makeTrip({
    details: {
      ...base.details,
      flights: [
        {
          id: "flt-1",
          label: "Outbound",
          airline: "JAL",
          flightNumber: "JL 78",
          fromCode: "MNL",
          toCode: "NGO",
          date: "2027-01-31",
          departTime: "07:35",
          arriveTime: "12:35",
          addedBy: "u-1",
          addedAt: "2026-12-01T00:00:00.000Z",
        },
      ],
    },
  });

  const merged = rebase(mineLocked, base, oldClientFlight);
  assert.deepEqual(merged.passLock, passLock);
  assert.equal(merged.details.flights.length, 1);
  assert.equal(merged.details.savedCodes?.[0]?.sealed?.lockId, passLock.id);
});

test("export/import preserves valid lock under new tripId and drops sealed codes when lock is invalid", async () => {
  const { passLock, key } = await createPassLock("export import passphrase");
  const plain = makeCode("exp-1");
  const sealed = await sealPassCode(plain, passLock.id, key);
  const trip = makeTrip({
    passLock,
    details: { ...makeTrip().details, savedCodes: [sealed] },
  });

  const { text } = await writeTripFile(trip, async () => null);
  const imported = readTripFile(text, { uid: "uid-new", email: "alex@example.com" });
  assert.notEqual(imported.trip.id, trip.id);
  assert.deepEqual(imported.trip.passLock, passLock);
  assert.equal(imported.droppedLockedCodes, 0);

  const impKey = await unlockPassLock("export import passphrase", imported.trip.passLock!);
  assert.ok(impKey);
  const opened = await unsealPassCode(imported.trip.details.savedCodes![0], impKey!);
  assert.equal(opened.ok, true);
  if (opened.ok) assert.equal(opened.code.data, plain.data);

  // Corrupted passLock -> drops sealed codes cleanly and reports count
  const corrupted = JSON.parse(text);
  corrupted.passLock.iterations = 1;
  const badImport = readTripFile(JSON.stringify(corrupted), { uid: "uid-new", email: "alex@example.com" });
  assert.equal(badImport.trip.passLock, undefined);
  assert.equal(badImport.droppedLockedCodes, 1);
  assert.equal(badImport.trip.details.savedCodes?.length, 0);
});

test("key cache, in-flight protect, pruning across shared lockId, and forgetPassKeys work", async () => {
  await clearAllPassKeys(false);
  const { passLock, key } = await createPassLock("shared key passphrase");
  let events = 0;
  const unsub = subscribePassKeyChanges(() => {
    events++;
  });
  protectLockId(passLock.id);
  await rememberPassKey(passLock.id, key);
  assert.ok(await getPassKey(passLock.id));
  assert.ok(events >= 1);

  // Protected brand-new key survives prune before trip references it
  await pruneUnusedPassKeys([]);
  assert.ok(await getPassKey(passLock.id));
  unprotectLockId(passLock.id);

  const tripB = makeTrip({ id: "t-b", passLock });
  await pruneUnusedPassKeys([tripB]);
  assert.ok(await getPassKey(passLock.id));

  await pruneUnusedPassKeys([]);
  assert.equal(await getPassKey(passLock.id), null);

  await rememberPassKey(passLock.id, key);
  assert.equal((await getCachedPassKeys([passLock.id])).size, 1);
  await forgetPassKeys([passLock.id], false);
  assert.equal(await getPassKey(passLock.id), null);

  await rememberPassKey(passLock.id, key);
  await clearAllPassKeys(false);
  assert.equal(await getPassKey(passLock.id), null);
  unsub();
});

test("locking a plain trip leaves zero plaintext in trip state, cells, export, history, or MCP output", async () => {
  const secretText = "SUPER-SECRET-BOARDING-PASS-TOKEN-XYZ987654";
  const secretBytes = new TextEncoder().encode(secretText);
  const secretB64 = bytesToBase64(secretBytes);
  const plain = makeCode("leak-1", "QRCode", secretBytes);
  const plainTrip = makeTrip({
    details: { ...makeTrip().details, savedCodes: [plain] },
  });

  const { passLock, key } = await createPassLock("leak test passphrase");
  const sealed = await sealPassCode(plainTrip.details.savedCodes![0], passLock.id, key);
  const lockedTrip: Trip = {
    ...plainTrip,
    passLock,
    details: { ...plainTrip.details, savedCodes: [sealed] },
    activityLog: [
      {
        id: "ev-1",
        tripId: "trip-lock-test",
        actorId: "u-1",
        actionType: "trip_updated",
        summary: "turned on the pass lock",
        createdAt: "2026-12-29T00:00:00.000Z",
      },
    ],
  };

  const tripJson = JSON.stringify(lockedTrip);
  const cellsJson = JSON.stringify([...changesBetween(null, lockedTrip, new Map()).entries()]);
  const exported = (await writeTripFile(lockedTrip, async () => null)).text;
  const mcpJson = JSON.stringify({
    summary: summary(lockedTrip, "session-id-123"),
    plan: project(lockedTrip, "get_trip_plan", {}, { budget: true, checklist: true }),
    budget: project(lockedTrip, "get_trip_budget", {}, { budget: true, checklist: true }),
    checklist: project(lockedTrip, "get_trip_checklist", {}, { budget: true, checklist: true }),
  });

  for (const [where, blob] of [
    ["trip", tripJson],
    ["cells", cellsJson],
    ["export", exported],
    ["mcp", mcpJson],
  ] as const) {
    assert.equal(blob.includes(secretText), false, `secretText leaked in ${where}`);
    assert.equal(blob.includes(secretB64), false, `secretB64 leaked in ${where}`);
    assert.equal(blob.includes(plain.modules), false, `modules leaked in ${where}`);
  }

  const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
  assert.match(rules, /'passLock'/);
  assert.match(rules, /function isValidPassLock/);
  assert.match(rules, /lock\.iterations == 600000/);
});
