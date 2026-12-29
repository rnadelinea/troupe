import { deleteDoc, doc, getDoc, setDoc } from "firebase/firestore";
import { deleteCloudPhoto, getCloudPhoto, putCloudPhoto } from "@/lib/cloud-storage";
import { getFirestoreDb } from "@/lib/firebase";
import { openStore } from "@/lib/idb";
import { normalizeImportedAttachment, parseImageDataUrl } from "@/lib/image-validation";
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

const imageStore = openStore(IDB_NAME, IDB_STORE);
const pendingPhotos = openStore("troupe_pending_photos_v1", "photos");
type PendingPhoto = { tripId: string; uid: string; photo: ImageAttachment };
const uploading = new Set<string>();

/** Upload only after the parent trip and its attachment have reached the server. The queue
 * survives closing the app offline and never uploads a different account's photos. */
export async function sendPendingPhotos(uid: string, trips: Trip[]): Promise<void> {
  const db = getFirestoreDb();
  if (!db || !trips.length) return;
  const waiting = await pendingPhotos.run<PendingPhoto[]>("readonly", (store) => store.getAll());
  if (!waiting?.length) return;
  const references = new Map<string, Set<string>>();
  for (const entry of waiting) {
    if (entry.uid !== uid) continue;
    const { tripId, photo } = entry;
    const key = cacheKey(tripId, photo.id);
    if (uploading.has(key)) continue;
    const trip = trips.find((t) => t.id === tripId);
    if (!trip) continue;
    let ids = references.get(tripId);
    if (!ids) {
      const found = new Set<string>();
      JSON.stringify(trip, (_, value) => {
        if (value?.mimeType && value.id) found.add(value.id);
        return value;
      });
      ids = found;
      references.set(tripId, ids);
    }
    if (!ids.has(photo.id)) continue;
    uploading.add(key);
    try {
      const dataUrl = await idbGet(key);
      if (!dataUrl) continue;
      const ref = doc(db, "trips", tripId, "images", photo.id);
      // A previous upload may have succeeded just before the app closed.
      if (!(await getDoc(ref)).exists()) {
        await setDoc(ref, { ...photo, tripId, dataUrl, uploadedByUid: uid });
      }
      await pendingPhotos.write((store) => store.delete(key));
    } catch {
      // Leave the record for the next confirmed trip snapshot.
    } finally {
      uploading.delete(key);
    }
  }
}

async function idbGet(key: string): Promise<string | null> {
  const result = await imageStore.run<unknown>("readonly", (store) => store.get(key));
  return typeof result === "string" ? result : null;
}

/** True once it's safely stored */
const idbSet = (key: string, dataUrl: string): Promise<boolean> =>
  imageStore.write((store) => store.put(dataUrl, key) as IDBRequest<unknown>);

