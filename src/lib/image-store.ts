import { deleteDoc, doc, getDoc, setDoc } from "firebase/firestore";
import { deleteCloudPhoto, getCloudPhoto, putCloudPhoto } from "@/lib/cloud-storage";
import { getFirestoreDb } from "@/lib/firebase";
import type { ImageAttachment, Trip } from "@/types/trip";

const IDB_NAME = "troupe_images_v1";
const IDB_STORE = "images";
const MAX_STORED_DATAURL_CHARS = 420_000;

/** The photos seen last. The rest are read from this device again, so a long trip doesn't fill a
 * phone's memory. */
const KEPT_IN_MEMORY = 60;
const memoryCache = new Map<string, string>();
function remember(key: string, dataUrl: string) {
  memoryCache.delete(key);
  memoryCache.set(key, dataUrl);
  if (memoryCache.size > KEPT_IN_MEMORY) memoryCache.delete(memoryCache.keys().next().value!);
}

/** Photos being fetched, so several cards showing one share the request */
const fetching = new Map<string, Promise<string | null>>();
/** Photos that weren't there, and when to look again. Each look costs a request. */
const missing = new Map<string, number>();
/** How long adding a photo waits for the database */
const UPLOAD_WAIT_MS = 8000;
const LOOK_AGAIN_MS = 20_000;
const GONE_MS = 10 * 60_000;

function cacheKey(tripId: string, imageId: string): string {
  return `${tripId}::${imageId}`;
}

let opened: Promise<IDBDatabase | null> | null = null;
function openImageDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  opened ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => {
        // iOS drops open databases in the background, so the next use opens it again
        req.result.onclose = () => { opened = null; };
        resolve(req.result);
      };
      req.onerror = () => { opened = null; resolve(null); };
    } catch {
      opened = null;
      resolve(null);
    }
  });
  return opened;
}

async function idbGet(key: string): Promise<string | null> {
  const db = await openImageDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(typeof req.result === "string" ? req.result : null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/** True once it's safely stored */
async function idbSet(key: string, dataUrl: string): Promise<boolean> {
  const db = await openImageDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(dataUrl, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = tx.onabort = () => resolve(false);
    } catch {
      opened = null;
      resolve(false);
    }
  });
}

async function idbDelete(key: string): Promise<void> {
  const db = await openImageDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(objectUrl);
      reject(err);
    };
    img.src = objectUrl;
  });
}

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx < 0) return dataUrl.length;
  const base64Len = dataUrl.length - commaIdx - 1;
  return Math.round((base64Len * 3) / 4);
}

/**
 * Compresses an image file client-side via <canvas> into WebP (or JPEG fallback)
 * sized cleanly for Firestore's free Spark tier (sharp for QR codes & PNRs,
 * typically 40–180 KB, always under 420 KB).
 */
export async function compressImageFile(
  file: File,
  opts?: { maxDimension?: number; initialQuality?: number }
): Promise<{
  dataUrl: string;
  mimeType: "image/webp" | "image/jpeg";
  width: number;
  height: number;
  sizeBytes: number;
}> {
  const img = await loadImageElement(file);
  const srcW = img.naturalWidth || img.width || 1;
  const srcH = img.naturalHeight || img.height || 1;
  const maxDim = opts?.maxDimension ?? 1280;

  let scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  let quality = opts?.initialQuality ?? 0.82;
  let mimeType: "image/webp" | "image/jpeg" = "image/webp";
  let dataUrl = "";
  let width = Math.max(1, Math.round(srcW * scale));
  let height = Math.max(1, Math.round(srcH * scale));

  for (let attempt = 0; attempt < 5; attempt++) {
    width = Math.max(1, Math.round(srcW * scale));
    height = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    dataUrl = canvas.toDataURL("image/webp", quality);
    if (dataUrl.startsWith("data:image/webp")) {
      mimeType = "image/webp";
    } else {
      dataUrl = canvas.toDataURL("image/jpeg", quality);
      mimeType = "image/jpeg";
    }

    if (dataUrl.length <= MAX_STORED_DATAURL_CHARS) {
      break;
    }

    // Step down quality & dimensions until comfortably under Firestore doc cap
    quality = Math.max(0.45, quality - 0.14);
    scale = scale * 0.78;
  }

  const sizeBytes = estimateDataUrlBytes(dataUrl);
  return { dataUrl, mimeType, width, height, sizeBytes };
}

