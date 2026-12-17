"use client";

import { initializeMaestroStorage, maestroStorageGet, maestroStorageGetPersistent, maestroStorageSet, maestroStorageSetPersistent } from "@/lib/maestro-storage";
import { GRAPH, resolveGraph } from "@/constants";
import { personalContext, selectPersonal, updatePersonal } from "@/lib/client-personal-sparql";
import type { EndpointOption, EndpointUrlParameters } from "@/canvas/top/appbar";

/** Browser-owned directory: each group owns its servers. Shared is never
 * replaced by a courtesy seed-list refresh, login, or logout. */
export const GRAPH_SERVER_DIRECTORY_KEY = "maestro-graph-server-directory-v1";
export type GraphServerDirectory = {
  courtesyDigest: string;
  groups: Record<string, EndpointOption[]>;
};

const EMPTY: GraphServerDirectory = { courtesyDigest: "", groups: { Shared: [] } };
export function validGraphServerUrl(input: string): string | null {
  try {
    const url = new URL(input.trim());
    if (!(["http:", "https:"].includes(url.protocol)) || !url.hostname || url.username || url.password || url.hash) return null;
    return url.toString();
  } catch { return null; }
}

function sharedEndpoint(url: string): EndpointOption {
  return { id: `shared:${encodeURIComponent(url)}`, label: url, url, group: "Shared" };
}
function normalizeUrlParameters(value: unknown): EndpointUrlParameters | undefined {
  if (!value || typeof value !== "object") return undefined;
  const source = value as Partial<EndpointUrlParameters>;
  if (typeof source.template !== "string" || !Array.isArray(source.mappings) ||
      !source.values || typeof source.values !== "object" || Array.isArray(source.values)) return undefined;
  const mappings = source.mappings.filter((item): item is EndpointUrlParameters["mappings"][number] =>
    !!item && typeof item.variable === "string" && /^[A-Za-z][A-Za-z0-9._~-]*$/.test(item.variable) &&
    typeof item.property === "string" && /^[A-Za-z][A-Za-z0-9+.-]*:/.test(item.property) &&
    typeof item.required === "boolean" && typeof item.defaultValue === "string");
  if (!mappings.length) return undefined;
  const values = Object.fromEntries(mappings.map(item => [item.variable,
    typeof source.values?.[item.variable] === "string" ? source.values[item.variable] : item.defaultValue]));
  return { template: source.template, mappings, values };
}

