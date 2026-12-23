"use client";

import { FCT_VIEW_TYPES } from "@/lib/fct-view-types";
import { executeProviderDerivedQuery, ProviderFctExecutionError } from "@/lib/maestro-provider-query-executor";
import { readClientShaclShapeTriples, validateClientShaclRows, type ShaclDataTriple } from "@/lib/client-record-shacl";
import { personalShaclCacheScope } from "@/lib/shacl-prepared-cache";
import type { PersonalContext } from "@/lib/client-personal-sparql";
import type { MaestroQueryScope } from "@/lib/app-lifecycle/query-view-ownership";

const SH = "http://www.w3.org/ns/shacl#";
const FCT_SCOPE: MaestroQueryScope = { tab: "shared", ribbon: "query" };

export type FacetShaclQueryTrace = {
  type: "facet-validation";
  property: string;
  label: string;
  query: string;
  addr: string;
};

export class FacetShaclValidationError extends Error {
  readonly kind = "violation";
  constructor(message: string) { super(message); this.name = "FacetShaclValidationError"; }
}

export type FacetShaclEvidence = {
  focusNodes: string[];
  triples: ShaclDataTriple[];
  traces: FacetShaclQueryTrace[];
};

type Cell = { value: string; type: "uri" | "bnode" | "literal"; datatype?: string; lang?: string };
type Row = Map<string, Cell>;
class FacetFctResponseError extends Error {
  constructor(message: string, readonly query: string) { super(message); this.name = "FacetFctResponseError"; }
}
function queryFromXml(xml: string): string {
  try {
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    return xmlElements(doc, "sparql")[0]?.textContent?.trim() ?? "";
  } catch { return ""; }
}
function queryFromError(error: unknown): string {
  if (error instanceof ProviderFctExecutionError) return queryFromXml(error.responseXml);
  if (error instanceof FacetFctResponseError) return error.query;
  return "";
}


function xmlElements(root: Document | Element, localName: string): Element[] {
  return Array.from(root.getElementsByTagName("*")).filter(element => element.localName === localName);
}
function cell(element: Element | undefined): Cell | undefined {
  if (!element) return undefined;
  const value = element.textContent ?? "";
  const datatype = element.getAttribute("datatype") || undefined;
  const lang = element.getAttribute("xml:lang") || element.getAttributeNS("http://www.w3.org/XML/1998/namespace", "lang") || undefined;
  const type = datatype === "uri" ? "uri" : datatype === "bnode" ? "bnode" : "literal";
  return { value: type === "bnode" && !value.startsWith("_:") ? `_:${value}` : value, type, ...(datatype && type === "literal" ? { datatype } : {}), ...(lang ? { lang } : {}) };
}
function parseFct(xml: string): { complete: boolean; query: string; rows: Row[] } {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("The FCT SHACL response is malformed XML.");
  const query = xmlElements(doc, "sparql")[0]?.textContent?.trim() ?? "";
  const error = xmlElements(doc, "error")[0];
  if (error) throw new FacetFctResponseError(error.textContent || "The FCT SHACL request failed.", query);
  const complete = (xmlElements(doc, "complete")[0]?.textContent ?? "").trim() === "yes";
  const result = xmlElements(doc, "result")[0];
  const rows = result ? xmlElements(result, "row").map(row => {
    const values = new Map<string, Cell>();
    for (const column of Array.from(row.children).filter(child => child.localName === "column")) {
      const name = column.getAttribute("var") ?? "";
      const parsed = cell(column);
      if (name && parsed) values.set(name, parsed);
    }
    return values;
  }) : [];
  return { complete, query, rows };
}
function withView(xml: string, type: string): string {
  if (!xml || xml.length > 200_000) throw new Error("The facet has no bounded FCT population query.");
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.querySelector("parsererror") || doc.documentElement.localName !== "query")
    throw new Error("The facet population is not a valid FCT query.");
  const view = Array.from(doc.getElementsByTagName("*")).find(element => element.localName === "view");
  if (!view) throw new Error("The facet population query has no FCT view to validate.");
  view.setAttribute("type", type);
  view.setAttribute("offset", "0");
  view.setAttribute("limit", type === FCT_VIEW_TYPES.VALIDATE ? "1000" : "10000");
  return new XMLSerializer().serializeToString(doc);
}

/** The browser SHACL processor receives only actual RDF from the exact facet
 * population. A one-hop focus neighborhood is complete for simple predicate
 * paths; shapes requiring nested value graphs or complex paths fail closed.
 */
export function assertSupportedNeighborhood(shape: string, rows: ReadonlyArray<{ p?: { value?: string }; o?: { type?: string } }>): void {
  const unsupported = new Set([
    `${SH}node`, `${SH}class`, `${SH}qualifiedValueShape`,
    `${SH}zeroOrMorePath`, `${SH}oneOrMorePath`, `${SH}zeroOrOnePath`,
  ]);
  for (const row of rows) {
    const predicate = row.p?.value ?? "";
    if (unsupported.has(predicate))
      throw new Error(`SHACL shape ${shape} uses ${predicate}; its required RDF neighborhood is not fully materialized, so conformance cannot be established.`);
    if (predicate === `${SH}path` && row.o?.type !== "uri")
      throw new Error(`SHACL shape ${shape} uses a non-simple property path; conformance cannot be established from a one-hop evidence graph.`);
  }
}

