"use client";
import { GRAPH, resolveGraph } from "@/constants";
import { personalContext, selectPersonal } from "@/lib/client-personal-sparql";
import { isProviderIconName } from "@/components/ui/provider-icon";
import { readClientPolicyApprovals } from "@/lib/client-policy-approvals";
import { writeClientProviderDiscovery } from "@/lib/client-provider-provenance";
import { UI_COMPONENT } from "@/lib/maestro-ui-component-ids";
import { type ProviderMatches, type FacetProviderMatch, type FacetDiscoveryQuery } from "@/lib/app-lifecycle/providers";
import { fctQueryIriContext } from "@/lib/fct-iri";
import type { ProviderPopulationEvidence } from "@/lib/maestro-provider-xslt";

const MUI = "gttp://ggg.maestro.ecosys/ns/ui#";
const SH = "http://www.w3.org/ns/shacl#";
const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const RDFS = "http://www.w3.org/2000/01/rdf-schema#";
const XSD = "http://www.w3.org/2001/XMLSchema#";
const DATE_FORMAT = MUI + "dateFormat";
const NUMERIC_LEXICAL = MUI + "numericalLexical";
const STRING_DATATYPE = MUI + "string";
const OR_BRANCH = SH + "__orBranch";
const valid = (value: string) => value.length > 0 && value.length < 4096 &&
  /^[a-z][a-z0-9+.-]*:[^\\s<>"{}|^\\\\]+$/i.test(value);
const unique = <T,>(values: T[]) => [...new Set(values)];
type Population = { property: string; nodeId?: string; addr?: string; queryXml?: string; evidence: ProviderPopulationEvidence };
type Binding = { value?: string; type?: string };
type Row = Record<string, Binding | undefined>;
type ShapeGraph = Map<string, Map<string, string[]>>;
type Evaluation = "pass" | "fail" | "indeterminate";

function termKey(term?: Binding): string {
  if (!term?.value) return "";
  return term.type === "bnode" ? "_:" + term.value : term.value;
}

/** Preserve counts and both datatype dimensions. Each evidence row is an
 * aggregate of values, not an individual value that can be tested in isolation. */
function populationItems(population: Population, property: string) {
  return population.evidence.items.filter(item => item.predicate === property && item.count > 0);
}
function extensionalTypes(item: ProviderPopulationEvidence["items"][number]): string[] {
  return unique([
    ...(item.annotations?.numericLexical === "true" ? [NUMERIC_LEXICAL] : []),
    ...(item.annotations?.dateFormat ? [DATE_FORMAT] : []),
    ...(item.termKind === "literal" && [XSD + "string", RDF + "langString"].includes(item.datatype ?? "")
      ? [STRING_DATATYPE] : []),
  ]);
}
function populationTotal(items: ProviderPopulationEvidence["items"]): number {
  return items.reduce((total, item) => total + item.count, 0);
}

function rowsToMatches(rows: Row[], property: string, evidenceScope?: string, nodeId?: string): FacetProviderMatch[] {
  return [...new Map(rows.map(row => ({
    uri: row.provider?.value ?? "", property,
    icon: row.icon?.value ?? "", widget: row.widget?.value ?? "", label: row.label?.value ?? "",
    shapeUri: row.shape?.value ?? "", stylesheet: row.stylesheet?.value ?? "",
    requestsClassTree: row.requestsClassTree?.value === "true",
    ...(evidenceScope ? { evidenceScope } : {}), ...(nodeId ? { nodeId } : {}),
  })).filter(row => valid(row.uri) && row.icon.length > 0 && row.icon.length <= 128 && isProviderIconName(row.icon) &&
    valid(row.widget) && valid(row.shapeUri) && row.stylesheet.length > 0 &&
    row.stylesheet.length <= 250_000)
    .map(row => [row.uri+"|"+row.property+"|"+row.widget+"|"+row.shapeUri+"|"+(row.evidenceScope??"")+"|"+(row.nodeId??""), row] as const)).values()];
}

/** Retrieve the accepted shape's reachable SHACL structure. The query follows
 * nested sh:property and sh:or/list branches; the client evaluates the returned
 * constraints against the occurrence's counted population. */
function acceptedEvidenceDiscoveryQuery(property: string, graph: string): string {
  return "PREFIX mui: <"+MUI+">\\n" +
    "PREFIX sh: <"+SH+">\\n" +
    "PREFIX rdf: <"+RDF+">\\n" +
    "PREFIX rdfs: <"+RDFS+">\\n\\n" +
    "SELECT DISTINCT ?provider ?shape ?icon ?widget ?label ?stylesheet ?requestsClassTree " +
    "?subject ?predicate ?object ?branchParent ?branch\\n" +
    "FROM <"+graph+">\\n" +
    "WHERE {\\n" +
    "  ?provider mui:accepts ?shape ; mui:icon ?icon ; mui:widget ?widget .\\n" +
    "  ?shape (sh:property|sh:or/rdf:rest*/rdf:first)* ?propertyShape .\\n" +
    "  ?propertyShape sh:path <"+property+"> .\\n" +
    "  ?shape (sh:property|sh:or/rdf:rest*/rdf:first)* ?subject .\\n" +
    "  ?subject ?predicate ?object .\\n" +
    "  FILTER (?predicate IN (sh:property, sh:path, sh:or, sh:minCount, sh:maxCount, " +
    "sh:datatype, mui:datatype, sh:minInclusive, sh:maxInclusive, sh:minExclusive, " +
    "sh:maxExclusive, sh:minLength, sh:maxLength, sh:pattern, sh:hasValue, sh:class, sh:nodeKind))\\n" +
    "  OPTIONAL { ?subject sh:or/rdf:rest*/rdf:first ?branch . BIND(?subject AS ?branchParent) }\\n" +
    "  ?widget mui:templateContent ?stylesheet .\\n" +
    "  OPTIONAL { ?widget rdfs:label ?label }\\n" +
    "  OPTIONAL { ?provider mui:requestsClassTree ?requestsClassTree }\\n" +
    "}";
}

function shapeGraph(rows: Row[]): ShapeGraph {
  const graph: ShapeGraph = new Map();
  const add = (subject: string, predicate: string, object: string) => {
    if (!subject || !predicate || !object) return;
    const predicates = graph.get(subject) ?? new Map<string, string[]>();
    const values = predicates.get(predicate) ?? [];
    if (!values.includes(object)) values.push(object);
    predicates.set(predicate, values);
    graph.set(subject, predicates);
  };
  for (const row of rows) {
    add(termKey(row.subject), row.predicate?.value ?? "", termKey(row.object));
    add(termKey(row.branchParent), OR_BRANCH, termKey(row.branch));
  }
  return graph;
}
function values(graph: ShapeGraph, node: string, predicate: string): string[] {
  return graph.get(node)?.get(predicate) ?? [];
}
function literalNumber(graph: ShapeGraph, node: string, predicate: string): number | undefined {
  const raw = values(graph, node, predicate)[0];
  if (raw === undefined) return undefined;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : undefined;
}
function hasUnsupportedValueRange(graph: ShapeGraph, node: string): boolean {
  return [SH+"minInclusive", SH+"maxInclusive", SH+"minExclusive", SH+"maxExclusive",
    SH+"minLength", SH+"maxLength", SH+"pattern", SH+"hasValue", SH+"class", SH+"nodeKind"]
    .some(predicate => values(graph, node, predicate).length > 0);
}
function evaluateValueShape(graph: ShapeGraph, node: string,
  item: ProviderPopulationEvidence["items"][number]): Evaluation {
  let result: Evaluation = "pass";
  const datatypes = values(graph, node, SH+"datatype");
  if (datatypes.length && (item.termKind !== "literal" ||
      !datatypes.includes(item.datatype ?? "") && !datatypes.includes(item.originalDatatype ?? ""))) result = "fail";
  const extensional = values(graph, node, MUI+"datatype");
  if (extensional.length && !extensional.some(type => extensionalTypes(item).includes(type))) result = "fail";
  if (hasUnsupportedValueRange(graph, node)) result = "indeterminate";
  const alternatives = values(graph, node, OR_BRANCH);
  if (alternatives.length) {
    const outcomes = alternatives.map(branch => evaluateValueShape(graph, branch, item));
    const alternative: Evaluation = outcomes.includes("pass") ? "pass"
      : outcomes.includes("indeterminate") ? "indeterminate" : "fail";
    if (alternative === "fail") result = "fail";
    else if (alternative === "indeterminate" && result === "pass") result = "indeterminate";
  }
  return result;
}

/** Evaluate a node/property shape against the complete predicate population.
 * Cardinality is computed over the population, never separately per datatype. */
function evaluatePropertyShape(graph: ShapeGraph, node: string,
  items: ProviderPopulationEvidence["items"][number][]): Evaluation {
  const total = populationTotal(items);
  const minimum = literalNumber(graph, node, SH+"minCount");
  const maximum = literalNumber(graph, node, SH+"maxCount");
  if (minimum !== undefined && total < minimum) return "fail";
  if (maximum !== undefined && total > maximum) return "fail";

  let result: Evaluation = "pass";
  const datatypes = values(graph, node, SH+"datatype");
  if (datatypes.length && items.some(item => item.termKind !== "literal" ||
      !datatypes.includes(item.datatype ?? "") && !datatypes.includes(item.originalDatatype ?? ""))) return "fail";

  const extensional = values(graph, node, MUI+"datatype");
  if (extensional.length) {
    const matched = items.reduce((count, item) =>
      count + (extensional.some(type => extensionalTypes(item).includes(type)) ? item.count : 0), 0);
    if (matched < (minimum ?? 1)) return "fail";
  }

  const alternatives = values(graph, node, OR_BRANCH);
  if (alternatives.length) {
    const valueAlternatives = alternatives.some(branch =>
      values(graph, branch, SH+"datatype").length > 0 || values(graph, branch, MUI+"datatype").length > 0);
    if (valueAlternatives) {
      for (const item of items) {
        const outcomes = alternatives.map(branch => evaluateValueShape(graph, branch, item));
        if (outcomes.every(outcome => outcome === "fail")) return "fail";
        if (!outcomes.includes("pass") && outcomes.includes("indeterminate")) result = "indeterminate";
      }
    } else {
      const outcomes = alternatives.map(branch => evaluateNodeShape(graph, branch, items));
      if (!outcomes.includes("pass")) {
        if (outcomes.includes("indeterminate")) result = "indeterminate";
        else return "fail";
      }
    }
  }
  if (hasUnsupportedValueRange(graph, node)) result = "indeterminate";
  return result;
}
function evaluateNodeShape(graph: ShapeGraph, node: string,
  items: ProviderPopulationEvidence["items"][number][]): Evaluation {
  const propertyShapes = values(graph, node, SH+"property");
  const matching = propertyShapes.filter(propertyShape =>
    values(graph, propertyShape, SH+"path").length > 0);
  if (matching.length) {
    const outcomes = matching.map(propertyShape => evaluatePropertyShape(graph, propertyShape, items));
    if (outcomes.includes("fail")) return "fail";
    if (outcomes.includes("indeterminate")) return "indeterminate";
    return "pass";
  }
  const alternatives = values(graph, node, OR_BRANCH);
  if (alternatives.length) {
    const outcomes = alternatives.map(branch => evaluateNodeShape(graph, branch, items));
    if (outcomes.includes("pass")) return "pass";
    return outcomes.includes("indeterminate") ? "indeterminate" : "fail";
  }
  return "fail";
}
function matchesAcceptedEvidence(rows: Row[], property: string,
  population: Population, evidenceScope?: string, nodeId?: string): {
    matches: FacetProviderMatch[]; indeterminate: boolean;
  } {
  const graph = shapeGraph(rows);
  const items = populationItems(population, property);
  const matches = rowsToMatches(rows, property, evidenceScope, nodeId);
  let indeterminate = false;
  const accepted = matches.filter(match => {
    const outcome = evaluateNodeShape(graph, match.shapeUri, items);
    if (outcome === "indeterminate") indeterminate = true;
    return outcome === "pass";
  });
  return { matches: accepted, indeterminate };
}
async function runDiscoveryQuery(query: string, property: string, label: string, addr: string,
  ctx: Awaited<ReturnType<typeof personalContext>>, signal?: AbortSignal,
  onQuery?: (query: FacetDiscoveryQuery) => void): Promise<Row[]> {
  onQuery?.({ type: "facet-provider-discovery", property, label, query, addr });
  return selectPersonal(query, ctx, signal, "client-facet-providers:discoverClientFacetProviders",
    "view", { tab: "shared", ribbon: "query" }) as Promise<Row[]>;
}

/** Every observed term must satisfy one range alternative on a property
 * shape whose sh:path is this exact facet predicate. */
function matchesAcceptedEvidence(rows: Row[], property: string, acceptanceGroups: string[][],
  evidenceScope?: string, nodeId?: string): FacetProviderMatch[] {
  const acceptedByProvider = new Map<string, Set<string>>();
  for (const row of rows) {
    const uri = row.provider?.value ?? "";
    const shape = row.shape?.value ?? "";
    const accepted = row.rangeType?.value ?? "";
    if (!uri || !shape || !accepted) continue;
    const key = uri + "|" + shape;
    const types = acceptedByProvider.get(key) ?? new Set<string>();
    types.add(accepted);
    acceptedByProvider.set(key, types);
  }
  const matches = rowsToMatches(rows, property, evidenceScope, nodeId);
  return matches.filter(match => {
    const accepted = acceptedByProvider.get(match.uri + "|" + match.shapeUri);
    return Boolean(accepted && acceptanceGroups.length > 0 &&
      acceptanceGroups.every(group => group.length > 0 && group.some(type => accepted.has(type))));
  });
}
export async function discoverClientFacetProviders(
  input: { properties: string[]; queryXml: string; namespaceQueryXml?: string; populations?: Population[]; acceptedTypes?: string[] },
  signal?: AbortSignal,
  onProviders?: (approvedProviders: FacetProviderMatch[]) => void,
  onFailure?: (message: string) => void,
  onQuery?: (query: FacetDiscoveryQuery) => void,
  onStatus?: (result: FacetEvidenceDiscoveryStatus) => void,
): Promise<ProviderMatches> {
  const namespaceQueryXml = input.namespaceQueryXml ?? input.queryXml;
  const iriContext = fctQueryIriContext(namespaceQueryXml);
  const properties = facetProviderDiscoveryProperties(input.properties, namespaceQueryXml);
  const empty: ProviderMatches = { providers: [] };
  if (!properties.length) return empty;

  const ctx = await personalContext();
  signal?.throwIfAborted();
  const graph = resolveGraph(GRAPH.SHACL_POLICIES, ctx.base);
  const candidates: FacetProviderMatch[] = [];
  const errors: string[] = [];

  const occurrences = (input.populations ?? []).filter(item => {
    const property = iriContext.expand(item.property);
    return properties.includes(property) && item.evidence.complete &&
      typeof item.nodeId === "string" && /^[a-z][a-z0-9]*$/.test(item.nodeId) &&
      item.evidence.nodeId === item.nodeId && item.evidence.items.length > 0 &&
      item.evidence.scope.length <= 200_000;
  });
  const requests = occurrences.map(occurrence => ({
    property: iriContext.expand(occurrence.property),
    population: occurrence,
    addr: occurrence.addr ?? ctx.addr,
    evidenceScope: occurrence.evidence.scope,
    nodeId: occurrence.nodeId,
  }));
  const completedProperties = new Set(requests.map(item => item.property));

  for (const request of requests) {
    signal?.throwIfAborted();
    const { property, population, addr, evidenceScope, nodeId } = request;
    const items = populationItems(population, property);
    if (!items.length || !population.evidence.complete) {
      onStatus?.({ property, addr, status: "indeterminate",
        message: "The complete counted population evidence required for SHACL cardinality evaluation is unavailable." });
      continue;
    }
    const query = acceptedEvidenceDiscoveryQuery(property, graph);
    try {
      const rows = await runDiscoveryQuery(query, property, "Facet provider discovery", addr, ctx, signal, onQuery);
      const evaluated = matchesAcceptedEvidence(rows, property, population, evidenceScope, nodeId);
      candidates.push(...evaluated.matches);
      onQuery?.({ type: "facet-provider-discovery", property, label: "Facet shape evaluation",
        query: "# Nested SHACL property/alternative constraints evaluated against the counted facet population.",
        addr, result: evaluated.matches.length + " matching provider candidate(s)." });
      onStatus?.({ property, addr, status: evaluated.indeterminate ? "indeterminate" : "passed",
        message: evaluated.indeterminate
          ? "Some candidate shapes use value-range constraints for which this population evidence does not contain the required lexical values; those candidates were not admitted."
          : "Nested SHACL alternatives, intensional datatypes, extensional datatype evidence, and supported cardinality constraints were evaluated against the complete facet population." });
    } catch (error) {
      if (signal?.aborted) throw error;
      const message = error instanceof Error ? error.message : String(error);
      errors.push(property + (nodeId ? " (" + nodeId + ")" : "") + ": " + message);
      onStatus?.({ property, addr, status: "indeterminate", message });
      onQuery?.({ type: "facet-provider-discovery", property, label: "Facet provider discovery", query, addr, result: message });
    }
  }

  for (const property of properties) {
    if (!completedProperties.has(property)) onStatus?.({ property, addr: ctx.addr, status: "indeterminate",
      message: "No complete population evidence or explicit accepted type was supplied for this facet." });
  }

  const uniqueCandidates = [...new Map(candidates.map(item =>
    [item.uri+"|"+item.property+"|"+(item.nodeId??"")+"|"+(item.evidenceScope??""), item] as const)).values()];
  const uris = unique(uniqueCandidates.map(item => item.uri));
  const decisions = uris.length ? await readClientPolicyApprovals(uris, signal,
    "client-facet-providers:evidence-approval", { tab: "shared", ribbon: "query" }) : [];
  const approved = new Set(decisions.filter(item => item.status === "Approved").map(item => item.uri));
  const matches = uniqueCandidates.filter(item => approved.has(item.uri));

  if (errors.length) onFailure?.(errors.join("\n"));
  if (input.queryXml.includes("<query") && input.queryXml.length <= 200_000 && matches.length) {
    try {
      await writeClientProviderDiscovery(unique(matches.map(item => item.uri)),
        { component: UI_COMPONENT.personalPane, queryXml: input.queryXml }, signal);
    } catch (error) {
      if (signal?.aborted) throw error;
      onFailure?.("Provider provenance: " + (error instanceof Error ? error.message : String(error)));
    }
  }
  if (!signal?.aborted) onProviders?.(matches);
  return { providers: matches };
}
