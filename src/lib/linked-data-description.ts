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

/**
 * DBpedia's /page/ path is an HTML document URL, not its Linked Data entity
 * identifier. Map only this exact DBpedia host/path convention to /resource/
 * for RDF content negotiation, while retaining both HTTP and HTTPS entity
 * spellings because DBpedia RDF datasets commonly use the HTTP namespace.
 */
export function dbpediaPageResourceIris(iri: string): { requestUrl: string; resourceIris: string[] } | null {
  try {
    const page = new URL(iri);
    if (page.hostname.toLowerCase() !== "dbpedia.org" || !page.pathname.startsWith("/page/")) return null;
    const resourcePath = page.pathname.replace(/^\\/page\\//, "/resource/");
    if (resourcePath === "/resource/" || resourcePath.includes("/../")) return null;
    const httpsResource = new URL(page.toString());
    httpsResource.protocol = "https:";
    httpsResource.pathname = resourcePath;
    httpsResource.search = "";
    const httpResource = new URL(httpsResource.toString());
    httpResource.protocol = "http:";
    return { requestUrl: httpsResource.toString(), resourceIris: [httpsResource.toString(), httpResource.toString()] };
  } catch { return null; }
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
  const dbpediaResource = dbpediaPageResourceIris(iri);
  const requestUrl = new URL(dbpediaResource?.requestUrl ?? requested);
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
      const targetIris = new Set([iri, ...(dbpediaResource?.resourceIris ?? []), redirectedResource]);
      // Retain direct statements about the requested resource and declarations
      // that refer to its directly advertised superclass/equivalent class.
      const classLinks = new Set([RDFS_SUBCLASS, OWL_EQUIVALENT_CLASS]);
      const relatedClasses = new Set(targetIris);
      let expanded = true;
      while (expanded) {
        expanded = false;
        for (const triple of parsed) {
          if (triple.subject.termType === "NamedNode" && relatedClasses.has(triple.subject.value) &&
              classLinks.has(triple.predicate.value) && triple.object.termType === "NamedNode" &&
              !relatedClasses.has(triple.object.value)) {
            relatedClasses.add(triple.object.value);
            expanded = true;
          }
        }
      }
      const direct = parsed.filter(triple =>
        (triple.subject.termType === "NamedNode" && targetIris.has(triple.subject.value)) ||
        (triple.object.termType === "NamedNode" && relatedClasses.has(triple.object.value)));
      const included = new Set(direct);
      const blankNodes = new Set(direct
        .filter(triple => triple.subject.termType === "NamedNode" && targetIris.has(triple.subject.value) &&
          triple.object.termType === "BlankNode")
        .map(triple => triple.object.value));
      const queue = [...blankNodes];
      for (let index = 0; index < queue.length; index++) {
        const current = queue[index];
        for (const triple of parsed) {
          if (triple.subject.termType !== "BlankNode" || triple.subject.value !== current || included.has(triple)) continue;
          included.add(triple);
          if (triple.object.termType === "BlankNode" && !blankNodes.has(triple.object.value)) {
            blankNodes.add(triple.object.value);
            queue.push(triple.object.value);
          }
        }
      }
      const triples = [...included];
      return { status: "complete", requestedUrl: iri, finalUrl, triples };
    }
    throw new Error("Linked Data redirect limit exceeded.");
  } catch (error) {
    if (requestSignal.aborted) throw requestSignal.reason;
    const timedOut = error instanceof Error &&
      (error.name === "TimeoutError" || /aborted due to timeout|timed out/i.test(error.message));
    return { status: "failed", requestedUrl: iri, triples: [],
      error: timedOut
        ? `Linked Data dereferencing timed out after ${REQUEST_TIMEOUT_MS / 1000} seconds.`
        : error instanceof Error ? error.message : String(error) };
  }
}
