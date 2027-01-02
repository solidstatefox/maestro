"use client";

import type { SparqlTransport } from "./app-lifecycle/foreground-sparql";
import { attributedSparqlFetch } from "@/lib/sparql-request-attribution";
import { GRAPH, resolveGraph } from "@/constants";
import { personalContext, selectPersonal, updatePersonal, askPersonal } from "@/lib/client-personal-sparql";
import { maestroStorageGetPersistent, maestroStorageSetPersistent } from "@/lib/maestro-storage";
import type { MaestroQueryScope } from "@/lib/app-lifecycle/query-view-ownership";
import { deflate, inflate } from "pako";
import { forgetGraphServerCompilerProfile, rememberGraphServerCompilerProfile } from "./graph-server-compiler-profile-cache";
import { parseGraphDbSysInfo, parseQleverResults } from "./graph-server-identification";
import { browserLog } from "./maestro-client-logging";
import type { GraphServerCompilerProfile } from "./sparql-fragment-factories";
import { VIRTUOSO_INFERENCE_RULE_CANDIDATES } from "./virtuoso-inference-candidates";
import { createSparqlBuilder } from "./sparql-builder";
export { VIRTUOSO_INFERENCE_RULE_CANDIDATES } from "./virtuoso-inference-candidates";

/** Graph server metadata via the one SPARQL endpoint; no server-specific API route. */
type Binding = { value?: string };
/** A retry is scoped to one storage read/write or one capability probe. */
export const GRAPH_SERVER_METADATA_MAX_RETRIES = 1;
async function retryMetadataOperation<T>(operation: () => Promise<T>, signal?: AbortSignal,
  shouldRetry: (error: unknown) => boolean = () => true): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    signal?.throwIfAborted();
    try { return await operation(); }
    catch (error) {
      if (signal?.aborted || attempt >= GRAPH_SERVER_METADATA_MAX_RETRIES || !shouldRetry(error)) throw error;
    }
  }
}

type SparqlResults = {
  results?: {
    bindings?: Record<string, Binding>[];
  };
  __responseDigest?: string;
};

export type GraphServerIdentityResponse = { probe: string; endpoint: string; request: string; response: string };

export type GraphServerSoftware = {
  product: string;
  version: string | null;
  buildDate: string;
  build?: string;
};
export type GraphServerReasoningCapabilities = {
  complete: boolean;
  inferenceRuleSets: string[];
  sameAsValues: string[];
  ifpValues: string[];
  spongerModes: string[];
  spongerOnModes: string[];
  customInferenceRuleSets: boolean;
  /** RDF_GRAB exists but the connected endpoint identity cannot execute it. */
  spongerPermissionDenied: boolean;
};

function hasUpstreamSparqlResponse(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /X-Maestro-Upstream-Source:\s*network/i.test(message) &&
    /X-Maestro-Upstream-Status:\s*\d{3}/i.test(message);
}

/** A blocked Virtuoso BIF identity function is still positive vendor evidence.
 * Require an upstream SP031 response naming bif:sys_stat so unrelated query
 * failures cannot classify a generic endpoint as Virtuoso. */
function isVirtuosoSysStatSecurityError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return hasUpstreamSparqlResponse(error) &&
    /SPARQL HTTP (?:400|500|501)\b/i.test(message) &&
    /SP031/i.test(message) &&
    /(?:www\.openlinksw\.com\/schemas\/bif#|bif:)sys_stat/i.test(message);
}

export function isUnsupportedVirtuosoCapabilityError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return hasUpstreamSparqlResponse(error) &&
    /SPARQL HTTP (?:400|500|501)\b/i.test(message) &&
    /(?:SP031|syntax error|unknown pragma|invalid pragma|unsupported pragma|unknown inference|unknown rule|unknown function|unrecognized function|unsupported function|rule set.*(?:not found|unknown|undefined|does not exist)|not defined|undefined)/i.test(message);
}

const EMPTY_REASONING_CAPABILITIES: GraphServerReasoningCapabilities = {
  complete: false, inferenceRuleSets: [], sameAsValues: [], ifpValues: [],
  spongerModes: [], spongerOnModes: [], customInferenceRuleSets: false, spongerPermissionDenied: false,
};

function sparqlString(value: string): string {
  return '"' + value.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
}

async function probeVirtuosoCapability(endpoint: string, define: string, signal?: AbortSignal,
  transport: SparqlTransport = attributedSparqlFetch, requestTimeoutMs = 0): Promise<boolean> {
  try {
    await retryMetadataOperation(() => select(endpoint,createSparqlBuilder().buildQuery({kind:"ask",prologue:define.split(/\r?\n/),where:[]}),signal,transport,requestTimeoutMs), signal,
      error => !isUnsupportedVirtuosoCapabilityError(error));
    return true;
  } catch (error) {
    if (signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    if (isUnsupportedVirtuosoCapabilityError(error)) return false;
    throw error;
  }
}

export async function discoverGraphServerReasoningCapabilities(endpoint: string, signal?: AbortSignal,
  transport: SparqlTransport = attributedSparqlFetch, requestTimeoutMs = 0): Promise<GraphServerReasoningCapabilities> {
  const probes: Array<{kind: "inference" | "sameAs" | "ifp" | "sponger"; value: string; define: string}> = [];
  for (const value of VIRTUOSO_INFERENCE_RULE_CANDIDATES)
    probes.push({kind:"inference",value,define:"DEFINE input:inference " + sparqlString(value)});
  for (const value of ["SAME_AS_OFF","SAME_AS_S","SAME_AS_O","SAME_AS_S_O","SAME_AS","SAME_AS_P"])
    probes.push({kind:"sameAs",value,define:"DEFINE input:same-as " + sparqlString(value)});
  for (const value of ["IFP_OFF","IFP_S","IFP_O","IFP"])
    probes.push({kind:"ifp",value,define:"DEFINE input:ifp " + sparqlString(value)});
  probes.push(
    {kind:"sponger",value:"soft",define:'DEFINE get:soft "soft"'},
    {kind:"sponger",value:"replace",define:'DEFINE get:soft "replace"'},
    {kind:"sponger",value:"grab-all",define:'DEFINE input:grab-all "yes"\nDEFINE input:grab-depth 5\nDEFINE input:grab-limit 100'},
    {kind:"sponger",value:"grab-seealso",define:'DEFINE input:grab-all "yes"\nDEFINE input:grab-depth 5\nDEFINE input:grab-limit 200\nDEFINE input:grab-seealso <http://www.w3.org/2000/01/rdf-schema#seeAlso>\nDEFINE input:grab-seealso <http://xmlns.com/foaf/0.1/seeAlso>'},
    {kind:"sponger",value:"grab-everything",define:'DEFINE input:grab-all "yes"\nDEFINE input:grab-intermediate "yes"\nDEFINE input:grab-depth 5\nDEFINE input:grab-limit 500\nDEFINE input:grab-seealso <http://www.w3.org/2000/01/rdf-schema#seeAlso>\nDEFINE input:grab-seealso <http://xmlns.com/foaf/0.1/seeAlso>'},
  );
  const found: Record<string, string[]> = {inference:[],sameAs:[],ifp:[],sponger:[]};
  let spongerPermissionDenied = false;
  for (let offset=0; offset<probes.length; offset+=4) {
    signal?.throwIfAborted();
    const batch=probes.slice(offset,offset+4);
    const results=await Promise.all(batch.map(async probe=>{
      try { return {probe,ok:await probeVirtuosoCapability(endpoint,probe.define,signal,transport,requestTimeoutMs)}; }
      catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (probe.kind === "sponger" && hasUpstreamSparqlResponse(error) && /No permission to execute procedure DB\.DBA\.RDF_GRAB/i.test(message)) {
          spongerPermissionDenied = true;
          return {probe,ok:false};
        }
        throw error;
      }
    }));
    for (const {probe,ok} of results) if(ok) found[probe.kind].push(probe.value);
  }
  const spongerModes=found.sponger;
  return {
    complete:true, inferenceRuleSets:found.inference, sameAsValues:found.sameAs,
    ifpValues:found.ifp, spongerModes,
    spongerOnModes:spongerModes.length ? ["describe","all"] : [],
    customInferenceRuleSets:true, spongerPermissionDenied,
  };
}


