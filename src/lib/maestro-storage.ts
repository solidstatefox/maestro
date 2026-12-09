import { browserLog } from "@/lib/maestro-client-logging";
/**
 * IndexedDB-backed key/value storage for Maestro's persistent browser state.
 *
 * The synchronous API is an in-memory mirror for existing call sites; writes are
 * persisted asynchronously. initializeMaestroStorage() hydrates that mirror,
 * migrates legacy localStorage entries once, then removes the legacy entries.
 */
const DATABASE_NAME = "maestro-storage";
const DATABASE_VERSION = 1;
const STORE_NAME = "key-value";
const memory = new Map<string, string>();
let initialized = false;
let indexedDbAvailable = false;
let initialization: Promise<void> | null = null;
let databasePromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (databasePromise) return databasePromise;
  databasePromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is unavailable in this browser."));
      return;
    }
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open Maestro storage."));
  });
  return databasePromise;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed."));
  });
}

async function persistValue(key: string, value: string | undefined): Promise<void> {
  const db = await openDatabase();
  const transaction = db.transaction(STORE_NAME, "readwrite");
  const store = transaction.objectStore(STORE_NAME);
  if (value === undefined) store.delete(key);
  else store.put(value, key);
  await new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("IndexedDB write failed."));
    transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB write was aborted."));
  });
}

/** Load IndexedDB and migrate existing localStorage keys without overwriting newer IDB values. */
export function initializeMaestroStorage(): Promise<void> {
  if (initialization) return initialization;
  initialization = (async () => {
    try {
      const db = await openDatabase();
      const transaction = db.transaction(STORE_NAME, "readonly");
      const store = transaction.objectStore(STORE_NAME);
      const [keys, values] = await Promise.all([
        requestResult(store.getAllKeys()),
        requestResult(store.getAll()),
      ]);
      for (let index = 0; index < keys.length; index += 1) {
        if (typeof keys[index] === "string" && typeof values[index] === "string") {
          memory.set(keys[index] as string, values[index] as string);
        }
      }

      // Migrate legacy keys in one transaction, and only remove localStorage
      // after the IndexedDB transaction commits successfully.
      const legacy: Array<[string, string]> = [];
      try {
        for (let index = 0; index < window.localStorage.length; index += 1) {
          const key = window.localStorage.key(index);
          if (key === null) continue;
          const value = window.localStorage.getItem(key);
          // URI labels are a disposable derived cache. Migrating the old
          // monolithic JSON blob would immediately recreate the memory spike.
          if (value !== null && key !== "virtuoso-fct-uri-labels-v1") legacy.push([key, value]);
        }
      } catch {
        // Private browsing or browser policy may disable localStorage.
      }
      if (legacy.length) {
        const migration = db.transaction(STORE_NAME, "readwrite");
        const target = migration.objectStore(STORE_NAME);
        for (const [key, value] of legacy) {
          if (!memory.has(key)) {
            target.put(value, key);
            memory.set(key, value);
          }
        }
        await new Promise<void>((resolve, reject) => {
          migration.oncomplete = () => resolve();
          migration.onerror = () => reject(migration.error ?? new Error("Storage migration failed."));
          migration.onabort = () => reject(migration.error ?? new Error("Storage migration was aborted."));
        });
      }
      // Remove legacy entries only after every non-disposable value has been
      // safely copied (or confirmed already present) in IndexedDB.
      try {
        // Keep the two synchronous bootstrap mirrors available to the
        // beforeInteractive theme script. All other migrated legacy values
        // can be removed because IndexedDB is now authoritative.
        for (let index = window.localStorage.length - 1; index >= 0; index -= 1) {
          const key = window.localStorage.key(index);
          if (key !== null && key !== "theme" && key !== "maestro:visual-theme:v1") {
            window.localStorage.removeItem(key);
          }
        }
      } catch { /* legacy cleanup is best effort */ }
      indexedDbAvailable = true;
      initialized = true;
    } catch (error) {
      // Keep the app usable when IndexedDB is blocked. Existing localStorage is
      // retained as a fallback and writes remain in the in-memory mirror.
      browserLog.error("storage.indexeddb.init-failed", error);
      indexedDbAvailable = false;
      initialized = true;
    }
  })();
  return initialization;
}

/** Await the IndexedDB hydration before reading a persistent value. */
export async function maestroStorageGetPersistent(key: string): Promise<string | null> {
  await initializeMaestroStorage();
  return memory.get(key) ?? null;
}

const PREDICATE_DATATYPE_REGISTRY_KEY = "fct:predicate-datatype-registry:v1";
export type PredicateDatatypeEvidence = { original: string[]; discovered: string[] };
type PredicateDatatypeRegistry = Record<string, PredicateDatatypeEvidence>;

