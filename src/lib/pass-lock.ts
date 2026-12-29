import { openStore } from "@/lib/idb";
import { MAX_MODULE_SIDE, MAX_PASS_CODE_BYTES, base64ToBytes, bytesToBase64 } from "@/lib/pass-code";
import type { PassLock, SavedPassCode, SealedPassPayload, Trip } from "@/types/trip";

export const PASS_LOCK_ITERATIONS = 600_000 as const;
export const MIN_PASSPHRASE_LENGTH = 10;
const CHECK_TEXT = "troupe-pass-lock-v1";
const CHANNEL_NAME = "troupe_pass_lock_v1";
const KEY_DB = "troupe_pass_keys_v1";
const KEY_STORE = "keys";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function isCryptoAvailable(): boolean {
  return (
    typeof globalThis.crypto?.subtle?.deriveKey === "function" &&
    typeof globalThis.crypto?.getRandomValues === "function"
  );
}

export function normalizePassphrase(raw: string): string {
  return raw.normalize("NFKC").trim();
}

function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(length));
  globalThis.crypto.getRandomValues(out);
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(new ArrayBuffer(bytes.byteLength));
  copy.set(bytes);
  return copy.buffer;
}

function toBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function lockAad(lockId: string): ArrayBuffer {
  return toArrayBuffer(encoder.encode(`lock:${lockId}`));
}

function codeAad(lockId: string, codeId: string, format: string): ArrayBuffer {
  return toArrayBuffer(encoder.encode(`pass:${lockId}:${codeId}:${format}`));
}

// ---------------------------------------------------------------- Binary payload packing

export function packPassPlaintext(
  code: Pick<SavedPassCode, "data" | "modules" | "width" | "height">
): Uint8Array<ArrayBuffer> {
  const rawData = base64ToBytes(code.data);
  const rawModules = base64ToBytes(code.modules);
  if (rawData.length === 0 || rawData.length > MAX_PASS_CODE_BYTES) {
    throw new Error("Pass data out of bounds");
  }
  if (
    !Number.isInteger(code.width) || !Number.isInteger(code.height) ||
    code.width < 1 || code.height < 1 ||
    code.width > MAX_MODULE_SIDE || code.height > MAX_MODULE_SIDE
  ) {
    throw new Error("Pass dimensions out of bounds");
  }
  const expectedModules = Math.ceil((code.width * code.height) / 8);
  if (rawModules.length !== expectedModules) {
    throw new Error("Pass module length mismatch");
  }
  const buf = new ArrayBuffer(6 + rawData.length + rawModules.length);
  const view = new DataView(buf);
  view.setUint16(0, rawData.length, false);
  view.setUint16(2, code.width, false);
  view.setUint16(4, code.height, false);
  const out = new Uint8Array(buf);
  out.set(rawData, 6);
  out.set(rawModules, 6 + rawData.length);
  return out;
}

export function unpackPassPlaintext(
  bytes: Uint8Array
): Pick<SavedPassCode, "data" | "modules" | "width" | "height"> {
  if (bytes.length < 7) throw new Error("Truncated pass payload");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dataLen = view.getUint16(0, false);
  const width = view.getUint16(2, false);
  const height = view.getUint16(4, false);
  if (dataLen === 0 || dataLen > MAX_PASS_CODE_BYTES) throw new Error("Invalid pass data length");
  if (width < 1 || height < 1 || width > MAX_MODULE_SIDE || height > MAX_MODULE_SIDE) {
    throw new Error("Invalid pass dimensions");
  }
  const expectedModules = Math.ceil((width * height) / 8);
  if (bytes.length !== 6 + dataLen + expectedModules) {
    throw new Error("Corrupted pass payload length");
  }
  const rawData = bytes.subarray(6, 6 + dataLen);
  const rawModules = bytes.subarray(6 + dataLen);
  return {
    data: bytesToBase64(rawData),
    modules: bytesToBase64(rawModules),
    width,
    height,
  };
}

// ---------------------------------------------------------------- Key derivation & AES-256-GCM

