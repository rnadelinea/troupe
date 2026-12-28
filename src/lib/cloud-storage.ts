import { getFirebaseAuth } from "@/lib/firebase";

/** The storage Worker in cloudflare/. Photos stay in Firestore when this isn't set. */
const STORAGE_URL = (process.env.NEXT_PUBLIC_STORAGE_URL ?? "").replace(/\/+$/, "");

/** Null when storage is off or nobody is signed in. */
async function cloudFetch(path: string, init: RequestInit = {}): Promise<Response | null> {
  const user = STORAGE_URL ? getFirebaseAuth()?.currentUser : null;
  if (!user) return null;
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${await user.getIdToken()}`);
  return fetch(`${STORAGE_URL}/v1/${path}`, { ...init, headers });
}

const photoPath = (tripId: string, imageId: string) =>
  `trips/${encodeURIComponent(tripId)}/images/${encodeURIComponent(imageId)}`;

/** False when it wasn't stored, such as when the free space is used up. */
export async function putCloudPhoto(tripId: string, imageId: string, dataUrl: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
  try {
    const blob = await (await fetch(dataUrl)).blob();
    const res = await cloudFetch(photoPath(tripId, imageId), {
      method: "PUT",
      headers: { "Content-Type": blob.type },
      body: blob,
      signal: AbortSignal.timeout(10_000),
    });
    return res?.ok ?? false;
  } catch {
    return false;
  }
}

/** `gone` when asking again wouldn't help: it isn't there, or isn't theirs to see. */
export async function getCloudPhoto(
  tripId: string,
  imageId: string
): Promise<{ dataUrl: string | null; gone: boolean }> {
  try {
    const res = await cloudFetch(photoPath(tripId, imageId), { signal: AbortSignal.timeout(30_000) });
    if (!res?.ok) return { dataUrl: null, gone: res?.status === 404 || res?.status === 403 };
    const blob = await res.blob();
    const dataUrl = await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
    return { dataUrl, gone: false };
  } catch {
    return { dataUrl: null, gone: false };
  }
}

export async function deleteCloudPhoto(tripId: string, imageId: string): Promise<void> {
  await cloudFetch(photoPath(tripId, imageId), { method: "DELETE" }).catch(() => null);
}

/** Has to run while the trip still exists, because that's how the Worker knows who's in it. */
export async function deleteCloudTrip(tripId: string): Promise<void> {
  const response = await cloudFetch(`trips/${encodeURIComponent(tripId)}`, {
    method: "DELETE",
    signal: AbortSignal.timeout(8000),
  });
  if (response && !response.ok && response.status !== 404) throw new Error("Couldn’t delete trip photos");
}

export interface ReelLookup {
  url: string;
  caption: string;
  /** As a data: URL */
  cover?: string;
}

/** A video's caption, cover and full link. Null when it couldn't be looked up. */
export async function lookUpReel(url: string): Promise<ReelLookup | null> {
  try {
    const res = await cloudFetch(`reel?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(8000) });
    if (!res?.ok) return null;
    const found = (await res.json()) as { url?: unknown; caption?: unknown; cover?: unknown };
    return typeof found.url === "string" && typeof found.caption === "string"
      ? {
          url: found.url,
          caption: found.caption,
          ...(typeof found.cover === "string" && found.cover.startsWith("data:image/") ? { cover: found.cover } : {}),
        }
      : null;
  } catch {
    return null;
  }
}
