"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { Download } from "@/components/icons";
import { normalizeDestinationToken, resolveCityMeta } from "@/lib/city-catalog";
import { photoUrl } from "@/lib/photo-url";
import { ModalSheet } from "./ModalSheet";

interface Asset {
  path: string;
  version: string;
  country: string;
  /** Only downloaded for trips that go there */
  city?: string;
  bytes: number;
}
interface Pack { files: Asset[] }
const base = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/+$/, "");
/** What a downloaded photo is kept under. It stays the same wherever the photo came from, so older downloads still work */
const url = (file: Asset) => base + "/" + file.path + "?v=" + file.version;
const size = (bytes: number) => (bytes / 1e6).toFixed(1) + " MB";
const total = (files: Asset[]) => files.reduce((n, file) => n + file.bytes, 0);
const metadata = base + "/__trip_media__";
async function storedPaths(store: Cache) {
  const keys = await store.keys();
  return new Set(keys.map(key => key.url.slice(location.origin.length)).filter(path => path !== metadata));
}
const Media = createContext({
  paths: new Map<string, string>(),
  cache: "",
  manage: () => {},
});
const DownloadStatus = createContext("Not downloaded");
export const useTripMedia = () => useContext(Media);

/** Photos load as they come into view, unless there is no connection or the phone is saving data */
export const canLoad = () =>
  typeof navigator !== "undefined" &&
  navigator.onLine &&
  !(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;

/** A guide photo: the downloaded copy, or else the one online */
export function usePhoto(path?: string | null) {
  const { paths } = useTripMedia();
  const local = useLocalMedia(path);
  return path && (paths.has(path) ? local : canLoad() ? path : undefined);
}

function useLocalMedia(path?: string | null) {
  const { paths, cache } = useTripMedia();
  const key = path && paths.get(path);
  const [local, setLocal] = useState<{ key: string; src: string }>();
  useEffect(() => {
    if (!key) return;
    let alive = true;
    let src = "";
    void caches.open(cache).then(store => store.match(key)).then(response => response?.blob())
      .then(blob => {
        if (!alive || !blob) return;
        src = URL.createObjectURL(blob);
        setLocal({ key, src });
      }).catch(() => {});
    return () => {
      alive = false;
      if (src) URL.revokeObjectURL(src);
    };
  }, [cache, key]);
  return key && local?.key === key ? local.src : undefined;
}

export function TripDownloadRow() {
  const { manage } = useTripMedia();
  const status = useContext(DownloadStatus);
  return (
    <button type="button" onClick={manage} className="flex min-h-12 w-full items-center gap-2 text-left" aria-haspopup="dialog">
      <Download width={18} height={18} aria-hidden="true" /> Trip downloads
      <span className="ml-auto text-sm text-muted">{status}</span>
      <ChevronRight size={16} className="text-muted" aria-hidden="true" />
    </button>
  );
}

export function TripMedia({ id, title, cities, children }: {
  id: string; title: string; cities: string[]; children: ReactNode;
}) {
  const cache = "troupe-pack-v1:" + base + ":" + id;
  const [index, setIndex] = useState<Asset[]>([]);
  const [pack, setPack] = useState<Pack>();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [reload, setReload] = useState(0);
  const [stored, setStored] = useState(new Set<string>());
  const partial = stored.size > (pack?.files.length ?? 0);
  const controller = useRef<AbortController | null>(null);
  const running = progress !== null;

  useEffect(() => {
    let alive = true;
    async function load() {
      try {
        const store = await caches.open(cache);
        const saved: Pack | undefined = await (await store.match(metadata))?.json();
        const keys = await storedPaths(store);
        if (!alive) return;
        const files = saved?.files.filter(f => keys.has(url(f))) ?? [];
        setStored(keys);
        if (saved) setPack({ files });
        const res = await fetch(base + "/media-index.json", { cache: "no-cache", priority: "low" });
        if (!res.ok) throw new Error();
        const data: Asset[] = await res.json();
        if (!alive) return;
        setIndex(data);
      } catch {
        if (alive) setError("Downloads unavailable. Check your connection and browser storage.");
      }
    }
    void load();
    return () => { alive = false; controller.current?.abort(); };
  }, [cache, reload]);

  const files = useMemo(() => {
    const countries = new Set(cities.map(city => resolveCityMeta(city)?.country));
    const visited = new Set(cities.map(normalizeDestinationToken));
    return index.filter(file => countries.has(file.country) &&
      (!file.city || visited.has(normalizeDestinationToken(file.city))));
  }, [cities, index]);
  const active = useMemo(() => new Set(pack?.files.map(url)), [pack]);
  const current = files.length > 0 && active.size === files.length && files.every(f => active.has(url(f)));
  const changed = pack && files.length > 0 && !current;
  const paths = useMemo(() => {
    const map = new Map<string, string>();
    for (const file of pack?.files ?? []) map.set(photoUrl(file.path), url(file));
    return map;
  }, [pack]);
  function dismiss() {
    setOpen(false);
  }
  const media = useMemo(
    () => ({ paths, cache, manage: () => setOpen(true) }),
    [paths, cache]
  );

  async function download(next: Pack) {
    if (controller.current) return;
    const task = new AbortController();
    controller.current = task;
    const { signal } = task;
    let workers: Promise<void>[] = [];
    setError("");
    setProgress(0);
    try {
      const store = await caches.open(cache);
      const existing = await storedPaths(store);
      const queue = next.files.filter(f => !existing.has(url(f)));
      const bytes = total(queue);
      const storage = await navigator.storage?.estimate?.().catch(() => null);
      if (storage?.quota && storage.quota - (storage.usage ?? 0) < bytes) {
        throw new DOMException("Storage full", "QuotaExceededError");
      }
      let done = 0;
      async function worker() {
        while (queue.length) {
          signal.throwIfAborted();
          const file = queue.shift()!;
          const options: RequestInit = { signal, cache: "no-store" };
          const response = await fetch(photoUrl(file.path) + "?v=" + file.version, options);
          if (response.status !== 200 || response.redirected) throw new Error();
          const blob = await response.blob();
          if (blob.size !== file.bytes || !blob.type.startsWith("image/")) {
            throw new Error();
          }
          signal.throwIfAborted();
          await store.put(url(file), new Response(blob));
          done += file.bytes;
          setProgress(done / bytes);
        }
      }
      // A pack is mostly small photos, so waiting on each one is slower than sending it
      workers = Array.from({ length: 10 }, worker);
      await Promise.all(workers);
      signal.throwIfAborted();
      // Switch only after every file is available. A failed upgrade leaves the old pack usable.
      await store.put(metadata, Response.json(next));
      setPack(next);
      setStored(new Set(next.files.map(url)));
      const keep = new Set([metadata, ...next.files.map(url)].map(path => new URL(path, location.origin).href));
      await Promise.all((await store.keys()).filter(key => !keep.has(key.url)).map(key => store.delete(key)));
      dismiss();
    } catch (e) {
      if (!signal.aborted) {
        setError(e instanceof DOMException && e.name === "QuotaExceededError"
          ? "Not enough space. Free some storage or choose a smaller download."
          : "Download interrupted. Retry to resume.");
      }
      task.abort();
      await Promise.allSettled(workers);
      await caches.open(cache).then(storedPaths).then(setStored).catch(() => {});
    } finally {
      if (controller.current === task) controller.current = null;
      setProgress(null);
    }
  }

  async function remove() {
    try {
      await caches.delete(cache);
      setPack(undefined);
      setStored(new Set());
      setError("");
      dismiss();
    } catch { setError("Couldn’t remove this download. Please try again."); }
  }

  const status = running ? Math.round(progress * 100) + "%" : changed ? "Update available" :
    pack ? "Photos" : partial ? "Resume" : "Not downloaded";
  return (
    <Media.Provider value={media}>
      <DownloadStatus.Provider value={status}>{children}</DownloadStatus.Provider>
      <ModalSheet open={open} title="Trip downloads" subtitle={title} onClose={dismiss}
        footer={files.length > 0 && (
          <div className="grid w-full gap-2">
            {running ? (
              <button className="secondary" type="button" onClick={() => controller.current?.abort()}>Cancel download</button>
            ) : !current && (
              <button className="primary" type="button" onClick={() => void download({ files })}>
                {partial ? "Resume" : pack ? "Update" : "Download"} · {size(total(files.filter(f => !stored.has(url(f)))))}
              </button>
            )}
            {!pack && !running && <button type="button" className="min-h-11 text-accent" onClick={dismiss}>Not now</button>}
          </div>
        )}>
        <div className="space-y-3">
          {files.length > 0 && (
            <div className="slip">
              <div className="flex min-h-14 w-full items-center gap-2">
                Photos
                <span className="ml-auto text-sm tabular-nums text-muted">{size(total(files))}</span>
              </div>
            </div>
          )}
          {running && <div role="status" className="text-sm text-muted">
            <progress className="w-full accent-accent" value={progress} max={1} />
            Saving to this device · {status}
          </div>}
          {error ? <p role="alert" className="text-sm text-warning">{error}{" "}
            {!index.length && <button type="button" onClick={() => { setError(""); setReload(n => n + 1); }}>Retry</button>}
          </p> : !files.length ? <p className="text-muted">{index.length ? "No local media for these destinations yet." : "Loading…"}</p>
            : <p className="text-sm text-muted">{pack ? "On this device" : "Saved on this phone, so they work without internet."}</p>}
          {(pack || partial) && !running && <button type="button" className="min-h-11 text-danger" onClick={() => void remove()}>
            Remove downloads from this device
          </button>}
        </div>
      </ModalSheet>
    </Media.Provider>
  );
}
