import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { MAX_DATA_URL_CHARS, normalizeImportedAttachment, parseImageDataUrl } from "@/lib/image-validation";
import type { ImageAttachment, Trip } from "@/types/trip";

const uploads = new Map<string, Record<string, unknown>>();
Object.assign(globalThis, { photoUploads: uploads });
const fake = (code: string) => ({ url: "data:text/javascript," + encodeURIComponent(code), shortCircuit: true });
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@/lib/firebase") return fake("export const getFirestoreDb = () => ({}); export const getFirebaseAuth = () => null;");
    if (specifier === "firebase/firestore") return fake(`
      export const doc = (_, ...parts) => parts.join("/");
      export const getDoc = async (path) => ({ exists: () => globalThis.photoUploads.has(path) });
      export const setDoc = async (path, data) => { globalThis.photoUploads.set(path, data); };
      export const deleteDoc = async (path) => { globalThis.photoUploads.delete(path); };
    `);
    return next(specifier, context);
  },
});
const { putCloudPhoto } = await import("@/lib/cloud-storage");
const { peekTripImage, sendPendingPhotos, storeImportedImage, uploadTripImage } = await import("@/lib/image-store");

function installImageMocks() {
  const data = new Map<string, string>();
  const pending = new Map<string, string>();
  const fakeIndexedDB = {
    open(name: string) {
      const images = name === "troupe_images_v1" ? data : pending;
      const req: Record<string, unknown> = {};
      queueMicrotask(() => {
        req.result = {
          objectStoreNames: { contains: () => true },
          createObjectStore() {},
          onclose: null,
          onversionchange: null,
          close() {},
          transaction() {
            const tx: Record<string, unknown> = {
              objectStore() {
                return {
                  getAll() {
                    const r: Record<string, unknown> = {};
                    queueMicrotask(() => {
                      r.result = [...images.values()];
                      (r.onsuccess as (() => void) | undefined)?.();
                      (tx.oncomplete as (() => void) | undefined)?.();
                    });
                    return r;
                  },
                  get(key: string) {
                    const r: Record<string, unknown> = {};
                    queueMicrotask(() => {
                      r.result = images.get(key);
                      (r.onsuccess as (() => void) | undefined)?.();
                      (tx.oncomplete as (() => void) | undefined)?.();
                    });
                    return r;
                  },
                  put(value: string, key: string) {
                    const r: Record<string, unknown> = {};
                    queueMicrotask(() => {
                      images.set(key, value);
                      (r.onsuccess as (() => void) | undefined)?.();
                      (tx.oncomplete as (() => void) | undefined)?.();
                    });
                    return r;
                  },
                  delete(key: string) {
                    const r: Record<string, unknown> = {};
                    queueMicrotask(() => {
                      images.delete(key);
                      (r.onsuccess as (() => void) | undefined)?.();
                      (tx.oncomplete as (() => void) | undefined)?.();
                    });
                    return r;
                  },
                };
              },
            };
            return tx;
          },
        };
        (req.onupgradeneeded as (() => void) | undefined)?.();
        (req.onsuccess as (() => void) | undefined)?.();
      });
      return req;
    },
  };
  Object.defineProperty(globalThis, "indexedDB", { configurable: true, writable: true, value: fakeIndexedDB });
  return { images: data, pending };
}

const makeAttachment = (id = "img-valid"): ImageAttachment => ({
  id,
  label: "Ticket",
  mimeType: "image/webp",
  width: 100,
  height: 100,
  sizeBytes: 4,
  uploadedBy: "u1",
  uploadedAt: "2026-01-01T00:00:00.000Z",
});

const { images, pending } = installImageMocks();

