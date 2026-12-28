import { getBasePath } from "@/lib/firebase";
import { peekTripImage } from "@/lib/image-store";
import { stopPhotos } from "@/lib/stops";
import type { ImageAttachment, Trip } from "@/types/trip";
import { apply, changesBetween, Clock, firstStamp, merge, toTrip, type Cell, type Cells } from "./cells";
import { allRooms, dropRoom, loadRoom, saveRoom } from "./store";

export type RoomStatus = "connecting" | "live" | "offline";
const API = () => `${getBasePath()}/api/sync`;
/** Set when the owner deletes the trip for everyone */
const GONE = "gone";

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
/** Whoever has it can open the trip, so it's too long to guess */
export const newRoomKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(26)), (n) => LETTERS[n & 31]).join("");
export const isRoomKey = (text: string) => /^[A-Z2-7]{26}$/.test(text);

function deviceId() {
  const key = "troupe_device_v1";
  try {
    const saved = localStorage.getItem(key);
    const id = saved ?? newRoomKey().slice(0, 8).toLowerCase();
    if (!saved) localStorage.setItem(key, id);
    // Two tabs are two editors
    return id + newRoomKey().slice(0, 3).toLowerCase();
  } catch {
    return newRoomKey().slice(0, 8).toLowerCase();
  }
}

/** When something was last typed, or a field picked to type in */
let typedAt = 0;
if (typeof document !== "undefined") {
  const typing = () => { typedAt = Date.now(); };
  for (const event of ["focusin", "keydown", "input"]) document.addEventListener(event, typing, { capture: true, passive: true });
}
/** A field stays picked long after the typing is done, and mustn't hold everyone's changes back */
const TYPING_MS = 4000;

let reachable: Promise<boolean> | null = null;
/** Whether this address can share trips at all */
export function canShare(): Promise<boolean> {
  reachable ??= fetch(API(), { cache: "no-store" })
    .then((res) => (res.ok ? res.json() : null))
    .then((body) => body?.ok === true)
    .catch(() => false)
    .then((ok) => {
      if (!ok) reachable = null;
      return ok;
    });
  return reachable;
}

