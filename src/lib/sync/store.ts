import type { Cell } from "./cells";

/** Shared trips on this device, each with the changes it hasn't sent yet */
export interface SavedRoom {
  key: string;
  epoch: string | null;
  rev: number;
  cells: Array<[string, Cell]>;
  /** Changed here, not yet passed on */
  unsent: string[];
  /** Photos the others can already get */
  photos: string[];
  /** Left or deleted here. Kept until the others have been told. */
  leaving?: boolean;
}

let opening: Promise<IDBDatabase | null> | null = null;
function database() {
  opening ??= new Promise((resolve) => {
    try {
      const request = indexedDB.open("troupe_sync_v1", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("rooms", { keyPath: "key" });
      request.onsuccess = () => {
        // iOS drops open databases in the background, so the next use opens it again
        request.result.onclose = () => { opening = null; };
        request.result.onversionchange = () => { request.result.close(); opening = null; };
        resolve(request.result);
      };
      request.onerror = () => { opening = null; resolve(null); };
    } catch {
      opening = null;
      resolve(null);
    }
  });
  return opening;
}

async function run<T>(mode: IDBTransactionMode, work: (rooms: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  const db = await database();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const change = db.transaction("rooms", mode);
      const request = work(change.objectStore("rooms"));
      change.oncomplete = () => resolve(request.result);
      change.onabort = change.onerror = () => resolve(null);
    } catch {
      opening = null;
      resolve(null);
    }
  });
}

export const loadRoom = (key: string) => run<SavedRoom | undefined>("readonly", (rooms) => rooms.get(key));
export const saveRoom = (room: SavedRoom) => run("readwrite", (rooms) => rooms.put(room));
export const dropRoom = (key: string) => run("readwrite", (rooms) => rooms.delete(key));
export const allRooms = async () => (await run<SavedRoom[]>("readonly", (rooms) => rooms.getAll())) ?? [];