test("storeImportedImage rejects SVG, oversized data URLs, and invalid IDs without caching", async () => {
  images.clear();
  const origFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    return new Response("{}", { status: 200 });
  }) as typeof fetch;

  try {
    // SVG rejected
    const svg = "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=";
    await storeImportedImage("trip-1", "uid-1", makeAttachment("img-svg"), svg);
    assert.equal(await peekTripImage("trip-1", "img-svg"), null);
    assert.equal(images.has("trip-1::img-svg"), false);

    // Oversized data URL rejected
    const oversized = "data:image/webp;base64," + "A".repeat(MAX_DATA_URL_CHARS);
    await storeImportedImage("trip-1", "uid-1", makeAttachment("img-big"), oversized);
    assert.equal(await peekTripImage("trip-1", "img-big"), null);
    assert.equal(images.has("trip-1::img-big"), false);

    // Bad ID rejected
    await storeImportedImage("trip-1", "uid-1", makeAttachment("../bad/id"), "data:image/webp;base64,AAAA");
    assert.equal(await peekTripImage("trip-1", "../bad/id"), null);
    assert.equal(images.size, 0);
    assert.equal(fetchCalls, 0);

    // Uppercase scheme/MIME/base64 and malformed padding rejected
    for (const [id, dataUrl] of [
      ["img-upper-scheme", "DATA:image/webp;base64,AAAA"],
      ["img-upper-mime", "data:IMAGE/WEBP;base64,AAAA"],
      ["img-upper-b64", "data:image/webp;BASE64,AAAA"],
      ["img-bad-pad-1", "data:image/webp;base64,AA="],
      ["img-bad-pad-2", "data:image/webp;base64,AAAA=="],
    ] as const) {
      assert.equal(parseImageDataUrl(dataUrl), null, id);
      await storeImportedImage("trip-1", "uid-1", makeAttachment(id), dataUrl);
      assert.equal(await peekTripImage("trip-1", id), null, id);
      assert.equal(images.has(`trip-1::${id}`), false, id);
    }
    assert.equal(fetchCalls, 0);

    // Extended-year uploadedAt falls back to a standard 4-digit ISO year
    for (const badDate of ["-002027-01-01", "+010000-01-01"]) {
      const normalized = normalizeImportedAttachment({ ...makeAttachment("img-date"), uploadedAt: badDate }, "data:image/webp;base64,AA==");
      assert.ok(normalized);
      assert.match(normalized.uploadedAt, /^\d{4}-\d{2}-\d{2}T/);
    }

    // Valid image IS stored
    await storeImportedImage("trip-1", null, makeAttachment("img-ok"), "data:image/webp;base64,AAAA");
    assert.equal(await peekTripImage("trip-1", "img-ok"), "data:image/webp;base64,AAAA");
    assert.equal(images.get("trip-1::img-ok"), "data:image/webp;base64,AAAA");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("offline photos return immediately and wait for their own account and a confirmed attachment", async () => {
  images.clear();
  const origNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const origFetch = globalThis.fetch;
  const origDoc = globalThis.document;
  const origImage = globalThis.Image;
  const origCreateObjUrl = URL.createObjectURL;
  const origRevokeObjUrl = URL.revokeObjectURL;

  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    return new Response("{}", { status: 200 });
  }) as typeof fetch;

  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { onLine: false },
  });
  URL.createObjectURL = () => "blob:mock";
  URL.revokeObjectURL = () => {};
  globalThis.Image = class MockImage {
    naturalWidth = 100;
    naturalHeight = 80;
    onload: (() => void) | null = null;
    onerror: ((err: unknown) => void) | null = null;
    set src(_: string) {
      queueMicrotask(() => this.onload?.());
    }
  } as unknown as typeof Image;
  globalThis.document = {
    createElement() {
      return {
        width: 0,
        height: 0,
        getContext: () => ({ fillStyle: "", fillRect() {}, drawImage() {} }),
        toDataURL: () => "data:image/webp;base64,AAAA",
      };
    },
  } as unknown as Document;

  try {
    assert.equal(await putCloudPhoto("trip-off", "img-1", "data:image/webp;base64,AAAA"), false);
    assert.equal(fetchCalls, 0);

    const start = Date.now();
    const attachment = await uploadTripImage({
      tripId: "trip-off",
      firebaseUid: "uid-1",
      file: new File(["abc"], "boarding-pass.png", { type: "image/png" }),
      uploadedBy: "u1",
    });
    assert.ok(Date.now() - start < 500, "offline upload should return immediately without waiting");
    assert.equal(fetchCalls, 0);
    assert.equal(attachment.cloud, undefined);
    assert.equal(attachment.localDataUrl, undefined, "stored in IDB so localDataUrl is omitted");
    assert.equal(images.get(`trip-off::${attachment.id}`), "data:image/webp;base64,AAAA");
    assert.equal(pending.size, 1);
    assert.equal(uploads.size, 0);
    const trip = { id: "trip-off", items: [{ attachments: [attachment] }] } as unknown as Trip;
    await sendPendingPhotos("someone-else", [trip]);
    await sendPendingPhotos("uid-1", [{ ...trip, items: [] }]);
    assert.equal(uploads.size, 0);
    await sendPendingPhotos("uid-1", [trip]);
    const saved = uploads.get(`trips/trip-off/images/${attachment.id}`);
    assert.equal(saved?.dataUrl, "data:image/webp;base64,AAAA");
    assert.equal(saved?.uploadedByUid, "uid-1");
    assert.equal(pending.size, 0);
  } finally {
    globalThis.fetch = origFetch;
    globalThis.document = origDoc;
    globalThis.Image = origImage;
    URL.createObjectURL = origCreateObjUrl;
    URL.revokeObjectURL = origRevokeObjUrl;
    if (origNavigator) Object.defineProperty(globalThis, "navigator", origNavigator);
  }
});
