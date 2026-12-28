import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import type { Trip } from "@/types/trip";

type MockDoc = { exists: () => boolean; data: () => Record<string, unknown> | undefined };

const state = {
  docs: new Map<string, Record<string, unknown>>(),
  getDocError: null as (Error & { code?: string }) | null,
  getDocCalls: [] as string[],
  setDocCalls: [] as Array<{ path: string; data: Record<string, unknown> }>,
  updateDocCalls: [] as Array<{ path: string; data: Record<string, unknown> }>,
  updateDocError: null as (Error & { code?: string }) | null,
  setDocError: null as (Error & { code?: string }) | null,
  deleteDocCalls: [] as string[],
  deleteDocErrors: new Map<string, Error & { code?: string }>(),
  txSetCalls: [] as Array<{ path: string; data: Record<string, unknown> }>,
  txUpdateCalls: [] as Array<{ path: string; data: Record<string, unknown> }>,
};

function makeSnap(path: string): MockDoc {
  const data = state.docs.get(path);
  return {
    exists: () => data !== undefined,
    data: () => data,
  };
}

Object.assign(globalThis, {
  fakeSyncStore: {
    collection: (_: unknown, ...path: string[]) => path.join("/"),
    doc: (_: unknown, ...path: string[]) => path.join("/"),
    arrayUnion: (...values: unknown[]) => ({ __arrayUnion: values }),
    deleteField: () => ({ __deleteField: true }),
    getDoc: async (path: string) => {
      state.getDocCalls.push(path);
      if (path.startsWith("trips/") && state.getDocError) throw state.getDocError;
      if (path.startsWith("inviteCodes/") && state.getDocError && !state.docs.has(path)) throw state.getDocError;
      return makeSnap(path);
    },
    getDocs: async () => ({ docs: [] }),
    setDoc: async (path: string, data: Record<string, unknown>) => {
      if (state.setDocError) throw state.setDocError;
      state.setDocCalls.push({ path, data });
    },
    updateDoc: async (path: string, data: Record<string, unknown>) => {
      if (state.updateDocError) throw state.updateDocError;
      state.updateDocCalls.push({ path, data });
    },
    deleteDoc: async (path: string) => {
      const err = state.deleteDocErrors.get(path);
      if (err) throw err;
      state.deleteDocCalls.push(path);
    },
    onSnapshot: () => () => {},
    query: () => ({}),
    runTransaction: async (_: unknown, fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        get: async (path: string) => {
          if (path.startsWith("trips/") && !state.docs.has(path)) {
            throw Object.assign(new Error("Not a member"), { code: "permission-denied" });
          }
          return makeSnap(path);
        },
        delete: (path: string) => {
          const error = state.deleteDocErrors.get(path);
          if (error) throw error;
          state.deleteDocCalls.push(path);
        },
        set: (path: string, data: Record<string, unknown>) => {
          state.txSetCalls.push({ path, data });
          state.docs.set(path, data);
        },
        update: (path: string, data: Record<string, unknown>) => {
          state.txUpdateCalls.push({ path, data });
          const cur = state.docs.get(path) ?? {};
          state.docs.set(path, { ...cur, ...data });
        },
      }),
    where: () => ({}),
  },
});

const names = [
  "collection", "doc", "getDocs", "deleteDoc", "arrayUnion", "deleteField", "getDoc",
  "onSnapshot", "query", "runTransaction", "setDoc", "updateDoc", "where",
];
const fake = (code: string) => ({ url: "data:text/javascript," + encodeURIComponent(code), shortCircuit: true });
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "firebase/firestore") return fake(names.map((n) => `export const ${n} = globalThis.fakeSyncStore.${n};`).join(""));
    if (specifier === "@/lib/firebase") return fake(`
      export const getFirestoreDb = () => ({ app: { options: { projectId: "test-project" } } });
      export const getFirebaseAuth = () => ({ currentUser: { uid: "owner-1", getIdToken: async () => "id-token" } });
    `);
    if (specifier === "@/lib/cloud-storage") return fake("export const deleteCloudTrip = async () => {};");
    return next(specifier, context);
  },
});