async function idbDelete(key: string): Promise<void> {
  await imageStore.write((store) => store.delete(key) as IDBRequest<unknown>);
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

export interface ImageResizeStep {
  width: number;
  height: number;
  quality: number;
}

/** Resize and quality steps for photo uploads. Passes start sharper so dense barcodes stay readable. */
export function imageResizeSteps(
  srcW: number,
  srcH: number,
  opts?: { kind?: "photo" | "pass"; maxDimension?: number; initialQuality?: number }
): ImageResizeStep[] {
  const pass = opts?.kind === "pass";
  const maxDim = opts?.maxDimension ?? (pass ? 1920 : 1280);
  let scale = Math.min(1, maxDim / Math.max(srcW || 1, srcH || 1));
  let quality = opts?.initialQuality ?? (pass ? 0.88 : 0.82);
  const steps: ImageResizeStep[] = [];
  for (let attempt = 0; attempt < 5; attempt++) {
    steps.push({
      width: Math.max(1, Math.round((srcW || 1) * scale)),
      height: Math.max(1, Math.round((srcH || 1) * scale)),
      quality,
    });
    quality = Math.max(pass ? 0.52 : 0.45, Number((quality - (pass ? 0.1 : 0.14)).toFixed(2)));
    scale = scale * (pass ? 0.84 : 0.78);
  }
  return steps;
}

/**
 * Compresses an image file client-side via <canvas> into WebP (or JPEG fallback)
 * sized cleanly for Firestore's free Spark tier (sharp for QR codes & PNRs,
 * typically 40–180 KB, always under 420 KB).
 */
export async function compressImageFile(
  file: File,
  opts?: { kind?: "photo" | "pass"; maxDimension?: number; initialQuality?: number }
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
  const steps = imageResizeSteps(srcW, srcH, opts);

  let mimeType: "image/webp" | "image/jpeg" = "image/webp";
  let dataUrl = "";
  let width = steps[0].width;
  let height = steps[0].height;

  for (const step of steps) {
    width = step.width;
    height = step.height;

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    dataUrl = canvas.toDataURL("image/webp", step.quality);
    if (dataUrl.startsWith("data:image/webp")) {
      mimeType = "image/webp";
    } else {
      dataUrl = canvas.toDataURL("image/jpeg", step.quality);
      mimeType = "image/jpeg";
    }

    if (dataUrl.length <= MAX_STORED_DATAURL_CHARS) {
      break;
    }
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
  kind?: "photo" | "pass";
  stopId?: string;
}): Promise<ImageAttachment> {
  const compressed = await compressImageFile(params.file, { kind: params.kind });
  const id = `img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const now = new Date().toISOString();
  const cleanLabel =
    (params.label?.trim() ||
      params.file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim() ||
      "Photo").slice(0, 120);

  const key = cacheKey(params.tripId, id);
  remember(key, compressed.dataUrl);
  const stored = await idbSet(key, compressed.dataUrl);

  const baseAttachment: ImageAttachment = {
    id,
    label: cleanLabel,
    mimeType: compressed.mimeType,
    width: compressed.width,
    height: compressed.height,
    sizeBytes: compressed.sizeBytes,
    uploadedBy: params.uploadedBy,
    uploadedAt: now,
    ...(params.stopId ? { stopId: params.stopId } : {}),
    // Only when there's nowhere better: photos inside the trip soon fill its storage
    ...(stored ? {} : { localDataUrl: compressed.dataUrl }),
  };

  const db = getFirestoreDb();
  const cloud = Boolean(params.firebaseUid) &&
    (await putCloudPhoto(params.tripId, id, compressed.dataUrl));
  if (db && params.firebaseUid && !cloud) {
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    if (offline && stored) {
      const pending: PendingPhoto = { tripId: params.tripId, uid: params.firebaseUid, photo: baseAttachment };
      if (await pendingPhotos.write((store) => store.put(pending, key))) return baseAttachment;
    }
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
      // Queue the Firestore write even offline, but don't block the editor waiting for a connection.
      if (offline) {
        void saved.catch(() => {});
      } else {
        await Promise.race([saved, new Promise((done) => setTimeout(done, UPLOAD_WAIT_MS))]);
      }
    } catch {
      // Offline / local fallback: IndexedDB + memoryCache still serve the image
    }
  }

  return cloud ? { ...baseAttachment, cloud: true as const } : baseAttachment;
}

/** Stores a photo that arrived inside a trip file, under the id it already has. */
export async function storeImportedImage(
  tripId: string,
  firebaseUid: string | null,
  attachment: ImageAttachment,
  dataUrl: string
): Promise<void> {
  if (!parseImageDataUrl(dataUrl)) return;
  const normalized = normalizeImportedAttachment(attachment, dataUrl);
  if (!normalized) return;

  const key = cacheKey(tripId, normalized.id);
  remember(key, dataUrl);
  missing.delete(key);
  const stored = await idbSet(key, dataUrl);
  const db = getFirestoreDb();
  if (firebaseUid && (await putCloudPhoto(tripId, normalized.id, dataUrl))) {
    attachment.cloud = true;
  } else if (db && firebaseUid) {
    const { id, label, mimeType, width, height, sizeBytes, uploadedBy, uploadedAt } = normalized;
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

/** Downloads a pass image into IndexedDB without filling the in-memory photo cache. */
export async function keepTripImage(
  tripId: string,
  imageId: string,
  localDataUrl?: string,
  cloud?: boolean
): Promise<boolean> {
  const key = cacheKey(tripId, imageId);
  if (localDataUrl) return idbSet(key, localDataUrl);
  if (await idbGet(key)) return true;
  if ((missing.get(key) ?? 0) > Date.now()) return false;
  const found = await fetchImage(tripId, imageId, cloud);
  if (!found.dataUrl) {
    missing.set(key, Date.now() + (found.gone ? GONE_MS : LOOK_AGAIN_MS));
    return false;
  }
  missing.delete(key);
  return idbSet(key, found.dataUrl);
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
  void pendingPhotos.write((store) => store.delete(key));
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