export async function derivePassKey(
  passphrase: string,
  saltB64: string,
  iterations: number
): Promise<CryptoKey> {
  if (!isCryptoAvailable()) throw new Error("Web Crypto unavailable");
  if (iterations !== PASS_LOCK_ITERATIONS) {
    throw new Error("Unsupported pass lock iterations");
  }
  const normalized = normalizePassphrase(passphrase);
  const salt = base64ToBytes(saltB64);
  if (salt.length !== 16) throw new Error("Invalid pass lock salt");

  const baseKey = await globalThis.crypto.subtle.importKey(
    "raw",
    toArrayBuffer(encoder.encode(normalized)),
    "PBKDF2",
    false,
    ["deriveKey"]
  );

  return globalThis.crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: toArrayBuffer(salt),
      iterations: PASS_LOCK_ITERATIONS,
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function createPassLock(
  passphrase: string
): Promise<{ passLock: PassLock; key: CryptoKey }> {
  const normalized = normalizePassphrase(passphrase);
  if (normalized.length < MIN_PASSPHRASE_LENGTH) {
    throw new Error("Passphrase must be at least 10 characters");
  }
  const id = toBase64Url(randomBytes(16));
  const saltBytes = randomBytes(16);
  const ivBytes = randomBytes(12);
  const salt = bytesToBase64(saltBytes);
  const iv = bytesToBase64(ivBytes);
  const key = await derivePassKey(normalized, salt, PASS_LOCK_ITERATIONS);
  const checkBuf = await globalThis.crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv: toArrayBuffer(ivBytes),
      additionalData: lockAad(id),
    },
    key,
    toArrayBuffer(encoder.encode(CHECK_TEXT))
  );
  return {
    passLock: {
      v: 1,
      id,
      salt,
      iterations: PASS_LOCK_ITERATIONS,
      iv,
      check: bytesToBase64(new Uint8Array(checkBuf)),
    },
    key,
  };
}

export async function unlockPassLock(
  passphrase: string,
  passLock: PassLock
): Promise<CryptoKey | null> {
  if (!passLock || passLock.v !== 1 || passLock.iterations !== PASS_LOCK_ITERATIONS) {
    return null;
  }
  let key: CryptoKey;
  try {
    key = await derivePassKey(passphrase, passLock.salt, passLock.iterations);
  } catch {
    return null;
  }
  try {
    const ivBytes = base64ToBytes(passLock.iv);
    const checkBytes = base64ToBytes(passLock.check);
    if (ivBytes.length !== 12 || checkBytes.length < 16) return null;
    const plain = await globalThis.crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: toArrayBuffer(ivBytes),
        additionalData: lockAad(passLock.id),
      },
      key,
      toArrayBuffer(checkBytes)
    );
    return decoder.decode(new Uint8Array(plain)) === CHECK_TEXT ? key : null;
  } catch {
    return null;
  }
}

export async function sealPassCode(
  code: SavedPassCode,
  lockId: string,
  key: CryptoKey
): Promise<SavedPassCode> {
  const plaintext = packPassPlaintext(code);
  const ivBytes = randomBytes(12);
  const ctBuf = await globalThis.crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv: toArrayBuffer(ivBytes),
      additionalData: codeAad(lockId, code.id, code.format),
    },
    key,
    toArrayBuffer(plaintext)
  );
  return {
    ...code,
    data: "",
    modules: "",
    width: 0,
    height: 0,
    sealed: {
      v: 1,
      lockId,
      iv: bytesToBase64(ivBytes),
      ct: bytesToBase64(new Uint8Array(ctBuf)),
    },
  };
}

export type UnsealResult =
  | { ok: true; code: SavedPassCode }
  | { ok: false; reason: "wrong_lock" | "damaged" };