function reset() {
  state.docs.clear();
  state.getDocError = null;
  state.getDocCalls = [];
  state.setDocCalls = [];
  state.updateDocCalls = [];
  state.updateDocError = null;
  state.setDocError = null;
  state.deleteDocCalls = [];
  state.deleteDocErrors.clear();
  state.txSetCalls = [];
  state.txUpdateCalls = [];
}

const sampleTrip = {
  id: "trip-1",
  title: "Osaka",
  startDate: "2027-01-01",
  endDate: "2027-01-02",
  summaryCurrency: "PHP",
  inviteCode: "troupe-abc",
  members: [],
  days: [],
  placeLists: [],
  savedPlaces: [],
  items: [],
  travelSegments: {},
  details: { flights: [], links: [], generalNotes: "", checklist: [] },
  activityLog: [],
} as Trip;

const joinEvent = {
  id: "ev-1",
  actorId: "u2",
  actionType: "member_invited" as const,
  summary: "Joined",
  createdAt: "2027-01-01T00:00:00.000Z",
};

test("saveInviteCode skips update on collision with another trip", async () => {
  reset();
  const { saveInviteCode } = await import("@/lib/firestore-sync");
  state.docs.set("inviteCodes/TROUPE-ABC", { tripId: "trip-other", tripTitle: "Other" });
  const warnings: unknown[][] = [];
  const origWarn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    await saveInviteCode(sampleTrip, "owner-1");
  } finally {
    console.warn = origWarn;
  }
  assert.equal(state.updateDocCalls.length, 0);
  assert.equal(state.setDocCalls.length, 0);
  assert.equal(warnings.length, 1);
});

test("saveInviteCode ignores permission-denied but rethrows transient errors", async () => {
  reset();
  const { saveInviteCode } = await import("@/lib/firestore-sync");
  state.setDocError = Object.assign(new Error("denied"), { code: "permission-denied" });
  await saveInviteCode(sampleTrip, "owner-1");

  state.setDocError = Object.assign(new Error("offline"), { code: "unavailable" });
  const warnings: unknown[][] = [];
  const origWarn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    await assert.rejects(() => saveInviteCode(sampleTrip, "owner-1"), /offline/);
  } finally {
    console.warn = origWarn;
  }
  assert.equal(warnings.length, 1);
});

test("resolveAndJoinTripByInviteCode handles permission-denied, not-found, and transient errors", async () => {
  reset();
  const { resolveAndJoinTripByInviteCode } = await import("@/lib/firestore-sync");
  state.docs.set("inviteCodes/TROUPE-ABC", { tripId: "trip-1", tripTitle: "Osaka" });

  // Expected permission-denied on initial trip read allows self-join to proceed
  state.getDocError = Object.assign(new Error("not member"), { code: "permission-denied" });
  const joined = await resolveAndJoinTripByInviteCode({ inviteCode: "troupe-abc", uid: "u2", joinEvent });
  assert.deepEqual(joined, { tripId: "trip-1", tripTitle: "Osaka", alreadyMember: false });
  assert.equal(state.updateDocCalls.length, 1);

  // Transient error on initial trip read is rethrown
  state.updateDocCalls = [];
  state.getDocError = Object.assign(new Error("timeout"), { code: "unavailable" });
  await assert.rejects(
    () => resolveAndJoinTripByInviteCode({ inviteCode: "troupe-abc", uid: "u2", joinEvent }),
    /timeout/
  );

  // not-found / permission-denied on updateDoc returns null
  state.getDocError = Object.assign(new Error("not member"), { code: "permission-denied" });
  state.updateDocError = Object.assign(new Error("deleted"), { code: "not-found" });
  assert.equal(await resolveAndJoinTripByInviteCode({ inviteCode: "troupe-abc", uid: "u2", joinEvent }), null);

  state.updateDocError = Object.assign(new Error("revoked"), { code: "permission-denied" });
  assert.equal(await resolveAndJoinTripByInviteCode({ inviteCode: "troupe-abc", uid: "u2", joinEvent }), null);

  // Transient error on updateDoc is rethrown
  state.updateDocError = Object.assign(new Error("network"), { code: "unavailable" });
  await assert.rejects(
    () => resolveAndJoinTripByInviteCode({ inviteCode: "troupe-abc", uid: "u2", joinEvent }),
    /network/
  );
});

