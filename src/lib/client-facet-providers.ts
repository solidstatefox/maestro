"use client";
import { GRAPH, resolveGraph } from "@/constants";
import { personalContext, selectPersonal } from "@/lib/client-personal-sparql";
import { createSparqlBuilder } from "@/lib/sparql-builder";
import { matchProviderShapes, SHAPE_PREDICATES, type ShapeTriple } from "@/lib/provider-shape-match";
import { isProviderIconName } from "@/components/ui/provider-icon";
import { readClientPolicyApprovals } from "@/lib/client-policy-approvals";
import { writeClientProviderDiscovery } from "@/lib/client-provider-provenance";
import { UI_COMPONENT } from "@/lib/maestro-ui-component-ids";
import { type ProviderMatches, type FacetProviderMatch, type FacetDiscoveryQuery } from "@/lib/app-lifecycle/providers";
import { fctQueryIriContext } from "@/lib/fct-iri";
import { reportRecordPerformance } from "@/lib/record-performance";

const MUI = "gttp://ggg.maestro.ecosys/ns/ui#";
const SH = "http://www.w3.org/ns/shacl#";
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
const iri = (value: string) => "<" + value.replace(/>/g, "%3E") + ">";

/** Flat triples only; matchProviderShapes walks the shapes. */
function providerShapeQuery(graph: string): string {
  return createSparqlBuilder().buildQuery({kind:"select",projections:["?s","?p","?o"],
    where:[`GRAPH <${graph}> { ?s ?p ?o . FILTER (?p IN (${SHAPE_PREDICATES.map(iri).join(", ")})) }`]});
}

function providerDetailQuery(graph: string, pairs: Array<{ provider: string; shape: string }>): string {
  return createSparqlBuilder().buildQuery({kind:"select",distinct:true,
    projections:["?provider","?shape","?icon","?widget","?label","?stylesheet","?requestsClassTree"],
    prefixes:[{prefix:"mui",iri:MUI},{prefix:"rdfs",iri:RDFS}],
    where:[`GRAPH <${graph}> {
      VALUES (?provider ?shape) { ${pairs.map(pair => "("+iri(pair.provider)+" "+iri(pair.shape)+")").join(" ")} }
      ?provider mui:accepts ?shape .
      OPTIONAL { ?provider mui:icon ?icon }
      OPTIONAL { ?provider mui:widget ?widget }
      OPTIONAL { ?widget mui:templateContent ?stylesheet }
      OPTIONAL { ?widget rdfs:label ?label }
      OPTIONAL { ?provider mui:requestsClassTree ?requestsClassTree }
    }`],orderBy:["?provider","?shape"]});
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

async function runFacetProviderQuery(query: string,
  ctx: Awaited<ReturnType<typeof personalContext>>, signal?: AbortSignal): Promise<Row[]> {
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

  let shapeTriples: Promise<ShapeTriple[]> | undefined;
  for (const property of properties) {
    signal?.throwIfAborted();
    const population = populations.find(item => iriContext.expand(item.property) === property);
    const datatypeEvidence = unique([
      ...populationDatatypes(population),
      ...acceptedTypes,
    ]);
    // Policies are read from the personal graph server, whatever server holds the facet data.
    const inspect = (label: string, query: string) =>
      onQuery?.({ type: "facet-provider-discovery", property, label, query, addr: ctx.addr });
    try {
      const shapeQuery = providerShapeQuery(graph);
      inspect("Provider shapes", shapeQuery);
      shapeTriples ??= runFacetProviderQuery(shapeQuery, ctx, signal)
        .then(found => found.map(row => ({ s: row.s?.value ?? "", p: row.p?.value ?? "", o: row.o?.value ?? "" })));
      // Blank shape nodes cannot be named in VALUES; provider input shapes are IRIs.
      const pairs = matchProviderShapes(await shapeTriples, property, datatypeEvidence)
        .filter(pair => valid(pair.provider) && valid(pair.shape));
      let rows: Row[] = [];
      if (pairs.length) {
        const detailQuery = providerDetailQuery(graph, pairs);
        inspect("Provider discovery", detailQuery);
        rows = await runFacetProviderQuery(detailQuery, ctx, signal);
      }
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
