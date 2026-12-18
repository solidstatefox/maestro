import { BoundedValueCache } from "./bounded-value-cache";
import { compactFctIri, setFctIriPrefixProviders } from "./fct-iri";

const uriToShortform = new BoundedValueCache<string>(10000,2*1024*1024);
const uriToLabel = new BoundedValueCache<string>(10000,2*1024*1024);
const uriToIsSubject = new BoundedValueCache<boolean>(10000,2*1024*1024);
let subjectStatusAddr = "";
const namespaceToPrefix = new BoundedValueCache<string>(10000,2*1024*1024);
const namespaceToLabel = new BoundedValueCache<string>(10000,2*1024*1024);
let nextNamespaceNumber = 1;
let uriLabelRevision = 0;
const uriLabelListeners = new Set<() => void>();
export function subscribeUriLabels(listener: () => void) { uriLabelListeners.add(listener); return () => uriLabelListeners.delete(listener); }
export function getUriLabelRevision() { return uriLabelRevision; }
export function knownUriIsSubject(uri: string): boolean | undefined { return uriToIsSubject.get(subjectStatusKey(uri)); }
export function setUriLabelQueryAddr(addr: string) {
  const next = addr.trim();
  if (subjectStatusAddr !== next) { subjectStatusAddr = next; publishUriLabels(); }
}


function publishUriLabels() { uriLabelRevision++; for (const listener of uriLabelListeners) listener(); }
let sharedUriLabelLanguage = "";
function setSharedUriLabelLanguage(language: string) {
  if (sharedUriLabelLanguage && sharedUriLabelLanguage !== language) { uriToLabel.clear(); publishUriLabels(); }
  sharedUriLabelLanguage = language;
}
let hydrated = false;

/** Namespace prefixes and labels taken from the public vocabularies' RDF/ RDFS descriptions. */
function syncCuriePrefixProviders() {
  setFctIriPrefixProviders(Object.fromEntries(
    [...namespaceToPrefix].map(([namespace, prefix]) => [prefix, namespace]),
  ));
}

const KNOWN_NAMESPACE_METADATA = [
  { namespace: "http://www.w3.org/1999/02/22-rdf-syntax-ns#", prefix: "rdf", label: "RDF Syntax" },
  { namespace: "http://www.w3.org/2000/01/rdf-schema#", prefix: "rdfs", label: "RDF Schema" },
  { namespace: "http://www.w3.org/2002/07/owl#", prefix: "owl", label: "Web Ontology Language" },
  { namespace: "http://www.w3.org/2001/XMLSchema#", prefix: "xsd", label: "XML Schema Datatypes" },
  { namespace: "http://purl.org/dc/terms/", prefix: "dcterms", label: "DCMI Metadata Terms" },
  { namespace: "http://purl.org/dc/elements/1.1/", prefix: "dc", label: "Dublin Core Metadata Element Set" },
  { namespace: "http://www.w3.org/2004/02/skos/core#", prefix: "skos", label: "SKOS Vocabulary" },
  { namespace: "http://rdfs.org/scot/ns#", prefix: "scot", label: "Social Semantic Cloud of Tags Ontology" },
  { namespace: "http://www.w3.org/2002/01/bookmark#", prefix: "bookmark", label: "Annotea Bookmark Schema" },
  { namespace: "http://www.w3.org/2000/10/annotation-ns#", prefix: "a", label: "Annotea Annotation Schema" },
  { namespace: "http://rdfs.org/sioc/ns#", prefix: "sioc", label: "Semantically-Interlinked Online Communities Ontology" },
  { namespace: "https://schema.org/", prefix: "schema", label: "Schema.org Vocabulary" },
  { namespace: "http://xmlns.com/foaf/0.1/", prefix: "foaf", label: "Friend of a Friend Vocabulary" },
  { namespace: "http://www.w3.org/2006/vcard/ns#", prefix: "vcard", label: "vCard Ontology" },
  { namespace: "https://vos.openlinksw.com/owiki/wiki/VOS/VirtFacetBrowserAPIs#", prefix: "vfct", label: "Virtuoso Faceted Browser API" },
] as const;

for (const item of KNOWN_NAMESPACE_METADATA) {
  namespaceToPrefix.set(item.namespace, item.prefix);
  namespaceToLabel.set(item.namespace, item.label);
}

function hydrate() {
  // URI labels are derived from live FCT responses and namespace splitting. Do
  // not restore a monolithic persisted map; large stores can exhaust browser memory.
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
}

