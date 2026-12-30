"use client";
import {allocateLetterLeadingFctId, mergeFctNodeCounters, VERSION_0_8} from "@/lib/fct-node-identity";
import { resolveFacetIri } from "@/lib/fct-facet-iri";
import { sanitizeUpstreamDiagnostic } from "@/lib/upstream-error";
import { browserLog } from "@/lib/maestro-client-logging";
import { updatePredicateDatatypeEvidence, flushPredicateDatatypeEvidenceWrites } from "@/lib/maestro-storage";
import { normalizeFctFacetItems } from "@/lib/fct-facet-normalization";


import { FCT_VIEW_TYPES } from "@/lib/fct-view-types";
import { fctQueryTreeApi, parseFctAuthoringTree, serializeFctQuery, snapshotFctQueryXml, type FctQueryNode, type FctQueryTree } from "@/lib/fct-query-api";
import { toLabel, rememberShortforms } from "@/lib/uri-labels";
import { rdfBindingKind } from "@/lib/bnode";

export type RelationshipDirection = "forward" | "reverse";

export type EnrichedTerm = {
  value: string;
  type?: string;
  datatype?: string;
  lang?: string;
};

export type ScopeValue = {
  id?: string;
  property: string;
  label: string;
  direction: RelationshipDirection;
  values: EnrichedTerm[];
};

export type FctResponseColumn = {
  value: string;
  name?: string;
  shortform?: string;
  label?: string;
  termType?: "uri" | "literal" | "bnode";
  datatype?: string;
  lang?: string;
  attributes: Record<string, string>;
  raw: Record<string, unknown>;
};

export type FctMatch = {
  excerpt: string;
  predicate?: string;
  columns?: FctResponseColumn[];
  graph?: string;
  score?: FctResponseColumn;
  rank?: FctResponseColumn;
};

export type FctResult = {
  uri: string;
  /** Actual display label only; URI identity remains in `uri` and is never copied here. */
  title?: string;
  label?: string;
  /** Predicate whose literal supplied the compiler-projected c2 label. */
  labelPredicate?: string;
  shortform?: string;
  graph?: string;
  score?: FctResponseColumn;
  rank?: FctResponseColumn;
  columns?: FctResponseColumn[];
  matches: FctMatch[];
  scopeValues?: ScopeValue[];
  termType?: "uri" | "literal" | "bnode";
  datatype?: string;
  lang?: string;
};

export type ListValueProjection = { property: string; direction: "forward" | "reverse"; path?: string[];
  hops?: Array<{ iri: string; direction: "forward" | "reverse"; ref?: string }> };
export type ListValueResource = { type: "uri" | "literal"; value: string; datatype?: string; lang?: string };
const FCT_XML_NS = "http://openlinksw.com/services/facets/1.0";
const XML_NS = "http://www.w3.org/XML/1998/namespace";

/** Detached population-preserving merge-values request. Its columns are XML
 * relationship nodes plus view-plane anchors for multihop values, never FCT
 * WHERE constraints. A normal list-values query retains ordinary FCT scope.
 * This does not mutate the live query or introduce implicit uid unions.
 */
