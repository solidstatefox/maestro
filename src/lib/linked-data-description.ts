import { checkGraphServerDestination, permittedGraphServerTarget } from "@/lib/graph-server-target";
import { parseRdfDocument } from "@/lib/rdf-to-sparql";

export type LinkedDataTerm = {
  termType: "NamedNode" | "BlankNode" | "Literal";
  value: string;
  language?: string;
  datatype?: { value: string };
};
export type LinkedDataTriple = { subject: LinkedDataTerm; predicate: LinkedDataTerm; object: LinkedDataTerm };
export type LinkedDataDescription = {
  status: "complete" | "skipped" | "failed";
  requestedUrl?: string;
  finalUrl?: string;
  triples: LinkedDataTriple[];
  error?: string;
};

const MAX_DOCUMENT_BYTES = 1_000_000;
const MAX_REDIRECTS = 5;
const REQUEST_TIMEOUT_MS = 20_000;
const ACCEPT = "text/turtle, application/rdf+xml;q=0.9, application/n-triples;q=0.8, text/n3;q=0.7, application/ld+json;q=0.65, application/trig;q=0.6, application/n-quads;q=0.5";
/** Preserve nested Undici/TLS/socket causes instead of reducing network failures to "fetch failed". */
function describeDereferenceCause(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current !== undefined && current !== null; depth++) {
    if (current instanceof Error) {
      const details = [current.name, current.message];
      const record = current as Error & { code?: unknown; errno?: unknown; syscall?: unknown; hostname?: unknown; address?: unknown; port?: unknown; cause?: unknown };
      for (const key of ["code", "errno", "syscall", "hostname", "address", "port"] as const) {
        if (record[key] !== undefined) details.push(`${key}=${String(record[key])}`);
      }
      parts.push(details.filter(Boolean).join(" "));
      current = record.cause;
    } else if (typeof current === "object") {
      const record = current as Record<string, unknown>;
      parts.push(Object.entries(record).filter(([key, value]) =>
        key !== "cause" && (typeof value === "string" || typeof value === "number" || typeof value === "boolean"))
        .map(([key, value]) => `${key}=${String(value)}`).join(" "));
      current = record.cause;
    } else {
      parts.push(String(current));
      break;
    }
  }
  return parts.filter(Boolean).join(" <- ") || String(error);
}


function parserExtension(contentType: string): string | null {
  const mime = contentType.split(";", 1)[0].trim().toLowerCase();
  if (mime === "text/turtle" || mime === "application/x-turtle") return ".ttl";
  if (mime === "application/rdf+xml" || mime === "application/xml" || mime === "text/xml") return ".rdf";
  if (mime === "application/n-triples" || mime === "text/plain") return ".nt";
  if (mime === "text/n3" || mime === "text/rdf+n3") return ".n3";
  if (mime === "application/trig") return ".trig";
  if (mime === "application/n-quads") return ".nq";
  if (mime === "application/ld+json") return ".jsonld";
  return null;
}