/** Synchronous mirror read for render-time eligibility decisions. */
export function getPredicateDatatypeEvidenceSync(predicateIri: string): PredicateDatatypeEvidence {
  if (!predicateIri) return { original: [], discovered: [] };
  const raw = maestroStorageGet(PREDICATE_DATATYPE_REGISTRY_KEY);
  if (!raw) return { original: [], discovered: [] };
  try {
    const entry = (JSON.parse(raw) as PredicateDatatypeRegistry)[predicateIri];
    return entry && Array.isArray(entry.original) && Array.isArray(entry.discovered)
      ? { original: [...new Set(entry.original)], discovered: [...new Set(entry.discovered)] }
      : { original: [], discovered: [] };
  } catch { return { original: [], discovered: [] }; }
}

/** The shared, predicate-keyed datatype evidence reader. */
export async function getPredicateDatatypeEvidence(predicateIri: string): Promise<PredicateDatatypeEvidence> {
  if (!predicateIri) return { original: [], discovered: [] };
  const raw = await maestroStorageGetPersistent(PREDICATE_DATATYPE_REGISTRY_KEY);
  if (!raw) return { original: [], discovered: [] };
  try {
    const entry = (JSON.parse(raw) as PredicateDatatypeRegistry)[predicateIri];
    return entry && Array.isArray(entry.original) && Array.isArray(entry.discovered)
      ? { original: [...new Set(entry.original)], discovered: [...new Set(entry.discovered)] }
      : { original: [], discovered: [] };
  } catch { return { original: [], discovered: [] }; }
}

/** FCT response processing is the sole writer; serialize concurrent widget responses. */
let predicateDatatypeWriteQueue: Promise<void> = Promise.resolve();
export function updatePredicateDatatypeEvidence(entries: Array<{ predicate: string; datatype: string; originalDatatype?: string }>): Promise<void> {
  if (!entries.length) return Promise.resolve();
  const write = async () => {
    const raw = await maestroStorageGetPersistent(PREDICATE_DATATYPE_REGISTRY_KEY);
    let registry: PredicateDatatypeRegistry = {};
    try { if (raw) registry = JSON.parse(raw) as PredicateDatatypeRegistry; } catch { registry = {}; }
    for (const item of entries) {
      if (!item.predicate) continue;
      const current = registry[item.predicate] ?? { original: [], discovered: [] };
      if (item.originalDatatype) current.original = [...new Set([...current.original, item.originalDatatype])];
      if (item.datatype) current.discovered = [...new Set([...current.discovered, item.datatype])];
      registry[item.predicate] = current;
    }
    await maestroStorageSetPersistent(PREDICATE_DATATYPE_REGISTRY_KEY, JSON.stringify(registry));
  };
  const next = predicateDatatypeWriteQueue.then(write, write);
  predicateDatatypeWriteQueue = next.catch(() => undefined);
  return next;
}

/** Persist a value to IndexedDB before resolving; memory is updated only after commit. */
export async function maestroStorageSetPersistent(key: string, value: string): Promise<void> {
  await initializeMaestroStorage();
  await persistValue(key, value);
  memory.set(key, value);
}

/** Synchronous mirror read, with legacy localStorage fallback before initialization. */
export function maestroStorageGet(key: string): string | null {
  const cached = memory.get(key);
  if (cached !== undefined) return cached;
  if (!indexedDbAvailable && typeof window !== "undefined") {
    try { return window.localStorage.getItem(key); } catch { /* unavailable */ }
  }
  return null;
}

/** Update the memory mirror immediately and persist to IndexedDB asynchronously. */
export function maestroStorageSet(key: string, value: string): void {
  memory.set(key, value);
  void persistValue(key, value).catch((error) => {
    browserLog.error("storage.indexeddb.write-failed", error);
  });
}

/** Remove one key from the memory mirror and IndexedDB. */
export function maestroStorageRemove(key: string): void {
  memory.delete(key);
  void persistValue(key, undefined).catch((error) => {
    browserLog.error("storage.indexeddb.remove-failed", error);
  });
}

/** Clear all Maestro-origin browser storage, including any remaining legacy keys. */
export async function clearMaestroStorage(): Promise<void> {
  memory.clear();
  try {
    const db = await openDatabase();
    const transaction = db.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).clear();
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not clear IndexedDB."));
      transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB clear was aborted."));
    });
  } finally {
    try { window.localStorage.clear(); } catch { /* best effort */ }
  }
}

/** Remove a set of related keys, waiting for all IndexedDB deletions to finish. */
export async function maestroStorageRemoveMany(keys: string[]): Promise<void> {
  for (const key of keys) memory.delete(key);
  const db = await openDatabase();
  const transaction = db.transaction(STORE_NAME, "readwrite");
  const store = transaction.objectStore(STORE_NAME);
  for (const key of keys) store.delete(key);
  await new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("IndexedDB delete failed."));
    transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB delete was aborted."));
  });
}