interface Answer {
  epoch: string | null;
  rev: number;
  cells: Array<[string, Cell]>;
}
async function exchange(key: string, body: object, keepalive = false): Promise<Answer> {
  const res = await fetch(`${API()}/${key}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    keepalive,
  });
  if (!res.ok) throw new Error(`Sync ${res.status}`);
  return res.json() as Promise<Answer>;
}

/** The trip behind an invite, or null if there's none. Throws without a connection. */
export async function lookUpRoom(key: string): Promise<Trip | null> {
  const { cells } = await exchange(key, { since: 0 });
  if (!cells.length) return null;
  const all: Cells = new Map(cells);
  if (all.get(GONE)?.[0]) return null;
  const trip = toTrip(all);
  return trip.days.length && trip.members.length
    ? { ...trip, id: "trip-" + key.slice(0, 12).toLowerCase(), syncKey: key }
    : null;
}

interface RoomOptions {
  trip: Trip;
  /** The trip as it is right now, edits included */
  current: () => Trip | undefined;
  onTrip: (trip: Trip, before: Trip) => void;
  onStatus: (status: RoomStatus, online: string[]) => void;
  onGone: () => void;
  /** Whether the owner took this person out between the two */
  isOut: (before: Trip, next: Trip) => boolean;
  onOut: () => void;
}

/** One shared trip on this device: saves it here, and keeps it in step whenever there's a connection. */
export class Room {
  readonly key: string;
  private options: RoomOptions;
  private device = deviceId();
  private clock = new Clock(this.device);
  private cells: Cells = new Map();
  private unsent = new Set<string>();
  private photos = new Set<string>();
  private sendingPhotos = new Set<string>();
  private epoch: string | null = null;
  private rev = 0;
  /** What the cells already include */
  private known: Trip;
  private started: Promise<void>;
  private ready = false;
  private closed = false;
  private leaving = false;
  private busy = false;
  private again = false;
  private fails = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private saving = false;
  private dirty = false;
  private saveLoop: Promise<void> | null = null;
  private stream: EventSource | null = null;
  private online: string[] = [];
  private status: RoomStatus = "connecting";
  private tabs: BroadcastChannel | null = null;
  private listeningAs: string | null = null;

  constructor(options: RoomOptions) {
    this.options = options;
    this.key = options.trip.syncKey!;
    this.known = options.trip;
    if (typeof BroadcastChannel !== "undefined") {
      this.tabs = new BroadcastChannel("troupe-" + this.key);
      this.tabs.onmessage = (event) => this.take(event.data as Array<[string, Cell]>, true);
    }
    this.started = this.start(options.trip);
  }

  private async start(first: Trip) {
    const saved = await loadRoom(this.key);
    if (this.closed && !this.leaving) return;
    if (saved) {
      this.cells = new Map(saved.cells);
      this.unsent = new Set(saved.unsent);
      this.photos = new Set(saved.photos);
      this.epoch = saved.epoch;
      this.rev = saved.rev;
      for (const [, stamp] of this.cells.values()) this.clock.see(stamp);
    } else {
      apply(this.cells, changesBetween(null, first, this.cells), firstStamp(this.device));
      for (const path of this.cells.keys()) this.unsent.add(path);
    }
    this.ready = true;
    this.known = first;
    if (this.leaving) return;
    this.edited(this.options.current() ?? first);
    if (saved) this.show();
    this.save();
    void this.sync();
  }

  /** Records what changed here since last time. */
  edited(next: Trip) {
    if (!this.ready || this.closed || next === this.known) return;
    const changes = changesBetween(this.known, next, this.cells);
    this.known = next;
    if (!changes.size) return;
    apply(this.cells, changes, this.clock.tick());
    for (const path of changes.keys()) this.unsent.add(path);
    this.tabs?.postMessage([...changes.keys()].map((path) => [path, this.cells.get(path)]));
    this.save();
    this.soon(200);
  }

  private take(incoming: Array<[string, Cell]>, fromTab = false) {
    if (!this.ready || this.closed) return;
    // Anything typed a moment ago counts first
    this.edited(this.options.current() ?? this.known);
    for (const [, [, stamp]] of incoming) this.clock.see(stamp);
    const taken = merge(this.cells, incoming);
    if (!taken.length) return;
    for (const path of taken) {
      if (fromTab) this.unsent.add(path);
      else this.unsent.delete(path);
    }
    this.show();
    this.save();
  }

  /** Incoming changes wait while something is being edited, so nothing moves under your hands */
  private waiting: ReturnType<typeof setInterval> | undefined;
  private busyHere() {
    return Boolean(
      document.querySelector("dialog[open]") ||
        document.documentElement.dataset.dragging ||
        (Date.now() - typedAt < TYPING_MS && document.activeElement?.matches("input, textarea"))
    );
  }

  private show() {
    if (this.cells.get(GONE)?.[0]) {
      this.close();
      void dropRoom(this.key);
      this.options.onGone();
      return;
    }
    if (this.busyHere()) {
      this.waiting ??= setInterval(() => {
        if (!this.busyHere()) this.show();
      }, 300);
      return;
    }
    clearInterval(this.waiting);
    this.waiting = undefined;
    this.edited(this.options.current() ?? this.known);
    const before = this.known;
    const trip = toTrip(this.cells, before);
    if (trip === before) return;
    if (this.options.isOut(before, trip)) {
      this.close();
      // Nothing kept, or joining again later would take them out again
      void dropRoom(this.key);
      this.options.onOut();
      return;
    }
    this.known = trip;
    this.options.onTrip(trip, before);
  }

  private soon(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.sync(), ms);
  }

  sync = async () => {
    if (!this.ready || (this.closed && !this.leaving)) return;
    if (this.busy) {
      this.again = true;
      return;
    }
    this.busy = true;
    clearTimeout(this.timer);
    const sent = [...this.unsent].map((path): [string, Cell] => [path, this.cells.get(path)!]);
    try {
      const answer = await exchange(this.key, { epoch: this.epoch, since: this.rev, cells: sent });
      if (this.closed || this.leaving) return;
      const moved = answer.epoch !== this.epoch;
      for (const [path, cell] of sent) if (this.cells.get(path)?.[1] === cell[1]) this.unsent.delete(path);
      if (moved && this.epoch) {
        // The server lost its copy, so it gets this one whole
        for (const path of this.cells.keys()) this.unsent.add(path);
        this.photos.clear();
        this.again = true;
      }
      this.epoch = answer.epoch;
      this.rev = answer.rev;
      this.fails = 0;
      if (!this.leaving) {
        this.take(answer.cells);
        this.say("live");
        if (this.listeningAs !== null && !this.stream) this.listen(this.listeningAs);
        void this.sendPhotos();
      }
      this.save();
    } catch {
      this.say("offline");
      this.fails += 1;
      if (!this.leaving) this.soon(Math.min(60_000, 1500 * 2 ** this.fails) * (0.75 + Math.random() / 2));
    } finally {
      this.busy = false;
      if (this.again) {
        this.again = false;
        this.soon(0);
      }
    }
  };

  private say(status: RoomStatus) {
    if (this.closed) return;
    if (status === "offline") this.online = [];
    this.status = status;
    this.options.onStatus(status, this.online);
  }

  /** Hears about changes as they happen. Only the trip on screen does. */
  listen(memberId: string) {
    if (this.stream && this.listeningAs === memberId) return;
    this.stream?.close();
    this.listeningAs = memberId;
    if (this.closed || typeof EventSource === "undefined") return;
    const stream = new EventSource(`${API()}/${this.key}/events?as=${encodeURIComponent(memberId)}`);
    this.stream = stream;
    stream.onmessage = (event) => {
      if (this.closed || this.stream !== stream) return;
      const news = JSON.parse(event.data) as { epoch: string | null; rev: number; online: string[] };
      this.online = news.online;
      this.options.onStatus(this.status, this.status === "live" ? this.online : []);
      if (this.status !== "live" || news.rev !== this.rev || news.epoch !== this.epoch) this.soon(0);
    };
    stream.onerror = () => {
      if (this.closed || this.stream !== stream) return;
      const wasLive = this.status === "live";
      this.say("offline");
      if (stream.readyState === EventSource.CLOSED) this.stream = null;
      // Preserve exponential backoff when already offline or mid-retry
      if (wasLive && !this.busy && this.fails === 0) this.soon(1500);
    };
  }

  hush() {
    this.stream?.close();
    this.stream = null;
    this.listeningAs = null;
  }

  private save() {
    this.dirty = true;
    if (this.saving) return;
    this.saving = true;
    this.saveLoop = (async () => {
      while (this.dirty) {
        this.dirty = false;
        if (this.closed && !this.leaving) break;
        await saveRoom({
          key: this.key, epoch: this.epoch, rev: this.rev, cells: [...this.cells],
          unsent: [...this.unsent], photos: [...this.photos], ...(this.leaving ? { leaving: true } : {}),
        });
      }
      this.saving = false;
      this.saveLoop = null;
    })();
  }

  private async sendPhotos() {
    const trip = this.known;
    const all: ImageAttachment[] = [
      ...trip.items.flatMap(stopPhotos),
      ...trip.savedPlaces.flatMap((p) => p.attachments ?? []),
      ...trip.details.flights.flatMap((f) => f.attachments ?? []),
      ...(trip.details.bookingScreenshots ?? []),
      ...trip.details.links.flatMap((l) => l.cover ?? []),
    ];
    for (const photo of all) {
      if (this.closed) return;
      if (this.photos.has(photo.id) || this.sendingPhotos.has(photo.id)) continue;
      this.sendingPhotos.add(photo.id);
      try {
        const data = photo.localDataUrl ?? (await peekTripImage(trip.id, photo.id));
        if (this.closed) return;
        // Someone else's photo, not opened here yet — retry on a later sync
        if (!data) continue;
        const sent = await fetch(`${API()}/${this.key}/photos/${encodeURIComponent(photo.id)}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ data }),
        }).then((res) => res.ok || res.status === 400 || res.status === 413, () => false);
        if (this.closed) return;
        if (!sent) return;
        this.photos.add(photo.id);
        this.save();
      } finally {
        this.sendingPhotos.delete(photo.id);
      }
    }
  }

  private async persistLeave(last: Trip, deleteForAll: boolean) {
    const changes = changesBetween(this.known, last, this.cells);
    this.known = last;
    if (changes.size) {
      apply(this.cells, changes, this.clock.tick());
      for (const path of changes.keys()) this.unsent.add(path);
    }
    if (deleteForAll) {
      apply(this.cells, new Map([[GONE, 1]]), this.clock.tick());
      this.unsent.add(GONE);
    }
    this.closed = true;
    if (this.saveLoop) await this.saveLoop;
    await saveRoom({
      key: this.key,
      epoch: this.epoch,
      rev: this.rev,
      cells: [...this.cells],
      unsent: [...this.unsent],
      photos: [...this.photos],
      leaving: true,
    });
    await finishLeaving();
  }

  /** Stops here and tells the others, now or the next time there's a connection. */
  leave(last: Trip, deleteForAll: boolean) {
    if (this.leaving) return;
    this.leaving = true;
    clearTimeout(this.timer);
    clearInterval(this.waiting);
    this.stream?.close();
    this.stream = null;
    this.tabs?.close();
    if (!this.ready) {
      // Wait for start() to hydrate saved cells/unsent/epoch/rev/clock before persisting leave
      void this.started.then(() => this.persistLeave(last, deleteForAll));
      return;
    }
    void this.persistLeave(last, deleteForAll);
  }

  close() {
    this.closed = true;
    clearTimeout(this.timer);
    clearInterval(this.waiting);
    this.stream?.close();
    this.stream = null;
    this.tabs?.close();
  }
}

/** Tells the others about trips left while offline. */
export async function finishLeaving() {
  for (const room of await allRooms()) {
    if (!room.leaving) continue;
    const cells: Cells = new Map(room.cells);
    try {
      await exchange(room.key, {
        epoch: room.epoch,
        since: room.rev,
        cells: room.unsent.map((path) => [path, cells.get(path)]),
      });
      await dropRoom(room.key);
    } catch {
      // Next time
    }
  }
}

export async function fetchRoomPhoto(key: string, imageId: string): Promise<string | null> {
  // The trip can arrive a moment before its photo does
  for (const wait of [0, 1500, 4000, 10_000]) {
    if (wait) await new Promise((done) => setTimeout(done, wait));
    try {
      const res = await fetch(`${API()}/${key}/photos/${encodeURIComponent(imageId)}`);
      if (res.ok) return ((await res.json()) as { data: string }).data;
    } catch {
      return null;
    }
  }
  return null;
}