export async function uploadTripImage(params: {
  tripId: string;
  firebaseUid: string | null;
  file: File;
  label?: string;
  uploadedBy: string;
}): Promise<ImageAttachment> {
  const compressed = await compressImageFile(params.file);
  const id = `img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const now = new Date().toISOString();
  const cleanLabel =
    (params.label?.trim() ||
      params.file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim() ||
      "Photo").slice(0, 120);

  const key = cacheKey(params.tripId, id);
  remember(key, compressed.dataUrl);
  const stored = await idbSet(key, compressed.dataUrl);

  const db = getFirestoreDb();
  const cloud = Boolean(params.firebaseUid) &&
    (await putCloudPhoto(params.tripId, id, compressed.dataUrl));
  if (db && params.firebaseUid && !cloud) {
    try {
      const saved = setDoc(doc(db, "trips", params.tripId, "images", id), {
        id,
        tripId: params.tripId,
        label: cleanLabel,
        dataUrl: compressed.dataUrl,
        mimeType: compressed.mimeType,
        width: compressed.width,
        height: compressed.height,
        sizeBytes: compressed.sizeBytes,
        uploadedBy: params.uploadedBy,
        uploadedByUid: params.firebaseUid,
        uploadedAt: now,
      });
      // Without a connection this only settles once there is one. The photo is already on this device.
      await Promise.race([saved, new Promise((done) => setTimeout(done, UPLOAD_WAIT_MS))]);
    } catch {
      // Offline / local fallback: IndexedDB + memoryCache still serve the image
    }
  }

  return {
    id,
    label: cleanLabel,
    mimeType: compressed.mimeType,
    width: compressed.width,
    height: compressed.height,
    sizeBytes: compressed.sizeBytes,
    uploadedBy: params.uploadedBy,
    uploadedAt: now,
    ...(cloud ? { cloud: true as const } : {}),
    // Only when there's nowhere better: photos inside the trip soon fill its storage
    ...(stored ? {} : { localDataUrl: compressed.dataUrl }),
  };
}

/** Stores a photo that arrived inside a trip file, under the id it already has. */
export async function storeImportedImage(
  tripId: string,
  firebaseUid: string | null,
  attachment: ImageAttachment,
  dataUrl: string
): Promise<void> {
  const key = cacheKey(tripId, attachment.id);
  remember(key, dataUrl);
  missing.delete(key);
  const stored = await idbSet(key, dataUrl);
  const db = getFirestoreDb();
  if (firebaseUid && (await putCloudPhoto(tripId, attachment.id, dataUrl))) {
    attachment.cloud = true;
  } else if (db && firebaseUid) {
    const { id, label, mimeType, width, height, sizeBytes, uploadedBy, uploadedAt } = attachment;
    await setDoc(doc(db, "trips", tripId, "images", id), {
      id, tripId, label, dataUrl, mimeType, width, height, sizeBytes,
      uploadedBy, uploadedByUid: firebaseUid, uploadedAt,
    });
  } else if (!stored) {
    attachment.localDataUrl = dataUrl;
  }
}

/** Where a shared trip's photos come from when they aren't on this device yet */
const sources = new Map<string, (imageId: string) => Promise<string | null>>();
export const setImageSource = (tripId: string, source: (imageId: string) => Promise<string | null>) =>
  sources.set(tripId, source);

/** Moves photos that older versions kept inside the trip into their own storage. */
export async function movePhotosOut(trip: Trip): Promise<Trip> {
  if (!JSON.stringify(trip).includes('"localDataUrl"')) return trip;
  const waiting: Array<Promise<boolean>> = [];
  const without = JSON.parse(JSON.stringify(trip, function (key, value) {
    if (key !== "localDataUrl" || typeof value !== "string") return value;
    waiting.push(idbSet(cacheKey(trip.id, (this as ImageAttachment).id), value));
    return undefined;
  })) as Trip;
  return (await Promise.all(waiting)).every(Boolean) ? without : trip;
}

/** Only if it's on this device */
export async function peekTripImage(tripId: string, imageId: string): Promise<string | null> {
  const key = cacheKey(tripId, imageId);
  return memoryCache.get(key) ?? (await idbGet(key));
}

export async function getTripImageDataUrl(
  tripId: string,
  imageId: string,
  localDataUrl?: string,
  cloud?: boolean,
  retry = false
): Promise<string | null> {
  if (localDataUrl) return localDataUrl;

  const key = cacheKey(tripId, imageId);
  if (retry) missing.delete(key);
  const mem = memoryCache.get(key);
  if (mem) {
    remember(key, mem);
    return mem;
  }

  let lookup = fetching.get(key);
  if (!lookup) {
    lookup = findImage(tripId, imageId, key, cloud).finally(() => fetching.delete(key));
    fetching.set(key, lookup);
  }
  return lookup;
}

async function findImage(tripId: string, imageId: string, key: string, cloud?: boolean): Promise<string | null> {
  const cached = await idbGet(key);
  if (cached) {
    remember(key, cached);
    return cached;
  }
  if ((missing.get(key) ?? 0) > Date.now()) return null;

  const found = await fetchImage(tripId, imageId, cloud);
  if (found.dataUrl) {
    missing.delete(key);
    remember(key, found.dataUrl);
    void idbSet(key, found.dataUrl);
  } else {
    missing.set(key, Date.now() + (found.gone ? GONE_MS : LOOK_AGAIN_MS));
  }
  return found.dataUrl;
}

async function fetchImage(
  tripId: string,
  imageId: string,
  cloud?: boolean
): Promise<{ dataUrl: string | null; gone: boolean }> {
  const shared = await sources.get(tripId)?.(imageId);
  if (shared) return { dataUrl: shared, gone: false };
  if (cloud) return getCloudPhoto(tripId, imageId);

  const db = getFirestoreDb();
  if (db) {
    try {
      const snap = await getDoc(doc(db, "trips", tripId, "images", imageId));
      const dataUrl = snap.data()?.dataUrl;
      if (typeof dataUrl === "string") return { dataUrl, gone: false };
    } catch {
      // ignore read error when offline
    }
  }
  return { dataUrl: null, gone: false };
}

export async function deleteTripImage(
  tripId: string,
  imageId: string,
  cloud?: boolean
): Promise<void> {
  const key = cacheKey(tripId, imageId);
  memoryCache.delete(key);
  void idbDelete(key);
  if (cloud) return deleteCloudPhoto(tripId, imageId);

  const db = getFirestoreDb();
  if (!db) return;

  try {
    await deleteDoc(doc(db, "trips", tripId, "images", imageId));
  } catch {
    // ignore if already deleted or offline
  }
}

export interface InternetPhotoCandidate {
  id: string;
  title: string;
  thumbUrl: string;
  fullUrl: string;
  source: "Wikipedia" | "Wikimedia Commons";
}

/**
 * $0, CORS-enabled internet photo search powered by Wikipedia PageImages +
 * Wikimedia Commons. No API key or paid billing required.
 */
export async function searchInternetPhotosClient(
  rawQuery: string,
  city?: string
): Promise<InternetPhotoCandidate[]> {
  const q = rawQuery.trim();
  if (!q) return [];

  const searchTerm =
    city && !q.toLowerCase().includes(city.toLowerCase())
      ? `${q} ${city}`
      : q;

  const candidates: InternetPhotoCandidate[] = [];
  const seenUrls = new Set<string>();

  const pushCandidate = (c: InternetPhotoCandidate) => {
    const key = c.thumbUrl.toLowerCase();
    if (seenUrls.has(key)) return;
    if (/\.(svg|pdf|tif|tiff|ogv|webm)(\?|$)/i.test(c.fullUrl)) return;
    seenUrls.add(key);
    candidates.push(c);
  };

  // 1. Wikipedia PageImages (clean curated lead photos for landmarks, dishes, cities)
  try {
    const wikiUrl = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
      searchTerm
    )}&gsrlimit=6&prop=pageimages&piprop=thumbnail&pithumbsize=900&format=json&origin=*`;
    const res = await fetch(wikiUrl);
    if (res.ok) {
      const json = (await res.json()) as {
        query?: {
          pages?: Record<
            string,
            {
              pageid: number;
              title: string;
              index?: number;
              thumbnail?: { source: string; width: number; height: number };
            }
          >;
        };
      };
      const pages = Object.values(json.query?.pages ?? []).sort(
        (a, b) => (a.index ?? 99) - (b.index ?? 99)
      );
      for (const page of pages) {
        if (page.thumbnail?.source) {
          pushCandidate({
            id: `wiki-${page.pageid}`,
            title: page.title,
            thumbUrl: page.thumbnail.source,
            fullUrl: page.thumbnail.source,
            source: "Wikipedia",
          });
        }
      }
    }
  } catch {
    // fallback to Commons below
  }

  // 2. Wikimedia Commons image search (fills remaining slots with travel/food/architecture photos)
  if (candidates.length < 6) {
    try {
      const commonsUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(
        searchTerm
      )}&gsrlimit=8&prop=imageinfo&iiprop=url|mime&iiurlwidth=900&format=json&origin=*`;
      const res = await fetch(commonsUrl);
      if (res.ok) {
        const json = (await res.json()) as {
          query?: {
            pages?: Record<
              string,
              {
                pageid: number;
                title: string;
                index?: number;
                imageinfo?: Array<{
                  thumburl?: string;
                  url?: string;
                  mime?: string;
                }>;
              }
            >;
          };
        };
        const pages = Object.values(json.query?.pages ?? []).sort(
          (a, b) => (a.index ?? 99) - (b.index ?? 99)
        );
        for (const page of pages) {
          const info = page.imageinfo?.[0];
          if (!info?.mime?.startsWith("image/")) continue;
          if (info.mime.includes("svg") || info.mime.includes("tiff")) continue;
          const url = info.thumburl || info.url;
          if (!url) continue;
          pushCandidate({
            id: `commons-${page.pageid}`,
            title: page.title
              .replace(/^File:/i, "")
              .replace(/\.[^.]+$/, "")
              .replace(/[_-]+/g, " "),
            thumbUrl: url,
            fullUrl: url,
            source: "Wikimedia Commons",
          });
        }
      }
    } catch {
      // ignore offline error
    }
  }

  return candidates.slice(0, 6);
}

/**
 * Downloads a selected internet photo, compresses it client-side, and stores it
 * in the trip's Firestore images subcollection + offline IndexedDB cache.
 */
export async function importInternetPhotoToTrip(params: {
  tripId: string;
  firebaseUid: string | null;
  imageUrl: string;
  label: string;
  uploadedBy: string;
}): Promise<ImageAttachment> {
  const res = await fetch(params.imageUrl, { mode: "cors" });
  if (!res.ok) throw new Error("Failed to fetch remote photo");
  const blob = await res.blob();
  const file = new File([blob], `${params.label || "photo"}.jpg`, {
    type: blob.type || "image/jpeg",
  });
  return uploadTripImage({
    tripId: params.tripId,
    firebaseUid: params.firebaseUid,
    file,
    label: params.label,
    uploadedBy: params.uploadedBy,
  });
}
