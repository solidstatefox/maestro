/**
 * One Record SELECT projection used by Browse session 0 and pivot sessions.
 * The endpoint returns RDF terms, never HTML. Both the default table and
 * graph-stored formatters consume the same immutable FCT DESCRIBE snapshot.
 */
import { cachedFetchFct } from "@/lib/client-query-cache";
import { proxyDebugHeaders } from "@/lib/proxy-debug";
import { componentRetryHeaders } from "@/lib/maestro-component-retry";
import { personalContext, selectPersonal } from "@/lib/client-personal-sparql";
import type { LinkedDataImportTriple } from "@/lib/linked-data-import";
import type { RdfTermKind, RecordValueTerm } from "@/lib/bnode";
import { rdfBindingIdentity } from "@/lib/rdf-term-identity";

export type RecordDescriptionRequest = {
  queryXml: string;
  value: string;
  termType: Exclude<RdfTermKind, "bnode">;
  datatype?: string;
  lang?: string;
  focusPredicate?: string;
  typeFilter?: string;
  includeLinkedData?: boolean;
  linkedDataGraph?: string;
  graphs?: readonly string[];
  limit: number;
  preferredLanguage: string;
  signal: AbortSignal;
  retryRevision?: number;
  operationClockId?: string;
};

export type RecordDescriptionResponse = {
  rows: RecordValueTerm[];
  triples: Array<{subject:{termType:"NamedNode"|"BlankNode";value:string};predicate:{termType:"NamedNode";value:string};object:{termType:"NamedNode"|"BlankNode"|"Literal";value:string;datatype?:string;language?:string};sources:string[]}>;
  describeTriples: LinkedDataImportTriple[];
  dereferencedTriples: LinkedDataImportTriple[];
  dereferencedTripleDelta: LinkedDataImportTriple[];
  xml: string;
  incomplete: boolean;
  query: string;
  debug: string;
  linkedData?: { status: "complete" | "skipped" | "failed"; requestedUrl?: string; finalUrl?: string; tripleCount?: number; error?: string };
  categoryLinkedData?: { status: "complete" | "skipped" | "failed"; requestedUrl?: string; finalUrl?: string; outgoingPropertyCount?: number; incomingPropertyCount?: number; error?: string };
  graphServer?: { status: "complete" | "partial" | "failed"; httpStatus?: number; error?: string };
  personalGraphError?: string;
};

/** XML 1.0 text must not contain C0 controls, U+FFFE/U+FFFF or
 * unpaired UTF-16 surrogates. Virtuoso can return all of these in labels. */
export const cleanRecordXmlText = (value: string): string => value.replace(
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "\uFFFD"
).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "\uFFFD");
const escapeXml = (value: string) => cleanRecordXmlText(value).replace(/&/g, "&amp;").replace(/</g, "&lt;")
  .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
/** Resolve fragment-only predicates emitted by graph stores without their
 * original RDF document base, so SHACL receives absolute RDF predicates. */
export function normalizeRecordPredicateIri(predicate: string, focusIri: string): string {
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(predicate)) return predicate;
  if (!predicate.startsWith("#")) return predicate;
  try { return new URL(predicate, focusIri).href; } catch { return predicate; }
}

type RecordFormatterTriple = {
  subject: string;
  subjectType: "uri" | "bnode";
  predicate: string;
  object: string;
  objectType: RdfTermKind;
  datatype?: string;
  lang?: string;
  sources: string[];
};

/** Return dereferenced property/value pairs not already represented by DESCRIBE.
 * RDF-term identity compares expanded IRIs and preserves object kind, datatype and language. */
