"use client";

import { initializeMaestroStorage, maestroStorageGet, maestroStorageGetPersistent, maestroStorageSet, maestroStorageSetPersistent } from "@/lib/maestro-storage";
import { GRAPH, resolveGraph } from "@/constants";
import { personalContext, selectPersonal, updatePersonal } from "@/lib/client-personal-sparql";
import { createSparqlBuilder } from "@/lib/sparql-builder";
import { browserLog } from "@/lib/maestro-client-logging";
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
  return { id: `shared:${encodeURIComponent(url)}`, label: url, url, editorUrl: url, group: "Shared" };
}
function normalizeUrlParameters(value: unknown): EndpointUrlParameters | undefined {
  if (!value || typeof value !== "object") return undefined;
  const source = value as Partial<EndpointUrlParameters>;
  if (typeof source.template !== "string" || !Array.isArray(source.mappings)) return undefined;
  const mappings = source.mappings.flatMap((item): EndpointUrlParameters["mappings"] =>
    !!item && typeof item.variable === "string" && /^[A-Za-z][A-Za-z0-9._~-]*$/.test(item.variable) &&
    typeof item.property === "string" && /^[A-Za-z][A-Za-z0-9+.-]*:/.test(item.property) &&
    typeof item.required === "boolean"
      ? [{
          variable: item.variable, property: item.property, required: item.required,
          ...(typeof item.builder === "string" ? { builder: item.builder } : {}),
          ...(typeof item.source === "string" ? { source: item.source } : {}),
          ...(typeof item.sourceUnit === "string" ? { sourceUnit: item.sourceUnit } : {}),
          ...(typeof item.formatter === "string" ? { formatter: item.formatter } : {}),
          ...(typeof item.locale === "string" ? { locale: item.locale } : {}),
          ...(typeof item.style === "string" ? { style: item.style } : {}),
          ...(typeof item.formatUnit === "string" ? { formatUnit: item.formatUnit } : {}),
          ...(typeof item.unitDisplay === "string" ? { unitDisplay: item.unitDisplay } : {}),
          ...(typeof item.useGrouping === "boolean" ? { useGrouping: item.useGrouping } : {}),
          ...(typeof item.maximumFractionDigits === "number" ? { maximumFractionDigits: item.maximumFractionDigits } : {}),
          ...(typeof item.quantityUnit === "string" ? { quantityUnit: item.quantityUnit } : {}),
        }]
      : []);
  if (!mappings.length) return undefined;
  return { template: source.template, mappings };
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
        const editorUrlParameters = normalizeUrlParameters(item.editorUrlParameters);
        const editorUrl = typeof item.editorUrl === "string" ? validGraphServerUrl(item.editorUrl) ?? url : url;
        if (group === "Shared") groups[group].push({ ...sharedEndpoint(url), editorUrl, ...(urlParameters ? { urlParameters } : {}), ...(editorUrlParameters ? { editorUrlParameters } : {}) });
        else groups[group].push({ id: typeof item.id === "string" && item.id ? item.id : `courtesy:${encodeURIComponent(url)}`,
          label: typeof item.label === "string" && item.label ? item.label : url, url, group,
          schemeInferred: item.schemeInferred === true, editorUrl, ...(urlParameters ? { urlParameters } : {}), ...(editorUrlParameters ? { editorUrlParameters } : {}) });
      }
    }
    return { courtesyDigest: typeof source.courtesyDigest === "string" ? source.courtesyDigest : "", groups };
  } catch { return { courtesyDigest: "", groups: { Shared: [] } }; }
}
export const readGraphServerDirectory = (): GraphServerDirectory => parseGraphServerDirectory(maestroStorageGet(GRAPH_SERVER_DIRECTORY_KEY));
export async function resolveGraphServerHydraMetadata(endpointUrl: string): Promise<Pick<EndpointOption, "url" | "editorUrl" | "urlParameters" | "editorUrlParameters"> | null> {
  await initializeMaestroStorage();
  const directory = readGraphServerDirectory();
  const rows = Object.values(directory.groups).flat();
  const normalized = validGraphServerUrl(endpointUrl);
  if (!normalized) return null;
  const matchesEndpoint = (row: EndpointOption) => row.url === normalized ||
    (() => { try { const a = new URL(row.url), b = new URL(normalized); return a.origin === b.origin && a.pathname.replace(/\/$/, "") === b.pathname.replace(/\/$/, ""); } catch { return false; } })();
  // A browser-collected Shared row can duplicate a courtesy endpoint URL but
  // has no Hydra metadata. Prefer the richer endpoint-specific row so that
  // Wikidata/QLever editor mappings are not shadowed by the Shared fallback.
  const selected = rows.find(row => matchesEndpoint(row) &&
    (row.urlParameters !== undefined || row.editorUrlParameters !== undefined)) ??
    rows.find(matchesEndpoint);
  const profile = rows.find(row =>
    row.urlParameters?.mappings.some(mapping => mapping.property === "gttp://ggg.maestro.ecosys/ns/maestro#sparqlQuery") &&
    row.editorUrlParameters?.mappings.some(mapping => mapping.variable === "qtxt" && mapping.property === "gttp://ggg.maestro.ecosys/ns/maestro#sparqlQuery"));
  if (!selected && !profile) return null;
  const merge = (current: EndpointUrlParameters | undefined, fallback: EndpointUrlParameters | undefined, base: string) => {
    if (!fallback) return current;
    if (!current) return { ...fallback, template: fallback.template.replace(fallback.template.split("{?")[0], base) };
    const variables = current.template.match(/\{\?([^}]+)\}/)?.[1]?.split(",") ?? [];
    const mappings = [...current.mappings];
    for (const mapping of fallback.mappings) {
      if (mappings.some(item => item.property === mapping.property || item.variable === mapping.variable)) continue;
      mappings.push(mapping);
      if (!variables.includes(mapping.variable)) variables.push(mapping.variable);
    }
    return { template: variables.length ? `${current.template.split("{?")[0]}{?${variables.join(",")}}` : current.template, mappings };
  };
  const baseUrl = selected?.url ?? normalized;
  const editorUrl = selected?.editorUrl ?? baseUrl;
  return {
    url: baseUrl, editorUrl,
    urlParameters: merge(selected?.urlParameters, profile?.urlParameters, baseUrl),
    editorUrlParameters: merge(selected?.editorUrlParameters, profile?.editorUrlParameters, editorUrl),
  };
}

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
  if (!/^sha256:[a-f0-9]{64}$/.test(digest)) throw new Error("Invalid graph-server courtesy-list digest.");
  const groups: Record<string, EndpointOption[]> = { Shared: [...previous.groups.Shared] };
  for (const item of entries) {
    if (!item || typeof item !== "object" || typeof item.url !== "string") continue;
    const url = validGraphServerUrl(item.url);
    if (!url) continue;
    const group = item.group && item.group !== "Shared" && item.group !== "__proto__" && item.group !== "constructor" ? item.group : "Endpoints";
    (groups[group] ??= []).push({ ...item, url, group });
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
function personalDirectoryNames(base: string): { graph: string; subject: string } {
  const graph = resolveGraph(GRAPH.GRAPH_SERVERS, base);
  return { graph, subject: `${graph}#courtesy-directory` };
}
function metadataDebug(requestId: string, stage: string, detail: Record<string, unknown>): void {
  // These diagnostics describe recoverable persistence/hydration fallbacks:
  // a failed Personal Graph Server write still commits to IndexedDB, and a
  // failed IndexedDB write can leave the proxy response available in memory.
  // Keep those on warn so Next.js does not surface expected fallback behavior
  // as an uncaught Console Error. Invalid metadata remains an error.
  const level = /invalid$/.test(stage) ? "error" : /failed$/.test(stage) ? "warn" : "info";
  browserLog[level]("graph.metadata", { requestId, stage, ...detail });
}
function directoryForPersonalStore(directory: GraphServerDirectory): GraphServerDirectory {
  // Hydra definitions are graph-server metadata, not user-local settings.
  // Keep them with courtesy entries, while Shared URLs remain browser-owned.
  return { courtesyDigest: directory.courtesyDigest,
    groups: Object.fromEntries(Object.entries(directory.groups).filter(([group]) => group !== "Shared")) };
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
    const { graph, subject } = personalDirectoryNames(ctx.base);
    const rows = await selectPersonal(
      createSparqlBuilder().buildQuery({kind:"select",projections:["?json","?digest"],where:[`GRAPH <${graph}> { <${subject}> <${PERSONAL_DIRECTORY_PREDICATE}> ?json ; <${PERSONAL_DIRECTORY_DIGEST_PREDICATE}> ?digest . }`],limit:2}),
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
    const { graph, subject } = personalDirectoryNames(ctx.base);
    const read = () => selectPersonal(
      createSparqlBuilder().buildQuery({kind:"select",projections:["?json","?digest"],where:[`GRAPH <${graph}> { <${subject}> <${PERSONAL_DIRECTORY_PREDICATE}> ?json ; <${PERSONAL_DIRECTORY_DIGEST_PREDICATE}> ?digest . }`],limit:2}),
      ctx, signal, "GraphServerDirectory:EnsureRead", "view", PERSONAL_DIRECTORY_SCOPE,
    );
    const rows = await read();
    if (rows.length === 1 && rows[0]?.json?.type === "literal" &&
        rows[0]?.json?.value === json && rows[0]?.digest?.type === "literal" &&
        rows[0]?.digest?.value === directory.courtesyDigest) {
      metadataDebug(requestId, "personal.ensure.current", { digest: directory.courtesyDigest });
      return true;
    }
    const update=createSparqlBuilder().buildQuery({kind:"update",
      delete:`GRAPH <${graph}> { <${subject}> <${PERSONAL_DIRECTORY_PREDICATE}> ?oldJson ; <${PERSONAL_DIRECTORY_DIGEST_PREDICATE}> ?oldDigest . }`,
      insert:`GRAPH <${graph}> { <${subject}> <${PERSONAL_DIRECTORY_PREDICATE}> ${JSON.stringify(json)} ; <${PERSONAL_DIRECTORY_DIGEST_PREDICATE}> ${JSON.stringify(directory.courtesyDigest)} . }`,
      where:[`OPTIONAL { GRAPH <${graph}> { <${subject}> <${PERSONAL_DIRECTORY_PREDICATE}> ?oldJson . } }`,`OPTIONAL { GRAPH <${graph}> { <${subject}> <${PERSONAL_DIRECTORY_DIGEST_PREDICATE}> ?oldDigest . } }`]});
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
    const { graph, subject } = personalDirectoryNames(ctx.base);
    const update=createSparqlBuilder().buildQuery({kind:"update",
      delete:`GRAPH <${graph}> { <${subject}> <${PERSONAL_DIRECTORY_PREDICATE}> ?oldJson ; <${PERSONAL_DIRECTORY_DIGEST_PREDICATE}> ?oldDigest . }`,
      insert:`GRAPH <${graph}> { <${subject}> <${PERSONAL_DIRECTORY_PREDICATE}> ${JSON.stringify(json)} ; <${PERSONAL_DIRECTORY_DIGEST_PREDICATE}> ${JSON.stringify(digest)} . }`,
      where:[`OPTIONAL { GRAPH <${graph}> { <${subject}> <${PERSONAL_DIRECTORY_PREDICATE}> ?oldJson . } }`,`OPTIONAL { GRAPH <${graph}> { <${subject}> <${PERSONAL_DIRECTORY_DIGEST_PREDICATE}> ?oldDigest . } }`]});
    await updatePersonal(update, signal, undefined, "GraphServerDirectory:Persist", ctx.session, "view", PERSONAL_DIRECTORY_SCOPE);
    const verified = await selectPersonal(
      createSparqlBuilder().buildQuery({kind:"select",projections:["?json","?digest"],where:[`GRAPH <${graph}> { <${subject}> <${PERSONAL_DIRECTORY_PREDICATE}> ?json ; <${PERSONAL_DIRECTORY_DIGEST_PREDICATE}> ?digest . }`],limit:2}),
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
export function flattenGraphServerDirectory(directory: GraphServerDirectory): EndpointOption[] {
  const rows: EndpointOption[] = [];
  const seen = new Set<string>();
  const ids = new Set<string>();
  for (const [group, entries] of Object.entries(directory.groups)) for (const entry of entries) {
    const url = validGraphServerUrl(entry.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const original = group === "Shared" ? { ...sharedEndpoint(url), editorUrl: entry.editorUrl ?? url, ...(entry.urlParameters ? { urlParameters: entry.urlParameters } : {}), ...(entry.editorUrlParameters ? { editorUrlParameters: entry.editorUrlParameters } : {}) } : { ...entry, group };
    let id = original.id;
    for (let suffix = 2; ids.has(id); suffix++) id = `${original.id}-${suffix}`;
    ids.add(id);
    rows.push({ ...original, id });
  }
  return rows;
}