const select = async (
  endpoint: string,
  query: string,
  signal?: AbortSignal,
  transport: SparqlTransport = attributedSparqlFetch,
  requestTimeoutMs = 0,
  onIdentityResponse?: (entry: GraphServerIdentityResponse) => void,
): Promise<SparqlResults> => {
  // Every capability probe logs the exact query and complete upstream response under this ID.
  const requestId = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `metadata-${Date.now()}-${Math.random().toString(36).slice(2,10)}`;
  const indexedDbKey = graphServerMetadataStorageKey(endpoint);
  let indexedDbValue: string | null = null;
  let indexedDbReadError: string | null = null;
  try {
    indexedDbValue = await maestroStorageGetPersistent(indexedDbKey, true);
  } catch (error) {
    indexedDbReadError = error instanceof Error ? error.message : String(error);
  }
  browserLog.info("graph.metadata.indexeddb.diagnostic");
  browserLog.info("graph.metadata.indexeddb.value-before-request", {
    found: indexedDbValue !== null, rawValueLength: indexedDbValue?.length ?? 0,
    errorName: indexedDbReadError ? "IndexedDBReadError" : undefined,
  });
  const requestBody = JSON.stringify({
    addr: `@${endpoint}`, query,
    graphServerMetadataIndexedDbValue: indexedDbValue,
    graphServerMetadataIndexedDbReadError: indexedDbReadError,
  });
  const requestDiagnostic = [
    "Request: POST /proxy/api/sparql",
    `Request ID: ${requestId}`,
    `Endpoint: ${endpoint}`,
    "Content-Type: application/json",
    `Request body: ${requestBody}`,
  ].join("\n");
  const response = await transport("/proxy/api/sparql", {
    method: "POST",
    headers: {
      "x-maestro-debug-source": "urn:maestro:component:GraphServerMetadata",
      "x-maestro-debug-component": "GraphServerMetadata",
      "x-maestro-debug-request": requestId,
      "Content-Type": "application/json",
    },
    body: requestBody,
    signal: (() => {
      if (!requestTimeoutMs || requestTimeoutMs <= 0) return signal;
      const timeout = AbortSignal.timeout(requestTimeoutMs);
      return signal ? AbortSignal.any([signal, timeout]) : timeout;
    })(),
  });

  const responseHeaders = [...response.headers.entries()]
    .map(([name, value]) => `${name}: ${value}`)
    .join("\n");
  const raw = await response.text();
  onIdentityResponse?.({ probe: "Virtuoso identity/version", endpoint, request: requestDiagnostic,
    response: [`HTTP ${response.status} ${response.statusText}`.trim(), responseHeaders ? `Response headers:\n${responseHeaders}` : "", raw ? `Response body:\n${raw}` : "Response body: <empty>"].filter(Boolean).join("\n\n") });
  if (!response.ok) {
    const diagnostic = [
      `SPARQL HTTP ${response.status} ${response.statusText}`.trim(),
      requestDiagnostic,
      responseHeaders ? `Response headers:\n${responseHeaders}` : "",
      raw ? `Response body:\n${raw}` : "Response body: <empty>",
    ].filter(Boolean).join("\n\n");
    throw new Error(diagnostic);
  }

  let parsed: SparqlResults;
  try {
    parsed = JSON.parse(raw) as SparqlResults;
  } catch (error) {
    throw new Error([
      "Invalid SPARQL Results JSON returned by the graph server.",
      requestDiagnostic,
      `Response HTTP ${response.status} ${response.statusText}`.trim(),
      responseHeaders ? `Response headers:\n${responseHeaders}` : "",
      raw ? `Response body:\n${raw}` : "Response body: <empty>",
      `JSON parser: ${error instanceof Error ? error.message : String(error)}`,
    ].filter(Boolean).join("\n\n"));
  }
  parsed.__responseDigest = await digestText(raw);
  return parsed;
};

export async function graphServerSoftware(
  endpoint: string,
  signal?: AbortSignal,
  transport: SparqlTransport = attributedSparqlFetch,
  requestTimeoutMs = 0,
  onIdentityResponse?: (entry: GraphServerIdentityResponse) => void,
): Promise<GraphServerSoftware> {
  // Virtuoso reserves bif: as a built-in prefix. Use its built-in prefix
  // binding rather than an RDF namespace IRI.
  const query=createSparqlBuilder().buildQuery({kind:"select",projections:[
    "(bif:sys_stat('st_dbms_name') AS ?product)",
    "(bif:sys_stat('st_dbms_ver') AS ?version)",
    "(bif:sys_stat('st_build_date') AS ?buildDate)",
  ],prefixes:[{prefix:"bif",iri:"bif:"}],where:[],limit:1});

  const row = (await select(endpoint, query, signal, transport, requestTimeoutMs, onIdentityResponse))
    .results?.bindings?.[0];
  const product = row?.product?.value?.trim() ?? "";
  if (!/^(?:OpenLink )?Virtuoso(?:\s|$)/i.test(product)) {
    throw new Error("NOT_THAT_BRAND");
  }
  return {
    product,
    version: row?.version?.value?.trim() || null,
    buildDate: row?.buildDate?.value?.trim() ?? "",
  };
}

/** Identity probes are binary: only a valid expected response is a match.
 * All other outcomes are opaque NOT_THAT_BRAND results. */
async function tryVirtuosoSoftware(
  endpoint: string, signal?: AbortSignal, transport: SparqlTransport = attributedSparqlFetch,
  requestTimeoutMs = 0,
  onIdentityResponse?: (entry: GraphServerIdentityResponse) => void,
): Promise<GraphServerSoftware | null> {
  try { return await graphServerSoftware(endpoint, signal, transport, requestTimeoutMs, onIdentityResponse); }
  catch (error) {
    if (isVirtuosoSysStatSecurityError(error)) {
      // Vendor is known, but sys_stat metadata is inaccessible to this identity.
      return { product: "Virtuoso", version: null, buildDate: "" };
    }
    return null;
  }
}

/** Identify GraphDB through its documented Ontotext SYSINFO DESCRIBE result.
 * The dedicated proxy operation only permits this exact read-only query and
 * negotiates an RDF serialization; no general DESCRIBE endpoint is exposed. */
type GraphDbSoftwareEvidence = { software: GraphServerSoftware; responseDigest: string };
export async function graphDbSoftware(
  endpoint: string,
  signal?: AbortSignal,
  transport: SparqlTransport = attributedSparqlFetch,
  requestTimeoutMs = 0,
  onIdentityResponse?: (entry: GraphServerIdentityResponse) => void,
): Promise<GraphDbSoftwareEvidence | null> {
  const query = "DESCRIBE <http://www.ontotext.com/SYSINFO> FROM <http://www.ontotext.com/SYSINFO>";
  const requestBody = JSON.stringify({ addr: `@${endpoint}`, query, graphDbSysInfo: true });
  const timeout = requestTimeoutMs > 0 ? AbortSignal.timeout(requestTimeoutMs) : undefined;
  const response = await transport("/proxy/api/sparql", {
    method: "POST",
    headers: {
      "x-maestro-debug-source": "urn:maestro:component:GraphServerMetadata",
      "x-maestro-debug-component": "GraphServerMetadata",
      "Content-Type": "application/json",
    },
    body: requestBody,
    signal: timeout ? (signal ? AbortSignal.any([signal, timeout]) : timeout) : signal,
  });
  const raw = await response.text();
  onIdentityResponse?.({ probe: "GraphDB identity/version", endpoint, request: `POST /proxy/api/sparql\nEndpoint: ${endpoint}\nRequest body: ${requestBody}`, response: [`HTTP ${response.status} ${response.statusText}`.trim(), [...response.headers.entries()].map(([k,v])=>`${k}: ${v}`).join("\n") ? `Response headers:\n${[...response.headers.entries()].map(([k,v])=>`${k}: ${v}`).join("\n")}` : "", raw ? `Response body:\n${raw}` : "Response body: <empty>"].filter(Boolean).join("\n\n") });
  if (!response.ok) throw new Error(`GraphDB SYSINFO HTTP ${response.status}: ${raw.slice(0, 4000)}`);
  let payload: { graphResult?: unknown; contentType?: unknown };
  try { payload = JSON.parse(raw) as typeof payload; }
  catch { throw new Error("GraphDB SYSINFO proxy returned invalid JSON."); }
  if (typeof payload.graphResult !== "string") return null;
  const graphResult = payload.graphResult;
  const software = parseGraphDbSysInfo(graphResult);
  if (!software) return null;
  return { software, responseDigest: await digestText(graphResult) };
}

