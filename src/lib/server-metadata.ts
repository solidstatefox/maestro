"use client";

import type { SparqlTransport } from "./app-lifecycle/foreground-sparql";
import { attributedSparqlFetch } from "@/lib/sparql-request-attribution";
import { GRAPH, resolveGraph } from "@/lib/constants/graphs";
import { personalContext, selectPersonal, updatePersonal } from "@/lib/client-personal-sparql";
import type { MaestroQueryScope } from "@/lib/app-lifecycle/query-view-ownership";
import { deflate, inflate } from "pako";

/** Graph server metadata via the one SPARQL endpoint; no server-specific API route. */
type Binding = { value?: string };
type SparqlResults = {
  results?: {
    bindings?: Record<string, Binding>[];
  };
  __responseDigest?: string;
};

export type GraphServerSoftware = {
  product: string;
  version: string | null;
  buildDate: string;
};

const select = async (
  endpoint: string,
  query: string,
  signal?: AbortSignal,
  transport: SparqlTransport = attributedSparqlFetch,
): Promise<SparqlResults> => {
  const response = await transport("/proxy/api/sparql", {
    method: "POST",
    headers: {
      "x-maestro-debug-source": "urn:maestro:component:GraphServerMetadata",
      "x-maestro-debug-component": "GraphServerMetadata",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      addr: `@${endpoint}`,
      query,
    }),
    signal,
  });

  if (!response.ok) {
    const responseBody = await response.text().catch(error =>
      `<unable to read response body: ${error instanceof Error ? error.message : String(error)}>`);
    const responseHeaders = [...response.headers.entries()]
      .map(([name, value]) => `${name}: ${value}`)
      .join("\n");
    const diagnostic = [
      `SPARQL HTTP ${response.status} ${response.statusText}`.trim(),
      `Endpoint: ${endpoint}`,
      responseHeaders ? `Response headers:\n${responseHeaders}` : "",
      responseBody ? `Response body:\n${responseBody}` : "Response body: <empty>",
    ].filter(Boolean).join("\n\n");
    throw new Error(diagnostic);
  }

  const raw = await response.text();
  const parsed = JSON.parse(raw) as SparqlResults;
  parsed.__responseDigest = await digestText(raw);
  return parsed;
};

export async function graphServerSoftware(
  endpoint: string,
  signal?: AbortSignal,
  transport: SparqlTransport = attributedSparqlFetch,
): Promise<GraphServerSoftware> {
  const query = `PREFIX bif: <bif:>
SELECT
  (bif:sys_stat('st_dbms_name') AS ?product)
  (bif:sys_stat('st_dbms_ver') AS ?version)
  (bif:sys_stat('st_build_date') AS ?buildDate)
WHERE {}
LIMIT 1`;

  const row = (await select(endpoint, query, signal, transport))
    .results?.bindings?.[0];

  return {
    product: row?.product?.value ?? "Unknown",
    version: row?.version?.value ?? null,
    buildDate: row?.buildDate?.value ?? "",
  };
}

export async function graphServerDescription(
  endpoint: string,
  signal?: AbortSignal,
): Promise<string> {
  const iri = `<${endpoint.replace(/[<>]/g, "")}>`;

  const query = `SELECT DISTINCT ?description WHERE {
    { ?dataset <http://rdfs.org/ns/void#sparqlEndpoint> ${iri} . ?dataset ?p ?description . }
    UNION { ?service <http://www.w3.org/ns/sparql-service-description#endpoint> ${iri} . ?service ?p ?description . }
    UNION { ${iri} ?p ?description . }
    VALUES ?p {
      <http://purl.org/dc/terms/description>
      <https://schema.org/description>
      <http://www.w3.org/2000/01/rdf-schema#comment>
    }
    FILTER(
      isLiteral(?description) &&
      (LANG(?description) = "" || LANGMATCHES(LANG(?description), "en"))
    )
  } LIMIT 5`;

  const rows = (await select(endpoint, query, signal)).results?.bindings ?? [];
  const values = rows
    .map(row => row.description?.value?.trim() ?? "")
    .filter(Boolean);

  return (
    values.find(value => value.length >= 24) ??
    values[0] ??
    ""
  ).slice(0, 320);
}


