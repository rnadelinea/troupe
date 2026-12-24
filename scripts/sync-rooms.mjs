// Keeps shared trips in step. Phones hold their own full copy and send small changes here;
// for each cell the newest change wins, so the order they arrive in doesn't matter.
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const KEY = /^[A-Z2-7]{26}$/;
const STAMP = /^[0-9a-z]{9}-[\w-]{1,24}$/;
const PHOTO = /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/;
/** Set when someone deletes the trip for everyone */
const GONE = "gone";
const MAX_BODY = 8 * 1024 * 1024;
const MAX_PHOTO = 700 * 1024;
const MAX_CELLS = 60_000;
const MAX_ROOMS = 500;
const MAX_PHOTOS = 1000;

export function createSync(dir) {
  mkdirSync(join(dir, "photos"), { recursive: true });
  const rooms = new Map();
  const hash = (text) => createHash("sha256").update(text).digest("hex").slice(0, 40);
  const fileOf = (key) => join(dir, hash(key) + ".json");

  function open(key) {
    let room = rooms.get(key);
    if (room) return room;
    room = { epoch: null, rev: 0, cells: new Map(), listeners: new Map(), timer: null };
    try {
      const saved = JSON.parse(readFileSync(fileOf(key), "utf8"));
      Object.assign(room, { epoch: saved.epoch, rev: saved.rev, cells: new Map(saved.cells) });
    } catch (error) {
      // A damaged file is set aside, never written over. Phones send their copies again.
      if (error.code !== "ENOENT") {
        try { renameSync(fileOf(key), fileOf(key) + ".damaged-" + Date.now()); } catch {}
      }
    }
    rooms.set(key, room);
    if (isGone(room) && room.cells.size > 1) empty(key, room);
    return room;
  }

  /** A guessed key opens an empty room, which isn't worth remembering. */
  const forget = (key, room) => {
    if (!room.epoch && !room.listeners.size && !room.timer) rooms.delete(key);
  };

  const isGone = (room) => Boolean(room.cells.get(GONE)?.[0]);
  /** Drops everything but the mark, which is how phones that were away find out. */
  function empty(key, room) {
    room.cells = new Map([[GONE, room.cells.get(GONE)]]);
    for (const name of readdirSync(join(dir, "photos"))) {
      if (name.startsWith(hash(key))) rmSync(join(dir, "photos", name), { force: true });
    }
    saveSoon(key, room);
  }

  function save(key, room) {
    room.timer = null;
    const file = fileOf(key);
    writeFileSync(file + ".new", JSON.stringify({ epoch: room.epoch, rev: room.rev, cells: [...room.cells] }));
    renameSync(file + ".new", file);
  }
  const saveSoon = (key, room) => {
    room.timer ??= setTimeout(() => {
      try { save(key, room); } catch (error) { console.error("Couldn’t save a trip:", error.message); }
    }, 150);
  };
  const close = () => {
    for (const [key, room] of rooms) {
      if (room.timer) { clearTimeout(room.timer); save(key, room); }
      for (const res of room.listeners.keys()) res.end();
    }
  };

  const news = (room) => JSON.stringify({
    epoch: room.epoch,
    rev: room.rev,
    online: [...new Set(room.listeners.values())].filter(Boolean),
  });
  const tell = (room) => {
    const text = `data: ${news(room)}\n\n`;
    for (const res of room.listeners.keys()) res.write(text);
  };

  const reply = (res, status, body) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    res.end(JSON.stringify(body));
  };
  async function read(req, limit) {
    const parts = [];
    let size = 0;
    for await (const part of req) {
      size += part.length;
      if (size > limit) throw Object.assign(new Error("Too large"), { status: 413 });
      parts.push(part);
    }
    return Buffer.concat(parts).toString("utf8");
  }

  function exchange(key, body) {
    const room = open(key);
    const entries = Array.isArray(body.cells) ? body.cells : [];
    if (entries.length && !room.epoch) {
      if (readdirSync(dir).filter((name) => name.endsWith(".json")).length >= MAX_ROOMS) {
        throw Object.assign(new Error("Full"), { status: 507 });
      }
      room.epoch = randomUUID();
    }
    const fresh = [];
    for (const entry of entries) {
      const [path, cell] = Array.isArray(entry) ? entry : [];
      if (typeof path !== "string" || !path || path.length > 400 || !Array.isArray(cell) || cell.length !== 2 ||
        typeof cell[1] !== "string" || !STAMP.test(cell[1])) {
        throw Object.assign(new Error("Not a change"), { status: 400 });
      }
      const mine = room.cells.get(path);
      if (!isGone(room) && (!mine || mine[1] < cell[1])) fresh.push([path, cell]);
    }
    if (room.cells.size + fresh.length > MAX_CELLS) throw Object.assign(new Error("Too large"), { status: 413 });
    if (fresh.length) {
      room.rev += 1;
      for (const [path, [value, stamp]] of fresh) room.cells.set(path, [value, stamp, room.rev]);
      if (isGone(room)) empty(key, room);
      else saveSoon(key, room);
      tell(room);
    }
    // A phone that last spoke to an older copy of this room gets everything
    const since = body.epoch === room.epoch && Number.isFinite(body.since) ? body.since : 0;
    const sent = new Map(entries);
    const cells = [];
    for (const [path, [value, stamp, rev]] of room.cells) {
      if (rev > since && sent.get(path)?.[1] !== stamp) cells.push([path, [value, stamp]]);
    }
    forget(key, room);
    return { epoch: room.epoch, rev: room.rev, cells };
  }

  function listen(key, req, res, member) {
    const room = open(key);
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", "X-Accel-Buffering": "no" });
    room.listeners.set(res, member);
    tell(room);
    const beat = setInterval(() => res.write(": still here\n\n"), 20_000);
    req.on("close", () => {
      clearInterval(beat);
      room.listeners.delete(res);
      tell(room);
      forget(key, room);
    });
  }

  /** Answers /api/sync requests. False means it's for something else. */
  async function handle(req, res) {
    // An address like "//" can't be read, and an error here would stop the server
    const url = URL.parse(req.url, "http://localhost");
    if (!url) return reply(res, 400, {}), true;
    if (url.pathname !== "/api/sync" && !url.pathname.startsWith("/api/sync/")) return false;
    try {
      const [key, kind, id] = url.pathname.slice("/api/sync/".length).split("/");
      if (!key) return reply(res, 200, { ok: true }), true;
      if (!KEY.test(key)) return reply(res, 404, {}), true;
      if (!kind && req.method === "POST") {
        // Other sites can't send this type without asking first
        if (!/^application\/json\b/.test(req.headers["content-type"] ?? "")) return reply(res, 415, {}), true;
        let body;
        try { body = JSON.parse(await read(req, MAX_BODY)); } catch (error) {
          throw error.status ? error : Object.assign(error, { status: 400 });
        }
        return reply(res, 200, exchange(key, body ?? {})), true;
      }
      if (kind === "events" && req.method === "GET") {
        return listen(key, req, res, (url.searchParams.get("as") ?? "").slice(0, 80)), true;
      }
      if (kind === "photos" && id) {
        const room = open(key);
        forget(key, room);
        if (!room.epoch || isGone(room)) return reply(res, 404, {}), true;
        const file = join(dir, "photos", hash(key) + "-" + hash(id));
        if (req.method === "GET") {
          const data = await readFile(file, "utf8").catch(() => null);
          return data ? reply(res, 200, { data }) : reply(res, 404, {}), true;
        }
        if (req.method === "PUT") {
          const { data } = JSON.parse(await read(req, MAX_PHOTO));
          if (typeof data !== "string" || !PHOTO.test(data)) return reply(res, 400, {}), true;
          const mine = readdirSync(join(dir, "photos")).filter((name) => name.startsWith(hash(key))).length;
          if (mine >= MAX_PHOTOS) return reply(res, 507, {}), true;
          await writeFile(file, data);
          return reply(res, 200, {}), true;
        }
      }
      return reply(res, 405, {}), true;
    } catch (error) {
      if (!res.headersSent) reply(res, error.status ?? 500, { error: error.status ? error.message : "Something went wrong" });
      else res.destroy();
      return true;
    }
  }

  return { handle, close };
}
