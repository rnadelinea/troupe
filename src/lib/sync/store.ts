import { openStore } from "@/lib/idb";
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

const rooms = openStore("troupe_sync_v1", "rooms", { keyPath: "key" });

export const loadRoom = (key: string) => rooms.run<SavedRoom>("readonly", (store) => store.get(key));
export const saveRoom = (room: SavedRoom) => rooms.write((store) => store.put(room) as IDBRequest<unknown>);
export const dropRoom = (key: string) => rooms.write((store) => store.delete(key) as IDBRequest<unknown>);
export const allRooms = async () => (await rooms.run<SavedRoom[]>("readonly", (store) => store.getAll())) ?? [];