export function mergeValuesQueryClone(xml: string, columns: readonly ListValueProjection[] = [], resources?: readonly ListValueResource[], projectionIds?: string[]): string {
  const document = new DOMParser().parseFromString(snapshotFctQueryXml(xml, "data"), "application/xml");
  if (document.querySelector("parsererror")) throw new Error("Invalid FCT query XML.");
  const root = document.documentElement;
  const originalView = Array.from(root.getElementsByTagName("*")).find(node => node.localName === "view");
  if (!originalView?.parentElement) throw new Error("The live query has no view carrier.");
  const focus = originalView.parentElement;
  // Save the original bindings before replacing the source population.
  const existingFacets = Array.from(focus.children).filter(node => node.localName === "property" || node.localName === "property-of");
  const findExisting = (hops: readonly { iri: string; direction: "forward" | "reverse" }[]): Element | undefined => {
    let candidates = existingFacets;
    let found: Element | undefined;
    for (const hop of hops) {
      found = candidates.find(node => node.localName === (hop.direction === "reverse" ? "property-of" : "property") && node.getAttribute("iri") === hop.iri);
      if (!found) return undefined;
      candidates = Array.from(found.children);
    }
    return found;
  };
  // FCT IDs are base36 letters-first. Preserve the original counter's high
  // water mark, allocate fresh IDs for derived nodes and anchors only.
  const used = new Set([root, ...Array.from(root.getElementsByTagName("*"))].map(node => node.getAttribute("id")).filter((id): id is string => Boolean(id)));
  let counter = mergeFctNodeCounters(root.getAttribute("ctr") ?? undefined, undefined, root.getAttribute("version") ?? undefined);
  const alloc = () => { const next = allocateLetterLeadingFctId(counter,"base36",used); counter=next.counter; used.add(next.id); return next.id; };
  const hasDerivedColumn = columns.some(column=> (column.hops?.at(-1)?.iri ?? column.path?.at(-1) ?? column.property).startsWith("urn:maestro:derived:"));
  if (hasDerivedColumn || columns.some(column => column.hops?.some(hop => hop.ref))) root.setAttribute("projectionScope", new XMLSerializer().serializeToString(document));
  if (resources) {
    if (!resources.length || resources.length > 100) throw new Error("merge-values resource pages require 1–100 terms.");
    root.replaceChildren();
    for (const term of resources) {
      const value = document.createElementNS(FCT_XML_NS, "value");
      value.setAttribute("id", alloc());
      value.setAttribute("datatype", term.type === "uri" ? "uri" : term.datatype || "string");
      if (term.lang) { value.setAttribute("datatype", "string"); value.setAttributeNS(XML_NS, "xml:lang", term.lang); }
      value.textContent = term.value;
      root.appendChild(value);
    }
  } else originalView.remove();
  const carrier = resources ? root : focus;
  const view = document.createElementNS(FCT_XML_NS, "view");
  view.setAttribute("id", alloc());
  view.setAttribute("type", FCT_VIEW_TYPES.MERGE_VALUES);
  view.setAttribute("limit", resources ? String(resources.length) : originalView.getAttribute("limit") || "100");
  view.setAttribute("offset", resources ? "0" : originalView.getAttribute("offset") || "0");
  carrier.appendChild(view);
  if (columns.length > 24) throw new Error("merge-values supports at most 24 projection columns.");
  // Projection relationships and their anchors are inserted through the Static Query API.
  let apiTree: FctQueryTree = parseFctAuthoringTree(new XMLSerializer().serializeToString(document));
  apiTree = fctQueryTreeApi.setQueryAttribute(apiTree, "ctr", counter);
  apiTree = fctQueryTreeApi.setQueryAttribute(apiTree, "version", VERSION_0_8);
  const viewParentId = (nodes: readonly FctQueryNode[], parentId: string | null = null): string | null | undefined => {
    for (const node of nodes) {
      if (node.name === "view") return parentId;
      const nested = viewParentId(node.children, node.id);
      if (nested !== undefined) return nested;
    }
    return undefined;
  };
  const carrierParentId = resources ? null : viewParentId(apiTree.children);
  if (!resources && carrierParentId === undefined) throw new Error("The merge-values query has no view carrier.");
  const childrenAt = (tree: FctQueryTree, parentId: string | null): FctQueryNode[] => {
    if (parentId === null) return tree.children;
    const find = (nodes: readonly FctQueryNode[]): FctQueryNode | undefined => {
      for (const node of nodes) {
        if (node.id === parentId) return node;
        const nested = find(node.children);
        if (nested) return nested;
      }
      return undefined;
    };
    const parent = find(tree.children);
    if (!parent) throw new Error("The merge-values projection carrier no longer exists.");
    return parent.children;
  };
  const valuesFrom = (element: Element | undefined): FctQueryNode[] => element
    ? Array.from(element.children).filter(child => child.localName === "value").map(value => ({
        id: value.getAttribute("id") || "",
        name: "value",
        attributes: Array.from(value.attributes).reduce<Record<string, string>>((attributes, attribute) => {
          attributes[attribute.name] = attribute.value;
          return attributes;
        }, {}),
        text: value.textContent ?? "",
        children: [],
      }))
    : [];
  for (const column of columns) {
    const hops = column.hops?.length ? column.hops : (column.path?.length ? column.path : [column.property]).map((iri, index) => ({
      iri, direction: index === 0 ? column.direction : "forward" as const,
    }));
    if (!hops.length || hops.length > 16) throw new Error("Invalid merge-values projection path length.");
    const ref = column.hops?.find(hop => hop.ref)?.ref;
    if (ref) {
      const anchor: FctQueryNode = { id: "", name: "a", attributes: {
        ref, iri: hops[hops.length - 1].iri, direction: hops[0].direction,
      }, children: [] };
      apiTree = fctQueryTreeApi.insertNode(apiTree, carrierParentId ?? null, anchor);
      projectionIds?.push(childrenAt(apiTree, carrierParentId ?? null).at(-1)!.id);
      continue;
    }
    for (const hop of hops) {
      if (!/^[a-z][a-z0-9+.-]*:[^\s<>"{}|^`\\]+$/i.test(hop.iri))
        throw new Error("Invalid merge-values predicate IRI.");
    }
    const original = findExisting(hops);
    let nested: FctQueryNode[] = valuesFrom(original);
    for (let index = hops.length - 1; index >= 0; index--) {
      const hop = hops[index];
      nested = [{
        id: "",
        name: hop.direction === "reverse" ? "property-of" : "property",
        attributes: {
          iri: hop.iri,
          ...(hops.length > 1 && index === 0 ? { column: "false" } : {}),
        },
        children: nested,
      }];
    }
    apiTree = fctQueryTreeApi.insertNode(apiTree, carrierParentId ?? null, nested[0]);
    let terminal = childrenAt(apiTree, carrierParentId ?? null).at(-1)!;
    for (let index = 1; index < hops.length; index++) {
      const expected = hops[index];
      const child = terminal.children.find(candidate =>
        candidate.attributes.iri === expected.iri &&
        candidate.name === (expected.direction === "reverse" ? "property-of" : "property"));
      if (!child) throw new Error("The Static Query API did not retain a projected relationship path.");
      terminal = child;
    }
    if (hops.length > 1) {
      const anchor: FctQueryNode = { id: "", name: "a", attributes: { href: terminal.id }, children: [] };
      apiTree = fctQueryTreeApi.insertNode(apiTree, carrierParentId ?? null, anchor);
      projectionIds?.push(childrenAt(apiTree, carrierParentId ?? null).at(-1)!.id);
    } else {
      projectionIds?.push(terminal.id);
    }
  }
  return serializeFctQuery(apiTree);

}

/** Read the bounded, typed cells of the Maestro FCT list-values extension. */
export function parseListValuesXml(xml: string): Map<string, ScopeValue[]> {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("Invalid list-values FCT response XML.");
  const root = doc.documentElement;
  const errorNode = Array.from(root.getElementsByTagName("*")).find((node) => node.localName === "error");
  if (errorNode) throw new Error(errorNode.textContent || "The list-values request failed.");
  const map = new Map<string, ScopeValue[]>();
  const rows = Array.from(root.getElementsByTagName("*")).filter((node) => node.localName === "row");
  for (const row of rows) {
    const cols = Array.from(row.children).filter((node) => node.localName === "column");
    const resource = cols[0]?.textContent ?? "";
    if (!resource) continue;
    const scoped = cols.slice(2).flatMap((col): ScopeValue[] => {
      const property = col.getAttribute("property") || "";
      const id = col.getAttribute("id") || undefined;
      if (!property) return [];
      const direction: RelationshipDirection = col.getAttribute("direction") === "reverse" ? "reverse" : "forward";
      const values = Array.from(col.children).filter((node) => node.localName === "value").map((node): EnrichedTerm => {
        const datatype = node.getAttribute("datatype") || undefined;
        const lang = node.getAttribute("xml:lang") || undefined;
        return { value: node.textContent ?? "", type: rdfBindingKind(datatype),
          ...(datatype ? { datatype } : {}), ...(lang ? { lang } : {}) };
      });
      return [{ id, property, direction, label: toLabel(property), values: values.length ? values : [{ value: "-" }] }];
    });
    map.set(resource, scoped);
  }
  return map;
}

export function escapeXmlText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

export type ParsedFctResponse = {
  datatypeEvidence?: Array<{ predicate: string; datatype?: string; originalDatatype?: string; format?: string; termKind: "literal" | "iri"; count: number; nativeFinite?: boolean; numericLexical?: boolean }>;
  evidenceViewId?: string;
  evidenceNodeId?: string;
  evidenceStatus?: "cached" | "complete" | "unavailable" | "not-requested";
  sparql: string;
  /** SPARQL SELECT variables advertised by the FCT result, including empty result sets. */
  columnVars: string[];
  executionAddr?: string;
  viewType: string;
  rows: FctResponseColumn[][];
  complete: "yes" | "no";
  rowCount: number;
  incomplete: boolean;
  results: FctResult[];
  properties: { uri: string; label: string; count: number }[];
  classes: { uri: string; label: string; count: number }[];
  roles: { uri: string; label: string; count: number }[];
  graphs: { uri: string; label: string; count: number }[];
  describe: { subject: FctResponseColumn; predicate: FctResponseColumn; object: FctResponseColumn }[];
  count?: number;
  shortforms: { uri: string; shortform?: string; label?: string; isSubject?: boolean }[];
    warning?: string;
  sqlState?: string;
  sqlMessage?: string;
  execMilliseconds?: string;
  dbActivity?: string;
  error?: string;
};

export function parseFctResponse(xmlText: string): ParsedFctResponse {
  const document = new DOMParser().parseFromString(xmlText, "application/xml");
  if (document.querySelector("parsererror")) throw new Error(`The FCT API returned malformed XML.\n\nRaw response XML (verbatim):\n${xmlText}`);
  const byLocalName = (root: ParentNode, name: string) => Array.from(root.childNodes).filter((node): node is Element => node.nodeType === 1 && (node as Element).localName === name);
  const root = document.documentElement;
  const getText = (name: string) => byLocalName(root, name)[0]?.textContent?.trim() ?? "";
  const summary = presentServerError(getText("error"));
  const upstream = byLocalName(root, "upstream")[0];
  // The proxy already sends the complete, secret-redacted upstream response.
  // Do not reduce it to <fct:error> when passing it to ErrorDetails/Copy.
  let error = summary;
  if (summary && upstream) {
    const headers = byLocalName(upstream, "headers")[0];
    const headerLines = headers ? byLocalName(headers, "header").map(header =>
      `${header.getAttribute("name")}: ${header.textContent ?? ""}`) : [];
    const bodyElement = byLocalName(upstream, "body")[0];
    let body = bodyElement?.textContent ?? "";
    const encoded = byLocalName(upstream, "body-base64")[0];
    // XML normalizes line endings and cannot represent all control characters.
    // Prefer the proxy's UTF-8 base64 copy to retain the exact decoded body.
    if (encoded?.getAttribute("encoding") === "base64") {
      try {
        body = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
          Uint8Array.from(atob(encoded.textContent ?? ""), char => char.charCodeAt(0)));
      } catch { /* The readable XML body remains available if decoding fails. */ }
    }
    error = [summary,
      `Endpoint: ${upstream.getAttribute("endpoint") ?? ""}`,
      `Phase: ${upstream.getAttribute("phase") ?? ""}`,
      `${upstream.getAttribute("source") === "cooldown" ? "Local cooldown HTTP" : "Upstream HTTP"} ${upstream.getAttribute("status") ?? ""} ${upstream.getAttribute("status-text") ?? ""}`.trimEnd(),
      ...(byLocalName(upstream,"request")[0] ? [`Outbound request diagnostics:\n${byLocalName(upstream,"request")[0].textContent ?? ""}`] : []),
      ...(upstream.getAttribute("response-url") ? [`Response URL: ${upstream.getAttribute("response-url")}`] : []),
      `Redirected: ${upstream.getAttribute("redirected") ?? "unknown"}`,
      `Upstream response headers:\n${headerLines.join("\n") || "(none available)"}`,
      `Upstream response body:\n${body || "(empty response)"}`,
      `SPARQL submitted by Maestro:\n${getText("sparql") || "(not available)"}`,
    ].join("\n\n");
  }
  // Preserve the proxy's endpoint identity as response metadata without mutating workspace state during parsing.
  const executionAddr = root.getAttribute("execution-addr") ?? undefined;
  const warning = getText("warning");
const sqlState = getText("sql-state");
const sqlMessage = getText("sql-message");
const execMilliseconds = getText("exec-milliseconds");
const dbActivity = getText("db-activity");

  if (error) return { sparql: getText("sparql"), executionAddr, columnVars: [], viewType: "error", rows: [], complete: "no", rowCount: 0, results: [], properties: [], classes: [], roles: [], graphs: [], describe: [], count: undefined, shortforms: [], incomplete: true, error };
  const evidenceNode = byLocalName(root, "evidence")[0];
  const evidenceViewId = evidenceNode?.getAttribute("view-id") ?? undefined;
  const evidenceNodeId = evidenceNode?.getAttribute("node-id") ?? undefined;
  const evidenceStatus = evidenceNode?.getAttribute("status") as ParsedFctResponse["evidenceStatus"];
  const datatypeEvidence = evidenceNode ? byLocalName(evidenceNode, "datatype").map(e => ({
    predicate: e.getAttribute("predicate") ?? "", datatype: e.getAttribute("iri") || undefined,
    originalDatatype: e.getAttribute("originalDatatype") || undefined,
    format: e.getAttribute("format") || undefined,
    termKind: e.getAttribute("term-kind") === "iri" ? "iri" as const : "literal" as const,
    count: Number(e.getAttribute("count") ?? "0"),
    nativeFinite: e.getAttribute("native-finite") === "true",
    numericLexical: e.getAttribute("numeric-lexical") === "true",
  })).filter(e => e.predicate && (e.termKind === "iri" || Boolean(e.datatype)) && Number.isFinite(e.count) && e.count > 0) : [];
  // Only completed evidence for the requested view updates the canonical registry.
  if (evidenceStatus === "complete" && datatypeEvidence.length) {
    void updatePredicateDatatypeEvidence(datatypeEvidence).catch(error => {
      browserLog.warn("storage.datatype-registry.update-failed", error);
    });
  }
  const resultNode = byLocalName(root, "result")[0];
  const resultType = resultNode?.getAttribute("type") ?? "text";
  const columnVars = (resultNode?.getAttribute("columns") ?? "").split(/\s+/).filter(Boolean);
  const documentBase = root.getAttributeNS("http://www.w3.org/XML/1998/namespace", "base") || resultNode?.getAttributeNS("http://www.w3.org/XML/1998/namespace", "base") || undefined;
  const rows = resultNode ? byLocalName(resultNode, "row") : [];
  const termColumn = (element: Element, index: number): FctResponseColumn => {
    const attributes: Record<string, string> = {};
    for (const attribute of Array.from(element.attributes)) attributes[attribute.name] = attribute.value;
    const datatype = element.getAttribute("datatype") ?? undefined;
    const lang = element.getAttributeNS("http://www.w3.org/XML/1998/namespace", "lang") ?? element.getAttribute("xml:lang") ?? undefined;
    const shortform = element.getAttribute("shortform") ?? undefined;
    const label = element.getAttribute("label") ?? undefined;
    const termType = rdfBindingKind(datatype);
    return { value: element.textContent ?? "", name: String(index + 1), termType, ...(datatype ? { datatype } : {}), ...(lang ? { lang } : {}), ...(shortform ? { shortform } : {}), ...(label ? { label } : {}), attributes, raw: { "#text": element.textContent ?? "", ...attributes } };
  };
  const rowColumns = rows.map((row) => byLocalName(row, "column").map(termColumn));
  const firstTerm = (columns: FctResponseColumn[]) => columns[0];
  // Only list/text result views have resource titles. Facet rows have their own
  // typed parser below; running the list parser for them can leak SAMPLE values
  // into the global URI-label cache even though those results are never returned.
  const resourceResultTypes: readonly string[] = [
    FCT_VIEW_TYPES.TEXT,
    FCT_VIEW_TYPES.LIST,
    FCT_VIEW_TYPES.LIST_COUNT,
    FCT_VIEW_TYPES.LIST_SUBJECTS,
    FCT_VIEW_TYPES.LIST_OBJECTS,
  ];
  const hasResourceResults = resourceResultTypes.includes(resultType);
  const results: FctResult[] = hasResourceResults ? rowColumns.flatMap((columns) => {
    const first = firstTerm(columns);
    if (!first) return [];
    const second = columns[1];
    const third = columns[2];
    const isText = resultType === FCT_VIEW_TYPES.TEXT;
    const excerpt = isText ? (columns.find((column) => column.attributes?.var === "c2")?.value ?? "") : "";
    // The FCT result contract assigns c2 the resource-label role. Never infer
    // that role from a column's datatype or position: SAMPLEs and other
    // auxiliary literal projections are ordinary data, not display metadata.
    const isCountColumn = (column: FctResponseColumn) =>
      column.attributes?.var === "ct" || column.attributes?.var === "n"
      || /#(?:integer|int|long|short|nonNegativeInteger|positiveInteger|unsignedInt|unsignedLong)$/.test(column.datatype ?? "");
    const labelColumn = isText ? undefined : columns.find((column) =>
      column.attributes?.var === "c2" && column.termType === "literal" && !isCountColumn(column)
    );
    const labelPredicateColumn = columns.find(column => column.attributes?.var === "c3");
    const title = first.termType === "uri"
      ? (labelColumn?.value || first.label || undefined)
      : (labelColumn?.value || first.value);
    if (first.termType === "uri" && title) rememberShortforms([{ uri: first.value, label: title }]);
    const parsedScopeValues: ScopeValue[] = [];
    const scopeValueMap = new Map<string, ScopeValue>();
    for (const column of columns) {
      const propIri = column.attributes?.property;
      if (!propIri) continue;
      const direction: RelationshipDirection = column.attributes?.direction === "reverse" ? "reverse" : "forward";
      const key = `${direction}\u0000${propIri}`;
      let scopeVal = scopeValueMap.get(key);
      if (!scopeVal) {
        scopeVal = {
          property: propIri,
          label: toLabel(propIri),
          direction,
          values: [],
        };
        scopeValueMap.set(key, scopeVal);
        parsedScopeValues.push(scopeVal);
      }
      if (column.value) {
        const nextTerm: EnrichedTerm = {
          value: column.value,
          ...(column.termType ? { type: column.termType } : {}),
          ...(column.datatype ? { datatype: column.datatype } : {}),
          ...(column.lang ? { lang: column.lang } : {}),
        };
        if (!scopeVal.values.some((v) => fctTermKey(v.value, v.datatype ?? (v.type === "uri" ? "uri" : v.lang ? undefined : "string"), v.lang) === fctTermKey(nextTerm.value, nextTerm.datatype ?? (nextTerm.type === "uri" ? "uri" : nextTerm.lang ? undefined : "string"), nextTerm.lang))) {
          scopeVal.values.push(nextTerm);
        }
      }
    }
    const item: FctResult = {
      uri: first.value,
      ...(title ? { title } : {}),
      ...(first.shortform ? { shortform: first.shortform } : {}),
      termType: first.termType ?? "literal",
      ...(first.datatype ? { datatype: first.datatype } : {}),
      ...(first.lang ? { lang: first.lang } : {}),
      ...(labelPredicateColumn?.termType === "uri" && labelPredicateColumn.value ? { labelPredicate: labelPredicateColumn.value } : {}),
      columns,
      matches: excerpt ? [{ excerpt, ...(isText && columns.find(column => column.attributes?.var === "matchPredicate")?.termType === "uri"
        ? { predicate: columns.find(column => column.attributes?.var === "matchPredicate")!.value } : {}), columns: columns.slice(1) }] : [],
      ...(parsedScopeValues.length > 0 ? { scopeValues: parsedScopeValues } : {}),
    };
    if (resultType === FCT_VIEW_TYPES.LIST_COUNT && second) item.columns = columns;
    // In TEXT views c2 is the excerpt; other data columns are display-only.
    if (third && resultType === FCT_VIEW_TYPES.TEXT && second?.attributes?.var !== "c2" && !excerpt)
      item.matches = [{ excerpt: third.value, columns: columns.slice(2) }];
    return [item];
  }) : [];
  let invalidClassCount = 0;
  const facetItems = rowColumns.flatMap((rawColumns) => {
    const predicateFacet = resultType === FCT_VIEW_TYPES.PROPERTIES || resultType === FCT_VIEW_TYPES.PROPERTIES_IN;
    const named = (name:string) => rawColumns.find(column=>column.attributes.var===name);
    const columns = predicateFacet && rawColumns.some(column=>column.attributes.var)
      ? [named("c1"),named("n"),named("sampleVal")] : rawColumns;
    if (!columns[0]) return [];
    if (predicateFacet && (columns[0].termType!=="uri" || !resolveFacetIri(columns[0].value) || (columns[1]?.value.trim() && Number(columns[1].value)===0))) return [];
    // Only a full RDF class URI can be serialized as <class iri="...">.
    // Resolve relative values solely when the FCT response declares xml:base;
    // never resolve #OscarNominee against the Maestro app or SPARQL endpoint.
    const classUri = resultType === FCT_VIEW_TYPES.CLASSES
      ? (resolveFacetIri(columns[0].attributes.iri || columns[0].value, documentBase) ?? resolveFacetIri(columns[0].value, documentBase))
      : null;
    if (resultType === FCT_VIEW_TYPES.CLASSES && !classUri) {invalidClassCount++;return [];}
    const value = classUri ?? columns[0].value;
    const labelKind = resultType === FCT_VIEW_TYPES.CLASSES ? "Class" : resultType === FCT_VIEW_TYPES.PROPERTIES_IN ? "Role" : resultType === FCT_VIEW_TYPES.PROPERTIES ? "Property" : undefined;
    const exampleColumn = resultType === FCT_VIEW_TYPES.PROPERTIES || resultType === FCT_VIEW_TYPES.PROPERTIES_IN ? columns[2] : undefined;
    return [{
      uri: value,
      label: columns[0].label || columns[0].shortform || toLabel(value, labelKind),
      count: columns[1]?.value === undefined || !columns[1].value.trim() || !Number.isFinite(Number(columns[1].value))
        ? -1 : Number(columns[1].value),
      ...(resultType === FCT_VIEW_TYPES.CLASSES && columns[2]?.termType === "uri" && columns[2].value ? { parent: columns[2].value } : {}),
      ...(exampleColumn?.value ? { example: { uri: exampleColumn.value, label: exampleColumn.label || exampleColumn.shortform || (exampleColumn.termType === "uri" ? toLabel(exampleColumn.value, "Class") : exampleColumn.value), termType: exampleColumn.termType } } : {}),
    }];
  });
  const describe = rowColumns.flatMap((columns) => columns.length >= 3 ? [{ subject: columns[0], predicate: columns[1], object: columns[2] }] : []);
  const uris = new Map<string, { shortform?: string; label?: string; isSubject?: boolean }>();
  for (const columns of rowColumns) {
    for (const column of columns) {
      if (column.termType !== "uri") continue;
      const previous = uris.get(column.value);
      const isSubjectAttribute = column.attributes?.isSubject;
      const isSubject = isSubjectAttribute === "true" ? true : isSubjectAttribute === "false" ? false : previous?.isSubject;
      uris.set(column.value, {
        ...(column.shortform || previous?.shortform ? { shortform: column.shortform || previous?.shortform } : {}),
        ...(column.label || previous?.label ? { label: column.label || previous?.label } : {}),
        ...(isSubject === undefined ? {} : { isSubject }),
      });
    }
  }
  const categoryWarning = invalidClassCount ? `${invalidClassCount} Category IRI(s) were relative without an XML base; those entries cannot be selected safely.` : "";
  return {
    datatypeEvidence,
    evidenceViewId,
    evidenceNodeId,
    evidenceStatus,
    sparql: getText("sparql"),
    columnVars: columnVars.length ? columnVars : (rowColumns[0] ?? []).map(column => column.attributes?.var ?? "").filter(Boolean),
    executionAddr,
    viewType: resultType,
    rows: rowColumns,
    complete: getText("complete") === "yes" ? "yes" : "no",
    incomplete: getText("complete") !== "yes" || sqlState === "S1TAT" || Boolean(warning),
	
	...((warning || categoryWarning) ? { warning: [warning,categoryWarning].filter(Boolean).join("; ") } : {}),
...(sqlState ? { sqlState } : {}),
...(sqlMessage ? { sqlMessage } : {}),
...(execMilliseconds ? { execMilliseconds } : {}),
...(dbActivity ? { dbActivity } : {}),
	
    rowCount: Number(getText("processed") || rows.length),
    // All native list views yield FCT result rows. Omitting the new property-
    // usage views here made Subjects and Values display zero even when the
    // proxy's SPARQL and FCT XML both contained successful results.
    results: (
      resultType === FCT_VIEW_TYPES.TEXT ||
      resultType === FCT_VIEW_TYPES.LIST ||
      resultType === FCT_VIEW_TYPES.LIST_COUNT ||
      resultType === FCT_VIEW_TYPES.LIST_SUBJECTS ||
      resultType === FCT_VIEW_TYPES.LIST_OBJECTS
    ) ? results : [],
    properties: resultType === FCT_VIEW_TYPES.PROPERTIES ? normalizeFctFacetItems(facetItems) : [],
    classes: resultType === FCT_VIEW_TYPES.CLASSES ? normalizeFctFacetItems(facetItems, true) : [],
    roles: resultType === FCT_VIEW_TYPES.PROPERTIES_IN ? normalizeFctFacetItems(facetItems) : [],
    graphs: resultType === FCT_VIEW_TYPES.GRAPHS ? normalizeFctFacetItems(rowColumns.flatMap((columns) => columns[0] ? [{
      uri: columns[0].value,
      // Graph SELECT projects c1=graph, n=distinct matches, bestRank=ranking.
      // The second column is NOT a graph label, and the third is NOT a count.
      label: columns[0].label || columns[0].shortform || toLabel(columns[0].value),
      count: columns[1]?.value === undefined || !columns[1].value.trim() || !Number.isFinite(Number(columns[1].value))
        ? -1 : Number(columns[1].value),
    }] : [])) : [],
    describe: resultType === FCT_VIEW_TYPES.DESCRIBE ? describe : [],
    count: (resultType === "count" || resultType === FCT_VIEW_TYPES.COUNT_DISTINCT) && /^\d+$/.test(rowColumns[0]?.[0]?.value ?? "") ? Number(rowColumns[0][0].value) : undefined,
    shortforms: Array.from(uris, ([uri, metadata]) => ({ uri, ...metadata })),
  };
}

/**
 * Some raw graph-server errors are not actionable as-is. A Virtuoso ANYTIME timeout means the query ran into the
 * server's time limit; the browser logger emits a bounded diagnostic (when enabled)
 * and the UI tells the user what to change instead.
 */
export function presentServerError(message: string): string {
  if (/ANYTIME\s+timeout/i.test(message)) {
    browserLog.debug("fct.anytime.timeout", message);
    return `The graph server reported an ANYTIME timeout (partial or no results). ${message} Check the query's complexity and the graph server's own timeout limit; a nonzero Maestro timeout does not override server limits.`;
  }
  return message;
}

/** Browser/undici fetch errors are often just "Failed to fetch"; say what actually failed. */
export function facetLoadErrorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof Error)) return fallback;
  const message = error.message.trim();
  if (!message) return fallback;
  if (/^(failed to fetch|fetch failed|load failed|network ?error)/i.test(message)) {
    const cause = (error as Error & { cause?: unknown }).cause;
    const causeText = cause instanceof Error ? cause.message : typeof cause === "string" ? cause : "";
    return `${message}${causeText ? `: ${causeText}` : ""} — the request to the Maestro server did not complete (server down, network interruption, or blocked request).`;
  }
  return presentServerError(message);
}

