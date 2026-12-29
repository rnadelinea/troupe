import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Problem, fail, same } from "./rules.mjs";

// The files this server may write, all inside data/. Everything else is only read.
const FILES = {
  facts: "place-facts.json",
  overlay: "place-overlay.json",
  /** Not shown in the app: what the server couldn't verify, and facts that stopped being true */
  review: "place-review.json",
};
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const read = (file) => {
  try {
    return readFileSync(file, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
};

/**
 * Changes are all or nothing: the new files go into a journal first, and a journal found later is finished.
 * A lock file makes several server processes take turns, and each turn starts from what is on disk.
 */
export function openStore(dir, { keep = 60, now = () => new Date(), onWrite = () => {}, cancelled = () => false } = {}) {
  const home = join(dir, ".guide-mcp");
  const history = join(home, "history");
  const temp = join(home, "tmp");
  const lock = join(home, "lock");
  const journal = join(home, "journal.json");
  const path = (doc) => join(dir, FILES[doc]);

  function put(file, text) {
    const draft = join(temp, `${process.pid}-${Math.random().toString(36).slice(2)}`);
    const handle = openSync(draft, "wx");
    try {
      writeFileSync(handle, text);
      fsyncSync(handle);
    } finally {
      closeSync(handle);
    }
    // Windows refuses while a virus scanner or an editor has the file open
    for (let tries = 0; ; tries++) {
      try {
        renameSync(draft, file);
        return onWrite(file);
      } catch (error) {
        if (tries > 40 || !["EPERM", "EBUSY", "EACCES"].includes(error.code)) throw error;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
      }
    }
  }
  function load(doc) {
    const text = read(path(doc));
    if (text == null) return { version: 1, places: {} };
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      fail(`data/${FILES[doc]} isn't valid JSON, perhaps after a merge conflict. Fix it by hand first. Nothing was changed.`);
    }
    if (data?.version !== 1 || !data.places || typeof data.places !== "object") fail(`data/${FILES[doc]} has an unknown layout. Nothing was changed.`);
    return data;
  }
  const print = (data) => {
    const places = Object.fromEntries(Object.entries(data.places).sort(([a], [b]) => (a < b ? -1 : 1)));
    return JSON.stringify({ ...data, places }, null, 1) + "\n";
  };
  function finish() {
    const text = read(journal);
    if (text == null) return;
    const { files, entry, drop } = JSON.parse(text);
    for (const [doc, content] of Object.entries(files)) put(path(doc), content);
    if (entry) put(join(history, entry.id + ".json"), JSON.stringify(entry));
    if (drop) rmSync(join(history, drop + ".json"), { force: true });
    rmSync(journal, { force: true });
    for (const old of ids().slice(0, -keep)) rmSync(join(history, old + ".json"), { force: true });
  }
  const ids = () => (existsSync(history) ? readdirSync(history) : []).filter((f) => /^\d{15}\.json$/.test(f)).map((f) => f.slice(0, -5)).sort();

  const alive = (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch (error) {
      return error.code === "EPERM";
    }
  };
  function checkCancelled() {
    if (cancelled()) fail("Cancelled. Nothing was saved.");
  }
  async function acquire() {
    const token = `${process.pid} ${Math.random().toString(36).slice(2)}`;
    for (const start = Date.now(); Date.now() - start < 20000; await pause(20 + Math.random() * 40)) {
      checkCancelled();
      try {
        writeFileSync(lock, token, { flag: "wx" });
        return token;
      } catch (error) {
        if (!["EEXIST", "EPERM", "EACCES", "EBUSY"].includes(error.code)) throw error;
      }
      try {
        // Left behind by a process that died. A turn takes milliseconds, so a minute-old lock is dead too.
        const held = readFileSync(lock, "utf8");
        const age = Date.now() - statSync(lock).mtimeMs;
        if ((held ? alive(parseInt(held)) : age < 2000) && age < 60000) continue;
        if (readFileSync(lock, "utf8") === held) renameSync(lock, join(temp, "dead-" + Math.random().toString(36).slice(2)));
      } catch {
        // someone else got there first
      }
    }
    throw new Problem("Another copy of this server is busy with the guide's files. Try again in a moment.");
  }
  let queue = Promise.resolve();
  function turn(work) {
    const task = queue.then(async () => {
      for (const folder of [history, temp]) mkdirSync(folder, { recursive: true });
      if (!existsSync(join(home, ".gitignore"))) writeFileSync(join(home, ".gitignore"), "*\n");
      const token = await acquire();
      try {
        checkCancelled();
        finish();
        for (const f of readdirSync(temp)) rmSync(join(temp, f), { force: true });
        return work(() => read(lock) === token || fail("Lost the turn to another copy of this server. Try again."));
      } finally {
        if (read(lock) === token) rmSync(lock, { force: true });
      }
    });
    queue = task.catch(() => {});
    return task;
  }
  const everything = () => Object.fromEntries(Object.keys(FILES).map((doc) => [doc, load(doc)]));
  function commit(files, rest, mine) {
    checkCancelled();
    mine();
    put(journal, JSON.stringify({ files, ...rest }));
    finish();
  }

  return {
    /** What is on disk now. */
    view: () => turn(() => everything()),
    /** Edits a copy, then saves it all at once. A dry run stops before saving. */
    change: (about, edit, dry = false) =>
      turn((mine) => {
        const before = everything();
        const after = structuredClone(before);
        const result = edit(after);
        const changes = [];
        const files = {};
        for (const doc of Object.keys(FILES)) {
          const keys = new Set([...Object.keys(before[doc].places), ...Object.keys(after[doc].places)]);
          const changed = [...keys].filter((k) => !same(before[doc].places[k], after[doc].places[k]));
          if (!changed.length) continue;
          files[doc] = print(after[doc]);
          for (const id of changed) changes.push({ doc, id, before: before[doc].places[id] ?? null, after: after[doc].places[id] ?? null });
        }
        if (dry || !changes.length) return result;
        const id = String(Math.max(now().getTime(), Number(ids().at(-1) ?? 0) + 1)).padStart(15, "0");
        commit(files, { entry: { id, at: now().toISOString(), ...about, changes } }, mine);
        return result;
      }),
    history: () => turn(() => ids().reverse().map((id) => JSON.parse(readFileSync(join(history, id + ".json"), "utf8")))),
    undo: () =>
      turn((mine) => {
        const id = ids().at(-1);
        if (!id) return null;
        const entry = JSON.parse(readFileSync(join(history, id + ".json"), "utf8"));
        const docs = everything();
        for (const c of entry.changes) {
          if (!same(docs[c.doc].places[c.id] ?? null, c.after)) {
            fail(`data/${FILES[c.doc]} was changed outside this server since then ("${c.id}"), so undoing could lose that. Use git instead.`);
          }
          if (c.before) docs[c.doc].places[c.id] = c.before;
          else delete docs[c.doc].places[c.id];
        }
        const files = Object.fromEntries([...new Set(entry.changes.map((c) => c.doc))].map((doc) => [doc, print(docs[doc])]));
        commit(files, { drop: id }, mine);
        return entry;
      }),
  };
}
