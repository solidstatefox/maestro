import { BoundedValueCache } from "./bounded-value-cache";
import { observeProxyFetch } from "./proxy-transport-observation";
import { compactFctIri, setFctIriPrefixProviders } from "./fct-iri";
import { proxyDebugHeaders } from "@/lib/proxy-debug";

const uriToShortform = new BoundedValueCache<string>(10000,2*1024*1024);
const uriToLabel = new BoundedValueCache<string>(10000,2*1024*1024);
const uriToIsSubject = new BoundedValueCache<boolean>(10000,2*1024*1024);
const namespaceToPrefix = new BoundedValueCache<string>(10000,2*1024*1024);
const namespaceToLabel = new BoundedValueCache<string>(10000,2*1024*1024);
let nextNamespaceNumber = 1;
let uriLabelRevision = 0;
const uriLabelListeners = new Set<() => void>();
export function subscribeUriLabels(listener: () => void) { uriLabelListeners.add(listener); return () => uriLabelListeners.delete(listener); }
export function getUriLabelRevision() { return uriLabelRevision; }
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

const observationQueue = new Map<string, { uri: string; isNamedGraph: boolean; addr: string }>();
let observationQueryAddr = "";
/** Keep observations bound to the query that supplied the URI, not mutable cookies. */
export function setObservationQueryAddr(addr: string) { const next = addr.trim(); if (observationQueryAddr !== next) { observationQueryAddr = next; publishUriLabels(); } }
function subjectStatusKey(uri: string) { return observationQueryAddr ? `${observationQueryAddr}\\u0000${uri}` : uri; }
export function knownUriIsSubject(uri: string): boolean | undefined { hydrate(); return uriToIsSubject.get(subjectStatusKey(uri)); }
let observationLifecycleListenersRegistered = false;
let observationFlushInFlight = false;
let observationTimer: ReturnType<typeof setTimeout> | undefined;
let observationFailures = 0;
let observationBytes = 0;
const OBSERVATION_BATCH_SIZE = 500;
const MAX_OBSERVATIONS = 5000;
const MAX_OBSERVATION_BYTES = 2 * 1024 * 1024;
type Observation = { uri: string; isNamedGraph: boolean; addr: string };
const observationKey = (item: Observation) => JSON.stringify([item.addr,item.uri]);
const observationSize = (item: Observation) => 128 + 4 * (item.addr.length + item.uri.length);
function removeObservation(key: string) {
  const old = observationQueue.get(key);
  if (old) { observationBytes -= observationSize(old); observationQueue.delete(key); }
}
function enqueueObservation(item: Observation) {
  if (!item.addr || observationSize(item) > MAX_OBSERVATION_BYTES) return;
  const key = observationKey(item), prior = observationQueue.get(key);
  removeObservation(key);
  item = {...item,isNamedGraph:item.isNamedGraph || !!prior?.isNamedGraph};
  observationQueue.set(key,item); observationBytes += observationSize(item);
  while (observationQueue.size > MAX_OBSERVATIONS || observationBytes > MAX_OBSERVATION_BYTES) {
    const oldest = observationQueue.keys().next().value;
    if (oldest === undefined) break;
    removeObservation(oldest);
  }
}
function scheduleObservationFlush(delay = 1000) {
  if (typeof window === "undefined" || observationTimer !== undefined || observationFlushInFlight || !observationQueue.size) return;
  observationTimer = setTimeout(() => { observationTimer=undefined; void flushUriObservations(); },delay);
}
function registerObservationFlushOnPageExit() {
  if (typeof window === "undefined" || observationLifecycleListenersRegistered) return;
  observationLifecycleListenersRegistered = true;
  window.addEventListener("pagehide", () => {
    if(observationTimer!==undefined)clearTimeout(observationTimer);
    observationTimer=undefined; void flushUriObservations(true);
  });
  window.addEventListener("pageshow", () => scheduleObservationFlush());
}
async function flushUriObservations(useBeacon = false) {
  if (typeof window === "undefined" || observationFlushInFlight || observationQueue.size === 0) return;
  const firstAddr = observationQueue.values().next().value?.addr ?? "";
  if (!firstAddr) return;
  const batch: Observation[] = [];
  for (const [key,item] of observationQueue) {
    if(item.addr!==firstAddr)continue;
    batch.push(item);removeObservation(key);
    if(batch.length>=OBSERVATION_BATCH_SIZE)break;
  }
  observationFlushInFlight = true;
  const debug = proxyDebugHeaders("uri-observations", "UriLabelObservationBatch");
  const payload = JSON.stringify({ service: "maestroTransport", operationId: "recordUriObservations", payload: {
    observations: batch, addr: firstAddr, _debug: {
      source: debug["X-Maestro-Debug-Source"], component: debug["X-Maestro-Debug-Component"], requestId: debug["X-Maestro-Debug-Request"],
    },
  } });
  let ok = false;
  try {
    if (useBeacon && typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      ok = navigator.sendBeacon("/proxy/api/service", new Blob([payload], { type: "application/json" }));
    } else {
      // Telemetry is best-effort, not a population query. Bound its own stalled transport.
      const response = await observeProxyFetch("/proxy/api/service", {
        method: "POST", headers: { "Content-Type": "application/json", ...debug },
        body: payload, signal: AbortSignal.timeout(15000), keepalive: useBeacon,
      });
      ok=response.ok;
      await response.body?.cancel();
    }
  } catch { /* bounded retry below */ }
  finally {
    observationFlushInFlight = false;
    observationFailures = ok ? 0 : Math.min(8,observationFailures+1);
    // Do not overwrite newly observed evidence with failed old batches. After
    // repeated failures drop best-effort telemetry, never live RDF results.
    if(!ok && observationFailures<5) for(const item of batch) {
      if(!observationQueue.has(observationKey(item)))enqueueObservation(item);
    }
    if(!useBeacon)scheduleObservationFlush(ok ? 100 : Math.min(60000,1000*2**observationFailures));
  }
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
    if (isSubject !== undefined && uriToIsSubject.get(subjectStatusKey(uri)) !== isSubject) { uriToIsSubject.set(subjectStatusKey(uri), isSubject); changed = true; }
    const isNamedGraph = record.isNamedGraph === true || /^(graph|ggg):\/\//i.test(uri);
    enqueueObservation({uri,isNamedGraph,addr:observationQueryAddr});
    registerObservationFlushOnPageExit();
    if (label && label !== uri && uriToLabel.get(uri) !== label) {
      uriToLabel.set(uri, label); changed = true;
    }
    if (shortform && shortform !== uri && uriToShortform.get(uri) !== shortform) {
      uriToShortform.set(uri, shortform);
    }
  }
  scheduleObservationFlush(observationQueue.size >= OBSERVATION_BATCH_SIZE && !observationFailures ? 0 : Math.min(60000,1000*2**observationFailures));
  if (changed) publishUriLabels();
}