/** Lossless RDF/SPARQL JSON term retained from Virtuoso's BIF metadata. */
export type BifMetadataTerm = {
  type: string; value: string; datatype?: string; language?: string;
};
export type BifFunctionMetadata = {
  canonicalName: string; minArgCount: number | null; argCountIncrement: number | null;
  maxArgCount: number | null; returnType: BifMetadataTerm | null; aliases: BifMetadataTerm[];
  aliasStructure: { length: number; terms: BifMetadataTerm[] };
  flags: Record<string, BifMetadataTerm | null>;
  raw: Record<string, BifMetadataTerm | BifMetadataTerm[] | null>;
};
export type GraphServerMetadata = {
  schemaVersion: 1; endpoint: string; discoveredAt: string; software: GraphServerSoftware;
  bif: { complete: true; functionCount: number; functions: BifFunctionMetadata[] };
  responseDigest: string;
  metadataDigest: string;
};
const BIF_FLAG_FIELDS = ["has_main_impl","has_vector_impl","has_sql_optimizer_impl",
  "has_sparql_optimizer_impl","is_aggregate","is_pure","is_dba_only","uses_index","no_cluster"] as const;
type BifBinding = { type?: string; value?: string; datatype?: string; "xml:lang"?: string };
type BifRow = Record<string, BifBinding>;
function term(value: BifBinding | undefined): BifMetadataTerm | null {
  if (!value || typeof value.value !== "string") return null;
  return { type: value.type ?? "literal", value: value.value,
    ...(value.datatype ? { datatype: value.datatype } : {}),
    ...(value["xml:lang"] ? { language: value["xml:lang"] } : {}) };
}
function integerTerm(value: BifMetadataTerm | null): number | null {
  if (!value || !/^-?\d+$/.test(value.value)) return null;
  const parsed = Number(value.value); return Number.isSafeInteger(parsed) ? parsed : null;
}
function digestText(value: string): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error("Web Crypto is required to digest Graph Server metadata.");
  return globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)).then(bytes =>
    Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join(""));
}
function bifCountQuery(): string {
  return "PREFIX bif: <bif:>\nSELECT (bif:length(bif:bif_list_names(1)) AS ?count) " +
    "(bif:sys_stat('st_dbms_name') AS ?product) (bif:sys_stat('st_dbms_ver') AS ?version) " +
    "(bif:sys_stat('st_build_date') AS ?buildDate) WHERE {} LIMIT 1";
}
function bifMetadataQuery(functionStart: number, functionEnd: number,
  aliasStart = 0, aliasEnd = 8, metadataStart = 0, metadataEnd = 30): string {
  const metadataIndices = [...new Set([
    ...Array.from({ length: Math.max(0, metadataEnd - metadataStart) }, (_, offset) => metadataStart + offset),
    ...(metadataStart > 1 ? [1] : []),
  ])].filter(index => index !== 3).sort((a, b) => a - b);
  const metadataFields = metadataIndices.map(index =>
    "(bif:aref(?metadata, " + index + ") AS ?meta" + index + ")");
  const aliasFields = [
    "(bif:length(bif:get_keyword('aliases', ?metadata, '')) AS ?aliasCount)",
    ...Array.from({ length: Math.max(0, aliasEnd - aliasStart) }, (_, offset) => {
      const index = aliasStart + offset;
      return "(bif:aref(bif:get_keyword('aliases', ?metadata, ''), " + index + ") AS ?alias" + index + ")";
    }),
  ];
  const branches = Array.from({ length: Math.max(0, functionEnd - functionStart) }, (_, offset) => {
    const index = functionStart + offset;
    return "{ BIND(bif:aref(bif:bif_list_names(1), " + index + ") AS ?listedName) }";
  });
  return "PREFIX bif: <bif:>\nSELECT ?listedName (bif:length(?metadata) AS ?metadataLength) " +
    metadataFields.concat(aliasFields).join("\n  ") +
    "\nWHERE {\n" + branches.join("\nUNION\n") +
    "\nBIND(bif:bif_metadata(?listedName, 1) AS ?metadata)\n}";
}

