"use client";
import { GRAPH, resolveGraph } from "@/constants";
import { personalContext, selectPersonal } from "@/lib/client-personal-sparql";
import { isProviderIconName } from "@/components/ui/provider-icon";
import { readClientPolicyApprovals } from "@/lib/client-policy-approvals";
import { writeClientProviderDiscovery } from "@/lib/client-provider-provenance";
import { UI_COMPONENT } from "@/lib/maestro-ui-component-ids";
import { type ProviderMatches, type FacetProviderMatch, type FacetDiscoveryQuery } from "@/lib/app-lifecycle/providers";
import { fctQueryIriContext } from "@/lib/fct-iri";
import { reportRecordPerformance } from "@/lib/record-performance";

const MUI = "gttp://ggg.maestro.ecosys/ns/ui#";
const SH = "http://www.w3.org/ns/shacl#";
const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const RDFS = "http://www.w3.org/2000/01/rdf-schema#";
const valid = (value: string) => value.length > 0 && value.length < 4096 &&
  /^[a-z][a-z0-9+.-]*:[^\s<>"{}|^\\]+$/i.test(value);
const unique = <T,>(values: T[]) => [...new Set(values)];
type Population = { property: string; addr?: string; datatypeEvidence?: string[] };
type Binding = { value?: string; type?: string };
type Row = Record<string, Binding | undefined>;

export function facetProviderDiscoveryProperties(properties: string[], queryXml = ""): string[] {
  const iriContext = fctQueryIriContext(queryXml);
  return unique(properties.map(value => iriContext.expand(value.trim())).filter(valid)).slice(0, 200);
}

function populationDatatypes(population: Population | undefined): string[] {
  return unique((population?.datatypeEvidence ?? []).filter(valid));
}

type FacetProviderCandidate = {
  uri: string; icon: string; widget: string; label: string; shapeUri: string;
  stylesheet: string; requestsClassTree: boolean;
};

/** Provider eligibility is declared by mui:accepts and its input shape:
 * a matching sh:path OR an observed datatype (mui:datatype or sh:datatype)
 * independently qualifies the provider. No second population-evaluation query
 * is performed.
 */
function providerDiscoveryQuery(graph: string, property: string, datatypeEvidence: string[]): string {
  const iri = (value: string) => "<" + value.replace(/>/g, "%3E") + ">";
  const datatypeValues = datatypeEvidence.map(iri).join(" ");
  // Discovery matches declared predicate/datatype evidence; it is not full SHACL
  // validation. In particular, sh:and and sh:xone are traversed as evidence
  // containers here, without evaluating their conjunction/exactly-one semantics.
  // Keep explicit UNION branches because Virtuoso does not reliably evaluate
  // the former combined property-path expression.
  const propertyShapeMatch =
    "{ ?shape sh:property ?propertyShape } " +
    "UNION { ?shape sh:or ?shapeList . ?shapeList rdf:rest*/rdf:first ?propertyShape } " +
    "UNION { ?shape sh:and ?shapeList . ?shapeList rdf:rest*/rdf:first ?propertyShape } " +
    "UNION { ?shape sh:xone ?shapeList . ?shapeList rdf:rest*/rdf:first ?propertyShape } " +
    "UNION { ?shape sh:or ?shapeList . ?shapeList rdf:rest*/rdf:first ?shapeBranch . ?shapeBranch sh:property ?propertyShape } " +
    "UNION { ?shape sh:and ?shapeList . ?shapeList rdf:rest*/rdf:first ?shapeBranch . ?shapeBranch sh:property ?propertyShape } " +
    "UNION { ?shape sh:xone ?shapeList . ?shapeList rdf:rest*/rdf:first ?shapeBranch . ?shapeBranch sh:property ?propertyShape }";
  const pathMatch =
    "EXISTS { { ?shape sh:path "+iri(property)+" } UNION { { "+propertyShapeMatch+" } ?propertyShape sh:path "+iri(property)+" } }";
  const datatypeMatch = datatypeValues
    ? "EXISTS { " +
      "{ ?shape (mui:datatype|sh:datatype) ?datatypeEvidence } " +
      "UNION { { "+propertyShapeMatch+" } " +
      "{ " +
      "{ ?propertyShape (mui:datatype|sh:datatype) ?datatypeEvidence } " +
      "UNION { ?propertyShape sh:or ?datatypeList . ?datatypeList rdf:rest*/rdf:first ?datatypeBranch . ?datatypeBranch (mui:datatype|sh:datatype) ?datatypeEvidence } " +
      "UNION { ?propertyShape sh:and ?datatypeList . ?datatypeList rdf:rest*/rdf:first ?datatypeBranch . ?datatypeBranch (mui:datatype|sh:datatype) ?datatypeEvidence } " +
      "UNION { ?propertyShape sh:xone ?datatypeList . ?datatypeList rdf:rest*/rdf:first ?datatypeBranch . ?datatypeBranch (mui:datatype|sh:datatype) ?datatypeEvidence } " +
      "} } VALUES ?datatypeEvidence { "+datatypeValues+" } }"
    : "false";
  return "PREFIX mui: <"+MUI+">\nPREFIX sh: <"+SH+">\nPREFIX rdf: <"+RDF+">\nPREFIX rdfs: <"+RDFS+">\n\n" +
    "SELECT DISTINCT ?provider ?shape ?icon ?widget ?label ?stylesheet ?requestsClassTree WHERE {\n" +
    "  GRAPH <"+graph+"> {\n" +
    "    ?provider mui:accepts ?shape .\n" +
    "    FILTER ("+pathMatch+" || "+datatypeMatch+")\n" +
    "    OPTIONAL { ?provider mui:icon ?icon }\n" +
    "    OPTIONAL { ?provider mui:widget ?widget }\n" +
    "    OPTIONAL { ?widget mui:templateContent ?stylesheet }\n" +
    "    OPTIONAL { ?widget rdfs:label ?label }\n" +
    "    OPTIONAL { ?provider mui:requestsClassTree ?requestsClassTree }\n" +
    "  }\n" +
    "} ORDER BY ?provider ?shape";
}

function rowsToCandidates(rows: Row[]): FacetProviderCandidate[] {
  return [...new Map(rows.map(row => ({
    uri: row.provider?.value ?? "", icon: row.icon?.value ?? "",
    widget: row.widget?.value ?? "", label: row.label?.value ?? "",
    shapeUri: row.shape?.value ?? "", stylesheet: row.stylesheet?.value ?? "",
    requestsClassTree: row.requestsClassTree?.value === "true",
  })).filter(row => valid(row.uri) && row.icon.length > 0 && row.icon.length <= 128 &&
    isProviderIconName(row.icon) && valid(row.widget) && valid(row.shapeUri) &&
    row.stylesheet.length > 0 && row.stylesheet.length <= 250_000)
    .map(row => [row.uri+"|"+row.shapeUri, row] as const)).values()];
}

async function runFacetProviderQuery(query: string, property: string, addr: string,
  ctx: Awaited<ReturnType<typeof personalContext>>, signal?: AbortSignal,
  onQuery?: (query: FacetDiscoveryQuery) => void): Promise<Row[]> {
  onQuery?.({ type: "facet-provider-discovery", property, label: "Provider discovery", query, addr });
  const started = performance.now();
  try {
    return await selectPersonal(query, ctx, signal, "client-facet-providers:discoverClientFacetProviders",
      "view", { tab: "shared", ribbon: "query" }) as Row[];
  } finally {
    reportRecordPerformance("facet-provider-discovery-query", started, "query");
  }
}

export async function discoverClientFacetProviders(
  input: { properties: string[]; queryXml: string; namespaceQueryXml?: string; populations?: Population[]; acceptedTypes?: string[] },
  signal?: AbortSignal,
  onProviders?: (approvedProviders: FacetProviderMatch[]) => void,
  onFailure?: (message: string) => void,
  onQuery?: (query: FacetDiscoveryQuery) => void,
): Promise<ProviderMatches> {
  const namespaceQueryXml = input.namespaceQueryXml ?? input.queryXml;
  const iriContext = fctQueryIriContext(namespaceQueryXml);
  const properties = facetProviderDiscoveryProperties(input.properties, namespaceQueryXml);
  const empty: ProviderMatches = { providers: [] };
  if (!properties.length) return empty;

  const ctx = await personalContext();
  signal?.throwIfAborted();
  const graph = resolveGraph(GRAPH.SHACL_POLICIES, ctx.base);
  const populations = input.populations ?? [];
  const acceptedTypes = (input.acceptedTypes ?? []).filter(valid);
  const matches: FacetProviderMatch[] = [];

  for (const property of properties) {
    signal?.throwIfAborted();
    const population = populations.find(item => iriContext.expand(item.property) === property);
    const datatypeEvidence = unique([
      ...populationDatatypes(population),
      ...acceptedTypes,
    ]);
    const addr = population?.addr ?? ctx.addr;
    const query = providerDiscoveryQuery(graph, property, datatypeEvidence);
    try {
      const rows = await runFacetProviderQuery(query, property, addr, ctx, signal, onQuery);
      const candidates = rowsToCandidates(rows);
      for (const candidate of candidates) matches.push({ ...candidate, property });
    } catch (error) {
      if (signal?.aborted) throw error;
      onFailure?.("Provider discovery ("+property+"): "+(error instanceof Error ? error.message : String(error)));
    }
  }

  const uniqueMatches = [...new Map(matches.map(item => [
    item.uri+"|"+item.property+"|"+item.shapeUri, item,
  ] as const)).values()];
  const uris = unique(uniqueMatches.map(item => item.uri));
  const approvalStarted = performance.now();
  const decisions = uris.length ? await readClientPolicyApprovals(uris, signal,
    "client-facet-providers:policy-approval", { tab: "shared", ribbon: "query" }) : [];
  if (uris.length) reportRecordPerformance("facet-provider-policy-approval", approvalStarted, "query");
  const approved = new Set(decisions.filter(item => item.status === "Approved").map(item => item.uri));
  const approvedMatches = uniqueMatches.filter(item => approved.has(item.uri));

  if (input.queryXml.includes("<query") && input.queryXml.length <= 200_000 && approvedMatches.length) {
    try {
      await writeClientProviderDiscovery(unique(approvedMatches.map(item => item.uri)),
        { component: UI_COMPONENT.personalPane, queryXml: input.queryXml }, signal);
    } catch (error) {
      if (signal?.aborted) throw error;
      onFailure?.("Provider provenance: "+(error instanceof Error ? error.message : String(error)));
    }
  }
  if (!signal?.aborted) onProviders?.(approvedMatches);
  return { providers: approvedMatches };
}
