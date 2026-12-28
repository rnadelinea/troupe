import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// Stands in for Firestore, noting what is deleted and when
const log: string[] = [];
let refuse = false;
let imageIds = ["a", "b"];
Object.assign(globalThis, {
  fakeStore: {
    collection: (_: unknown, ...path: string[]) => path.join("/"),
    doc: (_: unknown, ...path: string[]) => path.join("/"),
    getDocs: async (path: string) => {
      if (refuse) throw new Error("Refused");
      return { docs: imageIds.map((id) => ({ ref: `${path}/${id}` })) };
    },
    runTransaction: async (_: unknown, work: (tx: unknown) => Promise<void>) => {
      const deleted: string[] = [];
      await work({
        get: async () => ({ data: () => ({ tripId: "trip-x" }) }),
        delete: (path: string) => deleted.push(path),
      });
      assert.ok(deleted.length <= 12);
      log.push(...deleted);
    },
  },
});
const names = ["collection", "doc", "getDocs", "deleteDoc", "arrayUnion", "deleteField", "getDoc", "onSnapshot", "query",
  "runTransaction", "setDoc", "updateDoc", "where"];
const fake = (code: string) => ({ url: "data:text/javascript," + encodeURIComponent(code), shortCircuit: true });
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "firebase/firestore") return fake(names.map((n) => `export const ${n} = globalThis.fakeStore.${n};`).join(""));
    if (specifier === "@/lib/firebase") return fake("export const getFirestoreDb = () => ({}); export const getFirebaseAuth = () => null;");
    return next(specifier, context);
  },
});

test("the trip, its own invite and its fallback photos are removed atomically", async () => {
  const { deleteTripFromFirestore } = await import("@/lib/firestore-sync");
  await deleteTripFromFirestore("trip-x", "abc123");
  assert.deepEqual(log, ["inviteCodes/ABC123", "trips/trip-x/images/a", "trips/trip-x/images/b", "trips/trip-x"]);
  // A failed listing must leave a live trip so cleanup can be retried.
  log.length = 0;
  refuse = true;
  await assert.rejects(() => deleteTripFromFirestore("trip-x"), /Refused/);
  assert.deepEqual(log, []);
});

test("large fallback photo collections are removed in bounded groups before deleting their parent", async () => {
  const { deleteTripFromFirestore } = await import("@/lib/firestore-sync");
  refuse = false;
  log.length = 0;
  imageIds = Array.from({ length: 31 }, (_, i) => String(i));
  await deleteTripFromFirestore("trip-x", "abc123");
  assert.equal(new Set(log).size, 33);
  assert.equal(log.at(-1), "trips/trip-x");
});
