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
  /^[a-z][a-z0-9+.-]*:[^\s<>"{}|^\\]+$/i.test(value);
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
/** Each item's count is the SPARQL COUNT(*) for one predicate/term-kind/
 * datatype evidence group. Summing those disjoint groups gives the complete
 * property-path value count without treating evidence rows as values. */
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

/** Evaluate accepted shapes and the occurrence population in SPARQL. Population
 * rows are disjoint evidence groups; each count is the SPARQL COUNT for that group.
 * SUM preserves their value cardinality while applying the provider range tests. */
function acceptedEvidenceDiscoveryQuery(property: string, graph: string,
  items: ProviderPopulationEvidence["items"]): string {
  const iri = (value: string) => "<" + value.replace(/>/g, "%3E") + ">";
  const literal = (value: string) => '"' + value.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
  const populationValues = items.map(item => {
    const datatype = item.datatype ? iri(item.datatype) : "UNDEF";
    const numeric = item.annotations?.numericLexical === "true" ? "true" : "false";
    const date = item.annotations?.dateFormat ? "true" : "false";
    const string = item.termKind === "literal" &&
      [XSD + "string", RDF + "langString"].includes(item.datatype ?? "") ? "true" : "false";
    return "(" + literal(item.termKind) + " " + datatype + " " + numeric + " " + date + " " + string + " " + String(item.count) + ")";
  }).join("\n    ");
  if (!populationValues) return "";
  const matched = "((!BOUND(?intensionalDatatype) || (?termKind = \"literal\" && ?datatype = ?intensionalDatatype)) && " +
    "(!BOUND(?extensionalDatatype) || (?extensionalDatatype = mui:numericalLexical && ?numericLexical) || " +
    "(?extensionalDatatype = mui:dateFormat && ?dateFormat) || (?extensionalDatatype = mui:string && ?stringValue)))";
  const matchedCount = "SUM(IF(" + matched + ", ?populationCount, 0))";
  const totalCount = "SUM(?populationCount)";
  return "PREFIX mui: <"+MUI+">\n" + "PREFIX sh: <"+SH+">\n" +
    "PREFIX rdf: <"+RDF+">\n" + "PREFIX rdfs: <"+RDFS+">\n\n" +
    "SELECT ?provider ?shape ?icon ?widget ?label ?stylesheet ?requestsClassTree ?propertyShape ("+matchedCount+" AS ?matchingCount) (MAX(COALESCE(?minCount, 0)) AS ?requiredCount)\n" +
    "FROM <"+graph+">\nWHERE {\n" +
    "  VALUES (?termKind ?datatype ?numericLexical ?dateFormat ?stringValue ?populationCount) {\n    "+populationValues+"\n  }\n" +
    "  ?provider mui:accepts ?shape ; mui:icon ?icon ; mui:widget ?widget .\n" +
    "  ?shape (sh:property|sh:or/rdf:rest*/rdf:first)* ?propertyShape .\n" +
    "  ?propertyShape sh:path <"+property+"> .\n" +
    "  OPTIONAL { ?propertyShape sh:minCount ?minCount }\n" +
    "  OPTIONAL { ?propertyShape sh:maxCount ?maxCount }\n" +
    "  OPTIONAL { ?propertyShape sh:datatype ?intensionalDatatype }\n" +
    "  OPTIONAL { ?propertyShape mui:datatype ?extensionalDatatype }\n" +
    "  ?widget mui:templateContent ?stylesheet .\n" +
    "  OPTIONAL { ?widget rdfs:label ?label }\n" +
    "  OPTIONAL { ?provider mui:requestsClassTree ?requestsClassTree }\n" +
    "}\nGROUP BY ?provider ?shape ?icon ?widget ?label ?stylesheet ?requestsClassTree ?propertyShape\n" +
    "HAVING ("+matchedCount+" > 0 && (MAX(COALESCE(?minCount, 0)) = 0 || "+matchedCount+" >= MAX(COALESCE(?minCount, 0))) && " +
    "(MAX(COALESCE(?maxCount, -1)) < 0 || "+totalCount+" <= MAX(COALESCE(?maxCount, -1))))";
}
async function runDiscoveryQuery(query: string, property: string, label: string, addr: string,
  ctx: Awaited<ReturnType<typeof personalContext>>, signal?: AbortSignal,
  onQuery?: (query: FacetDiscoveryQuery) => void): Promise<Row[]> {
  onQuery?.({ type: "facet-provider-discovery", property, label, query, addr });
  return selectPersonal(query, ctx, signal, "client-facet-providers:discoverClientFacetProviders",
    "view", { tab: "shared", ribbon: "query" }) as Promise<Row[]>;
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
    const query = acceptedEvidenceDiscoveryQuery(property, graph, items);
    try {
      const rows = await runDiscoveryQuery(query, property, "Facet provider discovery", addr, ctx, signal, onQuery);
      const discovered = rowsToMatches(rows, property, evidenceScope, nodeId);
      candidates.push(...discovered);
      onStatus?.({ property, addr, status: "passed",
        message: "SPARQL evaluated provider datatype matches and any declared sh:minCount/sh:maxCount against the counted population." });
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
      message: "No complete population evidence was supplied for this facet." });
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