/** Identify QLever from its documented QLever-specific JSON result format. */
export async function qleverSoftware(endpoint: string, signal?: AbortSignal, transport: SparqlTransport = attributedSparqlFetch, requestTimeoutMs = 0, onIdentityResponse?: (entry: GraphServerIdentityResponse) => void): Promise<{ software: GraphServerSoftware; responseDigest: string } | null> {
  const timeout = requestTimeoutMs > 0 ? AbortSignal.timeout(requestTimeoutMs) : undefined;
  const query = "SELECT * WHERE { ?s ?p ?o } LIMIT 1";
  const requestBody = JSON.stringify({ addr: `@${endpoint}`, query, qleverProbe: true });
  const response = await transport("/proxy/api/sparql", { method: "POST",
    headers: { "x-maestro-debug-source": "urn:maestro:component:GraphServerMetadata", "x-maestro-debug-component": "GraphServerMetadata", "Content-Type": "application/json" },
    body: requestBody,
    signal: timeout ? (signal ? AbortSignal.any([signal, timeout]) : timeout) : signal,
  });
  const raw = await response.text();
  onIdentityResponse?.({ probe: "QLever identity/version", endpoint, request: `POST /proxy/api/sparql\nEndpoint: ${endpoint}\nRequest body: ${requestBody}`, response: [`HTTP ${response.status} ${response.statusText}`.trim(), [...response.headers.entries()].map(([k,v])=>`${k}: ${v}`).join("\n") ? `Response headers:\n${[...response.headers.entries()].map(([k,v])=>`${k}: ${v}`).join("\n")}` : "", raw ? `Response body:\n${raw}` : "Response body: <empty>"].filter(Boolean).join("\n\n") });
  if (!response.ok) return null;
  let payload: { qleverResult?: unknown; contentType?: unknown }; try { payload = JSON.parse(raw) as typeof payload; } catch { return null; }
  if (typeof payload.qleverResult !== "string" || typeof payload.contentType !== "string" ||
      !/^application\/qlever-results\+json(?:\s*;|$)/i.test(payload.contentType.trim())) return null;
  const software = parseQleverResults(payload.qleverResult); if (!software) return null;
  return { software, responseDigest: await digestText(payload.qleverResult) };
}
export async function graphServerDescription(
  endpoint: string,
  signal?: AbortSignal,
): Promise<string> {
  const iri = `<${endpoint.replace(/[<>]/g, "")}>`;

  const query=createSparqlBuilder().buildQuery({kind:"select",distinct:true,projections:["?description"],where:[
    `{ ?dataset <http://rdfs.org/ns/void#sparqlEndpoint> ${iri} . ?dataset ?p ?description . }
      UNION { ?service <http://www.w3.org/ns/sparql-service-description#endpoint> ${iri} . ?service ?p ?description . }
      UNION { ${iri} ?p ?description . }`,
    "VALUES ?p { <http://purl.org/dc/terms/description> <https://schema.org/description> <http://www.w3.org/2000/01/rdf-schema#comment> }",
    'FILTER(isLiteral(?description) && (LANG(?description) = "" || LANGMATCHES(LANG(?description), "en")))',
  ],limit:5});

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
export type BifRegistryEntry = { index: number; name: string; metadataLength: number; aliasCount: number };
export type BifFunctionMetadata = {
  registryIndex?: number;
  canonicalName: string; minArgCount: number | null; argCountIncrement: number | null;
  maxArgCount: number | null; returnType: BifMetadataTerm | null; aliases: BifMetadataTerm[];
  aliasStructure: { length: number; terms: BifMetadataTerm[] };
  flags: Record<string, BifMetadataTerm | null>;
  raw: Record<string, BifMetadataTerm | BifMetadataTerm[] | null>;
};
export type GraphServerCompilerCapabilities = {
  iriRank: boolean; bifContains: boolean; bifVector: boolean; bifSearchExcerpt: boolean;
  inferenceRuleSets: string[]; sameAsValues: string[]; ifpValues: string[];
  spongerModes: string[]; spongerOnModes: string[]; customInferenceRuleSets: boolean;
  wikibaseLabelService?: boolean;
};
const EMPTY_COMPILER_CAPABILITIES: GraphServerCompilerCapabilities = {
  iriRank: false, bifContains: false, bifVector: false, bifSearchExcerpt: false,
  inferenceRuleSets: [], sameAsValues: [], ifpValues: [], spongerModes: [], spongerOnModes: [],
  customInferenceRuleSets: false, wikibaseLabelService: false,
};
export type GraphServerMetadata = {
  schemaVersion: 5; endpoint: string; discoveredAt: string; software: GraphServerSoftware;
  compilerCapabilities: GraphServerCompilerCapabilities;
  /** Basic probes that have not completed; their false values mean "unknown". */
  unprobedCompilerCapabilities?: BasicCompilerCapability[];
  reasoning: GraphServerReasoningCapabilities;
  bif: { complete: boolean; functionCount: number; registryFunctionCount?: number; registryEntries?: BifRegistryEntry[];
    functions: BifFunctionMetadata[]; issues?: { index: number; name: string; reason: string }[] };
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
  return createSparqlBuilder().buildQuery({kind:"select",projections:["(bif:length(bif:bif_list_names(1)) AS ?count)"],
    prefixes:[{prefix:"bif",iri:"http://www.openlinksw.com/schemas/bif#"}],where:[],limit:1});
}
function bifRegistryDiscoveryQuery(indices:readonly number[]):string {
  const branches=indices.map(index=>"{ BIND("+index+" AS ?listedIndex) BIND(bif:aref(bif:bif_list_names(1), "+index+") AS ?listedName) }");
  return createSparqlBuilder().buildQuery({kind:"select",projections:[
    "?listedIndex","?listedName","(bif:length(?metadata) AS ?metadataLength)",
    "(bif:length(bif:get_keyword('aliases', ?metadata, '')) AS ?aliasCount)",
  ],prefixes:[{prefix:"bif",iri:"http://www.openlinksw.com/schemas/bif#"}],
    where:[branches.join("\\nUNION\\n"),"BIND(bif:bif_metadata(?listedName, 1) AS ?metadata)"]});
}
function bifMetadataQuery(functionIndices: readonly number[], metadataLength: number, aliasCount: number): string {
  const metadataFields=Array.from({length:metadataLength},(_,index)=>index).filter(index=>index!==3)
    .map(index=>"(bif:aref(?metadata, "+index+") AS ?meta"+index+")");
  const aliasFields=[
    "(bif:length(bif:get_keyword('aliases', ?metadata, '')) AS ?aliasCount)",
    ...Array.from({length:aliasCount},(_,index)=>"(bif:aref(bif:get_keyword('aliases', ?metadata, ''), "+index+") AS ?alias"+index+")"),
  ];
  const branches=functionIndices.map(index=>"{ BIND("+index+" AS ?listedIndex) BIND(bif:aref(bif:bif_list_names(1), "+index+") AS ?listedName) }");
  return createSparqlBuilder().buildQuery({kind:"select",
    projections:["?listedIndex","?listedName","(bif:length(?metadata) AS ?metadataLength)",...metadataFields,...aliasFields],
    prefixes:[{prefix:"bif",iri:"http://www.openlinksw.com/schemas/bif#"}],
    where:[branches.join("\nUNION\n"),"BIND(bif:bif_metadata(?listedName, 1) AS ?metadata)"]});
}
export function isExecutableBifName(name: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name);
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
  // The registry is authoritative for executable SPARQL names. Metadata's
  // name slot may be a display label or malformed on some Virtuoso versions.
  const canonicalName = row.listedName?.value ?? "";
  if (!isExecutableBifName(canonicalName))
    throw new Error("Virtuoso returned an invalid canonical BIF name.");
  const flags: Record<string, BifMetadataTerm | null> = {};
  for (const key of BIF_FLAG_FIELDS) flags[key] = (raw[key] as BifMetadataTerm | undefined) ?? null;
  const rawMaximum = integerTerm((raw.max_argcount as BifMetadataTerm | undefined) ?? null);
  return {
    registryIndex: integerTerm(term(row.listedIndex)) ?? undefined,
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
export type BifCatalogProgress = { functions: BifFunctionMetadata[]; functionCount: number; completedCount: number };
export type BifCatalogBatchError = { phase: "discovery" | "metadata"; start: number; end: number; error: unknown };
export type BasicCompilerCapability = "iriRank" | "bifContains" | "bifVector" | "bifSearchExcerpt";

const basicProbeBuilder=createSparqlBuilder();
const bifProbePrefix={prefix:"bif",iri:"http://www.openlinksw.com/schemas/bif#"};
const BASIC_COMPILER_PROBES: Record<BasicCompilerCapability, string> = {
  iriRank:basicProbeBuilder.buildQuery({kind:"select",projections:["(<LONG::IRI_RANK>(<urn:maestro:iri-rank-probe>) AS ?value)"],where:[],limit:1}),
  bifContains:basicProbeBuilder.buildQuery({kind:"select",projections:["?value"],prefixes:[bifProbePrefix],where:["?s ?p ?value . ?value bif:contains '\"MAESTRO_PROBE\"'"],limit:1}),
  bifVector:basicProbeBuilder.buildQuery({kind:"select",projections:["(bif:length(bif:vector('MAESTRO_PROBE')) AS ?value)"],prefixes:[bifProbePrefix],where:[],limit:1}),
  bifSearchExcerpt:basicProbeBuilder.buildQuery({kind:"select",projections:["(bif:search_excerpt(bif:vector('MAESTRO_PROBE'), 'MAESTRO_PROBE') AS ?value)"],prefixes:[bifProbePrefix],where:[],limit:1}),
};
const BASIC_COMPILER_CAPABILITIES = Object.keys(BASIC_COMPILER_PROBES) as BasicCompilerCapability[];

/** Probe one at a time. The first failure that is not "unsupported" stops the run,
 * so a throttled endpoint gets no further requests; the rest stay unprobed. */
async function probeBasicCompilerCapabilities(endpoint: string, names: readonly BasicCompilerCapability[],
  signal: AbortSignal | undefined, transport: SparqlTransport, requestTimeoutMs: number) {
  const found: Partial<Record<BasicCompilerCapability, boolean>> = {};
  let error: unknown;
  for (const name of names) {
    signal?.throwIfAborted();
    try { await select(endpoint, BASIC_COMPILER_PROBES[name], signal, transport, requestTimeoutMs); found[name] = true; }
    catch (caught) {
      if (signal?.aborted) throw caught;
      if (isUnsupportedVirtuosoCapabilityError(caught)) { found[name] = false; continue; }
      error = caught;
      break;
    }
  }
  return { found, unprobed: names.filter(name => found[name] === undefined), error };
}

export async function discoverGraphServerCompilerCapabilities(endpoint: string, signal?: AbortSignal,
  transport: SparqlTransport = attributedSparqlFetch, requestTimeoutMs = 0): Promise<GraphServerCompilerCapabilities> {
  const result = await probeBasicCompilerCapabilities(endpoint, BASIC_COMPILER_CAPABILITIES, signal, transport, requestTimeoutMs);
  if (result.error) throw result.error;
  return { ...EMPTY_COMPILER_CAPABILITIES, ...result.found };
}

/** Positive feature probe for the WDQS-compatible Wikibase label SERVICE.
 * Capability evidence, rather than endpoint-name matching, controls selection. */
export async function discoverWikibaseLabelServiceCapability(endpoint: string, signal?: AbortSignal,
  transport: SparqlTransport = attributedSparqlFetch, requestTimeoutMs = 0): Promise<boolean> {
  const query=createSparqlBuilder().buildQuery({kind:"select",projections:["?label"],where:[
    "VALUES ?s { <http://www.wikidata.org/entity/Q42> }",
    `SERVICE <http://wikiba.se/ontology#label> {
      <http://www.bigdata.com/rdf#serviceParam> <http://wikiba.se/ontology#language> "en,mul" .
      ?s <http://www.w3.org/2000/01/rdf-schema#label> ?label .
    }`,
  ],limit:1});
  try {
    const result = await select(endpoint, query, signal, transport, requestTimeoutMs);
    return Boolean(result.results?.bindings?.some(row => Boolean(row.label?.value?.trim())));
  } catch (error) {
    if (signal?.aborted) throw error;
    return false;
  }
}

export async function introspectGraphServerMetadata(endpoint: string, signal?: AbortSignal,
  transport: SparqlTransport = attributedSparqlFetch,
  onSoftware?: (software: GraphServerSoftware) => void,
  onBifProgress?: (progress: BifCatalogProgress) => void,
  onBifBatchError?: (failure: BifCatalogBatchError) => void,
  requestTimeoutMs = 0,
  onPhase?: (phase: string) => void,
  onCheckpoint?: (metadata: GraphServerMetadata) => Promise<void>,
  includeBifCatalog = false,
  baseMetadata?: GraphServerMetadata,
  onIdentityResponse?: (entry: GraphServerIdentityResponse) => void): Promise<GraphServerMetadata> {
  const discoveredAt = new Date().toISOString();
  const metadataDigest = await digestText(endpoint + "\n" + discoveredAt);
  let software: GraphServerSoftware = baseMetadata?.software ??
    { product: "Generic SPARQL Server", version: null, buildDate: "" };
  let identityResponseDigest = baseMetadata?.responseDigest ?? "";
  let reasoning: GraphServerReasoningCapabilities = baseMetadata?.reasoning ?? EMPTY_REASONING_CAPABILITIES;
  let compilerCapabilities: GraphServerCompilerCapabilities = baseMetadata?.compilerCapabilities ?? EMPTY_COMPILER_CAPABILITIES;

  let unprobed: BasicCompilerCapability[] = baseMetadata?.unprobedCompilerCapabilities ?? [];
  const unprobedField = () => unprobed.length ? { unprobedCompilerCapabilities: unprobed } : {};

  if (!baseMetadata) {
    // Implemented recognizers follow the supplied priority: Virtuoso (#1), QLever (#9), GraphDB (#12).
    // Products without probes remain gaps; Blazegraph (#11) lacks a qualifying unauthenticated version response.
    onPhase?.("Identifying graph-server software and version");
    const virtuoso = await tryVirtuosoSoftware(endpoint, signal, transport, requestTimeoutMs, onIdentityResponse);
    if (virtuoso) software = virtuoso;
    if (!/virtuoso/i.test(software.product)) {
      const qlever = await qleverSoftware(endpoint, signal, transport, requestTimeoutMs, onIdentityResponse).catch(() => null);
      if (qlever) { software = qlever.software; identityResponseDigest = qlever.responseDigest; }
    }
    if (!/^(?:virtuoso|qlever)$/i.test(software.product)) {
      const graphDb = await graphDbSoftware(endpoint, signal, transport, requestTimeoutMs, onIdentityResponse).catch(() => null);
      if (graphDb) { software = graphDb.software; identityResponseDigest = graphDb.responseDigest; }
    }
    onSoftware?.(software);
    if (!/virtuoso/i.test(software.product)) {
      reasoning = { ...EMPTY_REASONING_CAPABILITIES, complete: true };
      const wikibaseLabelService = /qlever/i.test(software.product)
        ? await discoverWikibaseLabelServiceCapability(endpoint, signal, transport, requestTimeoutMs)
        : false;
      compilerCapabilities = { ...EMPTY_COMPILER_CAPABILITIES, wikibaseLabelService };
      const payload = { schemaVersion: 5 as const, endpoint, discoveredAt, software, reasoning, compilerCapabilities,
        bif: { complete: true, functionCount: 0, registryFunctionCount: 0, registryEntries: [] as BifRegistryEntry[],
          functions: [] as BifFunctionMetadata[], issues: [] as {index:number;name:string;reason:string}[] },
        responseDigest: await digestText([identityResponseDigest, JSON.stringify(software), String(wikibaseLabelService)].join("\n")) };
      const metadata = { ...payload, metadataDigest };
      await onCheckpoint?.(metadata);
      return metadata;
    }
    onPhase?.("Probing basic SPARQL compiler capabilities");
    reasoning = EMPTY_REASONING_CAPABILITIES;
    const reasoningFields = {
      inferenceRuleSets: reasoning.inferenceRuleSets,
      sameAsValues: reasoning.sameAsValues,
      ifpValues: reasoning.ifpValues,
      spongerModes: reasoning.spongerModes,
      spongerOnModes: reasoning.spongerOnModes,
      customInferenceRuleSets: reasoning.customInferenceRuleSets,
    };
    // Keep the identity even if a later request is throttled, aborted or fails.
    await onCheckpoint?.({ schemaVersion: 5, endpoint, discoveredAt, software, reasoning,
      compilerCapabilities: { ...EMPTY_COMPILER_CAPABILITIES, ...reasoningFields },
      unprobedCompilerCapabilities: BASIC_COMPILER_CAPABILITIES,
      bif: { complete: false, functionCount: 0, registryEntries: [], functions: [], issues: [] },
      responseDigest: await digestText([identityResponseDigest, JSON.stringify(software)].join("\n")),
      metadataDigest });
    const basic = await probeBasicCompilerCapabilities(endpoint, BASIC_COMPILER_CAPABILITIES, signal, transport, requestTimeoutMs);
    unprobed = basic.unprobed;
    compilerCapabilities = { ...EMPTY_COMPILER_CAPABILITIES, ...basic.found, ...reasoningFields };
  } else {
    onSoftware?.(software);
  }
  if (!/virtuoso/i.test(software.product)) {
    const metadata = { ...baseMetadata!, discoveredAt, metadataDigest };
    await onCheckpoint?.(metadata);
    return metadata;
  }
  if (!includeBifCatalog) {
    const payload = { schemaVersion: 5 as const, endpoint, discoveredAt, software, reasoning, compilerCapabilities,...unprobedField(),
      bif: { complete: false, functionCount: 0, registryEntries: [] as BifRegistryEntry[],
        functions: [] as BifFunctionMetadata[], issues: [] as {index:number;name:string;reason:string}[] },
      responseDigest: await digestText([identityResponseDigest, JSON.stringify(software),
        JSON.stringify(reasoning), JSON.stringify(compilerCapabilities)].join("\n")) };
    const metadata = { ...payload, metadataDigest };
    await onCheckpoint?.(metadata);
    return metadata;
  }
  onPhase?.("Enumerating the Virtuoso BIF catalog");
  const partialBifResult = async (error: unknown, responseDigest = ""): Promise<GraphServerMetadata> => {
    if (signal?.aborted) throw error;
    const reason = error instanceof Error ? error.message : String(error);
    const issue = {index:-1,name:"",reason};
    onBifBatchError?.({phase:"discovery",start:-1,end:-1,error});
    const payload = {schemaVersion:5 as const,endpoint,discoveredAt,software,reasoning,compilerCapabilities,...unprobedField(),
      bif:{complete:false,functionCount:0,registryEntries:[] as BifRegistryEntry[],
        functions:[] as BifFunctionMetadata[],issues:[issue]},
      responseDigest:await digestText([responseDigest,reason].join("\\n"))};
    const metadata = {...payload,metadataDigest};
    await onCheckpoint?.(metadata);
    return metadata;
  };
  let countResult: SparqlResults;
  try {
    countResult = await select(endpoint, bifCountQuery(), signal, transport, requestTimeoutMs);
  } catch (error) {
    return partialBifResult(error);
  }
  const countRow = countResult.results?.bindings?.[0] as BifRow | undefined;
  const count = integerTerm(term(countRow?.count));
  if (count === null || count < 0 || count > 5000)
    return partialBifResult(new Error("Virtuoso returned an invalid or unsupported BIF registry size."),countResult.__responseDigest ?? "");
  // Identity/version came from the successful Virtuoso probe above.
  // Do not infer it again from the registry count response.
  if (count === 0) {
    const payload = { schemaVersion: 5 as const, endpoint, discoveredAt, software, reasoning, compilerCapabilities,...unprobedField(),
      bif: { complete: true, functionCount: 0, registryFunctionCount: 0, registryEntries: [] as BifRegistryEntry[],
        functions: [] as BifFunctionMetadata[], issues: [] as {index:number;name:string;reason:string}[] },
      responseDigest: await digestText(countResult.__responseDigest ?? "") };
    const metadata = { ...payload, metadataDigest };
    await onCheckpoint?.(metadata);
    return metadata;
  }
  // First discover each function's actual vector and alias lengths. Never
  // issue aref calls beyond a row's bounds: Virtuoso raises SR017 for those
  // indexes instead of returning an unbound value.
  const BIF_ENUMERATION_BATCH_SIZE = 32;
  const rows: BifRow[] = [];
  const bifIssues: {index:number;name:string;reason:string}[] = [];
  const responseDigests = [identityResponseDigest, countResult.__responseDigest ?? ""].filter(Boolean);
  const registryEntries: BifRegistryEntry[] = [];
  const persistCheckpoint = async (functions: BifFunctionMetadata[]) => {
    const payload = { schemaVersion: 5 as const, endpoint, discoveredAt, software, reasoning, compilerCapabilities,...unprobedField(),
      bif: { complete: false, functionCount: functions.length, registryFunctionCount: count,
        registryEntries: [...registryEntries], functions, issues: [...bifIssues] },
      responseDigest: await digestText(responseDigests.join("\n")) };
    await onCheckpoint?.({ ...payload, metadataDigest });
  };
  for (let start = 0; start < count; start += BIF_ENUMERATION_BATCH_SIZE) {
    const end = Math.min(count, start + BIF_ENUMERATION_BATCH_SIZE);
    const indices = Array.from({ length: end - start }, (_, offset) => start + offset);
    const branches = indices.map(index =>
      "{ BIND(" + index + " AS ?listedIndex) BIND(bif:aref(bif:bif_list_names(1), " + index + ") AS ?listedName) }");
    const discoveryQuery=bifRegistryDiscoveryQuery(indices);
    try {
      const discovery = await select(endpoint, discoveryQuery, signal, transport, requestTimeoutMs);
      const discoveryRows = discovery.results?.bindings as BifRow[] | undefined;
      if (!discoveryRows) throw new Error(`Virtuoso BIF discovery returned no bindings for registry entries ${start}–${end - 1}.`);
      if (discoveryRows.length !== indices.length) {
        const error = new Error(`Partial HTTP-success response: ${discoveryRows.length} of ${indices.length} registry rows returned.`);
        bifIssues.push({index:start,name:"",reason:error.message});
        onBifBatchError?.({phase:"discovery",start,end:end-1,error});
      }
      // Keep every valid row from a partial 200 response instead of discarding
      // the entire batch because one registry entry was omitted.
      rows.push(...discoveryRows);
      for (const row of discoveryRows) {
        const index = integerTerm(term(row.listedIndex));
        const name = term(row.listedName)?.value ?? "";
        const metadataLength = integerTerm(term(row.metadataLength));
        const aliasCount = integerTerm(term(row.aliasCount));
        if (index !== null && index >= start && index < end && isExecutableBifName(name) &&
            metadataLength !== null && metadataLength >= 4 && metadataLength <= 256 && metadataLength % 2 === 0 &&
            aliasCount !== null && aliasCount >= 0 && aliasCount <= 128 && aliasCount % 2 === 0 &&
            !registryEntries.some(entry => entry.index === index)) {
          registryEntries.push({ index, name, metadataLength, aliasCount });
        }
      }
      responseDigests.push(discovery.__responseDigest ?? "");
      await persistCheckpoint([]);
    } catch (error) {
      if (signal?.aborted) throw error;
      bifIssues.push({index:start,name:"",reason:error instanceof Error ? error.message : String(error)});
      onBifBatchError?.({phase:"discovery",start,end:end-1,error});
    }
  }
  const groups = new Map<string, { metadataLength: number; aliasCount: number; functionIndices: number[] }>();
  const byName = new Map<string, { row: BifRow; metadataLength: number; aliasCount: number; aliases: BifMetadataTerm[]; detailsLoaded: boolean }>();
  const seenRegistryIndices = new Set<number>();
  for (const row of rows) {
    const canonicalName = term(row.listedName)?.value ?? "";
    const registryIndex = integerTerm(term(row.listedIndex));
    const metadataLength = integerTerm(term(row.metadataLength));
    const aliasCount = integerTerm(term(row.aliasCount));
    if (!isExecutableBifName(canonicalName) || registryIndex === null || registryIndex < 0 || registryIndex >= count ||
        seenRegistryIndices.has(registryIndex) || metadataLength === null || metadataLength < 4 ||
        metadataLength > 256 || metadataLength % 2 !== 0 || aliasCount === null || aliasCount < 0 ||
        aliasCount > 128 || aliasCount % 2 !== 0 || byName.has(canonicalName)) {
      const index = registryIndex !== null && registryIndex >= 0 ? registryIndex : -1;
      const reason = canonicalName && !isExecutableBifName(canonicalName)
        ? "Registry name is not a valid executable BIF identifier; entry was excluded."
        : "Skipped a duplicate, malformed, or unsupported BIF registry row.";
      bifIssues.push({index,name:canonicalName,reason});
      onBifBatchError?.({phase:"discovery",start:index,end:index,error:new Error(reason)});
      continue;
    }
    seenRegistryIndices.add(registryIndex);
    const key = metadataLength + ":" + aliasCount;
    const group = groups.get(key) ?? { metadataLength, aliasCount, functionIndices: [] };
    group.functionIndices.push(registryIndex);
    groups.set(key, group);
    byName.set(canonicalName, { row, metadataLength, aliasCount, aliases: [], detailsLoaded:false });
  }
  // Failed discovery batches are intentionally skipped; successful batches
  // remain eligible for detail enumeration and are streamed to the caller.
  // Fetch each exact metadata shape in bounded batches. Every aref index is
  // now known to exist for every row in that request.
  for (const group of groups.values()) {
    for (let offset = 0; offset < group.functionIndices.length; offset += BIF_ENUMERATION_BATCH_SIZE) {
      const functionIndices = group.functionIndices.slice(offset, offset + BIF_ENUMERATION_BATCH_SIZE);
      try {
        const details = await select(endpoint,
          bifMetadataQuery(functionIndices, group.metadataLength, group.aliasCount), signal, transport, requestTimeoutMs);
        responseDigests.push(details.__responseDigest ?? "");
        const detailRows = details.results?.bindings as BifRow[] | undefined;
        if (!detailRows) throw new Error("Virtuoso BIF metadata details returned no bindings.");
        if (detailRows.length !== functionIndices.length) {
          const error = new Error(`Partial HTTP-success response: ${detailRows.length} of ${functionIndices.length} detail rows returned.`);
          bifIssues.push({index:functionIndices[0] ?? -1,name:"",reason:error.message});
          onBifBatchError?.({phase:"metadata",start:functionIndices[0] ?? -1,end:functionIndices[functionIndices.length-1] ?? -1,error});
        }
        for (const detail of detailRows) {
          const canonicalName = term(detail.listedName)?.value ?? "";
          const entry = byName.get(canonicalName);
          if (!entry || entry.metadataLength !== group.metadataLength || entry.aliasCount !== group.aliasCount) {
            const error = new Error("Skipped a BIF detail row that did not match the discovered registry shape.");
            bifIssues.push({index:functionIndices[0] ?? -1,name:canonicalName,reason:error.message});
            onBifBatchError?.({phase:"metadata",start:functionIndices[0] ?? -1,end:functionIndices[functionIndices.length-1] ?? -1,error});
            continue;
          }
          const aliases = Array.from({ length: group.aliasCount }, (_, aliasIndex) =>
            term(detail["alias" + aliasIndex])).filter((value): value is BifMetadataTerm => value !== null);
          if (aliases.length !== group.aliasCount) {
            const error = new Error(`Skipped incomplete alias metadata for ${canonicalName}.`);
            bifIssues.push({index:functionIndices[0] ?? -1,name:canonicalName,reason:error.message});
            onBifBatchError?.({phase:"metadata",start:functionIndices[0] ?? -1,end:functionIndices[functionIndices.length-1] ?? -1,error});
            continue;
          }
          entry.row = detail;
          entry.aliases = aliases;
          entry.detailsLoaded = true;
        }
        const completed = [...byName.values()].filter(entry => entry.detailsLoaded)
          .map(entry => makeBifFunction(entry.row, entry.metadataLength, entry.aliasCount, entry.aliases));
        onBifProgress?.({functions:completed,functionCount:count,completedCount:completed.length});
        await persistCheckpoint(completed);
      } catch (error) {
        if (signal?.aborted) throw error;
        bifIssues.push({index:group.functionIndices[offset] ?? -1,name:"",reason:error instanceof Error ? error.message : String(error)});
        onBifBatchError?.({phase:"metadata",start:offset,end:Math.min(group.functionIndices.length,offset+BIF_ENUMERATION_BATCH_SIZE)-1,error});
      }
    }
  }
  const functions: BifFunctionMetadata[] = [];
  for (const [name, entry] of byName) {
    const index = integerTerm(term(entry.row.listedIndex)) ?? -1;
    if (!entry.detailsLoaded) {
      bifIssues.push({index,name,reason:"BIF metadata details were not returned."});
      continue;
    }
    try { functions.push(makeBifFunction(entry.row, entry.metadataLength, entry.aliasCount, entry.aliases)); }
    catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      bifIssues.push({index,name,reason});
      onBifBatchError?.({phase:"metadata",start:index,end:index,error});
    }
  }
  const payload = { schemaVersion: 5 as const, endpoint, discoveredAt, software, reasoning, compilerCapabilities,...unprobedField(),
    bif: { complete: bifIssues.length === 0 && functions.length === count, functionCount: functions.length,
      registryFunctionCount: count, registryEntries, functions, issues: bifIssues },
    responseDigest: await digestText(responseDigests.join("\n")) };
  const metadata = { ...payload, metadataDigest };
  await onCheckpoint?.(metadata);
  return metadata;
}
const graphServerMetadataCache = new Map<string, GraphServerMetadata>();
const graphServerMetadataLoads = new Map<string, Promise<GraphServerMetadata>>();
const resumedBasicProbes = new Set<string>();

/** Finish only the basic probes a stored record is still missing, once per page session. */
async function resumeBasicProbes(metadata: GraphServerMetadata, signal: AbortSignal, transport: SparqlTransport,
  requestTimeoutMs: number, scope: MaestroQueryScope): Promise<GraphServerMetadata> {
  const missing = metadata.unprobedCompilerCapabilities ?? [];
  if (!missing.length || resumedBasicProbes.has(metadata.endpoint)) return metadata;
  resumedBasicProbes.add(metadata.endpoint);
  const basic = await probeBasicCompilerCapabilities(metadata.endpoint, missing, signal, transport, requestTimeoutMs);
  if (basic.unprobed.length === missing.length) return metadata;
  const updated: GraphServerMetadata = { ...metadata, unprobedCompilerCapabilities: basic.unprobed,
    compilerCapabilities: { ...metadata.compilerCapabilities, ...basic.found },
    responseDigest: await digestText([metadata.responseDigest, JSON.stringify(basic.found)].join("\n")) };
  await storeGraphServerMetadata(updated, signal, scope, true);
  return updated;
}
const GRAPH_METADATA_INDEXEDDB_DIAGNOSTIC = "STATE OF THE INDEXDB GRAPHMETADATA";
const GRAPH_SERVER_METADATA_STORAGE_PREFIX = "maestro-graph-server-metadata-v5:";
function graphServerMetadataStorageKey(endpoint: string): string {
  return GRAPH_SERVER_METADATA_STORAGE_PREFIX + encodeURIComponent(endpoint.trim());
}

/** Completed catalogs survive query changes, facet additions, and component remounts. */
export function getCachedGraphServerMetadata(endpoint: string): GraphServerMetadata | null {
  const metadata = graphServerMetadataCache.get(endpoint.trim()) ?? null;
  return metadata?.schemaVersion === 5 ? metadata : null;
}

/** Hydrate or replace the process-local catalog from a validated source. */
export function rememberGraphServerMetadata(metadata: GraphServerMetadata): void {
  if (metadata.schemaVersion !== 5 || metadata.bif.functionCount !== metadata.bif.functions.length)
    throw new Error("Graph Server metadata must have a consistent validated BIF function count before caching.");
  graphServerMetadataCache.set(metadata.endpoint.trim(), metadata);
  const profile: GraphServerCompilerProfile = { endpoint: metadata.endpoint, software: metadata.software,
    capabilities: metadata.compilerCapabilities };
  rememberGraphServerCompilerProfile(profile);
}

function validateGraphServerMetadata(metadata: GraphServerMetadata, endpoint: string): Promise<boolean> {
  if (metadata.schemaVersion !== 5 || metadata.endpoint !== endpoint ||
      typeof metadata.metadataDigest !== "string" || !metadata.metadataDigest ||
      (metadata.bif?.registryEntries !== undefined && (!Array.isArray(metadata.bif.registryEntries) ||
        metadata.bif.registryEntries.some(entry => !Number.isSafeInteger(entry.index) || entry.index < 0 ||
          typeof entry.name !== "string" || !Number.isSafeInteger(entry.metadataLength) ||
          !Number.isSafeInteger(entry.aliasCount)))) ||
      !metadata.software || typeof metadata.software.product !== "string" ||
      (metadata.software.version !== null && typeof metadata.software.version !== "string") ||
      typeof metadata.software.buildDate !== "string" ||
      (metadata.software.build !== undefined && typeof metadata.software.build !== "string") ||
      (!metadata.compilerCapabilities || (
        !["iriRank","bifContains","bifVector","bifSearchExcerpt","customInferenceRuleSets","wikibaseLabelService"].every(key => typeof metadata.compilerCapabilities?.[key as keyof GraphServerCompilerCapabilities] === "boolean") ||
        !["inferenceRuleSets","sameAsValues","ifpValues","spongerModes","spongerOnModes"].every(key => Array.isArray(metadata.compilerCapabilities?.[key as keyof GraphServerCompilerCapabilities]))
      )) ||
      typeof metadata.reasoning?.complete !== "boolean" || !Array.isArray(metadata.reasoning.inferenceRuleSets) || !Array.isArray(metadata.reasoning.sameAsValues) || !Array.isArray(metadata.reasoning.ifpValues) || !Array.isArray(metadata.reasoning.spongerModes) || typeof metadata.bif?.complete !== "boolean" || !Array.isArray(metadata.bif.functions) ||
      metadata.bif.functionCount !== metadata.bif.functions.length ||
      (metadata.bif.registryFunctionCount !== undefined && (!Number.isSafeInteger(metadata.bif.registryFunctionCount) || metadata.bif.registryFunctionCount < metadata.bif.functionCount))) return Promise.resolve(false);
  // metadataDigest identifies the discovery run and is intentionally invariant
  // while incremental snapshots gain additional registry/detail pieces.
  return Promise.resolve(true);
}

/** Cache validated metadata in memory first; persist best-effort to Personal Graph Server and IndexedDB. */
export async function storeGraphServerMetadata(metadata: GraphServerMetadata, signal: AbortSignal,
  scope: MaestroQueryScope, persistPersonal = true): Promise<void> {
  if (!await validateGraphServerMetadata(metadata, metadata.endpoint))
    throw new Error("Graph Server metadata failed digest validation.");
  signal.throwIfAborted();
  // Commit the browser cache before any remote Personal Graph Server write.
  // A page refresh or remote-store interruption must not discard a successful
  // introspection before the durable local cache has been populated.
  rememberGraphServerMetadata(metadata);
  const storageKey = graphServerMetadataStorageKey(metadata.endpoint);
  const encoded = encodePersistedMetadata(metadata);
  try {
    await retryMetadataOperation(() =>
      maestroStorageSetPersistent(storageKey, encoded, true), signal);
    // maestroStorageSetPersistent resolves only after the IndexedDB transaction commits.
    browserLog.info("graph.metadata.indexeddb.write-success", {
      storedLength: encoded.length, metadataDigest: metadata.metadataDigest,
      bifComplete: metadata.bif.complete, bifFunctionCount: metadata.bif.functionCount,
    });
  } catch (error) {
    browserLog.error("graph.metadata.indexeddb.write-failed", {
      storedLength: encoded.length, metadataDigest: metadata.metadataDigest,
      aborted: signal.aborted, error,
    });
    if (signal.aborted) throw error;
    // IndexedDB is a cache tier; a failure must not discard valid live metadata.
  }
  if (persistPersonal) {
    try { await retryMetadataOperation(() => persistGraphServerMetadata(metadata, signal, scope), signal); }
    catch (error) {
      if (signal.aborted) throw error;
      // Personal Graph persistence is best-effort; the local cache is already committed.
    }
  }
}

/** Run the explicitly requested reasoning and Sponger probes against already hydrated metadata. */
export async function probeGraphServerOptionalCapabilities(endpoint: string, signal: AbortSignal,
  transport: SparqlTransport = attributedSparqlFetch,
  scope: MaestroQueryScope = {tab:"view",ribbon:"perspectives"}): Promise<GraphServerMetadata> {
  const key = endpoint.trim();
  const metadata = getCachedGraphServerMetadata(key);
  if (!metadata) throw new Error("Graph Server metadata must be hydrated before optional capabilities can be probed.");
  if (!/virtuoso/i.test(metadata.software.product))
    throw new Error("Optional inference and Sponger probes are currently available only for Virtuoso.");
  signal.throwIfAborted();
  const reasoning = await discoverGraphServerReasoningCapabilities(key, signal, transport);
  signal.throwIfAborted();
  const compilerCapabilities = {
    ...metadata.compilerCapabilities,
    inferenceRuleSets: reasoning.inferenceRuleSets,
    sameAsValues: reasoning.sameAsValues,
    ifpValues: reasoning.ifpValues,
    spongerModes: reasoning.spongerModes,
    spongerOnModes: reasoning.spongerOnModes,
    customInferenceRuleSets: reasoning.customInferenceRuleSets,
  };
  const responseDigest = await digestText([metadata.responseDigest, JSON.stringify(reasoning)].join("\n"));
  const updated: GraphServerMetadata = {
    ...metadata, reasoning, compilerCapabilities, responseDigest,
  };
  await storeGraphServerMetadata(updated, signal, scope, true);
  return updated;
}

/** Load endpoint metadata from the cascading stores before discovering it.
 * Reads run in reverse persistence order: memory -> IndexedDB -> Personal Graph
 * Server -> proxy/live endpoint. Explicit refresh bypasses completed caches. */
export function loadGraphServerMetadata(endpoint: string, signal?: AbortSignal,
  transport: SparqlTransport = attributedSparqlFetch,
  onSoftware?: (software: GraphServerSoftware) => void,
  onBifProgress?: (progress: BifCatalogProgress) => void,
  onBifBatchError?: (failure: BifCatalogBatchError) => void,
  requestTimeoutMs = 0,
  scope: MaestroQueryScope = {tab:"view",ribbon:"perspectives"},
  onPhase?: (phase: string) => void,
  onIdentityResponse?: (entry: GraphServerIdentityResponse) => void): Promise<GraphServerMetadata> {
  const key = endpoint.trim();
  const current = graphServerMetadataLoads.get(key);
  if (current) return current;
  const cached = getCachedGraphServerMetadata(key);
  if (cached) {
    const notifyCached = () => {
      onSoftware?.(cached.software);
      onBifProgress?.({functions:cached.bif.functions,
        functionCount:cached.bif.registryFunctionCount ?? cached.bif.functionCount,
        completedCount:cached.bif.functions.length});
      onPhase?.("Using validated in-memory Graph Server metadata");
      return cached;
    };
    notifyCached();
    return resumeBasicProbes(cached, signal ?? new AbortController().signal, transport, requestTimeoutMs, scope);
  }
  const requestSignal = signal ?? new AbortController().signal;
  const pending = (async () => {
    requestSignal.throwIfAborted();
    onPhase?.("Reading Graph Server metadata from IndexedDB");
    const storageKey = graphServerMetadataStorageKey(key);
    let local: string | null = null;
    try {
      local = await retryMetadataOperation(() => maestroStorageGetPersistent(storageKey, true), requestSignal);
      browserLog.info("graph.metadata.indexeddb.read", {
        found: local !== null, rawValueLength: local?.length ?? 0,
        encoding: local?.startsWith("deflate-base64:") ? "deflate-base64" : local ? "plain-json" : null,
      });
    } catch (error) {
      if (requestSignal.aborted) throw error;
      browserLog.error("graph.metadata.indexeddb.read-error", { error });
      // A failed local read is a cache miss; continue to the next persistence tier.
    }
    if (local) {
      try {
        const parsed = decodePersistedMetadata(local);
        const valid = await validateGraphServerMetadata(parsed, key);
        browserLog.info("graph.metadata.indexeddb.decoded-value", {
          valid, metadataDigest: parsed.metadataDigest,
        });
        if (valid) {
          requestSignal.throwIfAborted();
          rememberGraphServerMetadata(parsed);
          onSoftware?.(parsed.software);
          onBifProgress?.({functions:parsed.bif.functions,
            functionCount:parsed.bif.registryFunctionCount ?? parsed.bif.functionCount,
            completedCount:parsed.bif.functions.length});
          onPhase?.("Using validated IndexedDB Graph Server metadata");
          return resumeBasicProbes(parsed, requestSignal, transport, requestTimeoutMs, scope);
        }
      } catch (error) {
        browserLog.error("graph.metadata.indexeddb.decode-or-validation-error", { error });
      }
    }
    requestSignal.throwIfAborted();
    onPhase?.("Reading Graph Server metadata from the Personal Graph Server");
    try {
      const personal = await retryMetadataOperation(() => readPersistedGraphServerMetadata(key, requestSignal, scope), requestSignal);
      if (personal && await validateGraphServerMetadata(personal, key)) {
        requestSignal.throwIfAborted();
        try {
          await retryMetadataOperation(() =>
            maestroStorageSetPersistent(graphServerMetadataStorageKey(key), encodePersistedMetadata(personal), true), requestSignal);
        } catch (error) {
          if (requestSignal.aborted) throw error;
          // The validated Personal Graph record remains usable even if its local cache write fails.
        }
        rememberGraphServerMetadata(personal);
        onSoftware?.(personal.software);
        onBifProgress?.({functions:personal.bif.functions,
          functionCount:personal.bif.registryFunctionCount ?? personal.bif.functionCount,
          completedCount:personal.bif.functions.length});
        onPhase?.("Using validated Personal Graph Server metadata");
        return resumeBasicProbes(personal, requestSignal, transport, requestTimeoutMs, scope);
      }
    } catch (error) {
      if (requestSignal.aborted) throw error;
      // An unavailable personal store falls through to proxy discovery.
    }
    requestSignal.throwIfAborted();
    onPhase?.("Discovering Graph Server metadata through the proxy");
    let discovered: GraphServerMetadata;
    try {
      discovered = await introspectGraphServerMetadata(key, requestSignal, transport,
        onSoftware, onBifProgress, onBifBatchError, requestTimeoutMs, onPhase,
        checkpoint => storeGraphServerMetadata(checkpoint, requestSignal, scope, true), false, undefined, onIdentityResponse);
    } catch (error) {
      browserLog.error("graph.metadata.discovery-failed", {
        aborted: requestSignal.aborted, error,
      });
      throw error;
    }
    browserLog.info("graph.metadata.discovery-complete", {
      metadataDigest: discovered.metadataDigest, bifComplete: discovered.bif.complete,
      bifFunctionCount: discovered.bif.functionCount,
      bifRegistryFunctionCount: discovered.bif.registryFunctionCount ?? null,
    });
    requestSignal.throwIfAborted();
    await storeGraphServerMetadata(discovered, requestSignal, scope, true);
    return discovered;
  })().finally(() => {
    if (graphServerMetadataLoads.get(key) === pending) graphServerMetadataLoads.delete(key);
  });
  graphServerMetadataLoads.set(key, pending);
  return pending;
}

/** Fill persisted BIF holes without restarting graph-server identification,
 * reasoning/compiler probes, or registry enumeration for entries already stored.
 * Only missing registry indexes are sent to Virtuoso. */
async function hydrateMissingBifEntries(metadata: GraphServerMetadata, options: {
  signal?: AbortSignal; transport?: SparqlTransport;
  onSoftware?: (software: GraphServerSoftware) => void;
  onProgress?: (progress: BifCatalogProgress) => void;
  onBatchError?: (failure: BifCatalogBatchError) => void;
  requestTimeoutMs?: number; scope?: MaestroQueryScope;
}): Promise<GraphServerMetadata> {
  const count = metadata.bif.registryFunctionCount;
  if (!Number.isSafeInteger(count) || (count ?? -1) < 0) return metadata;
  const registry = new Map<number, BifRegistryEntry>(
    (metadata.bif.registryEntries ?? []).map(entry => [entry.index, entry]));
  const functions = new Map<number, BifFunctionMetadata>();
  const registryIndexByName = new Map([...registry.values()].map(entry => [entry.name,entry.index]));
  for (const item of metadata.bif.functions) {
    const index = item.registryIndex ?? registryIndexByName.get(item.canonicalName);
    if (Number.isSafeInteger(index)) functions.set(index!, {...item,registryIndex:index});
  }
  const issues = [...(metadata.bif.issues ?? [])];
  const responseDigests: string[] = [];
  const signal = options.signal ?? new AbortController().signal;
  const transport = options.transport ?? attributedSparqlFetch;
  const scope = options.scope ?? {tab:"view" as const,ribbon:"perspectives" as const};
  // A lookup repairs each hole independently. This keeps the configured retry
  // count scoped to the one missing registry index rather than replaying a
  // multi-index request (and refetching already successful pieces).
  const batchSize = 1;
  const persist = async () => {
    signal.throwIfAborted();
    const nextResponseDigest = responseDigests.length
      ? await digestText([metadata.responseDigest, ...responseDigests].join("\n"))
      : metadata.responseDigest;
    responseDigests.length = 0;
    metadata = {
      ...metadata,
      bif: {
        ...metadata.bif,
        complete: false,
        functionCount: functions.size,
        registryFunctionCount: count,
        registryEntries: [...registry.values()].sort((a,b) => a.index-b.index),
        functions: [...functions.values()].sort((a,b) => (a.registryIndex ?? -1)-(b.registryIndex ?? -1)),
        issues: [...issues],
      },
      responseDigest: nextResponseDigest,
    };
    await storeGraphServerMetadata(metadata, signal, scope, true);
    options.onProgress?.({
      functions: metadata.bif.functions,
      functionCount: count!,
      completedCount: metadata.bif.functionCount,
    });
  };
  const missingRegistry = Array.from({length: count!}, (_, index) => index)
    .filter(index => !registry.has(index));
  for (let offset=0; offset<missingRegistry.length; offset+=batchSize) {
    signal.throwIfAborted();
    const indices = missingRegistry.slice(offset, offset+batchSize);
    const branches = indices.map(index =>
      "{ BIND(" + index + " AS ?listedIndex) BIND(bif:aref(bif:bif_list_names(1), " + index + ") AS ?listedName) }");
    const query=bifRegistryDiscoveryQuery(indices);
    try {
      const result = await retryMetadataOperation(
        () => select(metadata.endpoint, query, signal, transport, options.requestTimeoutMs ?? 0), signal);
      responseDigests.push(result.__responseDigest ?? "");
      for (const row of result.results?.bindings as BifRow[] ?? []) {
        const index = integerTerm(term(row.listedIndex));
        const name = term(row.listedName)?.value ?? "";
        const metadataLength = integerTerm(term(row.metadataLength));
        const aliasCount = integerTerm(term(row.aliasCount));
        if (index === null || !indices.includes(index) || !isExecutableBifName(name) ||
            metadataLength === null || metadataLength < 4 || metadataLength > 256 || metadataLength % 2 !== 0 ||
            aliasCount === null || aliasCount < 0 || aliasCount > 128 || aliasCount % 2 !== 0) continue;
        registry.set(index, {index,name,metadataLength,aliasCount});
        for (let i=issues.length-1;i>=0;i--) if (issues[i].index===index) issues.splice(i,1);
      }
      for (const index of indices) if (!registry.has(index)) {
        const error = new Error("Targeted BIF registry lookup did not return index " + index + ".");
        issues.push({index,name:"",reason:error.message});
        options.onBatchError?.({phase:"discovery",start:index,end:index,error});
      }
      await persist();
    } catch (error) {
      if (signal.aborted) throw error;
      for (const index of indices) {
        if (registry.has(index)) continue;
        issues.push({index,name:"",reason:error instanceof Error ? error.message : String(error)});
      }
      options.onBatchError?.({phase:"discovery",start:indices[0],end:indices.at(-1) ?? indices[0],error});
      await persist();
    }
  }

  const missingDetails = [...registry.values()]
    .filter(entry => !functions.has(entry.index))
    .sort((a,b) => a.index-b.index);
  const groups = new Map<string,{metadataLength:number;aliasCount:number;entries:BifRegistryEntry[]}>();
  for (const entry of missingDetails) {
    const key = entry.metadataLength + ":" + entry.aliasCount;
    const group = groups.get(key) ?? {metadataLength:entry.metadataLength,aliasCount:entry.aliasCount,entries:[]};
    group.entries.push(entry);
    groups.set(key,group);
  }
  for (const group of groups.values()) {
    for (let offset=0;offset<group.entries.length;offset+=batchSize) {
      signal.throwIfAborted();
      const entries = group.entries.slice(offset,offset+batchSize);
      const indices = entries.map(entry=>entry.index);
      try {
        const result = await retryMetadataOperation(
          () => select(metadata.endpoint,
            bifMetadataQuery(indices,group.metadataLength,group.aliasCount),
            signal,transport,options.requestTimeoutMs ?? 0), signal);
        responseDigests.push(result.__responseDigest ?? "");
        const rows = result.results?.bindings as BifRow[] | undefined;
        if (!rows) throw new Error("Targeted BIF metadata lookup returned no bindings.");
        for (const row of rows) {
          const index = integerTerm(term(row.listedIndex));
          const entry = index === null ? undefined : registry.get(index);
          if (!entry || !indices.includes(index!)) continue;
          const aliases = Array.from({length:entry.aliasCount},(_,i)=>term(row["alias"+i]))
            .filter((value):value is BifMetadataTerm=>value!==null);
          if (aliases.length !== entry.aliasCount) continue;
          try {
            functions.set(entry.index,makeBifFunction(row,entry.metadataLength,entry.aliasCount,aliases));
            for (let i=issues.length-1;i>=0;i--) if (issues[i].index===entry.index) issues.splice(i,1);
          } catch (error) {
            issues.push({index:entry.index,name:entry.name,reason:error instanceof Error?error.message:String(error)});
          }
        }
        for (const entry of entries) if (!functions.has(entry.index)) {
          const error = new Error("Targeted BIF metadata lookup did not return index " + entry.index + ".");
          issues.push({index:entry.index,name:entry.name,reason:error.message});
          options.onBatchError?.({phase:"metadata",start:entry.index,end:entry.index,error});
        }
        await persist();
      } catch (error) {
        if (signal.aborted) throw error;
        for (const entry of entries) if (!functions.has(entry.index))
          issues.push({index:entry.index,name:entry.name,reason:error instanceof Error?error.message:String(error)});
        options.onBatchError?.({phase:"metadata",start:indices[0],end:indices.at(-1) ?? indices[0],error});
        await persist();
      }
    }
  }
  for (let i=issues.length-1;i>=0;i--) {
    const index = issues[i].index;
    if (index >= 0 && registry.has(index) && functions.has(index)) issues.splice(i,1);
  }
  metadata = {
    ...metadata,
    bif: {
      ...metadata.bif,
      complete: registry.size === count && functions.size === count && issues.length === 0,
      functionCount: functions.size,
      registryFunctionCount: count,
      registryEntries: [...registry.values()].sort((a,b)=>a.index-b.index),
      functions: [...functions.values()].sort((a,b)=>(a.registryIndex??-1)-(b.registryIndex??-1)),
      issues,
    },
  };
  await storeGraphServerMetadata(metadata,signal,scope,true);
  options.onProgress?.({functions:metadata.bif.functions,functionCount:count!,completedCount:functions.size});
  return metadata;
}

/** Framework-wide BIF catalog entry point. It deliberately delegates to the
 * canonical metadata loader so every consumer gets memory -> IndexedDB ->
 * Personal Graph Server -> live Virtuoso discovery, with shared endpoint
 * deduplication and streamed batch progress. */
export async function loadGraphServerBifCatalog(endpoint: string, options: {
  signal?: AbortSignal;
  transport?: SparqlTransport;
  onSoftware?: (software: GraphServerSoftware) => void;
  onProgress?: (progress: BifCatalogProgress) => void;
  onBatchError?: (failure: BifCatalogBatchError) => void;
  requestTimeoutMs?: number;
  scope?: MaestroQueryScope;
} = {}): Promise<BifCatalogProgress> {
  let metadata = await loadGraphServerMetadata(endpoint, options.signal,
    options.transport ?? attributedSparqlFetch, options.onSoftware, options.onProgress,
    options.onBatchError, options.requestTimeoutMs ?? 0,
    options.scope ?? {tab:"view",ribbon:"perspectives"});
  if (!metadata.bif.complete && metadata.bif.registryFunctionCount === undefined) {
    const signal = options.signal ?? new AbortController().signal;
    const scope = options.scope ?? {tab:"view" as const,ribbon:"perspectives" as const};
    metadata = await introspectGraphServerMetadata(endpoint, signal,
      options.transport ?? attributedSparqlFetch, options.onSoftware, options.onProgress, options.onBatchError,
      options.requestTimeoutMs ?? 0, undefined,
      checkpoint => storeGraphServerMetadata(checkpoint, signal, scope, true), true, metadata);
  }
  if (!metadata.bif.complete && metadata.bif.registryFunctionCount !== undefined) {
    metadata = await hydrateMissingBifEntries(metadata, options);
  }
  return {functions:metadata.bif.functions,functionCount:metadata.bif.registryFunctionCount ?? metadata.bif.functionCount,
    completedCount:metadata.bif.functions.length};
}

/**
 * Explicit refresh shares the same endpoint lock as first-touch hydration.
 * A refresh joins an existing load instead of launching a second introspection;
 * when idle, it deliberately bypasses completed caches and replaces the catalog.
 */
async function readStoredGraphServerMetadata(endpoint: string, signal: AbortSignal,
  scope: MaestroQueryScope): Promise<GraphServerMetadata | null> {
  try {
    const local = await maestroStorageGetPersistent(graphServerMetadataStorageKey(endpoint), true);
    const parsed = local ? decodePersistedMetadata(local) : await readPersistedGraphServerMetadata(endpoint, signal, scope);
    return parsed && await validateGraphServerMetadata(parsed, endpoint) ? parsed : null;
  } catch (error) {
    if (signal.aborted) throw error;
    return null;
  }
}

/** A refresh runs only the basic probes, so it must not erase what was probed on request.
 * Results are dropped when the server software has changed. */
function carryProbedResults(earlier: GraphServerMetadata | null, next: GraphServerMetadata,
  includeBifCatalog: boolean): GraphServerMetadata {
  if (!earlier || earlier.software.product !== next.software.product ||
      earlier.software.version !== next.software.version) return next;
  const compilerCapabilities = { ...next.compilerCapabilities };
  const unprobed = (next.unprobedCompilerCapabilities ?? []).filter(name => {
    if (earlier.unprobedCompilerCapabilities?.includes(name)) return true;
    compilerCapabilities[name] = earlier.compilerCapabilities[name];
    return false;
  });
  const reasoning = earlier.reasoning.complete ? earlier.reasoning : next.reasoning;
  if (earlier.reasoning.complete) Object.assign(compilerCapabilities, {
    inferenceRuleSets: reasoning.inferenceRuleSets, sameAsValues: reasoning.sameAsValues,
    ifpValues: reasoning.ifpValues, spongerModes: reasoning.spongerModes,
    spongerOnModes: reasoning.spongerOnModes, customInferenceRuleSets: reasoning.customInferenceRuleSets,
  });
  return { ...next, reasoning, compilerCapabilities, unprobedCompilerCapabilities: unprobed,
    bif: includeBifCatalog ? next.bif : earlier.bif };
}

export function refreshGraphServerMetadata(endpoint: string, signal: AbortSignal,
  transport: SparqlTransport = attributedSparqlFetch,
  onSoftware?: (software: GraphServerSoftware) => void,
  onBifProgress?: (progress: BifCatalogProgress) => void,
  onBifBatchError?: (failure: BifCatalogBatchError) => void,
  requestTimeoutMs = 0,
  scope: MaestroQueryScope = {tab:"view",ribbon:"perspectives"},
  includeBifCatalog = false): Promise<GraphServerMetadata> {
  const key = endpoint.trim();
  const current = graphServerMetadataLoads.get(key);
  if (current) return current;
  // Do not let Browse render vendor-specific controls from the old identity
  // while the endpoint's new identity and capability lists are being checked.
  forgetGraphServerCompilerProfile(key);
  const pending = (async () => {
    signal.throwIfAborted();
    const earlier = getCachedGraphServerMetadata(key) ?? await readStoredGraphServerMetadata(key, signal, scope);
    const keep = (next: GraphServerMetadata) => carryProbedResults(earlier, next, includeBifCatalog);
    const refreshed = keep(await introspectGraphServerMetadata(key, signal, transport,
      onSoftware, onBifProgress, onBifBatchError, requestTimeoutMs, undefined,
      checkpoint => storeGraphServerMetadata(keep(checkpoint), signal, scope, true), includeBifCatalog));
    signal.throwIfAborted();
    const previous=graphServerMetadataCache.get(key);
    if(previous?.responseDigest===refreshed.responseDigest){
      // Endpoint data is unchanged, but IndexedDB may still be empty or have failed earlier.
      // Repair the durable browser cache without rewriting the Personal Graph record.
      await storeGraphServerMetadata(refreshed, signal, scope, false);
      return refreshed;
    }
    await storeGraphServerMetadata(refreshed, signal, scope, true);
    return refreshed;
  })().finally(() => {
    if (graphServerMetadataLoads.get(key) === pending) graphServerMetadataLoads.delete(key);
  });
  graphServerMetadataLoads.set(key, pending);
  return pending;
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
  const query=createSparqlBuilder().buildQuery({kind:"select",projections:["?json","?digest"],
    where:[`GRAPH <${graph}> { <${subject}> <${GRAPH_SERVER_METADATA_PREDICATE}> ?json ; <${GRAPH_SERVER_METADATA_DIGEST_PREDICATE}> ?digest . }`],limit:1});
  const rows=await selectPersonal(query,ctx,signal,"GraphServerMetadata:Read","view",scope);
  const json = rows[0]?.json?.value, digest = rows[0]?.digest?.value;
  if (typeof json !== "string" || typeof digest !== "string") return null;
  try {
    const parsed = decodePersistedMetadata(json);
    if (parsed.schemaVersion !== 5 || parsed.endpoint !== endpoint ||
        parsed.reasoning?.complete !== true || !Array.isArray(parsed.reasoning.inferenceRuleSets) || !Array.isArray(parsed.reasoning.sameAsValues) || !Array.isArray(parsed.reasoning.ifpValues) || !Array.isArray(parsed.reasoning.spongerModes) || typeof parsed.bif?.complete !== "boolean" || !Array.isArray(parsed.bif.functions) ||
        parsed.bif.functionCount !== parsed.bif.functions.length ||
        (parsed.bif.registryFunctionCount !== undefined && (!Number.isSafeInteger(parsed.bif.registryFunctionCount) || parsed.bif.registryFunctionCount < parsed.bif.functionCount)) ||
        parsed.metadataDigest !== digest) return null;
    return parsed;
  } catch { return null; }
}
/** Replace the RDF metadata only after a digest-verified introspection; partial BIF catalogs retain their valid entries and issue diagnostics. */
export async function persistGraphServerMetadata(metadata: GraphServerMetadata, signal: AbortSignal,
  scope: MaestroQueryScope): Promise<void> {
  if (metadata.reasoning?.complete !== true || metadata.bif.functionCount !== metadata.bif.functions.length)
    throw new Error("Graph Server metadata has an inconsistent BIF function count and cannot be persisted.");
  if (!metadata.metadataDigest)
    throw new Error("Graph Server metadata has no discovery digest; the previous catalog was preserved.");
  const ctx = await personalContext();
  const subject = graphServerMetadataSubject(ctx.base, metadata.endpoint);
  const graph = resolveGraph(GRAPH.GRAPH_SERVERS, ctx.base);
  const json = encodePersistedMetadata(metadata);
  if (json.length > 90_000) throw new Error("Compressed Graph Server metadata exceeds the personal RDF update limit.");
  const update=createSparqlBuilder().buildQuery({kind:"update",
    delete:`GRAPH <${graph}> { <${subject}> <${GRAPH_SERVER_METADATA_PREDICATE}> ?oldJson ; <${GRAPH_SERVER_METADATA_DIGEST_PREDICATE}> ?oldDigest . }`,
    insert:`GRAPH <${graph}> { <${subject}> <${GRAPH_SERVER_METADATA_PREDICATE}> ${JSON.stringify(json)} ; <${GRAPH_SERVER_METADATA_DIGEST_PREDICATE}> ${JSON.stringify(metadata.metadataDigest)} . }`,
    where:[`OPTIONAL { GRAPH <${graph}> { <${subject}> <${GRAPH_SERVER_METADATA_PREDICATE}> ?oldJson . } }
      OPTIONAL { GRAPH <${graph}> { <${subject}> <${GRAPH_SERVER_METADATA_DIGEST_PREDICATE}> ?oldDigest . } }`]});
  await updatePersonal(update, signal, undefined, "GraphServerMetadata:Persist", ctx.session, "view", scope);
}