/** Load missing labels into the same URI-label cache populated by Browse FCT results. */
export async function loadSharedUriLabels(args: { addr: string; uris: readonly string[]; preferredLanguage: string; signal?: AbortSignal }): Promise<void> {
  setSharedUriLabelLanguage(args.preferredLanguage);
  const uris = [...new Set(args.uris.filter(uri => uri && !knownUriLabel(uri)))].slice(0, 128);
  if (!uris.length || !args.addr.trim()) return;
  const safe = uris.filter(uri => !/[<>"{}|^`\\\s]/u.test(uri));
  if (!safe.length) return;
  const predicates = ['http://www.w3.org/2000/01/rdf-schema#label','http://data.europa.eu/s66#title','http://www.w3.org/2004/02/skos/core#prefLabel','http://xmlns.com/foaf/0.1/name','http://purl.org/dc/terms/title','http://purl.org/dc/elements/1.1/title','https://schema.org/name','http://schema.org/name','http://www.openlinksw.com/schemas/virtrdf#label'];
  const query = 'SELECT ?s ?p ?label WHERE { VALUES ?s { ' + safe.map(uri => '<' + uri + '>').join(' ') + ' } VALUES ?p { ' + predicates.map(uri => '<' + uri + '>').join(' ') + ' } ?s ?p ?label . FILTER(isLiteral(?label)) } ORDER BY STR(?s)';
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
  if(found.length){setObservationQueryAddr(args.addr);rememberShortforms(found);}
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