export function parseGraphServerDirectory(raw: string | null): GraphServerDirectory {
  if (!raw) return { courtesyDigest: "", groups: { Shared: [] } };
  try {
    const source = JSON.parse(raw) as Partial<GraphServerDirectory>;
    if (!source || typeof source !== "object" || !source.groups || typeof source.groups !== "object") return { ...EMPTY, groups: { Shared: [] } };
    const groups: Record<string, EndpointOption[]> = { Shared: [] };
    for (const [group, items] of Object.entries(source.groups)) {
      if (!group || group === "__proto__" || group === "constructor" || !Array.isArray(items) || group.length > 128) continue;
      const seen = new Set<string>();
      groups[group] = [];
      for (const item of items.slice(0, 500)) {
        if (!item || typeof item !== "object" || typeof item.url !== "string") continue;
        const url = validGraphServerUrl(item.url);
        if (!url || seen.has(url)) continue;
        seen.add(url);
        const urlParameters = normalizeUrlParameters(item.urlParameters);
        if (group === "Shared") groups[group].push({ ...sharedEndpoint(url), ...(urlParameters ? { urlParameters } : {}) });
        else groups[group].push({ id: typeof item.id === "string" && item.id ? item.id : `courtesy:${encodeURIComponent(url)}`,
          label: typeof item.label === "string" && item.label ? item.label : url, url, group,
          schemeInferred: item.schemeInferred === true, ...(urlParameters ? { urlParameters } : {}) });
      }
    }
    return { courtesyDigest: typeof source.courtesyDigest === "string" ? source.courtesyDigest : "", groups };
  } catch { return { courtesyDigest: "", groups: { Shared: [] } }; }
}
export const readGraphServerDirectory = (): GraphServerDirectory => parseGraphServerDirectory(maestroStorageGet(GRAPH_SERVER_DIRECTORY_KEY));
function save(directory: GraphServerDirectory): GraphServerDirectory {
  maestroStorageSet(GRAPH_SERVER_DIRECTORY_KEY, JSON.stringify(directory));
  return directory;
}
/** Collected address is independent of the logged-in session and courtesy feed. */
export function collectSharedGraphServer(url: string): GraphServerDirectory {
  const normalized = validGraphServerUrl(url);
  const directory = readGraphServerDirectory();
  if (!normalized || directory.groups.Shared.some((entry) => entry.url === normalized)) return directory;
  return save({ ...directory, groups: { ...directory.groups,
    Shared: [...directory.groups.Shared, sharedEndpoint(normalized)] } });
}
/** Construct the courtesy snapshot without writing either persistence tier. */
function buildCourtesyGraphServerDirectory(digest: string, entries: readonly EndpointOption[],
  previous = readGraphServerDirectory()): GraphServerDirectory {
  const previousEntries = Object.values(previous.groups).flat();
  if (!/^sha256:[a-f0-9]{64}$/.test(digest)) throw new Error("Invalid graph-server courtesy-list digest.");
  const groups: Record<string, EndpointOption[]> = { Shared: [...previous.groups.Shared] };
  for (const item of entries) {
    if (!item || typeof item !== "object" || typeof item.url !== "string") continue;
    const url = validGraphServerUrl(item.url);
    if (!url) continue;
    const group = item.group && item.group !== "Shared" && item.group !== "__proto__" && item.group !== "constructor" ? item.group : "Endpoints";
    const previousEntry = previousEntries.find(entry => entry.url === url);
    const definition = item.urlParameters;
    const priorValues = previousEntry?.urlParameters?.values ?? {};
    const urlParameters = definition ? { ...definition,
      values: Object.fromEntries(definition.mappings.map(mapping => [mapping.variable,
        typeof priorValues[mapping.variable] === "string" ? priorValues[mapping.variable] : mapping.defaultValue])) }
      : previousEntry?.urlParameters;
    (groups[group] ??= []).push({ ...item, url, group, ...(urlParameters ? { urlParameters } : {}) });
  }
  return { courtesyDigest: digest, groups };
}
/** Replace ONLY the seed-provided groups, retaining every user-collected Shared URL. */
export function replaceCourtesyGraphServers(digest: string, entries: readonly EndpointOption[]): GraphServerDirectory {
  return save(buildCourtesyGraphServerDirectory(digest, entries));
}

const PERSONAL_DIRECTORY_PREDICATE = "urn:maestro:graph-server:directory";
const PERSONAL_DIRECTORY_DIGEST_PREDICATE = "urn:maestro:graph-server:directoryDigest";
const PERSONAL_DIRECTORY_SCOPE = { tab: "view", ribbon: "perspectives" } as const;
function personalDirectorySubject(base: string): string {
  return resolveGraph(GRAPH.GRAPH_SERVERS, base) + "#courtesy-directory";
}
function metadataDebug(requestId: string, stage: string, detail: Record<string, unknown>): void {
  const emit = /(?:failed|invalid)$/.test(stage) ? console.error : console.info;
  emit("[MAESTRO-GRAPH-METADATA]", JSON.stringify({ requestId, stage, ...detail }));
}
function directoryForPersonalStore(directory: GraphServerDirectory): GraphServerDirectory {
  // Parameter definitions and user-selected values are browser-local settings;
  // never copy them into the Personal Graph Server courtesy-directory record.
  return { courtesyDigest: directory.courtesyDigest,
    groups: Object.fromEntries(Object.entries(directory.groups).filter(([group]) => group !== "Shared")
      .map(([group, entries]) => [group, entries.map(entry => {
        const personalEntry = { ...entry };
        delete personalEntry.urlParameters;
        return personalEntry;
      })])) };
}

/** IndexedDB is always read first. Only an IndexedDB miss falls back to the
 * Personal Graph Server; a successful Personal read repairs IndexedDB before
 * the caller hydrates the UI. */
