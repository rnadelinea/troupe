import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// Stands in for Firestore, noting what is deleted and when
const log: string[] = [];
let refuse = false;
Object.assign(globalThis, {
  fakeStore: {
    collection: (_: unknown, ...path: string[]) => path.join("/"),
    doc: (_: unknown, ...path: string[]) => path.join("/"),
    getDocs: async (path: string) => {
      if (refuse) throw new Error("Refused");
      return { docs: ["a", "b"].map((id) => ({ ref: `${path}/${id}` })) };
    },
    deleteDoc: async (path: string) => {
      await new Promise((done) => setTimeout(done, 5));
      log.push(path);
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

test("a deleted trip's photos go first, while its members may still remove them", async () => {
  const { deleteTripFromFirestore } = await import("@/lib/firestore-sync");
  await deleteTripFromFirestore("trip-x", "abc123");
  assert.deepEqual(log, ["trips/trip-x/images/a", "trips/trip-x/images/b", "trips/trip-x", "inviteCodes/ABC123"]);
  // Photos that can't be removed don't keep the trip
  log.length = 0;
  refuse = true;
  await deleteTripFromFirestore("trip-x");
  assert.deepEqual(log, ["trips/trip-x"]);
});