/** Merge namespace prefix/label metadata discovered from public LOD ontology documents. */
export function rememberNamespaceMetadata(input: unknown) {
  if (!Array.isArray(input)) return;
  for (const entry of input) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const namespace = typeof record.namespace === "string" ? record.namespace.trim() : "";
    const prefix = typeof record.prefix === "string" ? record.prefix.trim() : "";
    const label = typeof record.label === "string" ? record.label.trim() : "";
    if (!namespace) continue;
    if (prefix) namespaceToPrefix.set(namespace, prefix);
    if (label) namespaceToLabel.set(namespace, label);
  }
  syncCuriePrefixProviders();
}

/** Replace the active community prefix map; never overwrite actual RDF labels. */
export function setNamespacePrefixSource(prefixes: Record<string, string>) {
  setFctIriPrefixProviders(prefixes);
  namespaceToPrefix.clear();
  for (const item of KNOWN_NAMESPACE_METADATA) namespaceToPrefix.set(item.namespace, item.prefix);
  for (const [prefix, namespace] of Object.entries(prefixes)) {
    if (!/^[a-z][a-z0-9_.-]*$/i.test(prefix) || !/^https?:\/\//i.test(namespace)) continue;
    if (!namespaceToPrefix.has(namespace)) namespaceToPrefix.set(namespace, prefix);
  }
  syncCuriePrefixProviders();
  // The older labels were computed with a different prefix source.
  uriToShortform.clear();
}

/** Return the known human-readable title of a namespace, when available. */
export function toNamespaceLabel(namespace: string): string | undefined {
  return namespaceToLabel.get(namespace);
}

function subjectStatusKey(uri: string) { return subjectStatusAddr ? `${subjectStatusAddr}\u0000${uri}` : uri; }

export function rememberShortforms(input: unknown) {
  hydrate();
  if (!Array.isArray(input)) return;
  let changed = false;
  for (const entry of input) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const uri = typeof record.uri === "string" ? record.uri.trim() : "";
    const shortform = typeof record.shortform === "string" ? record.shortform.trim() : "";
    const label = typeof record.label === "string" ? record.label.trim() : "";
    const isSubject = typeof record.isSubject === "boolean" ? record.isSubject : undefined;
    if (!uri) continue;
    if (isSubject !== undefined && uriToIsSubject.get(subjectStatusKey(uri)) !== isSubject) {
      uriToIsSubject.set(subjectStatusKey(uri), isSubject);
      changed = true;
    }
    if (label && label !== uri && uriToLabel.get(uri) !== label) {
      uriToLabel.set(uri, label);
      changed = true;
    }
    if (shortform && shortform !== uri && uriToShortform.get(uri) !== shortform) {
      uriToShortform.set(uri, shortform);
    }
  }
  if (changed) publishUriLabels();
}

/**
 * Endpoint-aware query construction hook for shared URI-label resolution.
 *
 * Builders must return standard SPARQL that projects the subject, predicate,
 * and literal label as ?s, ?p, and ?label respectively. The endpoint remains
 * the execution target (addr); builders only construct the query text.
 */
export interface UriLabelSparqlBuilder {
  readonly id?: string;
  buildLabelQuery(input: {
    endpoint: string;
    uris: readonly string[];
    predicates: readonly string[];
    preferredLanguage: string;
  }): string;
}

const WIKIDATA_LABEL_BUILDER_ID = "https://w3id.org/maestro/sparql-builder#WikidataLabelService";
const WIKIDATA_LABEL_ENDPOINTS = new Set([
  "https://query-next.wikidata.org/sparql",
  "https://query-scholarly-next.wikidata.org/sparql",
]);

/** WDQS label-service builder shared by the standard and Scholarly GS graphs. */
function wikidataLabelSparqlBuilder(): UriLabelSparqlBuilder {
  return Object.freeze({
    id: WIKIDATA_LABEL_BUILDER_ID,
    buildLabelQuery(input) {
      const languages = input.preferredLanguage === "all" && typeof navigator !== "undefined"
        ? navigator.languages.map(language => language.toLowerCase()).filter(language => /^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/.test(language))
        : [input.preferredLanguage.toLowerCase()];
      const language = languages.length ? languages.join(",") : "en";
      // Language values are inserted as a SPARQL string literal, not an IRI.
      const safeLanguage = /^[a-z]{2,8}(?:-[a-z0-9]{1,8})*(?:,[a-z]{2,8}(?:-[a-z0-9]{1,8})*)*$/.test(language)
        ? language : "en";
      return [
        "PREFIX wikibase: <http://wikiba.se/ontology#>",
        "PREFIX bd: <http://www.bigdata.com/rdf#>",
        "PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>",
        "SELECT ?s ?p ?label WHERE {",
        "  VALUES ?s { " + input.uris.map(uri => "<" + uri + ">").join(" ") + " }",
        "  SERVICE wikibase:label {",
        '    bd:serviceParam wikibase:language "' + safeLanguage + '".',
        "  }",
        "  BIND(rdfs:label AS ?p)",
        "  BIND(?sLabel AS ?label)",
        "  FILTER(isLiteral(?label))",
        // WDQS supplies the entity ID as a fallback when no label exists.
        "  FILTER(STR(?label) != REPLACE(STR(?s), \"^.*[/#]\", \"\"))",
        "}",
        "ORDER BY STR(?s)",
      ].join("\\n");
    },
  });
}