export async function hydrateGraphServerDirectoryForUi(requestId: string,
  signal?: AbortSignal): Promise<{ directory: GraphServerDirectory; source: "indexeddb" | "personal" | "empty" }> {
  await initializeMaestroStorage();
  signal?.throwIfAborted();
  let localRaw: string | null = null;
  try {
    localRaw = await maestroStorageGetPersistent(GRAPH_SERVER_DIRECTORY_KEY);
  } catch (error) {
    metadataDebug(requestId, "indexeddb.read.failed", {
      errorName: error instanceof Error ? error.name : "UnknownError",
      errorMessage: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack ?? null : null,
    });
  }
  if (localRaw !== null) {
    const local = parseGraphServerDirectory(localRaw);
    if (/^sha256:[a-f0-9]{64}$/.test(local.courtesyDigest)) {
      metadataDebug(requestId, "indexeddb.read.hit", {
        digest: local.courtesyDigest,
        courtesyEndpointCount: Object.entries(local.groups).filter(([group]) => group !== "Shared").reduce((n, [, rows]) => n + rows.length, 0),
        sharedEndpointCount: local.groups.Shared.length,
      });
      return { directory: local, source: "indexeddb" };
    }
    metadataDebug(requestId, "indexeddb.read.miss", { reason: "no-valid-courtesy-digest", hasStoredValue: true });
  } else {
    metadataDebug(requestId, "indexeddb.read.miss", { reason: "key-absent-or-unavailable" });
  }

  signal?.throwIfAborted();
  try {
    const ctx = await personalContext();
    const subject = personalDirectorySubject(ctx.base);
    const graph = resolveGraph(GRAPH.GRAPH_SERVERS, ctx.base);
    const rows = await selectPersonal(
      `SELECT ?json ?digest WHERE { GRAPH <${graph}> { <${subject}> <${PERSONAL_DIRECTORY_PREDICATE}> ?json ; <${PERSONAL_DIRECTORY_DIGEST_PREDICATE}> ?digest . } } LIMIT 2`,
      ctx, signal, "GraphServerDirectory:Read", "view", PERSONAL_DIRECTORY_SCOPE,
    );
    if (rows.length === 1 && rows[0]?.json?.type === "literal" && rows[0]?.digest?.type === "literal") {
      const restored = parseGraphServerDirectory(rows[0]?.json?.value ?? null);
      const digest = rows[0]?.digest?.value ?? "";
      if (/^sha256:[a-f0-9]{64}$/.test(digest) && restored.courtesyDigest === digest) {
        const directory: GraphServerDirectory = {
          ...restored,
          groups: { ...restored.groups, Shared: readGraphServerDirectory().groups.Shared },
        };
        signal?.throwIfAborted();
        let indexedDbRepair: "committed" | "failed" = "committed";
        try {
          await maestroStorageSetPersistent(GRAPH_SERVER_DIRECTORY_KEY, JSON.stringify(directory));
        } catch (error) {
          indexedDbRepair = "failed";
          metadataDebug(requestId, "indexeddb.write.failed", {
            reason: "personal-graph-server-hydration",
            errorName: error instanceof Error ? error.name : "UnknownError",
            errorMessage: error instanceof Error ? error.message : String(error),
            stack: error instanceof Error ? error.stack ?? null : null,
          });
        }
        metadataDebug(requestId, "personal.read.hit", {
          digest,
          courtesyEndpointCount: Object.entries(directory.groups).filter(([group]) => group !== "Shared").reduce((n, [, items]) => n + items.length, 0),
          indexedDbRepair,
        });
        return { directory, source: "personal" };
      }
      metadataDebug(requestId, "personal.read.invalid", {
        rowCount: rows.length, digestValid: /^sha256:[a-f0-9]{64}$/.test(digest),
        payloadDigestMatches: restored.courtesyDigest === digest,
      });
    } else {
      metadataDebug(requestId, "personal.read.miss", { rowCount: rows.length, reason: "record-absent-or-ambiguous" });
    }
  } catch (error) {
    signal?.throwIfAborted();
    metadataDebug(requestId, "personal.read.failed", {
      errorName: error instanceof Error ? error.name : "UnknownError",
      errorMessage: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack ?? null : null,
    });
  }
  const empty = readGraphServerDirectory();
  metadataDebug(requestId, "directory.empty", { source: "no-persistent-courtesy-record", sharedEndpointCount: empty.groups.Shared.length });
  return { directory: { courtesyDigest: "", groups: { Shared: empty.groups.Shared } }, source: "empty" };
}

/** Ensure a directory hydrated from IndexedDB is also present in the
 * Personal Graph Server. This repairs anonymous-first sessions after login
 * without downloading the unchanged proxy payload again. */
