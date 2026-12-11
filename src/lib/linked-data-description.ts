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
const REQUEST_TIMEOUT_MS = 5_000;
const ACCEPT = "text/turtle, application/rdf+xml;q=0.9, application/n-triples;q=0.8, text/n3;q=0.7, application/ld+json;q=0.65, application/trig;q=0.6, application/n-quads;q=0.5";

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
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]);
  try {
    for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount++) {
      const url = current.toString();
      if (visited.has(url)) throw new Error("Linked Data redirect cycle detected.");
      visited.add(url);
      await checkGraphServerDestination(url);
      const response = await fetch(url, { method: "GET", headers: { Accept: ACCEPT }, redirect: "manual", signal });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        await response.body?.cancel();
        if (!location) throw new Error(`Linked Data redirect HTTP ${response.status} did not include Location.`);
        if (redirectCount === MAX_REDIRECTS) throw new Error("Linked Data exceeded the five-redirect limit.");
        const next = new URL(location, current);
        next.hash = "";
        if (!(next.protocol === "http:" || next.protocol === "https:") || !permittedGraphServerTarget(next.toString()))
          throw new Error("Linked Data redirect targeted an unsafe URL.");
        current = next;
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`Linked Data HTTP ${response.status} ${response.statusText}.`);
      }
      const extension = parserExtension(response.headers.get("content-type") ?? "");
      if (!extension) {
        await response.body?.cancel();
        throw new Error(`Linked Data returned an unsupported RDF media type: ${response.headers.get("content-type") ?? "not reported"}.`);
      }
      const body = await boundedResponseText(response);
      const finalUrl = response.url || url;
      let parsed: LinkedDataTriple[];
      if (extension === ".jsonld") {
        const jsonld = (await import("jsonld")).default;
        const nquads = await jsonld.toRDF(JSON.parse(body), { base: finalUrl, format: "application/n-quads",
          documentLoader: async () => { throw new Error("External JSON-LD contexts are disabled for safe Linked Data dereferencing."); } });
        parsed = await parseRdfDocument(String(nquads), ".nq", finalUrl) as LinkedDataTriple[];
      } else {
        parsed = await parseRdfDocument(body, extension, finalUrl) as LinkedDataTriple[];
      }
      // A redirected document may describe its final URI rather than the
      // original alias. Preserve the requested fragment when checking both.
      const redirectedResource = finalUrl + requested.hash;
      const targetIris = new Set([iri, redirectedResource]);
      // Keep only direct statements about the requested resource. The
      // endpoint's bounded DESCRIBE remains authoritative for its own graph.
      const triples = parsed.filter(triple =>
        (triple.subject.termType === "NamedNode" && targetIris.has(triple.subject.value)) ||
        (triple.object.termType === "NamedNode" && targetIris.has(triple.object.value)));
      return { status: "complete", requestedUrl: iri, finalUrl, triples };
    }
    throw new Error("Linked Data redirect limit exceeded.");
  } catch (error) {
    if (requestSignal.aborted) throw requestSignal.reason;
    return { status: "failed", requestedUrl: iri, triples: [], error: error instanceof Error ? error.message : String(error) };
  }
}