export function recordDereferenceDelta(
  describeTriples: RecordFormatterTriple[],
  dereferenceTriples: RecordFormatterTriple[],
): RecordFormatterTriple[] {
  const predicateIdentity = (predicate: string) => rdfBindingIdentity({ type: "uri", value: predicate });
  const objectIdentity = (triple: RecordFormatterTriple) => rdfBindingIdentity({
    type: triple.objectType === "uri" ? "uri" : triple.objectType === "bnode" ? "bnode" : "literal",
    value: triple.object,
    ...(triple.datatype ? { datatype: triple.datatype } : {}),
    ...(triple.lang ? { "xml:lang": triple.lang } : {}),
  });
  const describeValuesByProperty = new Map<string, Set<string>>();
  for (const triple of describeTriples) {
    const property = predicateIdentity(triple.predicate);
    let values = describeValuesByProperty.get(property);
    if (!values) {
      values = new Set<string>();
      describeValuesByProperty.set(property, values);
    }
    values.add(objectIdentity(triple));
  }

  const addedValuesByProperty = new Map<string, Set<string>>();
  const additions: RecordFormatterTriple[] = [];
  for (const triple of dereferenceTriples) {
    const property = predicateIdentity(triple.predicate);
    const valueIdentity = objectIdentity(triple);
    if (describeValuesByProperty.get(property)?.has(valueIdentity)) continue;
    let addedValues = addedValuesByProperty.get(property);
    if (!addedValues) {
      addedValues = new Set<string>();
      addedValuesByProperty.set(property, addedValues);
    }
    if (addedValues.has(valueIdentity)) continue;
    addedValues.add(valueIdentity);
    additions.push({ ...triple, sources: [...triple.sources] });
  }
  return additions;
}

type Binding = { type: string; value: string; datatype?: string; "xml:lang"?: string };
type Result = { error?: string; query?: string; incomplete?: boolean;
  dereferencedData?: RecordDescriptionResponse["dereferencedData"];
  categoryDereferencedData?: RecordDescriptionResponse["categoryDereferencedData"];
  graphServer?: RecordDescriptionResponse["graphServer"];
  describeTriples?: Array<{subject:Binding;predicate:Binding;object:Binding}>;
  dereferencedTriples?: Array<{subject:Binding;predicate:Binding;object:Binding}>;
  dereferencedTripleDelta?: Array<{subject:Binding;predicate:Binding;object:Binding}>;
  categoryProperties?: {outgoing?: string[]; incoming?: string[]};
  results?: { bindings?: Array<Record<string, Binding> & { source?: Binding }> } };