export async function readFacetShaclEvidence(
  property: string,
  queryXml: string,
  context: PersonalContext,
  signal: AbortSignal,
  onQuery?: (trace: FacetShaclQueryTrace) => void,
): Promise<FacetShaclEvidence> {
  const traces: FacetShaclQueryTrace[] = [];
  const report = (label: string, query: string) => {
    if (!query) return;
    const trace: FacetShaclQueryTrace = { type: "facet-validation", property, label, query, addr: context.addr };
    traces.push(trace);
    onQuery?.(trace);
  };
  const targetXml = withView(queryXml, FCT_VIEW_TYPES.VALIDATE);
  let target: ReturnType<typeof parseFct>;
  try {
    const targetResponse = await executeProviderDerivedQuery({ kind: "fct", queryXml: targetXml, requireComplete: true }, signal, FCT_SCOPE);
    target = parseFct(targetResponse);
  } catch (error) {
    report("SHACL target discovery", queryFromError(error));
    throw error;
  }
  report("SHACL target discovery", target.query);
  if (!target.complete) throw new Error(`Facet ${property}: SHACL target discovery was incomplete.`);
  if (target.rows.length >= 1000) throw new Error(`Facet ${property}: SHACL target discovery reached its 1000-row limit.`);

  const evidenceXml = withView(queryXml, FCT_VIEW_TYPES.VALIDATE_DATA);
  let evidence: ReturnType<typeof parseFct>;
  try {
    const evidenceResponse = await executeProviderDerivedQuery({ kind: "fct", queryXml: evidenceXml, requireComplete: true }, signal, FCT_SCOPE);
    evidence = parseFct(evidenceResponse);
  } catch (error) {
    report("Facet RDF population", queryFromError(error));
    throw error;
  }
  report("Facet RDF population", evidence.query);
  if (!evidence.complete) throw new Error(`Facet ${property}: RDF population evidence was incomplete.`);
  if (evidence.rows.length >= 10001) throw new Error(`Facet ${property}: RDF population evidence reached its 10000-triple safety limit.`);

  const focusNodes = [...new Set(evidence.rows.flatMap(row => {
    const focus = row.get("c1");
    return focus && (focus.type === "uri" || focus.type === "bnode") ? [focus.value] : [];
  }))];
  if (!focusNodes.length || focusNodes.length > 5000)
    throw new Error(`Facet ${property}: no complete, bounded RDF focus-node population was returned.`);
  const tripleMap = new Map<string, ShaclDataTriple>();
  for (const row of evidence.rows) {
    const subject = row.get("c2"), predicate = row.get("c3"), object = row.get("c4");
    if (!subject || !predicate || !object || !subject.value || !predicate.value) continue;
    if ((subject.type !== "uri" && subject.type !== "bnode") || predicate.type !== "uri")
      throw new Error(`Facet ${property}: malformed RDF subject or predicate in SHACL evidence.`);
    const triple: ShaclDataTriple = {
      subject: subject.value, subjectType: subject.type,
      predicate: predicate.value, object: object.value, objectType: object.type,
      ...(object.datatype ? { datatype: object.datatype } : {}),
      ...(object.lang ? { lang: object.lang } : {}),
    };
    tripleMap.set(JSON.stringify(triple), triple);
  }
  const triples = [...tripleMap.values()];
  if (triples.length > 10000) throw new Error(`Facet ${property}: RDF population exceeds the SHACL validation limit.`);

  const targetFocus = new Map<string, Set<string>>();
  for (const row of target.rows) {
    const shape = row.get("c1"), focus = row.get("c5");
    if (!shape) throw new Error("Facet " + property + ": SHACL target discovery returned a row without a shape term.");
    if (shape.type !== "uri")
      throw new Error("Facet " + property + ": a blank-node SHACL target shape cannot be retrieved with stable identity; validation is indeterminate.");
    if (!focus || (focus.type !== "uri" && focus.type !== "bnode"))
      throw new Error("Facet " + property + ": SHACL target discovery returned a shape without a valid focus node.");
    const set = targetFocus.get(shape.value) ?? new Set<string>();
    set.add(focus.value);
    targetFocus.set(shape.value, set);
  }
  const evidenceFocusSet = new Set(focusNodes);
  for (const [shape, focusSet] of targetFocus) {
    for (const focus of focusSet) {
      if (!evidenceFocusSet.has(focus))
        throw new Error(`Facet ${property}: target discovery focus ${focus} was absent from the complete RDF evidence query.`);
    }
    signal.throwIfAborted();
    const shapeRows = await readClientShaclShapeTriples(shape, signal, FCT_SCOPE, context, undefined, "", 60_000, query => report("SHACL shape closure", query));
    assertSupportedNeighborhood(shape, shapeRows);
    const shapeFocus = [...focusSet];
    const validation = await validateClientShaclRows(shape, shapeFocus[0], shapeRows, triples, shapeFocus, personalShaclCacheScope(context));
    if (!validation.complete || !validation.conforms) {
      const details = validation.violations.map(item =>
        `${item.severity}: focus=${item.focusNode}; path=${item.path || "(node)"}; value=${item.value ?? "(none)"}; ${item.message}`
      ).join("\n");
      throw new FacetShaclValidationError(`Facet ${property} failed SHACL Core validation for ${shape}.${details ? `\n${details}` : ""}`);
    }
  }
  return { focusNodes, triples, traces };
}