function makeBifFunction(row: BifRow, metadataLength: number, aliasCount: number,
  aliasTerms: BifMetadataTerm[]): BifFunctionMetadata {
  if (!Number.isSafeInteger(metadataLength) || metadataLength < 4 || metadataLength > 256 || metadataLength % 2 !== 0)
    throw new Error("Virtuoso returned an unsupported BIF metadata vector length.");
  const raw: Record<string, BifMetadataTerm | BifMetadataTerm[] | null> = {};
  for (let index = 0; index < metadataLength; index += 2) {
    const key = term(row["meta" + index])?.value;
    if (!key || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key))
      throw new Error("Virtuoso returned an invalid BIF metadata key.");
    if (key === "aliases") continue;
    const value = term(row["meta" + (index + 1)]);
    if (!value) throw new Error("Virtuoso omitted a BIF metadata value; the catalog is incomplete.");
    raw[key] = value;
  }
  raw.aliases = aliasTerms;
  const canonicalName = (raw.name as BifMetadataTerm | undefined)?.value ?? row.listedName?.value ?? "";
  if (!canonicalName || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(canonicalName))
    throw new Error("Virtuoso returned an invalid canonical BIF name.");
  const flags: Record<string, BifMetadataTerm | null> = {};
  for (const key of BIF_FLAG_FIELDS) flags[key] = (raw[key] as BifMetadataTerm | undefined) ?? null;
  const rawMaximum = integerTerm((raw.max_argcount as BifMetadataTerm | undefined) ?? null);
  return {
    canonicalName,
    minArgCount: integerTerm((raw.min_argcount as BifMetadataTerm | undefined) ?? null),
    argCountIncrement: integerTerm((raw.argcount_inc as BifMetadataTerm | undefined) ?? null),
    maxArgCount: rawMaximum !== null && rawMaximum < 0 ? null : rawMaximum,
    returnType: (raw.return_sql_dml_type as BifMetadataTerm | undefined) ?? null,
    aliases: aliasTerms.filter((_, index) => index % 2 === 1),
    aliasStructure: { length: aliasCount, terms: aliasTerms },
    flags,
    raw,
  };
}

/** Enumerate the actual main BIF registry via SPARQL. The server exposes its
 * vector through constant-index aref calls, not a variable index. */