export async function readFctResponse(response: Response, request?: {body: string; headers: HeadersInit; startedAt: number; selection: unknown}): Promise<ParsedFctResponse> {
  const text = await response.text();
  const data = parseFctResponse(text);
  await flushPredicateDatatypeEvidenceWrites();
  const diagnostic = (message: string) => request ? sanitizeUpstreamDiagnostic(`${message}\nHTTP ${response.status} ${response.statusText}\n${JSON.stringify({ request: { url: "/proxy/api/fct", method: "POST", headers: Array.from(new Headers(request.headers).entries()).map(([key,value]) => [key, /authorization|cookie|token|secret|key/i.test(key) ? "[REDACTED]" : value]), body: request.body }, response: { url: response.url, headers: Array.from(response.headers.entries()).map(([key,value]) => [key, /authorization|cookie|token|secret|key/i.test(key) ? "[REDACTED]" : value]), body: text }, durationMs: Date.now()-request.startedAt, selection: request.selection }, null, 2)}`, Infinity) : message;
  if (!response.ok) {
    if (response.status === 504 && response.headers.get("X-Maestro-Failure-Origin") === "upstream-transport") {
      browserLog.warn("fct.response.unavailable", data.error || `FCT API returned HTTP ${response.status}.`);
      throw new Error(diagnostic("No usable response was received from the graph server."));
    }
    throw new Error(diagnostic(data.error || `FCT API returned HTTP ${response.status}.`));
  }
  if (data.error) throw new Error(diagnostic(data.error));
  if(response.status===206||response.headers.get("X-Maestro-Incomplete")==="true"||[response.headers.get("X-SQL-State"),response.headers.get("X-Maestro-Upstream-SQL-State")].includes("S1TAT")){data.incomplete=true;data.warning=data.warning||response.headers.get("X-Maestro-Upstream-SQL-Message")||response.headers.get("X-SQL-Message")||"Virtuoso Anytime results are incomplete.";}
  return data;
}