test("deleting a trip skips missing or unrelated invites and fails atomically on a denied delete", async () => {
  reset();
  const { deleteTripFromFirestore } = await import("@/lib/firestore-sync");

  await deleteTripFromFirestore("trip-1", "troupe-abc");
  assert.deepEqual(state.deleteDocCalls, ["trips/trip-1"]);

  reset();
  state.docs.set("inviteCodes/TROUPE-ABC", { tripId: "trip-other" });
  await deleteTripFromFirestore("trip-1", "troupe-abc");
  assert.deepEqual(state.deleteDocCalls, ["trips/trip-1"]);

  reset();
  state.docs.set("inviteCodes/TROUPE-ABC", { tripId: "trip-1" });
  state.deleteDocErrors.set(
    "inviteCodes/TROUPE-ABC",
    Object.assign(new Error("denied"), { code: "permission-denied" })
  );
  await assert.rejects(() => deleteTripFromFirestore("trip-1", "troupe-abc"), /denied/);
  assert.deepEqual(state.deleteDocCalls, []);
});

test("create-only requests work with member-only reads and rebase on an ID conflict", async (t) => {
  reset();
  const { createTripDocInFirestore, createTripInFirestore } = await import("@/lib/firestore-sync");

  const request = t.mock.method(globalThis, "fetch", async (input: URL, init: RequestInit) => {
    assert.equal(input.pathname, "/v1/projects/test-project/databases/(default)/documents/trips");
    assert.equal(input.searchParams.get("documentId"), sampleTrip.id);
    assert.equal(init.method, "POST");
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer id-token");
    if (state.docs.has("trips/trip-1")) {
      return Response.json({ error: { status: "ALREADY_EXISTS" } }, { status: 409 });
    }
    const { fields } = JSON.parse(String(init.body));
    assert.deepEqual(fields.memberUids.arrayValue.values, [{ stringValue: "owner-1" }]);
    assert.equal(fields.details.mapValue.fields.generalNotes.stringValue, "");
    assert.equal(fields.items.arrayValue.values[0].mapValue.fields.startMinutes.integerValue, "420");
    assert.equal(fields.items.arrayValue.values[0].mapValue.fields.localDataUrl, undefined);
    return Response.json({ fields: { id: fields.id } });
  });
  const fresh = { ...sampleTrip, items: [{ startMinutes: 420, localDataUrl: "private" }] } as unknown as Trip;
  const created = await createTripDocInFirestore(fresh, "owner-1");
  assert.equal(created?.ownerUid, "owner-1");
  assert.equal(request.mock.callCount(), 1);
  assert.equal(state.txSetCalls.length, 0);
  assert.equal(state.setDocCalls.length, 0);

  // Existing doc with a companion edit rebases via tx.update instead of tx.set
  state.txSetCalls = [];
  const base = { ...sampleTrip, title: "Base", subtitle: "Base sub" };
  state.docs.set("trips/trip-1", {
    ...base,
    title: "Companion Title",
    ownerUid: "owner-1",
    memberUids: ["owner-1", "u2"],
    updatedAt: "2027-01-01T00:00:00.000Z",
    updatedByUid: "u2",
  });
  const mine = { ...base, subtitle: "My sub" };
  const mergedMeta = await createTripDocInFirestore(mine, "owner-1", base);
  assert.equal(state.txSetCalls.length, 0);
  assert.equal(state.txUpdateCalls.length, 1);
  assert.equal(state.txUpdateCalls[0].data.title, undefined);
  assert.equal(state.txUpdateCalls[0].data.subtitle, "My sub");
  assert.equal(mergedMeta?.ownerUid, "owner-1");

  // createTripInFirestore also writes invite code for the owner
  await createTripInFirestore(mine, "owner-1", base);
  assert.equal(state.setDocCalls.some((c) => c.path === "inviteCodes/TROUPE-ABC"), true);
});

test("a rejected creation never falls back to an overwrite", async (t) => {
  reset();
  const { createTripDocInFirestore } = await import("@/lib/firestore-sync");
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: { status: "PERMISSION_DENIED" } }, { status: 403 })
  );
  await assert.rejects(() => createTripDocInFirestore(sampleTrip, "owner-1"), { code: "permission-denied" });
  assert.equal(state.txSetCalls.length + state.txUpdateCalls.length + state.setDocCalls.length, 0);
});