export async function loadRecordDescription(request: RecordDescriptionRequest): Promise<RecordDescriptionResponse> {
  const { queryXml, value, termType, datatype, lang, focusPredicate, typeFilter, graphs, limit,
    preferredLanguage, signal } = request;
  const select = {
    queryXml, iri: value, termType,
    ...(focusPredicate ? { focusPredicate } : {}),
    ...(typeFilter ? { typeFilter } : {}),
    includeLinkedData: request.includeLinkedData === true,
    ...(datatype && datatype !== "string" && termType === "literal" ? { datatype } : {}),
    ...(lang ? { lang } : {}), limit, preferredLanguage,
    ...(graphs?.length ? { graphs: [...graphs] } : {}),
  };
  // A truncated upstream HTTP body or an Undici connect timeout is a transport
  // failure, not a malformed RDF record. Retry *one* read-only SELECT without
  // changing its LIMIT, graph, language, or outgoing/incoming semantics.
  const requestBody = JSON.stringify({ recordSelect: select });
  const retryable = (message: string) =>
    /UND_ERR_RES_CONTENT_LENGTH_MISMATCH|Response body length does not match content-length|UND_ERR_CONNECT_TIMEOUT/i.test(message);
  let data: Result = {};
  let personalGraphError = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    if (signal.aborted) throw signal.reason;
    try {
      const response = await cachedFetchFct("/proxy/api/sparql", {
        method: "POST", cache: "no-store", signal,
        headers: {"x-maestro-view-tab": "record", "x-maestro-view-ribbon": "session", "Content-Type": "application/json", ...(request.operationClockId ? { "X-Maestro-Operation-Clock": request.operationClockId } : {}), ...proxyDebugHeaders("record-select-language", "RecordDescription"), ...componentRetryHeaders(request.retryRevision ?? 0) },
        body: requestBody,
      });
      data = await response.json() as Result;
      if (!response.ok) throw new Error(data.error || `Record SELECT HTTP ${response.status}`);
      break;
    } catch (cause) {
      if (signal.aborted) throw signal.reason;
      if (attempt === 1 || !retryable(cause instanceof Error ? cause.message : String(cause))) throw cause;
    }
  }
  // The imported graph lives on the authenticated Personal Graph Server,
  // which may be a different endpoint from the graph-server DESCRIBE. When a
  // Category is selected, query that graph with SPARQL as an additive source;
  // the ordinary Record SELECT above retains its existing typeFilter clause.
  if (request.linkedDataGraph && typeFilter && termType === "uri") {
    try {
      const safeIri = (value: string) => /^[a-z][a-z0-9+.-]*:[^\s<>"{}|^\x60\\]+$/i.test(value);
      if (safeIri(request.linkedDataGraph) && safeIri(value) && safeIri(typeFilter)) {
        const personal = await personalContext();
        const outgoing = [...new Set(data.categoryProperties?.outgoing ?? [])].filter(safeIri);
        const incoming = [...new Set(data.categoryProperties?.incoming ?? [])].filter(safeIri);
        const alwaysOutgoing = [
          "http://www.w3.org/1999/02/22-rdf-syntax-ns#type",
          "http://www.w3.org/2000/01/rdf-schema#label",
        ];
        const outgoingPredicates = [...new Set([...outgoing, ...alwaysOutgoing])];
        const predicateValues = (values: string[]) => values.length
          ? `VALUES ?predicate { ${values.map(item => `<${item}>`).join(" ")} }` : "";
        const hasCategoryPropertyScope = outgoing.length > 0 || incoming.length > 0;
        const outgoingPattern = `{ <${value}> ?predicate ?object . ${hasCategoryPropertyScope ? predicateValues(outgoingPredicates) : ""} BIND(<${value}> AS ?subject) }`;
        const incomingPattern = incoming.length || !hasCategoryPropertyScope
          ? `{ ?subject ?predicate <${value}> . ${hasCategoryPropertyScope ? predicateValues(incoming) : ""} BIND(<${value}> AS ?object) }`
          : "";
        const personalQuery = `SELECT ?subject ?predicate ?object WHERE {
          BIND(<${typeFilter}> AS ?selectedCategory)
          GRAPH <${request.linkedDataGraph}> {
            ${[outgoingPattern, incomingPattern].filter(Boolean).join(" UNION ")}
          }
        }`;
        const personalRows = await selectPersonal(personalQuery, personal, signal, "RecordLinkedDataCategories");
        const toBinding = (value: { type?: string; value?: string; datatype?: string; "xml:lang"?: string } | undefined): Binding | null => {
          if (typeof value?.type !== "string" || typeof value.value !== "string") return null;
          return { type: value.type, value: value.value,
            ...(value.datatype ? { datatype: value.datatype } : {}),
            ...(value["xml:lang"] ? { "xml:lang": value["xml:lang"] } : {}) };
        };
        const bindings = personalRows.flatMap(row => {
          const subject = toBinding(row.subject), predicate = toBinding(row.predicate), object = toBinding(row.object);
          if (!subject || !predicate || !object) return [];
          return [{ subject, predicate, object, source: { type: "literal", value: "linked-data" } }];
        });
        data.results = { bindings: [...(data.results?.bindings ?? []), ...bindings] };
      }
    } catch (error) {
      personalGraphError = error instanceof Error ? error.message : String(error);
      // A Personal Graph Server query failure must not discard the normal
      // graph-server-backed Record or its already imported data.
    }
  }
  const convertDereferencedTriples = (items: Array<{subject:Binding;predicate:Binding;object:Binding}> | undefined): LinkedDataImportTriple[] => (items ?? []).flatMap(triple => {
  const convert = (value: Binding, predicate = false) => {
      if (typeof value.value !== "string") return null;
      const termType = value.type === "uri" ? "NamedNode" as const
        : value.type === "bnode" ? "BlankNode" as const : "Literal" as const;
      if (predicate && termType !== "NamedNode") return null;
      return { termType, value: value.value,
        ...(value.datatype ? { datatype: value.datatype } : {}),
        ...(value["xml:lang"] ? { language: value["xml:lang"] } : {}) };
    };
    const subject = convert(triple.subject), rawPredicate = convert(triple.predicate, true), object = convert(triple.object);
    const predicate = rawPredicate ? { ...rawPredicate, value: normalizeRecordPredicateIri(rawPredicate.value, value) } : null;
    return subject && subject.termType !== "Literal" && predicate && predicate.termType === "NamedNode" && object ? [{ subject, predicate, object }] : [];
  });
    const subject = convert(triple.subject), rawPredicate = convert(triple.predicate, true), object = convert(triple.object);
    const predicate = rawPredicate ? { ...rawPredicate, value: normalizeRecordPredicateIri(rawPredicate.value, value) } : null;
    return subject && subject.termType !== "Literal" && predicate && predicate.termType === "NamedNode" && object ? [{ subject, predicate, object }] : [];
  });
  const describeTriples = convertDereferencedTriples(data.describeTriples);
  const dereferencedTriples = convertDereferencedTriples(data.dereferencedTriples);
  const dereferencedTripleDelta = convertDereferencedTriples(data.dereferencedTripleDelta);
  const triples: Array<{ subject: string; subjectType: "uri" | "bnode"; predicate: string; object: string; objectType: RdfTermKind; datatype?: string; lang?: string; sources: string[] }> = [];
  const rows: RecordValueTerm[] = [];
  for (const binding of data.results?.bindings ?? []) {
    const subject = binding.subject, predicate = binding.predicate, object = binding.object;
    if (!subject?.value || !predicate?.value || typeof object?.value !== "string") continue;
    const subjectType = subject.type === "bnode" ? "bnode" : "uri";
    const subjectValue = subjectType === "bnode" && !subject.value.startsWith("_:") ? `_:${subject.value}` : subject.value;
    const objectType: RdfTermKind = object.type === "uri" ? "uri" : object.type === "bnode" ? "bnode" : "literal";
    const sources = (binding.source?.value ?? "graph-server").split(/\s+/).filter(source => source === "graph-server" || source === "linked-data");
    const objectValue = objectType === "bnode" ? (object.value.startsWith("_:") ? object.value : `_:${object.value}`) : object.value;
    const predicateValue = normalizeRecordPredicateIri(predicate.value, value);
    triples.push({ subject: subjectValue, subjectType, predicate: predicateValue, object: objectValue, objectType,
      ...(object.datatype ? { datatype: object.datatype } : {}),
      ...(object["xml:lang"] ? { lang: object["xml:lang"] } : {}), sources: sources.length ? sources : ["graph-server"] });
    const matchesObject = object.value === value &&
      (termType === "uri" ? object.type === "uri" :
       object.type === "literal" && (object["xml:lang"] ?? "").toLowerCase() === (lang ?? "").toLowerCase() &&
       (!datatype || !object.datatype || object.datatype === datatype));
    const direction: RecordValueTerm["direction"] | null = termType === "uri" && subjectType === "uri" && subjectValue === value
      ? "property" : matchesObject ? "property-of" : null;
    if (!direction) continue;
    rows.push({ property: predicateValue, value: direction === "property" ? objectValue : subjectValue,
      direction, termType: direction === "property" ? objectType : subjectType,
      ...(direction === "property" && object.datatype ? { datatype: object.datatype } : {}),
      ...(direction === "property" && object["xml:lang"] ? { lang: object["xml:lang"] } : {}), sources: sources.length ? sources : ["graph-server"] });
  }
  const mergeSources = <T extends { sources?: string[] }>(items: T[], keyOf: (item: T) => string): T[] => {
    const unique = new Map<string,T>();
    for (const item of items) {
      const key = keyOf(item), previous = unique.get(key);
      if (!previous) unique.set(key,item);
      else unique.set(key,{...previous,sources:[...new Set([...(previous.sources ?? []),...(item.sources ?? [])])].sort()});
    }
    return [...unique.values()];
  };
  const uniqueTriples = mergeSources(triples,t => [t.subject,t.subjectType,t.predicate,t.object,t.objectType,t.datatype??"",t.lang??""].join("\u0000"));
  const uniqueRows = mergeSources(rows,r => [r.direction,r.property,r.value,r.termType,r.datatype??"",r.lang??""].join("\u0000"));
  const graphServerTripleCount = new Set(triples.filter(triple => triple.sources.includes("graph-server"))
    .map(triple => [triple.subject,triple.subjectType,triple.predicate,triple.object,triple.objectType,triple.datatype??"",triple.lang??""].join("\u0000"))).size;
  const incomplete = Boolean(data.incomplete) || graphServerTripleCount >= limit;
  const fctNs = "http://openlinksw.com/services/facets/1.0/";
  const dereferenceFormatterTriples: RecordFormatterTriple[] = dereferencedTriples.map(triple => ({
    subject: triple.subject.value,
    subjectType: triple.subject.termType === "NamedNode" ? "uri" : "bnode",
    predicate: triple.predicate.value,
    object: triple.object.value,
    objectType: triple.object.termType === "NamedNode" ? "uri" : triple.object.termType === "BlankNode" ? "bnode" : "literal",
    ...(triple.object.datatype ? { datatype: triple.object.datatype } : {}),
    ...(triple.object.language ? { lang: triple.object.language } : {}),
    sources: ["linked-data"],
  }));
  const describeFormatterTriples: RecordFormatterTriple[] = describeTriples.map(triple => ({
    subject: triple.subject.value, subjectType: triple.subject.termType === "NamedNode" ? "uri" : "bnode",
    predicate: triple.predicate.value, object: triple.object.value,
    objectType: triple.object.termType === "NamedNode" ? "uri" : triple.object.termType === "BlankNode" ? "bnode" : "literal",
    ...(triple.object.datatype ? { datatype: triple.object.datatype } : {}),
    ...(triple.object.language ? { lang: triple.object.language } : {}), sources: ["graph-server"],
  }));
  const formatterTriples = request.includeLinkedData
    ? [...describeFormatterTriples, ...recordDereferenceDelta(describeFormatterTriples, dereferenceFormatterTriples)]
    : uniqueTriples;
  const triplesXml = formatterTriples
    .filter(t => termType === "uri" ? t.subject === value || t.object === value : t.object === value)
    .map(t => `<fct:row sources="${escapeXml((t.sources ?? []).join(" "))}"><fct:column termType="${t.subjectType}">${escapeXml(t.subject)}</fct:column><fct:column termType="uri">${escapeXml(t.predicate)}</fct:column><fct:column termType="${escapeXml(t.objectType)}"${t.datatype ? ` datatype="${escapeXml(t.datatype)}"` : ""}${t.lang ? ` xml:lang="${escapeXml(t.lang)}"` : ""}>${escapeXml(t.object)}</fct:column></fct:row>`).join("");
  const dereferencedDataXml = data.dereferencedData ? `<fct:dereferenced-data status="${escapeXml(data.dereferencedData.status)}"${data.dereferencedData.requestedUrl ? ` requested-url="${escapeXml(data.dereferencedData.requestedUrl)}"` : ""}${data.dereferencedData.finalUrl ? ` final-url="${escapeXml(data.dereferencedData.finalUrl)}"` : ""}${data.dereferencedData.tripleCount === undefined ? "" : ` triple-count="${data.dereferencedData.tripleCount}"`}>${escapeXml(data.dereferencedData.error ?? "")}</fct:dereferenced-data>` : "";
  const graphServerXml = data.graphServer ? `<fct:graph-server status="${escapeXml(data.graphServer.status)}"${data.graphServer.httpStatus === undefined ? "" : ` http-status="${data.graphServer.httpStatus}"`}>${escapeXml(data.graphServer.error ?? "")}</fct:graph-server>` : "";
  const importTriples = uniqueTriples.map(t => ({
    subject: { termType: t.subjectType === "uri" ? "NamedNode" as const : "BlankNode" as const, value: t.subject },
    predicate: { termType: "NamedNode" as const, value: t.predicate },
    object: { termType: t.objectType === "uri" ? "NamedNode" as const : t.objectType === "bnode" ? "BlankNode" as const : "Literal" as const,
      value: t.object, ...(t.datatype ? { datatype: t.datatype } : {}), ...(t.lang ? { language: t.lang } : {}) },
    sources: [...(t.sources ?? [])],
  }));
  return { rows: uniqueRows, triples: importTriples, describeTriples, dereferencedTriples, dereferencedTripleDelta, xml: `<fct:facets xmlns:fct="${fctNs}"><fct:complete>${incomplete ? "no" : "yes"}</fct:complete>${graphServerXml}${dereferencedDataXml}<fct:result type="describe">${triplesXml}</fct:result></fct:facets>`,
    incomplete, query: data.query ?? "Record SELECT query unavailable.", dereferencedData: data.dereferencedData,
    categoryDereferencedData: data.categoryDereferencedData, graphServer: data.graphServer,
    ...(personalGraphError ? { personalGraphError } : {}),
    debug: `POST /proxy/api/sparql\n${JSON.stringify({ recordSelect: { iri: value, termType, datatype, lang, typeFilter, limit, preferredLanguage, graphs: graphs ?? [] }, dereferencedData: data.dereferencedData, categoryDereferencedData: data.categoryDereferencedData, graphServer: data.graphServer }, null, 2)}` };
}