/** The FCT server may return multiple rows for one facet term (for example
 * multiple labels or joins). Facet widgets are SETS of RDF terms, never a
 * list of raw SELECT rows. Keep the first result in server order and enrich
 * only absent display metadata. A grouped count is an aggregate of the term,
 * NOT a per-row contribution: summing duplicated counts invents members.
 *
 * Do not apply this to ordinary Browse Results: several text matches for one
 * resource can be independent results. This function belongs at the boundary
 * of each derived facet value query and is safe for both direct/role facets.
 */
/** Authoritative membership aggregate from the count-sorted LIST response. */
export function facetMembershipCount(value: FctResult): number | undefined {
  const lexical = value.columns?.find(column => column.attributes?.var === "ct")?.value;
  if (lexical === undefined || !/^\d+$/.test(lexical.trim())) return undefined;
  const count = Number(lexical);
  return Number.isSafeInteger(count) && count >= 0 ? count : undefined;
}

/** Missing aggregates are an invalid response, not a zero count. Exclude
 * confirmed zero rows before they enter widget state or pagination. */
export function countedFacetValues(values: readonly FctResult[]): FctResult[] {
  if (values.some(value => facetMembershipCount(value) === undefined))
    throw new Error("Personal facet response is missing a valid membership count (?ct).");
  return distinctFacetValues(values.filter(value => facetMembershipCount(value)! > 0));
}