/** Approximate IndexedDB key/value payload size for the controls panel. */
export async function getMaestroStorageUsageBytes(): Promise<number> {
  await initializeMaestroStorage();
  let bytes = 0;
  for (const [key, value] of memory) bytes += (key.length + value.length) * 2;
  return bytes;
}

/** True after the first storage initialization attempt has completed. */
export function isMaestroStorageInitialized(): boolean {
  return initialized;
}

/** A host-created capability; provider markup never supplies the namespace. */
export function providerStorage(providerIri: string, accountScope: string) {
  if (!providerIri || !accountScope) throw new Error("Provider storage requires a provider and account scope.");
  const prefix = `provider:${encodeURIComponent(accountScope)}:${encodeURIComponent(providerIri)}:`;
  const fullKey = (key: string) => prefix + encodeURIComponent(key);
  return Object.freeze({
    async get(key: string): Promise<string | null> {
      await initializeMaestroStorage();
      if(indexedDbAvailable){
        const db=await openDatabase();
        const value=await requestResult(db.transaction(STORE_NAME,"readonly").objectStore(STORE_NAME).get(fullKey(key)));
        if(typeof value==="string"){memory.set(fullKey(key),value);return value;}
        memory.delete(fullKey(key));return null;
      }
      return memory.get(fullKey(key)) ?? null;
    },
    async set(key: string, value: string): Promise<void> {
      await initializeMaestroStorage();
      await persistValue(fullKey(key), value);
      memory.set(fullKey(key), value);
      notifyProviderStorageChange({providerIri, accountScope, key});
    },
    async remove(key: string): Promise<void> {
      await initializeMaestroStorage();
      await persistValue(fullKey(key), undefined);
      memory.delete(fullKey(key));
      notifyProviderStorageChange({providerIri, accountScope, key});
    },
    async keys(): Promise<string[]> {
      await initializeMaestroStorage();
      const keys = indexedDbAvailable ? await requestResult((await openDatabase()).transaction(STORE_NAME,"readonly").objectStore(STORE_NAME).getAllKeys()) : [...memory.keys()];
      return keys.filter((key): key is string => typeof key === "string" && key.startsWith(prefix)).map(key => decodeURIComponent(key.slice(prefix.length)));
    },
  });
}


/** Enumerate every provider cubby through the same namespace API used by providers.
 * The Sheet never opens IndexedDB or parses provider keys itself. */
export type ProviderStorageProperty = {
  providerIri: string; accountScope: string; key: string; value: string;
};

export async function listProviderStorageProperties(): Promise<ProviderStorageProperty[]> {
  await initializeMaestroStorage();
  let values: Array<[string, string]>;
  if (indexedDbAvailable) {
    const db = await openDatabase();
    const store = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME);
    // IndexedDB range scan: never read unrelated query/session cache values.
    values = await new Promise<Array<[string, string]>>((resolve, reject) => {
      const entries: Array<[string, string]> = [];
      const cursorRequest = store.openCursor(IDBKeyRange.bound("provider:", "provider:\uffff"));
      cursorRequest.onerror = () => reject(cursorRequest.error ?? new Error("Provider cubby scan failed."));
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor) { resolve(entries); return; }
        if (typeof cursor.key === "string" && typeof cursor.value === "string") entries.push([cursor.key, cursor.value]);
        cursor.continue();
      };
    });
  } else values = [...memory.entries()];
  const properties: ProviderStorageProperty[] = [];
  for (const [fullKey, value] of values) {
    const match = /^provider:([^:]+):([^:]+):(.*)$/.exec(fullKey);
    if (!match) continue;
    try {
      properties.push({ accountScope: decodeURIComponent(match[1]),
        providerIri: decodeURIComponent(match[2]), key: decodeURIComponent(match[3]), value });
    } catch { /* not a key created through providerStorage */ }
  }
  return properties.sort((a,b) => a.accountScope.localeCompare(b.accountScope) ||
    a.providerIri.localeCompare(b.providerIri) || a.key.localeCompare(b.key));
}

export type ProviderStorageChange = { providerIri: string; accountScope: string; key: string };
const providerStorageListeners = new Set<(change: ProviderStorageChange) => void>();
export function subscribeProviderStorageChanges(listener: (change: ProviderStorageChange) => void): () => void {
  providerStorageListeners.add(listener);
  return () => { providerStorageListeners.delete(listener); };
}
function notifyProviderStorageChange(change: ProviderStorageChange): void {
  for (const listener of providerStorageListeners) {
    try { listener(change); }
    catch (cause) { browserLog.warn("storage.provider.change-listener", cause); }
  }
}
