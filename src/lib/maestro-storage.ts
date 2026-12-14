import { browserLog } from "@/lib/maestro-client-logging";
/**
 * IndexedDB-backed key/value storage for Maestro's persistent browser state.
 *
 * The synchronous API is an in-memory mirror for existing call sites; writes are
 * persisted asynchronously. initializeMaestroStorage() hydrates that mirror from IndexedDB.
 */
const DATABASE_NAME = "maestro-storage";
const DATABASE_VERSION = 1;
const STORE_NAME = "key-value";
const PREDICATE_DATATYPE_REGISTRY_KEY = "fct:predicate-datatype-registry:v1";
const memory = new Map<string, string>();
let predicateDatatypeRevision = 0;
const predicateDatatypeListeners = new Set<() => void>();
function notifyPredicateDatatypeRegistryChanged(): void {
  predicateDatatypeRevision += 1;
  for (const listener of predicateDatatypeListeners) {
    try { listener(); } catch (error) { browserLog.warn("storage.datatype-registry.listener-failed", error); }
  }
}
export function subscribePredicateDatatypeRegistry(listener: () => void): () => void {
  predicateDatatypeListeners.add(listener);
  return () => { predicateDatatypeListeners.delete(listener); };
}
export function getPredicateDatatypeRegistryRevision(): number { return predicateDatatypeRevision; }
let initialized = false;
let indexedDbAvailable = false;
let initialization: Promise<void> | null = null;
let databasePromise: Promise<IDBDatabase> | null = null;

function waitForThemeBootstrap(): Promise<void> {
  if (typeof window === "undefined" || document.documentElement.dataset.maestroThemeReady === "true")
    return Promise.resolve();
  return new Promise(resolve => {
    window.addEventListener("maestro-theme-bootstrap-ready", () => resolve(), { once: true });
  });
}

function openDatabase(): Promise<IDBDatabase> {
  if (databasePromise) return databasePromise;
  databasePromise = waitForThemeBootstrap().then(() => new Promise((resolve, reject) => {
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
  }));
  return databasePromise;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed."));
  });
}

async function persistValue(key: string, value: string | undefined): Promise<void> {
  if (key === PREDICATE_DATATYPE_REGISTRY_KEY && value === undefined) {
    throw new Error("The predicate datatype registry can only be removed by clearing the entire Maestro IndexedDB.");
  }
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

/** Load IndexedDB into the in-memory mirror. */
export function initializeMaestroStorage(retryUnavailable = false): Promise<void> {
  if (initialization && retryUnavailable && initialized && !indexedDbAvailable) {
    initialization = null;
    initialized = false;
    databasePromise = null;
  }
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

      indexedDbAvailable = true;
      initialized = true;
    } catch (error) {
      // Keep the app usable when IndexedDB is blocked; writes remain in the in-memory mirror.
      if (!retryUnavailable) browserLog.warn("storage.indexeddb.init-failed", error);
      indexedDbAvailable = false;
      initialized = true;
      databasePromise = null;
      if (retryUnavailable) throw error;
    }
    notifyPredicateDatatypeRegistryChanged();
  })();
  return initialization;
}

/** Await the IndexedDB hydration before reading a persistent value. */
export async function maestroStorageGetPersistent(key: string, retryUnavailable = false): Promise<string | null> {
  await initializeMaestroStorage(retryUnavailable);
  if (retryUnavailable && !indexedDbAvailable) throw new Error("IndexedDB is unavailable for the requested persistent read.");
  return memory.get(key) ?? null;
}