export async function ensureCourtesyDirectoryInPersonalGraphServer(directory: GraphServerDirectory,
  requestId: string, signal?: AbortSignal): Promise<boolean> {
  const personal = directoryForPersonalStore(directory);
  const json = JSON.stringify(personal);
  try {
    signal?.throwIfAborted();
    const ctx = await personalContext();
    const graph = resolveGraph(GRAPH.GRAPH_SERVERS, ctx.base);
    const subject = personalDirectorySubject(ctx.base);
    const read = () => selectPersonal(
      `SELECT ?json ?digest WHERE { GRAPH <${graph}> { <${subject}> <${PERSONAL_DIRECTORY_PREDICATE}> ?json ; <${PERSONAL_DIRECTORY_DIGEST_PREDICATE}> ?digest . } } LIMIT 2`,
      ctx, signal, "GraphServerDirectory:EnsureRead", "view", PERSONAL_DIRECTORY_SCOPE,
    );
    const rows = await read();
    if (rows.length === 1 && rows[0]?.json?.type === "literal" &&
        rows[0]?.json?.value === json && rows[0]?.digest?.type === "literal" &&
        rows[0]?.digest?.value === directory.courtesyDigest) {
      metadataDebug(requestId, "personal.ensure.current", { digest: directory.courtesyDigest });
      return true;
    }
    const update = `DELETE { GRAPH <${graph}> { <${subject}> <${PERSONAL_DIRECTORY_PREDICATE}> ?oldJson ; <${PERSONAL_DIRECTORY_DIGEST_PREDICATE}> ?oldDigest . } }
      INSERT { GRAPH <${graph}> { <${subject}> <${PERSONAL_DIRECTORY_PREDICATE}> ${JSON.stringify(json)} ; <${PERSONAL_DIRECTORY_DIGEST_PREDICATE}> ${JSON.stringify(directory.courtesyDigest)} . } }
      WHERE { OPTIONAL { GRAPH <${graph}> { <${subject}> <${PERSONAL_DIRECTORY_PREDICATE}> ?oldJson . } }
        OPTIONAL { GRAPH <${graph}> { <${subject}> <${PERSONAL_DIRECTORY_DIGEST_PREDICATE}> ?oldDigest . } } }`;
    await updatePersonal(update, signal, undefined, "GraphServerDirectory:EnsurePersist", ctx.session, "view", PERSONAL_DIRECTORY_SCOPE);
    const verified = await read();
    if (verified.length !== 1 || verified[0]?.json?.type !== "literal" ||
        verified[0]?.json?.value !== json || verified[0]?.digest?.type !== "literal" ||
        verified[0]?.digest?.value !== directory.courtesyDigest)
      throw new Error(`Personal Graph Server directory repair verification failed for digest ${directory.courtesyDigest}; received ${verified.length} row(s).`);
    metadataDebug(requestId, "personal.ensure.repaired", { digest: directory.courtesyDigest, verifiedRows: verified.length });
    return true;
  } catch (error) {
    signal?.throwIfAborted();
    const errorMessage = error instanceof Error ? error.message : String(error);
    // Anonymous IndexedDB hydration is successful; PGS persistence is deferred until login.
    if (/Log in to use the personal graph server/i.test(errorMessage)) {
      metadataDebug(requestId, "personal.ensure.skipped", {
        digest: directory.courtesyDigest,
        reason: "authentication-required",
        retry: "next-authenticated-session",
        errorMessage,
      });
      return false;
    }
    metadataDebug(requestId, "personal.ensure.failed", {
      digest: directory.courtesyDigest,
      errorName: error instanceof Error ? error.name : "UnknownError",
      errorMessage: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack ?? null : null,
    });
    return false;
  }
}

/** Persist proxy metadata to the Personal Graph Server first, then commit the
 * same digest and endpoint objects to IndexedDB. Shared URLs remain browser-owned. */