async function boundedResponseText(response: Response): Promise<string> {
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (Number.isFinite(declared) && declared > MAX_DOCUMENT_BYTES) throw new Error("Linked Data document exceeds the 1 MB limit.");
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > MAX_DOCUMENT_BYTES) {
        await reader.cancel();
        throw new Error("Linked Data document exceeds the 1 MB limit.");
      }
      chunks.push(next.value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

export type LinkedDataCategoryProperties = { outgoing: string[]; incoming: string[] };

const SH_PROPERTY = "http://www.w3.org/ns/shacl#property";
const SH_PATH = "http://www.w3.org/ns/shacl#path";
const RDFS_SUBCLASS = "http://www.w3.org/2000/01/rdf-schema#subClassOf";
const RDFS_DOMAIN = "http://www.w3.org/2000/01/rdf-schema#domain";
const RDFS_RANGE = "http://www.w3.org/2000/01/rdf-schema#range";
const OWL_EQUIVALENT_CLASS = "http://www.w3.org/2002/07/owl#equivalentClass";
const OWL_ON_PROPERTY = "http://www.w3.org/2002/07/owl#onProperty";
const DOMAIN_PREDICATES = new Set([RDFS_DOMAIN, "https://schema.org/domainIncludes", "http://schema.org/domainIncludes"]);
const RANGE_PREDICATES = new Set([RDFS_RANGE, "https://schema.org/rangeIncludes", "http://schema.org/rangeIncludes"]);

/** Extract predicates declared for a class by SHACL property shapes,
 * OWL restrictions, and RDF Schema/Schema.org domain and range declarations.
 * Failed or unsupported Linked Data lookups deliberately produce no filter:
 * the graph-server Record description remains available.
 */
export function discoverLinkedDataCategoryProperties(
  description: LinkedDataDescription,
  categoryIri: string,
): LinkedDataCategoryProperties {
  const empty = { outgoing: [] as string[], incoming: [] as string[] };
  if (description.status !== "complete") return empty;
  const triples = description.triples;
  const classes = new Set([categoryIri]);
  for (const triple of triples) {
    if (triple.subject.termType === "NamedNode" && triple.subject.value === categoryIri &&
        [RDFS_SUBCLASS, OWL_EQUIVALENT_CLASS].includes(triple.predicate.value) &&
        triple.object.termType === "NamedNode") classes.add(triple.object.value);
  }
  const shapeNodes = new Set<string>();
  for (const triple of triples) {
    if (triple.subject.termType === "NamedNode" && triple.subject.value === categoryIri &&
        [SH_PROPERTY, RDFS_SUBCLASS, OWL_EQUIVALENT_CLASS].includes(triple.predicate.value) &&
        triple.object.termType === "BlankNode") shapeNodes.add(triple.object.value);
  }
  // Follow only blank-node objects from the class's own SHACL/OWL structures.
  // This retains property-shape paths without importing unrelated document data.
  const queue = [...shapeNodes];
  for (let index = 0; index < queue.length; index++) {
    const current = queue[index];
    for (const triple of triples) {
      if (triple.subject.termType !== "BlankNode" || triple.subject.value !== current ||
          triple.object.termType !== "BlankNode" || shapeNodes.has(triple.object.value)) continue;
      shapeNodes.add(triple.object.value);
      queue.push(triple.object.value);
    }
  }
  const outgoing = new Set<string>();
  const incoming = new Set<string>();
  for (const triple of triples) {
    if (triple.subject.termType === "BlankNode" && shapeNodes.has(triple.subject.value) &&
        [SH_PATH, OWL_ON_PROPERTY].includes(triple.predicate.value) &&
        triple.object.termType === "NamedNode") outgoing.add(triple.object.value);
    if (triple.subject.termType === "NamedNode" && triple.object.termType === "NamedNode" &&
        classes.has(triple.object.value)) {
      if (DOMAIN_PREDICATES.has(triple.predicate.value)) outgoing.add(triple.subject.value);
      if (RANGE_PREDICATES.has(triple.predicate.value)) incoming.add(triple.subject.value);
    }
  }
  return { outgoing: [...outgoing].sort(), incoming: [...incoming].sort() };
}

/**
 * Dereference an HTTP(S) resource as Linked Data. Redirects are followed
 * manually so every destination is checked before a request is made. This
 * helper is additive: failures are returned as evidence and never throw away
 * the graph-server description already obtained by Record SELECT.
 */
export async function fetchLinkedDataDescription(iri: string, requestSignal: AbortSignal): Promise<LinkedDataDescription> {
  let requested: URL;
  try { requested = new URL(iri); } catch { return { status: "skipped", triples: [] }; }
  const requestUrl = new URL(requested);
  requestUrl.hash = "";
  if (!(requestUrl.protocol === "http:" || requestUrl.protocol === "https:") || !permittedGraphServerTarget(requestUrl.toString())) {
    return { status: "skipped", triples: [] };
  }
  let current = requestUrl;
  const visited = new Set<string>();
  const redirects: string[] = [];
  let stage = "validating the requested destination";
  let responseStatus: number | undefined;
  let responseStatusText = "";
  let responseContentType = "";
  let responseUrl = requestUrl.toString();
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]);
  try {
    for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount++) {
      const url = current.toString();
      if (visited.has(url)) throw new Error("Linked Data redirect cycle detected.");
      visited.add(url);
      stage = "checking redirect destination safety";
      await checkGraphServerDestination(url);
      stage = "requesting an RDF representation";
      const response = await fetch(url, { method: "GET", headers: { Accept: ACCEPT }, redirect: "manual", signal });
      responseStatus = response.status;
      responseStatusText = response.statusText;
      responseContentType = response.headers.get("content-type") ?? "";
      responseUrl = response.url || url;
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        await response.body?.cancel();
        if (!location) throw new Error(`Linked Data redirect HTTP ${response.status} did not include Location.`);
        if (redirectCount === MAX_REDIRECTS) throw new Error("Linked Data exceeded the five-redirect limit.");
        const next = new URL(location, current);
        next.hash = "";
        redirects.push(`HTTP ${response.status} ${url} -> ${next.toString()}`);
        if (!(next.protocol === "http:" || next.protocol === "https:") || !permittedGraphServerTarget(next.toString()))
          throw new Error("Linked Data redirect targeted an unsafe URL.");
        current = next;
        continue;
      }
      stage = "validating the HTTP response";
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`HTTP ${response.status} ${response.statusText || "(no status text)"}`);
      }
      stage = "validating the RDF response media type";
      const extension = parserExtension(responseContentType);
      if (!extension) {
        await response.body?.cancel();
        throw new Error(`The server returned ${responseContentType || "no Content-Type"} instead of a supported RDF representation.`);
      }
      stage = "reading the RDF response body";
      const body = await boundedResponseText(response);
      const finalUrl = responseUrl;
      let parsed: LinkedDataTriple[];
      stage = `parsing RDF response as ${responseContentType}`;
      if (extension === ".jsonld") {
        const jsonld = (await import("jsonld")).default;
        const nquads = await jsonld.toRDF(JSON.parse(body), { base: finalUrl, format: "application/n-quads",
          documentLoader: async () => { throw new Error("External JSON-LD contexts are disabled for safe Linked Data dereferencing."); } });
        parsed = await parseRdfDocument(String(nquads), ".nq", finalUrl) as LinkedDataTriple[];
      } else {
        parsed = await parseRdfDocument(body, extension, finalUrl) as LinkedDataTriple[];
      }
      // The RDF representation is authoritative. Statement subjects need not
      // equal the retrieval URI or final representation URL, so retain the
      // complete parsed document without provider-specific IRI rewriting.
      const triples = parsed;
      return { status: "complete", requestedUrl: iri, finalUrl, triples };
    }
    throw new Error("Linked Data redirect limit exceeded.");
  } catch (error) {
    if (requestSignal.aborted) throw requestSignal.reason;
    const cause = describeDereferenceCause(error);
    const timedOut = (error instanceof Error &&
      (error.name === "TimeoutError" || /aborted due to timeout|timed out/i.test(error.message))) ||
      /timeout|timed out/i.test(cause);
    const diagnostic = [
      "Linked Data dereferencing failed.",
      `Stage: ${stage}.`,
      `Requested IRI: ${iri}`,
      `Request URL: ${requestUrl.toString()}`,
      `Redirects: ${redirects.length ? redirects.join(" | ") : "none"}`,
      `Final URL: ${responseUrl || current.toString()}`,
      `HTTP response: ${responseStatus === undefined ? "no response received" : `${responseStatus} ${responseStatusText}`.trim()}`,
      `Content-Type: ${responseContentType || "not reported"}`,
      `Accept sent: ${ACCEPT}`,
      `Cause: ${timedOut ? `request timed out after ${REQUEST_TIMEOUT_MS / 1000} seconds; ${cause}` : cause}`,
    ];
    return { status: "failed", requestedUrl: iri, finalUrl: responseUrl || current.toString(), triples: [], error: diagnostic.join("\n") };
  }
}