export type PredicateDateFormatEvidence = { format: string; count: number };
export type PredicateDatatypeEvidence = {
  original: string[];
  discovered: string[];
  iriCount: number;
  nativeFinite: boolean | null;
  numericLexical: boolean;
  numericLexicalCount: number;
  dateFormats: PredicateDateFormatEvidence[];
};
type PredicateDatatypeRegistry = Record<string, PredicateDatatypeEvidence>;
type PredicateDatatypeEntry = {
  predicate: string; datatype?: string; originalDatatype?: string; termKind?: "literal" | "iri";
  nativeFinite?: boolean; numericLexical?: boolean; dateFormat?: string; count?: number;
};
const emptyPredicateDatatypeEvidence = (): PredicateDatatypeEvidence => ({
  original: [], discovered: [], iriCount: 0, nativeFinite: null, numericLexical: false, numericLexicalCount: 0, dateFormats: [],
});
function normalizePredicateDatatypeEvidence(value: unknown): PredicateDatatypeEvidence {
  if (!value || typeof value !== "object") return emptyPredicateDatatypeEvidence();
  const entry = value as Partial<PredicateDatatypeEvidence>;
  const dateFormats = Array.isArray(entry.dateFormats) ? entry.dateFormats
    .filter(item => item && typeof item.format === "string" && item.format && Number.isFinite(item.count) && item.count > 0)
    .map(item => ({ format: item.format, count: item.count })) : [];
  return {
    // Before term-kind was persisted, the evidence compiler used xsd:anyURI
    // as a fallback for RDF IRIs. Discard that legacy false-positive so it
    // cannot suppress a fresh evidence request or masquerade as a literal type.
    original: Array.isArray(entry.original) ? [...new Set(entry.original.filter((item): item is string =>
      typeof item === "string" && !!item && item !== "http://www.w3.org/2001/XMLSchema#anyURI"))] : [],
    discovered: Array.isArray(entry.discovered) ? [...new Set(entry.discovered.filter((item): item is string =>
      typeof item === "string" && !!item && item !== "http://www.w3.org/2001/XMLSchema#anyURI"))] : [],
    iriCount: Number.isSafeInteger(entry.iriCount) && (entry.iriCount ?? 0) > 0 ? entry.iriCount! : 0,
    nativeFinite: entry.nativeFinite === true ? true : entry.nativeFinite === false ? false : null,
    numericLexical: entry.numericLexical === true,
    numericLexicalCount: Number.isSafeInteger(entry.numericLexicalCount) && (entry.numericLexicalCount ?? 0) > 0 ? entry.numericLexicalCount! : 0,
    dateFormats: [...new Map(dateFormats.map(item => [item.format, item])).values()],
  };
}

/** Synchronous mirror read. Components subscribe to the registry revision and
 * trigger IndexedDB hydration before relying on this render-time snapshot. */
export function getPredicateDatatypeEvidenceSync(predicateIri: string): PredicateDatatypeEvidence {
  if (!predicateIri) return emptyPredicateDatatypeEvidence();
  const raw = maestroStorageGet(PREDICATE_DATATYPE_REGISTRY_KEY);
  if (!raw) return emptyPredicateDatatypeEvidence();
  try { return normalizePredicateDatatypeEvidence((JSON.parse(raw) as PredicateDatatypeRegistry)[predicateIri]); }
  catch { return emptyPredicateDatatypeEvidence(); }
}

/** Read the canonical registry directly from IndexedDB. */
async function readPersistentValueDirect(key: string): Promise<string | null> {
  try {
    const db = await openDatabase();
    const value = await requestResult(db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(key));
    if (typeof value === "string") { memory.set(key, value); return value; }
    return memory.get(key) ?? null;
  } catch (error) {
    browserLog.warn("storage.datatype-registry.read-failed", error);
    return memory.get(key) ?? null;
  }
}

/** All asynchronous predicate datatype reads use this same IndexedDB map. */
export async function getPredicateDatatypeEvidence(predicateIri: string): Promise<PredicateDatatypeEvidence> {
  if (!predicateIri) return emptyPredicateDatatypeEvidence();
  const raw = await readPersistentValueDirect(PREDICATE_DATATYPE_REGISTRY_KEY);
  if (!raw) return emptyPredicateDatatypeEvidence();
  try { return normalizePredicateDatatypeEvidence((JSON.parse(raw) as PredicateDatatypeRegistry)[predicateIri]); }
  catch { return emptyPredicateDatatypeEvidence(); }
}

/** True only when IndexedDB contains usable datatype evidence for this predicate. */
export async function hasPredicateDatatypeEvidence(predicateIri: string): Promise<boolean> {
  const evidence = await getPredicateDatatypeEvidence(predicateIri);
  return evidence.original.length > 0 || evidence.discovered.length > 0 || evidence.iriCount > 0
    || evidence.nativeFinite !== null || evidence.numericLexical || evidence.dateFormats.length > 0;
}