/** Resolve a builder declaration attached to the selected GS endpoint. */
function endpointUriLabelBuilder(endpoint: string): UriLabelSparqlBuilder | undefined {
  const normalized = endpoint.trim().replace(/\\/+$/, "").toLowerCase();
  if ([...WIKIDATA_LABEL_ENDPOINTS].some(value => value.replace(/\\/+$/, "").toLowerCase() === normalized))
    return wikidataLabelSparqlBuilder();
  return undefined;
}

const URI_LABEL_PREDICATES = [
  'http://www.w3.org/2000/01/rdf-schema#label',
  'http://data.europa.eu/s66#title',
  'http://www.w3.org/2004/02/skos/core#prefLabel',
  'http://xmlns.com/foaf/0.1/name',
  'http://purl.org/dc/terms/title',
  'http://purl.org/dc/elements/1.1/title',
  'https://schema.org/name',
  'http://schema.org/name',
  'http://www.openlinksw.com/schemas/virtrdf#label',
] as const;

/** The legacy query is the default, preserving existing behavior exactly. */
function buildDefaultUriLabelQuery(uris: readonly string[], predicates: readonly string[]): string {
  return 'SELECT ?s ?p ?label WHERE { VALUES ?s { ' +
    uris.map(uri => '<' + uri + '>').join(' ') +
    ' } VALUES ?p { ' + predicates.map(uri => '<' + uri + '>').join(' ') +
    ' } ?s ?p ?label . FILTER(isLiteral(?label)) } ORDER BY STR(?s)';
}