export async function unsealPassCode(
  code: SavedPassCode,
  key: CryptoKey
): Promise<UnsealResult> {
  if (!code.sealed) return { ok: true, code };
  const { v, lockId, iv, ct } = code.sealed;
  if (v !== 1 || !lockId || !iv || !ct) return { ok: false, reason: "damaged" };
  try {
    const ivBytes = base64ToBytes(iv);
    const ctBytes = base64ToBytes(ct);
    if (ivBytes.length !== 12 || ctBytes.length < 16) return { ok: false, reason: "damaged" };
    const plain = await globalThis.crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: toArrayBuffer(ivBytes),
        additionalData: codeAad(lockId, code.id, code.format),
      },
      key,
      toArrayBuffer(ctBytes)
    );
    const unpacked = unpackPassPlaintext(new Uint8Array(plain));
    const { sealed: _sealed, ...rest } = code;
    return {
      ok: true,
      code: { ...rest, ...unpacked },
    };
  } catch {
    return { ok: false, reason: "damaged" };
  }
}

// ---------------------------------------------------------------- Key cache (keyed by lockId alone) & cross-tab sync

const keyStore = openStore(KEY_DB, KEY_STORE);
const memoryKeys = new Map<string, CryptoKey>();
/** In-flight lockIds protected from pruneUnusedPassKeys until their trip mutation completes */
const protectedLockIds = new Set<string>();
/** Incremented on every forget/clear so stale in-flight IDB reads never repopulate memoryKeys */
let cacheEpoch = 0;
const listeners = new Set<() => void>();

type ChannelMessage =
  | { kind: "forget"; lockIds: string[] }
  | { kind: "clear" }
  | { kind: "unlock"; lockId: string };
let channel: BroadcastChannel | null | undefined;

function getChannel(): BroadcastChannel | null {
  if (channel !== undefined) return channel;
  if (typeof BroadcastChannel === "undefined") {
    channel = null;
    return null;
  }
  try {
    const ch = new BroadcastChannel(CHANNEL_NAME);
    (ch as unknown as { unref?: () => void }).unref?.();
    ch.addEventListener("message", (event: MessageEvent<ChannelMessage>) => {
      const msg = event.data;
      if (!msg || typeof msg !== "object") return;
      if (msg.kind === "forget" && Array.isArray(msg.lockIds)) {
        cacheEpoch++;
        for (const id of msg.lockIds) {
          if (typeof id === "string") memoryKeys.delete(id);
        }
        notifyListeners();
      } else if (msg.kind === "clear") {
        cacheEpoch++;
        memoryKeys.clear();
        notifyListeners();
      } else if (msg.kind === "unlock") {
        notifyListeners();
      }
    });
    channel = ch;
  } catch {
    channel = null;
  }
  return channel;
}

function notifyListeners() {
  for (const fn of listeners) fn();
}

export function subscribePassKeyChanges(onChange: () => void): () => void {
  getChannel();
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
    if (listeners.size === 0 && channel) {
      try {
        channel.close();
      } catch {
        // ignore
      }
      channel = undefined;
    }
  };
}

export function protectLockId(lockId: string) {
  protectedLockIds.add(lockId);
}

export function unprotectLockId(lockId: string) {
  protectedLockIds.delete(lockId);
}

/** Saves the non-extractable key; returns true if persisted in IndexedDB, false if memory-only. */
export async function rememberPassKey(lockId: string, key: CryptoKey): Promise<boolean> {
  memoryKeys.set(lockId, key);
  const persisted = await keyStore.write((store) => store.put(key, lockId) as IDBRequest<unknown>);
  try {
    getChannel()?.postMessage({ kind: "unlock", lockId } satisfies ChannelMessage);
  } catch {
    // ignore closed channel
  }
  notifyListeners();
  return persisted;
}

export async function getPassKey(lockId: string): Promise<CryptoKey | null> {
  const mem = memoryKeys.get(lockId);
  if (mem) return mem;
  const epoch = cacheEpoch;
  const stored = await keyStore.run<unknown>("readonly", (store) => store.get(lockId));
  // Drop stale read if a forget/clear ran while waiting on IndexedDB
  if (epoch !== cacheEpoch) return null;
  if (stored && typeof stored === "object" && "algorithm" in stored) {
    const k = stored as CryptoKey;
    memoryKeys.set(lockId, k);
    return k;
  }
  return null;
}