export async function introspectGraphServerMetadata(endpoint: string, signal?: AbortSignal,
  transport: SparqlTransport = attributedSparqlFetch,
  onSoftware?: (software: GraphServerSoftware) => void): Promise<GraphServerMetadata> {
  // Speak Virtuoso first. A SPARQL-level rejection of the Virtuoso-specific
  // sys_stat probe identifies a generic endpoint; transport failures and
  // size/authentication errors remain failures, never false capability results.
  let software: GraphServerSoftware;
  try {
    software = await graphServerSoftware(endpoint, signal, transport);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const unsupported = /SPARQL HTTP (?:400|404|405|500|501)\\b/i.test(message) &&
      /(?:bif:|sys_stat|unknown function|undefined function|not defined|unrecognized function|unsupported function|syntax error)/i.test(message);
    if (!unsupported) throw error;
    software = { product: "Generic SPARQL Server", version: null, buildDate: "" };
    onSoftware?.(software);
    const discoveredAt = new Date().toISOString();
    const payload = { schemaVersion: 1 as const, endpoint, discoveredAt, software,
      bif: { complete: true as const, functionCount: 0, functions: [] as BifFunctionMetadata[] },
      responseDigest: await digestText(message) };
    return { ...payload, metadataDigest: await digestText(JSON.stringify(payload)) };
  }
  if (!/virtuoso/i.test(software.product)) {
    software = { product: "Generic SPARQL Server", version: null, buildDate: "" };
    onSoftware?.(software);
    const discoveredAt = new Date().toISOString();
    const payload = { schemaVersion: 1 as const, endpoint, discoveredAt, software,
      bif: { complete: true as const, functionCount: 0, functions: [] as BifFunctionMetadata[] },
      responseDigest: await digestText(JSON.stringify(software)) };
    return { ...payload, metadataDigest: await digestText(JSON.stringify(payload)) };
  }
  onSoftware?.(software);
  const countResult = await select(endpoint, bifCountQuery(), signal, transport);
  const countRow = countResult.results?.bindings?.[0] as BifRow | undefined;
  const count = integerTerm(term(countRow?.count));
  if (count === null || count < 0 || count > 5000) throw new Error("Virtuoso returned an invalid or unsupported BIF registry size.");
  // Identity/version came from the successful Virtuoso probe above.
  // Do not infer it again from the registry count response.
  if (count === 0) {
    const discoveredAt = new Date().toISOString();
    const payload = { schemaVersion: 1 as const, endpoint, discoveredAt, software,
      bif: { complete: true as const, functionCount: 0, functions: [] as BifFunctionMetadata[] },
      responseDigest: await digestText(countResult.__responseDigest ?? "") };
    return { ...payload, metadataDigest: await digestText(JSON.stringify(payload)) };
  }
  // Keep each request comfortably below common SPARQL proxy/body limits. The
  // registry remains one logical catalog; batches are joined and validated
  // before any metadata can replace the persisted last-known-good snapshot.
  const BIF_ENUMERATION_BATCH_SIZE = 32;
  const rows: BifRow[] = [];
  const responseDigests = [countResult.__responseDigest ?? ""];
  for (let start = 0; start < count; start += BIF_ENUMERATION_BATCH_SIZE) {
    const end = Math.min(count, start + BIF_ENUMERATION_BATCH_SIZE);
    const batch = await select(endpoint, bifMetadataQuery(start, end), signal, transport);
    const batchRows = batch.results?.bindings as BifRow[] | undefined;
    if (!batchRows || batchRows.length !== end - start)
      throw new Error(`Virtuoso BIF enumeration was incomplete for registry entries ${start}–${end - 1}; the previous catalog was preserved.`);
    rows.push(...batchRows);
    responseDigests.push(batch.__responseDigest ?? "");
  }
  const byName = new Map<string, { row: BifRow; metadataLength: number; aliasCount: number; aliases: BifMetadataTerm[] }>();
  let maxAliases = 0, maxMetadataLength = 0;
  for (const row of rows) {
    const canonicalName = term(row.meta1)?.value ?? "";
    const metadataLength = integerTerm(term(row.metadataLength));
    const aliasCount = integerTerm(term(row.aliasCount));
    if (!canonicalName || metadataLength === null || metadataLength < 4 || metadataLength > 256 ||
        metadataLength % 2 !== 0 || aliasCount === null || aliasCount < 0 ||
        aliasCount > 128 || aliasCount % 2 !== 0 || byName.has(canonicalName))
      throw new Error("Virtuoso returned duplicate, malformed, or unsupported BIF metadata; the previous catalog was preserved.");
    maxAliases = Math.max(maxAliases, aliasCount);
    maxMetadataLength = Math.max(maxMetadataLength, metadataLength);
    const aliases = Array.from({ length: Math.min(aliasCount, 8) }, (_, index) => term(row["alias" + index]));
    if (aliases.some(value => value === null))
      throw new Error("Virtuoso alias metadata was incomplete; the previous catalog was preserved.");
    byName.set(canonicalName, { row, metadataLength, aliasCount,
      aliases: aliases.filter((value): value is BifMetadataTerm => value !== null) });
  }
  if (maxAliases > 8 || maxMetadataLength > 30) {
    for (let start = 0; start < count; start += BIF_ENUMERATION_BATCH_SIZE) {
      const end = Math.min(count, start + BIF_ENUMERATION_BATCH_SIZE);
      const tailResult = await select(endpoint,
        bifMetadataQuery(start, end, 8, maxAliases, 30, maxMetadataLength), signal, transport);
      responseDigests.push(tailResult.__responseDigest ?? "");
      const tailRows = tailResult.results?.bindings as BifRow[] | undefined;
      if (!tailRows || tailRows.length !== end - start)
        throw new Error(`Virtuoso BIF metadata tail was incomplete for registry entries ${start}–${end - 1}; the previous catalog was preserved.`);
      for (const tail of tailRows) {
        const canonicalName = term(tail.meta1)?.value ?? "";
        const entry = byName.get(canonicalName);
        if (!entry) throw new Error("Virtuoso metadata tail did not match the canonical BIF registry.");
        Object.assign(entry.row, tail);
        for (let index = 8; index < entry.aliasCount; index++) {
          const value = term(tail["alias" + index]);
          if (!value) throw new Error("Virtuoso alias metadata was incomplete; the previous catalog was preserved.");
          entry.aliases.push(value);
        }
      }
    }
  }
  const functions = [...byName.values()].map(({ row, metadataLength, aliasCount, aliases }) => makeBifFunction(row, metadataLength, aliasCount, aliases));
  if (functions.length !== count) throw new Error("Virtuoso BIF catalog failed completeness validation.");
  const discoveredAt = new Date().toISOString();
  const payload = { schemaVersion: 1 as const, endpoint, discoveredAt, software,
    bif: { complete: true as const, functionCount: count, functions },
    responseDigest: await digestText(responseDigests.join("\n")) };
  return { ...payload, metadataDigest: await digestText(JSON.stringify(payload)) };
}
const graphServerMetadataLoads = new Map<string, Promise<GraphServerMetadata>>();
/** Deduplicate concurrent first-touch introspection for the same endpoint. */
export function loadGraphServerMetadata(endpoint: string, signal?: AbortSignal,
  transport: SparqlTransport = attributedSparqlFetch,
  onSoftware?: (software: GraphServerSoftware) => void): Promise<GraphServerMetadata> {
  const key = endpoint.trim(), current = graphServerMetadataLoads.get(key);
  if (current) return current;
  const pending = introspectGraphServerMetadata(key, signal, transport, onSoftware).finally(() => {
    if (graphServerMetadataLoads.get(key) === pending) graphServerMetadataLoads.delete(key);
  });
  graphServerMetadataLoads.set(key, pending); return pending;
}