export function distinctFacetValues(values: readonly FctResult[]): FctResult[] {
  const byTerm = new Map<string, FctResult>();
  for (const value of values) {
    const key = facetValueKey(value);
    const existing = byTerm.get(key);
    if (!existing) {
      byTerm.set(key, value);
      continue;
    }
    // Prefer an actual label if a later row supplies one. Keep the original
    // first-seen order and do not concatenate counts from repeated SELECT rows.
    if (!existing.title && value.title) {
      byTerm.set(key, { ...existing, title: value.title, ...(value.label ? { label: value.label } : {}) });
    }
  }
  return [...byTerm.values()];
}

export function groupValueKey(value: FctResult): string {
  return JSON.stringify([value.uri, value.termType ?? "uri", value.datatype ?? "", value.lang ?? ""]);
}

export function fctTermKey(text: string, datatype?: string, lang?: string): string {
  // RDF 1.1 plain literals and xsd:string literals have the same term identity.
  // The FCT response may spell out xsd:string while the FCT <value> uses
  // datatype="string". Their keys must match when reconciling selected values.
  // RDF 1.1 language-tagged literals always have rdf:langString as their
  // datatype. Some FCT projections omit it while others spell it out;
  // both represent the same RDF term, provided xml:lang is present.
  const normalizedDatatype = lang && datatype === "http://www.w3.org/1999/02/22-rdf-syntax-ns#langString"
    ? "" : datatype === "http://www.w3.org/2001/XMLSchema#string" ||
    datatype === "http://www.openlinksw.com/schemas/facets/dtp/plainstring" ? "string" : datatype;
  return JSON.stringify([text, normalizedDatatype ?? (lang ? "" : "uri"), lang?.toLowerCase() ?? ""]);
}

export function facetValueKey(value: FctResult): string {
  const binding = groupValueBinding(value);
  // Literal results without an explicit datatype are FCT strings, not URIs.
  // Keep this key aligned with queryValueKey so a one-item literal facet
  // remains visibly checked after its checkbox is clicked.
  const datatype = binding.datatype ?? (binding.lang ? undefined : value.termType === "uri" ? "uri" : "string");
  return fctTermKey(binding.text, datatype, binding.lang);
}

export function groupValueBinding(value: FctResult): {
  text: string;
  datatype?: string;
  lang?: string;
} {
  const isUri = value.termType === "uri";
  const datatype =
    value.datatype ===
    "http://www.openlinksw.com/schemas/facets/dtp/plainstring"
      ? "string"
      : value.datatype;

  return {
    text: value.uri,
    ...(isUri
      ? { datatype: "uri" }
      : datatype
        ? { datatype }
        : value.lang
          ? {}
          : { datatype: "string" }),
    ...(value.lang ? { lang: value.lang } : {}),
  };
}