export async function getCachedPassKeys(lockIds: string[]): Promise<Map<string, CryptoKey>> {
  const out = new Map<string, CryptoKey>();
  for (const id of new Set(lockIds)) {
    if (!id) continue;
    const key = await getPassKey(id);
    if (key) out.set(id, key);
  }
  return out;
}

/** Forgets one or more lockIds from memory and IndexedDB; returns true only if IndexedDB cleared cleanly. */
export async function forgetPassKeys(lockIds: string[], broadcast = true): Promise<boolean> {
  const unique = [...new Set(lockIds.filter(Boolean))];
  if (!unique.length) return true;
  cacheEpoch++;
  for (const id of unique) memoryKeys.delete(id);
  let allDeleted = true;
  for (const id of unique) {
    const ok = await keyStore.write((store) => store.delete(id) as IDBRequest<unknown>);
    if (!ok) allDeleted = false;
  }
  if (broadcast) {
    try {
      getChannel()?.postMessage({ kind: "forget", lockIds: unique } satisfies ChannelMessage);
    } catch {
      // ignore
    }
  }
  notifyListeners();
  return allDeleted;
}

export const forgetPassKey = (lockId: string, broadcast = true) =>
  forgetPassKeys([lockId], broadcast);

export async function clearAllPassKeys(broadcast = true): Promise<boolean> {
  cacheEpoch++;
  memoryKeys.clear();
  const ok = await keyStore.write((store) => store.clear() as IDBRequest<unknown>);
  if (broadcast) {
    try {
      getChannel()?.postMessage({ kind: "clear" } satisfies ChannelMessage);
    } catch {
      // ignore
    }
  }
  notifyListeners();
  return ok;
}

export function referencedLockIds(trips: Trip[]): Set<string> {
  const ids = new Set<string>();
  for (const trip of trips) {
    if (trip.passLock?.id) ids.add(trip.passLock.id);
    for (const c of trip.details?.savedCodes ?? []) {
      if (c.sealed?.lockId) ids.add(c.sealed.lockId);
    }
  }
  return ids;
}

/** Deletes cached keys that no local trip references and that are not currently in-flight. */
export async function pruneUnusedPassKeys(trips: Trip[]): Promise<void> {
  const used = referencedLockIds(trips);
  for (const id of protectedLockIds) used.add(id);
  for (const id of [...memoryKeys.keys()]) {
    if (!used.has(id)) memoryKeys.delete(id);
  }
  const storedKeys = await keyStore.run<IDBValidKey[]>("readonly", (store) => store.getAllKeys());
  if (!storedKeys?.length) return;
  let removedAny = false;
  for (const rawKey of storedKeys) {
    if (typeof rawKey === "string" && !used.has(rawKey)) {
      const ok = await keyStore.write((store) => store.delete(rawKey) as IDBRequest<unknown>);
      if (ok) removedAny = true;
    }
  }
  if (removedAny) notifyListeners();
}

// ---------------------------------------------------------------- Reconciliation (patch-based, never auto-unseals!)

export function isPlainCodePopulated(code: SavedPassCode): boolean {
  return Boolean(code.data || code.modules || code.width || code.height);
}

export interface PassCodeCryptoPatch {
  id: string;
  /** Snapshot used to confirm the ciphertext/plaintext didn't change concurrently */
  expectedData: string;
  expectedLockId?: string;
  expectedCt?: string;
  data: string;
  modules: string;
  width: number;
  height: number;
  sealed?: SealedPassPayload;
}

/**
 * Produces minimal per-code crypto patches so concurrent label/stop/flight edits are never overwritten.
 * IMPORTANT: Never auto-unseals when trip.passLock is missing — an editor removing passLock must never
 * silently trigger other phones to decrypt and re-upload plaintext! Only confirmed Turn off unseals.
 */