/** /fct response parsing is the only writer. Evidence is append/merge-only. */
let predicateDatatypeWriteQueue: Promise<void> = Promise.resolve();
export function updatePredicateDatatypeEvidence(entries: PredicateDatatypeEntry[]): Promise<void> {
  if (!entries.length) return Promise.resolve();
  const write = async () => {
    const raw = await readPersistentValueDirect(PREDICATE_DATATYPE_REGISTRY_KEY);
    let registry: PredicateDatatypeRegistry = {};
    if (raw) {
      try { registry = JSON.parse(raw) as PredicateDatatypeRegistry; }
      catch { throw new Error("Predicate datatype registry is malformed; refusing to overwrite persisted evidence."); }
    }
    let changed = false;
    for (const item of entries) {
      if (!item.predicate || (item.termKind !== "iri" && (!item.datatype || item.termKind !== "literal"))) continue;
      const current = normalizePredicateDatatypeEvidence(registry[item.predicate]);
      const original = item.termKind === "literal" && item.originalDatatype
        ? [...new Set([...current.original, item.originalDatatype])] : current.original;
      const discovered = item.termKind === "literal" && item.datatype
        ? [...new Set([...current.discovered, item.datatype])] : current.discovered;
      const iriCount = item.termKind === "iri" ? Math.max(current.iriCount, item.count ?? 0) : current.iriCount;
      const nativeFinite = item.termKind === "literal" && item.nativeFinite === true ? true : item.termKind === "literal" && item.nativeFinite === false
        ? (current.nativeFinite === null ? false : current.nativeFinite) : current.nativeFinite;
      const numericLexical = current.numericLexical || (item.termKind === "literal" && item.numericLexical === true);
      const numericLexicalCount = item.termKind === "literal" && item.numericLexical === true
        ? Math.max(current.numericLexicalCount, item.count ?? 0) : current.numericLexicalCount;
      const dateFormats = [...current.dateFormats];
      if (item.termKind === "literal" && item.dateFormat && Number.isFinite(item.count) && (item.count ?? 0) > 0) {
        const existing = dateFormats.find(value => value.format === item.dateFormat);
        if (existing) existing.count = Math.max(existing.count, item.count!);
        else dateFormats.push({ format: item.dateFormat, count: item.count! });
      }
      const next = { original, discovered, iriCount, nativeFinite, numericLexical, numericLexicalCount, dateFormats };
      if (JSON.stringify(next) !== JSON.stringify(current)) changed = true;
      registry[item.predicate] = next;
    }
    if (!changed) return;
    const serialized = JSON.stringify(registry);
    await persistValue(PREDICATE_DATATYPE_REGISTRY_KEY, serialized);
    memory.set(PREDICATE_DATATYPE_REGISTRY_KEY, serialized);
    notifyPredicateDatatypeRegistryChanged();
  };
  const next = predicateDatatypeWriteQueue.then(write, write);
  predicateDatatypeWriteQueue = next.catch(error => {
    browserLog.warn("storage.datatype-registry.update-failed", error);
  });
  return next;
}
export function flushPredicateDatatypeEvidenceWrites(): Promise<void> {
  return predicateDatatypeWriteQueue;
}

/** Persist a value to IndexedDB before resolving; memory is updated only after commit. */
export async function maestroStorageSetPersistent(key: string, value: string, retryUnavailable = false): Promise<void> {
  if (key === PREDICATE_DATATYPE_REGISTRY_KEY) throw new Error("Only /fct response parsing may write the predicate datatype registry.");
  await initializeMaestroStorage(retryUnavailable);
  if (retryUnavailable && !indexedDbAvailable) throw new Error("IndexedDB is unavailable for the requested persistent write.");
  await persistValue(key, value);
  memory.set(key, value);
}

/** Synchronous read from the in-memory mirror. */
export function maestroStorageGet(key: string): string | null {
  return memory.get(key) ?? null;
}

/** Update the memory mirror immediately and persist to IndexedDB asynchronously. */
export function maestroStorageSet(key: string, value: string): void {
  if (key === PREDICATE_DATATYPE_REGISTRY_KEY) throw new Error("Only /fct response parsing may write the predicate datatype registry.");
  memory.set(key, value);
  void persistValue(key, value).catch((error) => {
    browserLog.error("storage.indexeddb.write-failed", error);
  });
}

/** Remove one key from the memory mirror and IndexedDB. */
export function maestroStorageRemove(key: string): void {
  if (key === PREDICATE_DATATYPE_REGISTRY_KEY) {
    browserLog.warn("storage.datatype-registry.delete-denied", "The registry is removed only with the entire IndexedDB.");
    return;
  }
  memory.delete(key);
  void persistValue(key, undefined).catch((error) => {
    browserLog.error("storage.indexeddb.remove-failed", error);
  });
}

/** Clear all Maestro-origin IndexedDB storage and its in-memory mirror. */
export async function clearMaestroStorage(): Promise<void> {
  // The explicit Sheet destruction action is the only supported path that
  // removes the predicate datatype map: it clears the entire Maestro IndexedDB.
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
    notifyPredicateDatatypeRegistryChanged();
  } catch (error) {
    browserLog.error("storage.indexeddb.clear-failed", error);
    throw error;
  }
}

/** Remove a set of related keys, waiting for all IndexedDB deletions to finish. */
export async function maestroStorageRemoveMany(keys: string[]): Promise<void> {
  const protectedKeys = keys.filter(key => key !== PREDICATE_DATATYPE_REGISTRY_KEY);
  for (const key of protectedKeys) memory.delete(key);
  const db = await openDatabase();
  const transaction = db.transaction(STORE_NAME, "readwrite");
  const store = transaction.objectStore(STORE_NAME);
  for (const key of protectedKeys) store.delete(key);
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
