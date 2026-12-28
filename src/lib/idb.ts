export interface StoreHandle {
  run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null>;
  write<T = unknown>(work: (store: IDBObjectStore) => IDBRequest<T>): Promise<boolean>;
  reset(): void;
}

export interface StoreOptions {
  keyPath?: string;
  timeoutMs?: number;
}

/** Opens one IndexedDB object store with a timeout, closed-DB recovery, and version-change handling. */
export function openStore(dbName: string, storeName: string, opts: StoreOptions = {}): StoreHandle {
  const timeoutMs = opts.timeoutMs ?? 3000;
  let opening: Promise<IDBDatabase | null> | null = null;

  const reset = () => {
    opening = null;
  };

  const database = (): Promise<IDBDatabase | null> => {
    if (opening) return opening;
    const attempt = new Promise<IDBDatabase | null>((resolve) => {
      let settled = false;
      const done = (db: IDBDatabase | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(db);
      };
      const timer = setTimeout(() => {
        done(null);
      }, timeoutMs);
      try {
        const request = indexedDB.open(dbName, 1);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(storeName)) {
            db.createObjectStore(storeName, opts.keyPath ? { keyPath: opts.keyPath } : undefined);
          }
        };
        request.onsuccess = () => {
          const db = request.result;
          if (settled) {
            try {
              db.close();
            } catch {
              // Closing a late database best-effort
            }
            return;
          }
          db.onclose = () => {
            if (opening === attempt) opening = null;
          };
          db.onversionchange = () => {
            try {
              db.close();
            } catch {
              // Ignore close errors during upgrade/delete
            }
            if (opening === attempt) opening = null;
          };
          done(db);
        };
        request.onerror = () => done(null);
        request.onblocked = () => done(null);
      } catch {
        done(null);
      }
    });
    opening = attempt;
    // Access to indexedDB itself can throw synchronously in a restricted browser.
    void attempt.then((db) => {
      if (!db && opening === attempt) opening = null;
    });
    return attempt;
  };

  const run = async <T>(
    mode: IDBTransactionMode,
    work: (store: IDBObjectStore) => IDBRequest<T>
  ): Promise<T | null> => {
    const db = await database();
    if (!db) return null;
    try {
      return await new Promise<T | null>((resolve) => {
        const tx = db.transaction(storeName, mode);
        const req = work(tx.objectStore(storeName));
        let value: T | null = null;
        req.onsuccess = () => {
          value = (req.result === undefined ? null : req.result) as T | null;
        };
        req.onerror = () => resolve(null);
        tx.oncomplete = () => resolve(value);
        tx.onerror = () => resolve(null);
        tx.onabort = () => resolve(null);
      });
    } catch {
      opening = null;
      return null;
    }
  };

  const write = async <T = unknown>(work: (store: IDBObjectStore) => IDBRequest<T>): Promise<boolean> => {
    const db = await database();
    if (!db) return false;
    try {
      return await new Promise<boolean>((resolve) => {
        const tx = db.transaction(storeName, "readwrite");
        const req = work(tx.objectStore(storeName));
        req.onerror = () => resolve(false);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      });
    } catch {
      opening = null;
      return false;
    }
  };

  return { run, write, reset };
}