export async function reconcilePasses(
  trip: Trip,
  keys: Map<string, CryptoKey>
): Promise<PassCodeCryptoPatch[]> {
  const list = trip.details?.savedCodes;
  if (!list?.length) return [];

  const lock = trip.passLock;
  const activeKey = lock ? keys.get(lock.id) ?? null : null;
  const patches: PassCodeCryptoPatch[] = [];

  for (const code of list) {
    // Strip stray plaintext alongside a sealed payload even when no keys are cached;
    // keep going so an older lock also gets resealed in the same pass if both keys exist.
    const hadStrayPlain = Boolean(code.sealed && isPlainCodePopulated(code));
    if (hadStrayPlain && (!lock || !activeKey || code.sealed!.lockId === lock.id)) {
      patches.push({
        id: code.id,
        expectedData: code.data,
        expectedLockId: code.sealed!.lockId,
        expectedCt: code.sealed!.ct,
        data: "",
        modules: "",
        width: 0,
        height: 0,
        sealed: code.sealed,
      });
      continue;
    }

    if (!lock || !activeKey) continue;

    if (code.sealed) {
      if (code.sealed.lockId === lock.id) continue;
      // Sealed under an older lock whose key is still cached: reseal under the active lock
      const oldKey = keys.get(code.sealed.lockId);
      if (oldKey) {
        try {
          const opened = await unsealPassCode(code, oldKey);
          if (opened.ok) {
            const resealed = await sealPassCode(opened.code, lock.id, activeKey);
            patches.push({
              id: code.id,
              expectedData: code.data,
              expectedLockId: code.sealed.lockId,
              expectedCt: code.sealed.ct,
              data: "",
              modules: "",
              width: 0,
              height: 0,
              sealed: resealed.sealed,
            });
            continue;
          }
        } catch {
          // Fall through: still strip stray plaintext if present
        }
      }
      if (hadStrayPlain) {
        patches.push({
          id: code.id,
          expectedData: code.data,
          expectedLockId: code.sealed.lockId,
          expectedCt: code.sealed.ct,
          data: "",
          modules: "",
          width: 0,
          height: 0,
          sealed: code.sealed,
        });
      }
      continue;
    }

    // Lock is ON, code arrived unencrypted (offline addition or older app version): seal it
    if (isPlainCodePopulated(code)) {
      try {
        const sealed = await sealPassCode(code, lock.id, activeKey);
        patches.push({
          id: code.id,
          expectedData: code.data,
          data: "",
          modules: "",
          width: 0,
          height: 0,
          sealed: sealed.sealed,
        });
      } catch {
        // Leave malformed code untouched so other valid codes still reconcile
      }
    }
  }

  return patches;
}

/** Applies minimal crypto patches onto the current savedCodes array without overwriting label/stop/flight. */
export function applyPassCryptoPatches(
  codes: SavedPassCode[],
  patches: PassCodeCryptoPatch[]
): SavedPassCode[] | null {
  if (!patches.length) return null;
  const byId = new Map(patches.map((p) => [p.id, p]));
  let changed = false;
  const next = codes.map((code) => {
    const patch = byId.get(code.id);
    if (!patch) return code;
    if (
      code.data !== patch.expectedData ||
      code.sealed?.lockId !== patch.expectedLockId ||
      code.sealed?.ct !== patch.expectedCt
    ) {
      return code;
    }
    changed = true;
    const { sealed: _oldSealed, ...rest } = code;
    return {
      ...rest,
      data: patch.data,
      modules: patch.modules,
      width: patch.width,
      height: patch.height,
      ...(patch.sealed ? { sealed: patch.sealed } : {}),
    };
  });
  return changed ? next : null;
}

export function isCodeLocked(code: SavedPassCode, unlockedLockIds: Set<string>): boolean {
  return Boolean(code.sealed && !unlockedLockIds.has(code.sealed.lockId));
}

export function tripLockIds(trip: Trip): string[] {
  const out: string[] = [];
  if (trip.passLock?.id) out.push(trip.passLock.id);
  for (const c of trip.details?.savedCodes ?? []) {
    if (c.sealed?.lockId && !out.includes(c.sealed.lockId)) out.push(c.sealed.lockId);
  }
  return out;
}