function encodePersistedMetadata(metadata: GraphServerMetadata): string {
  const compressed = deflate(new TextEncoder().encode(JSON.stringify(metadata)), { level: 9 });
  let binary = "";
  for (let offset = 0; offset < compressed.length; offset += 0x8000)
    binary += String.fromCharCode(...compressed.subarray(offset, Math.min(offset + 0x8000, compressed.length)));
  return "deflate-base64:" + btoa(binary);
}
function decodePersistedMetadata(value: string): GraphServerMetadata {
  if (!value.startsWith("deflate-base64:")) return JSON.parse(value) as GraphServerMetadata;
  const binary = atob(value.slice("deflate-base64:".length));
  const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(inflate(bytes))) as GraphServerMetadata;
}
const GRAPH_SERVER_METADATA_PREDICATE = "urn:maestro:graph-server:metadata";
const GRAPH_SERVER_METADATA_DIGEST_PREDICATE = "urn:maestro:graph-server:metadataDigest";
function graphServerMetadataSubject(base: string, endpoint: string): string {
  return resolveGraph(GRAPH.GRAPH_SERVERS, base) + "#endpoint-" + encodeURIComponent(endpoint.trim());
}
/** Read the persisted endpoint record from the authenticated personal Graph Servers RDF graph. */
export async function readPersistedGraphServerMetadata(endpoint: string, signal: AbortSignal,
  scope: MaestroQueryScope): Promise<GraphServerMetadata | null> {
  const ctx = await personalContext();
  const subject = graphServerMetadataSubject(ctx.base, endpoint);
  const graph = resolveGraph(GRAPH.GRAPH_SERVERS, ctx.base);
  const rows = await selectPersonal("SELECT ?json ?digest WHERE { GRAPH <" + graph + "> { <" + subject +
    "> <" + GRAPH_SERVER_METADATA_PREDICATE + "> ?json ; <" + GRAPH_SERVER_METADATA_DIGEST_PREDICATE + "> ?digest . } } LIMIT 1",
    ctx, signal, "GraphServerMetadata:Read", "view", scope);
  const json = rows[0]?.json?.value, digest = rows[0]?.digest?.value;
  if (typeof json !== "string" || typeof digest !== "string") return null;
  try {
    const parsed = decodePersistedMetadata(json);
    if (parsed.schemaVersion !== 1 || parsed.endpoint !== endpoint ||
        parsed.bif?.complete !== true || !Array.isArray(parsed.bif.functions) ||
        parsed.bif.functionCount !== parsed.bif.functions.length ||
        parsed.metadataDigest !== digest) return null;
    const { metadataDigest, ...payload } = parsed;
    if (await digestText(JSON.stringify(payload)) !== metadataDigest) return null;
    return parsed;
  } catch { return null; }
}
/** Replace the RDF metadata only after a complete, digest-verified introspection. */
export async function persistGraphServerMetadata(metadata: GraphServerMetadata, signal: AbortSignal,
  scope: MaestroQueryScope): Promise<void> {
  if (metadata.bif.complete !== true || metadata.bif.functionCount !== metadata.bif.functions.length)
    throw new Error("Only a complete Graph Server BIF catalog can be persisted.");
  const { metadataDigest, ...payload } = metadata;
  if (!metadataDigest || await digestText(JSON.stringify(payload)) !== metadataDigest)
    throw new Error("Graph Server metadata digest validation failed; the previous catalog was preserved.");
  const ctx = await personalContext();
  const subject = graphServerMetadataSubject(ctx.base, metadata.endpoint);
  const graph = resolveGraph(GRAPH.GRAPH_SERVERS, ctx.base);
  const json = encodePersistedMetadata(metadata);
  if (json.length > 90_000) throw new Error("Compressed Graph Server metadata exceeds the personal RDF update limit.");
  const update = "DELETE { GRAPH <" + graph + "> { <" + subject + "> <" + GRAPH_SERVER_METADATA_PREDICATE +
    "> ?oldJson ; <" + GRAPH_SERVER_METADATA_DIGEST_PREDICATE + "> ?oldDigest . } } " +
    "INSERT { GRAPH <" + graph + "> { <" + subject + "> <" + GRAPH_SERVER_METADATA_PREDICATE +
    "> " + JSON.stringify(json) + " ; <" + GRAPH_SERVER_METADATA_DIGEST_PREDICATE + "> " +
    JSON.stringify(metadata.metadataDigest) + " . } } WHERE { OPTIONAL { GRAPH <" + graph + "> { <" +
    subject + "> <" + GRAPH_SERVER_METADATA_PREDICATE + "> ?oldJson . } } OPTIONAL { GRAPH <" +
    graph + "> { <" + subject + "> <" + GRAPH_SERVER_METADATA_DIGEST_PREDICATE + "> ?oldDigest . } } }";
  await updatePersonal(update, signal, undefined, "GraphServerMetadata:Persist", ctx.session, "view", scope);
}