export async function persistCourtesyGraphServers(digest: string, entries: readonly EndpointOption[],
  requestId: string, signal?: AbortSignal): Promise<GraphServerDirectory> {
  const next = buildCourtesyGraphServerDirectory(digest, entries);
  const personal = directoryForPersonalStore(next);
  const json = JSON.stringify(personal);
  let personalPersisted = false;
  try {
    signal?.throwIfAborted();
    const ctx = await personalContext();
    const graph = resolveGraph(GRAPH.GRAPH_SERVERS, ctx.base);
    const subject = personalDirectorySubject(ctx.base);
    const update = `DELETE { GRAPH <${graph}> { <${subject}> <${PERSONAL_DIRECTORY_PREDICATE}> ?oldJson ; <${PERSONAL_DIRECTORY_DIGEST_PREDICATE}> ?oldDigest . } }
      INSERT { GRAPH <${graph}> { <${subject}> <${PERSONAL_DIRECTORY_PREDICATE}> ${JSON.stringify(json)} ; <${PERSONAL_DIRECTORY_DIGEST_PREDICATE}> ${JSON.stringify(digest)} . } }
      WHERE { OPTIONAL { GRAPH <${graph}> { <${subject}> <${PERSONAL_DIRECTORY_PREDICATE}> ?oldJson . } }
        OPTIONAL { GRAPH <${graph}> { <${subject}> <${PERSONAL_DIRECTORY_DIGEST_PREDICATE}> ?oldDigest . } } }`;
    await updatePersonal(update, signal, undefined, "GraphServerDirectory:Persist", ctx.session, "view", PERSONAL_DIRECTORY_SCOPE);
    const verified = await selectPersonal(
      `SELECT ?json ?digest WHERE { GRAPH <${graph}> { <${subject}> <${PERSONAL_DIRECTORY_PREDICATE}> ?json ; <${PERSONAL_DIRECTORY_DIGEST_PREDICATE}> ?digest . } } LIMIT 2`,
      ctx, signal, "GraphServerDirectory:VerifyPersist", "view", PERSONAL_DIRECTORY_SCOPE,
    );
    if (verified.length !== 1 || verified[0]?.json?.type !== "literal" ||
        verified[0]?.json?.value !== json || verified[0]?.digest?.type !== "literal" ||
        verified[0]?.digest?.value !== digest)
      throw new Error(`Personal Graph Server write verification failed: expected one exact record for digest ${digest}; received ${verified.length} row(s).`);
    personalPersisted = true;
    metadataDebug(requestId, "personal.write.verified", {
      digest, serializedBytes: new TextEncoder().encode(json).byteLength, verifiedRows: verified.length,
    });
  } catch (error) {
    signal?.throwIfAborted();
    metadataDebug(requestId, "personal.write.failed", {
      digest,
      errorName: error instanceof Error ? error.name : "UnknownError",
      errorMessage: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack ?? null : null,
      fallback: "indexeddb",
    });
  }
  signal?.throwIfAborted();
  let indexedDbPersisted = false;
  try {
    await maestroStorageSetPersistent(GRAPH_SERVER_DIRECTORY_KEY, JSON.stringify(next));
    indexedDbPersisted = true;
    metadataDebug(requestId, "indexeddb.write.committed", {
      digest, personalPersisted,
      courtesyEndpointCount: entries.length,
      sharedEndpointCount: next.groups.Shared.length,
    });
  } catch (error) {
    metadataDebug(requestId, "indexeddb.write.failed", {
      digest, personalPersisted,
      errorName: error instanceof Error ? error.name : "UnknownError",
      errorMessage: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack ?? null : null,
      uiFallback: "proxy-response-memory",
    });
  }
  metadataDebug(requestId, "persistence.complete", { digest, personalPersisted, indexedDbPersisted });
  return next;
}
/** Store Hydra definitions and user values on the graph-server directory record itself. */
export async function updateGraphServerUrlParameters(endpoint: string, value: EndpointUrlParameters): Promise<boolean> {
  const normalized = validGraphServerUrl(endpoint);
  if (!normalized) return false;
  await initializeMaestroStorage();
  const raw = await maestroStorageGetPersistent(GRAPH_SERVER_DIRECTORY_KEY);
  const directory = parseGraphServerDirectory(raw ?? maestroStorageGet(GRAPH_SERVER_DIRECTORY_KEY));
  let found = false;
  const groups = Object.fromEntries(Object.entries(directory.groups).map(([group, entries]) => [group, entries.map(entry => {
    if (entry.url !== normalized) return entry;
    found = true;
    return { ...entry, urlParameters: value };
  })]));
  if (!found) return false;
  const next = { ...directory, groups };
  await maestroStorageSetPersistent(GRAPH_SERVER_DIRECTORY_KEY, JSON.stringify(next));
  return true;
}

export function flattenGraphServerDirectory(directory: GraphServerDirectory): EndpointOption[] {
  const rows: EndpointOption[] = [];
  const seen = new Set<string>();
  const ids = new Set<string>();
  for (const [group, entries] of Object.entries(directory.groups)) for (const entry of entries) {
    const url = validGraphServerUrl(entry.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const original = group === "Shared" ? { ...sharedEndpoint(url), ...(entry.urlParameters ? { urlParameters: entry.urlParameters } : {}) } : { ...entry, group };
    let id = original.id;
    for (let suffix = 2; ids.has(id); suffix++) id = `${original.id}-${suffix}`;
    ids.add(id);
    rows.push({ ...original, id });
  }
  return rows;
}