/** Load missing labels into the same URI-label cache populated by Browse FCT results. */
export async function loadSharedUriLabels(args: {
  addr: string;
  uris: readonly string[];
  preferredLanguage: string;
  signal?: AbortSignal;
  builder?: UriLabelSparqlBuilder;
}): Promise<void> {
  setSharedUriLabelLanguage(args.preferredLanguage);
  const uris = [...new Set(args.uris.filter(uri => uri && !knownUriLabel(uri)))].slice(0, 128);
  if (!uris.length || !args.addr.trim()) return;
  const safe = uris.filter(uri => !/[<>"{}|^\x60\\\s]/u.test(uri));
  if (!safe.length) return;
  const predicates = URI_LABEL_PREDICATES;
  let query: string;
  try {
    const builder = args.builder ?? endpointUriLabelBuilder(args.addr);
    query = builder
      ? builder.buildLabelQuery({
          endpoint: args.addr,
          uris: safe,
          predicates,
          preferredLanguage: args.preferredLanguage,
        }).trim()
      : "";
  } catch {
    // A graph-provided builder is an optional optimization, never a label
    // availability dependency. Preserve the established query on failure.
    query = "";
  }
  if (!query) query = buildDefaultUriLabelQuery(safe, predicates);
  const response = await fetch('/proxy/api/sparql', { method:'POST', cache:'no-store', signal:args.signal, headers:{'Content-Type':'application/json','x-maestro-language':args.preferredLanguage}, body:JSON.stringify({addr:args.addr,query}) });
  if (!response.ok) return;
  const data = await response.json() as {results?:{bindings?:Array<Record<string,{type:string;value:string;[key:string]:unknown}>>}};
  const priority = new Map(predicates.map((uri,index) => [uri,index]));
  const candidates = new Map<string,Array<{rank:number;lang:string;value:string}>>();
  for (const row of data.results?.bindings ?? []) { const uri=row.s?.value, pred=row.p?.value, label=row.label; const rank=priority.get(pred ?? ''); if(!uri || rank===undefined || label?.type!=='literal' || !label.value.trim()) continue; const list=candidates.get(uri) ?? []; list.push({rank,lang:String(label['xml:lang'] ?? '').toLowerCase(),value:label.value}); candidates.set(uri,list); }
  const languages=args.preferredLanguage==='all' && typeof navigator!=='undefined' ? navigator.languages.map(value=>value.toLowerCase()) : [args.preferredLanguage.toLowerCase()];
  const languageRank=(value:string)=>{const index=languages.findIndex(language=>value===language||value.startsWith(language+'-'));return index<0?languages.length+1:index;};
  const found:Array<{uri:string;label:string}>=[];
  for (const [uri,list] of candidates) { list.sort((a,b)=>a.rank-b.rank || languageRank(a.lang)-languageRank(b.lang)); found.push({uri,label:list[0].value}); }
  if(found.length){ setUriLabelQueryAddr(args.addr); rememberShortforms(found); }
}
function splitNamespace(uri: string): { namespace: string; local: string } {
  const hash = uri.lastIndexOf("#");
  if (hash >= 0 && hash < uri.length - 1) return { namespace: uri.slice(0, hash + 1), local: uri.slice(hash + 1) };
  const slash = uri.lastIndexOf("/");
  if (slash >= 0 && slash < uri.length - 1) return { namespace: uri.slice(0, slash + 1), local: uri.slice(slash + 1) };
  const colon = uri.lastIndexOf(":");
  if (colon >= 0 && colon < uri.length - 1) return { namespace: uri.slice(0, colon + 1), local: uri.slice(colon + 1) };
  return { namespace: "", local: uri };
}

export type EntityType = "Class" | "Property" | "Role" | "OBJECT";

function formatEntityLabel(label: string, entityType?: EntityType): string {
  // Preserve local-name casing, but make vocabulary prefixes consistent.
  label = label.replace(/^([A-Za-z][A-Za-z0-9_.-]*):([^/].*)$/, (_whole, prefix: string, local: string) =>
    `${prefix.toLowerCase()}:${local}`);
  if (!entityType || entityType === "OBJECT") return label;
  if (entityType === "Class") {
    // Capitalize class words, never the QName prefix.
    const match = /^([a-z][a-z0-9_.-]*:)([^/].*)$/.exec(label);
    if (match) return match[1] + match[2].replace(/\b[a-zA-Z]/g, (part) => part.toUpperCase());
    return label.replace(/\b[a-zA-Z]/g, (part) => part.toUpperCase());
  }
  if (entityType === "Property" || entityType === "Role") {
    // Lowercase each word
    return label.replace(/\b[a-zA-Z]+/g, (match) => match.toLowerCase());
  }
  return label;
}

/** Strip an RDF fragment marker from class fallback names (not from URI identifiers). */
function classLocalLabel(label: string, entityType?: EntityType): string {
  if (entityType !== "Class") return label;
  return label.replace(/^#+(?=[^#\s])/u, "");
}

/** A real label already observed from RDF, without creating a shortform or issuing a request. */
export function knownUriLabel(uri: string): string | undefined {
  return uriToLabel.get(uri.trim());
}

export function toLabel(value: string, entityType?: EntityType, isSubject?: boolean): string {
  const uri = value.trim();
  if (!uri) return formatEntityLabel(value, entityType);
  hydrate();
  // URI resources that are not subjects are intentionally shown as their
  // original IRI; this is independent of whether a label literal was found.
  const subjectStatus = isSubject ?? uriToIsSubject.get(subjectStatusKey(uri));
  if (subjectStatus === false && /^[A-Za-z][A-Za-z0-9+.-]*:/u.test(uri)) return uri;
  const realLabel = uriToLabel.get(uri);
  if (realLabel && realLabel !== uri) return formatEntityLabel(classLocalLabel(realLabel, entityType), entityType);
  const known = uriToShortform.get(uri);
  if (known && known !== uri) return formatEntityLabel(classLocalLabel(known, entityType), entityType);
  if (known === uri) uriToShortform.delete(uri);
  if (!/^[a-z][a-z0-9+.-]*:/i.test(uri) || !/^https?:\/\//i.test(uri) && !uri.includes("/")) return formatEntityLabel(classLocalLabel(value, entityType), entityType);
  const { namespace, local } = splitNamespace(uri);
  if (!namespace || !local) return formatEntityLabel(value, entityType);
  let decodedLocal: string;
  try { decodedLocal = decodeURIComponent(local); }
  catch { decodedLocal = local; }
  // Reuse the same Sheet/built-in CURIE registry and nsN minting service as
  // FCT XML and SPARQL serialization. The label cache remains presentation-only.
  const generatedLabel = compactFctIri(uri) ?? decodedLocal;
  const mintedPrefix = /^([A-Za-z][A-Za-z0-9_.-]*):/.exec(generatedLabel)?.[1];
  if (mintedPrefix) namespaceToPrefix.set(namespace, mintedPrefix);
  const generatedNumber = /^ns(\d+)$/.exec(mintedPrefix ?? "");
  if (generatedNumber) nextNamespaceNumber = Math.max(nextNamespaceNumber, Number(generatedNumber[1]) + 1);
  uriToShortform.set(uri, generatedLabel);
  return formatEntityLabel(classLocalLabel(generatedLabel, entityType), entityType);
}


/** Presentation-only snapshot: the worker never reads browser storage or requests labels. */
export function snapshotTensorLabels() {
  return {labels:[...uriToLabel],shortforms:[...uriToShortform],prefixes:[...namespaceToPrefix],nextNamespaceNumber};
}
