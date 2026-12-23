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
const valid = (value: string) => value.length > 0 && value.length < 4096 &&
  /^[a-z][a-z0-9+.-]*:[^\s<>"{}|^\\]+$/i.test(value);
const unique = <T,>(values: T[]) => [...new Set(values)];
type Population = { property: string; nodeId?: string; addr?: string; queryXml?: string; evidence: ProviderPopulationEvidence };
type Binding = { value?: string; type?: string };
type Row = Record<string, Binding | undefined>;
type FacetEvidenceDiscoveryStatus = {
  property: string;
  addr: string;
  status: "passed" | "indeterminate";
  message: string;
};

export function facetProviderDiscoveryProperties(properties: string[], queryXml = ""): string[] {
  const iriContext = fctQueryIriContext(queryXml);
  return unique(properties.map(value => iriContext.expand(value.trim())).filter(valid)).slice(0, 200);
}

function populationItems(population: Population, property: string) {
  return population.evidence.items.filter(item => item.predicate === property && item.count > 0);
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

/** Open-ended provider discovery: mui:accepts is the only provider-selection relation. */
type FacetProviderCandidate = {
  uri: string; icon: string; widget: string; label: string; shapeUri: string;
  stylesheet: string; requestsClassTree: boolean;
};
function providerDiscoveryQuery(graph: string, property: string, datatypeEvidence: string[]): string {
  const iri = (value: string) => "<" + value.replace(/>/g, "%3E") + ">";
  const datatypeValues = datatypeEvidence.map(iri).join(" ");
  const propertyShapePath = "(sh:property|sh:or/rdf:rest*/rdf:first)*";
  return "PREFIX mui: <"+MUI+">\nPREFIX sh: <"+SH+">\nPREFIX rdf: <"+RDF+">\nPREFIX rdfs: <"+RDFS+">\n\n" +
    "SELECT DISTINCT ?provider ?shape ?predicate ?datatypeEvidence ?icon ?widget ?label ?stylesheet ?requestsClassTree WHERE {\n" +
    "  GRAPH <"+graph+"> {\n" +
    "    ?provider mui:accepts ?shape .\n" +
    "    FILTER (\n" +
    "      EXISTS { ?shape "+propertyShapePath+" ?propertyShape . ?propertyShape sh:path "+iri(property)+" }\n" +
    (datatypeValues ? "      || EXISTS { ?shape "+propertyShapePath+" ?propertyShape . { ?propertyShape sh:datatype ?datatypeEvidence } UNION { ?propertyShape mui:datatype ?datatypeEvidence } UNION { ?propertyShape sh:or/rdf:rest*/rdf:first/sh:datatype ?datatypeEvidence } VALUES ?datatypeEvidence { "+datatypeValues+" } }\n" : "") +
    "    )\n" +
    "    OPTIONAL { ?shape "+propertyShapePath+" ?discoveredPropertyShape . OPTIONAL { ?discoveredPropertyShape sh:path ?predicate } OPTIONAL { ?discoveredPropertyShape sh:datatype ?datatypeEvidence } OPTIONAL { ?discoveredPropertyShape mui:datatype ?datatypeEvidence } OPTIONAL { ?discoveredPropertyShape sh:or/rdf:rest*/rdf:first/sh:datatype ?datatypeEvidence } }\n" +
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
/** Evaluate provider contracts against one complete, occurrence-scoped population. */
/** Evaluate provider contracts against one complete, occurrence-scoped population. */
type FacetShapeConstraintRow = Row & {
  propertyShape?: Binding; propertyPath?: Binding; minCount?: Binding; maxCount?: Binding;
  requiredDatatype?: Binding;
  alternativeShape?: Binding; alternativeDatatype?: Binding;
};
/** Retrieve constraints as rows and evaluate them client-side. Virtuoso rejects
 * correlated EXISTS expressions nested inside aggregate IF/HAVING expressions.
 */
function acceptedEvidenceEvaluationQuery(property: string, graph: string,
  candidates: FacetProviderCandidate[]): string {
  const iri = (value: string) => "<" + value.replace(/>/g, "%3E") + ">";
  const candidateValues = candidates.map(item => "("+iri(item.uri)+" "+iri(item.shapeUri)+")").join("\n    ");
  if (!candidateValues) return "";
  return "PREFIX mui: <"+MUI+">\nPREFIX sh: <"+SH+">\nPREFIX rdf: <"+RDF+">\n\n" +
    "SELECT DISTINCT ?provider ?shape ?propertyShape ?minCount ?maxCount ?requiredDatatype " +
    "?extensionalDatatype ?alternativeShape ?alternativeDatatype WHERE {\n" +
    "  VALUES (?provider ?shape) {\n    "+candidateValues+"\n  }\n" +
    "  GRAPH <"+graph+"> {\n" +
    "    ?provider mui:accepts ?shape .\n" +
    "    ?shape (sh:property|sh:or/rdf:rest*/rdf:first)* ?propertyShape .\n" +
    "    ?propertyShape sh:path "+iri(property)+" .\n" +
    "    OPTIONAL { ?propertyShape sh:minCount ?minCount }\n" +
    "    OPTIONAL { ?propertyShape sh:maxCount ?maxCount }\n" +
    "    OPTIONAL { ?propertyShape sh:datatype ?requiredDatatype }\n" +
    "    OPTIONAL { ?propertyShape mui:datatype ?extensionalDatatype }\n" +
    "    OPTIONAL { ?propertyShape sh:or/rdf:rest*/rdf:first ?alternativeShape . OPTIONAL { ?alternativeShape sh:datatype ?alternativeDatatype } }\n" +
    "  }\n" +
    "} ORDER BY ?provider ?shape ?propertyShape ?alternativeShape";
}
function evaluateFacetShapeConstraints(rows: FacetShapeConstraintRow[],
  items: ProviderPopulationEvidence["items"]): Set<string> {
  const grouped = new Map<string, { provider: string; shape: string; minCount: number;
    maxCount: number; paths: Set<string>; required: Set<string>;
    hasAlternatives: boolean; alternatives: Array<{ datatype?: string }> }>();
  for (const row of rows) {
    const provider = row.provider?.value ?? "", shape = row.shape?.value ?? "";
    const propertyShape = row.propertyShape?.value ?? "";
    if (!provider || !shape || !propertyShape) continue;
    const key = provider+"|"+shape+"|"+propertyShape;
    let entry = grouped.get(key);
    if (!entry) {
      entry = { provider, shape, minCount: 0, maxCount: -1, paths: new Set(), required: new Set(),
        hasAlternatives: false, alternatives: [] };
      grouped.set(key, entry);
    }
    const min = Number(row.minCount?.value), max = Number(row.maxCount?.value);
    if (Number.isFinite(min)) entry.minCount = Math.max(entry.minCount, min);
    if (Number.isFinite(max)) entry.maxCount = entry.maxCount < 0 ? max : Math.min(entry.maxCount, max);
    if (row.propertyPath?.value) entry.paths.add(row.propertyPath.value);
    if (row.requiredDatatype?.value) entry.required.add(row.requiredDatatype.value);
    if (row.alternativeShape?.value) {
      entry.hasAlternatives = true;
      entry.alternatives.push({ datatype: row.alternativeDatatype?.value });
    }
  }
  const accepted = new Set<string>();
  const totalCount = items.reduce((sum, item) => sum + item.count, 0);
  for (const entry of grouped.values()) {
    // Predicate and datatype are sibling acceptance branches: either an
    // exact sh:path match, or a datatype branch matching this occurrence, is
    // sufficient. Never require a path on datatype-only input shapes.
    const pathBranchMatches = entry.paths.has(items[0]?.predicate ?? "");
    const matchingCount = items.reduce((sum, item) => {
      if (item.termKind !== "literal") return sum;
      const datatype = item.datatype ?? "";
      if (entry.required.size && !entry.required.has(datatype)) return sum;
      if (entry.hasAlternatives && !entry.alternatives.some(alternative =>
        !alternative.datatype || alternative.datatype === datatype)) return sum;
      return sum + item.count;
    }, 0);
    const datatypeBranchMatches = matchingCount > 0 &&
      (entry.minCount === 0 || matchingCount >= entry.minCount) &&
      (entry.maxCount < 0 || totalCount <= entry.maxCount);
    if (pathBranchMatches || datatypeBranchMatches)
      accepted.add(entry.provider+"|"+entry.shape);
  }
  return accepted;
}
async function runFacetProviderQuery(query: string, type: FacetDiscoveryQuery["type"],
  property: string, label: string, addr: string, ctx: Awaited<ReturnType<typeof personalContext>>,
  signal?: AbortSignal, onQuery?: (query: FacetDiscoveryQuery) => void): Promise<Row[]> {
  onQuery?.({ type, property, label, query, addr });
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
  const occurrences = (input.populations ?? []).filter(item =>
    properties.includes(iriContext.expand(item.property)));
  // Categories has no literal-value facet population: its applicability
  // evidence is the explicitly declared RDF class datatype. Feed that evidence
  // through the same occurrence-scoped discovery and SHACL evaluation path.
  const categoryEvidence = (input.acceptedTypes ?? []).filter(valid);
  const requests = occurrences.length ? occurrences.map(occurrence => ({
    property: iriContext.expand(occurrence.property), population: occurrence,
    addr: occurrence.addr ?? ctx.addr, evidenceScope: occurrence.evidence.scope,
    nodeId: occurrence.nodeId ?? "",
  })) : categoryEvidence.length ? properties.map(property => {
    const nodeId = "a";
    const population: Population = {
      property, nodeId, addr: ctx.addr, queryXml: input.queryXml,
      evidence: { scope: "categories:rdf-type:" + property, nodeId, complete: true,
        items: categoryEvidence.map(datatype => ({ predicate: property, datatype,
          termKind: "literal" as const, count: 1, annotations: {} })) },
    };
    return { property, population, addr: ctx.addr, evidenceScope: population.evidence.scope, nodeId };
  }) : [];
  const completedProperties = new Set(requests.map(item => item.property));
  const matches: FacetProviderMatch[] = [];
  const errors: string[] = [];
  for (const request of requests) {
    signal?.throwIfAborted();
    const {property,population,addr,evidenceScope,nodeId}=request;
    const items=populationItems(population,property);
    if (!population.evidence.complete || !/^[a-z][a-z0-9]*$/.test(nodeId) ||
      population.evidence.nodeId !== nodeId || evidenceScope.length > 200_000 || !items.length) {
      onStatus?.({property,addr,status:"indeterminate",
        message:"The complete counted population evidence required for SHACL cardinality evaluation is unavailable."});
      continue;
    }
    const datatypeEvidence = unique(items.filter(item => item.termKind === "literal" &&
      item.datatype && valid(item.datatype)).map(item => item.datatype!));
    const discoveryQuery = providerDiscoveryQuery(graph, property, datatypeEvidence);
    let candidates: FacetProviderCandidate[];
    try {
      const rows = await runFacetProviderQuery(discoveryQuery, "facet-provider-discovery",
        property, "Provider discovery", addr, ctx, signal, onQuery);
      candidates = rowsToCandidates(rows);
    } catch (error) {
      if (signal?.aborted) throw error;
      const message = error instanceof Error ? error.message : String(error);
      onFailure?.("Provider discovery ("+property+"): "+message);
      onStatus?.({property,addr,status:"indeterminate",message});
      continue;
    }
    if (!candidates.length) {
      onStatus?.({property,addr,status:"passed",
        message:"Occurrence-scoped mui:accepts discovery completed; no provider candidates matched this predicate or its datatypes."});
      continue;
    }
    const query=acceptedEvidenceEvaluationQuery(property,graph,candidates);
    try {
      const rows=await runFacetProviderQuery(query,"facet-evidence-evaluation",property,
        "Occurrence-scoped SHACL constraint retrieval",addr,ctx,signal,onQuery) as FacetShapeConstraintRow[];
      const accepted=evaluateFacetShapeConstraints(rows,items);
      const candidateByKey=new Map(candidates.map(item=>[item.uri+"|"+item.shapeUri,item]));
      for(const key of accepted){
        const candidate=candidateByKey.get(key);
        if(candidate)matches.push({...candidate,property,evidenceScope,nodeId});
      }
      onStatus?.({property,addr,status:"passed",
        message:"Retrieved nested SHACL property constraints and evaluated this occurrence's datatype evidence and cardinality in the client."});
    } catch(error) {
      if(signal?.aborted)throw error;
      const message=error instanceof Error?error.message:String(error);
      onStatus?.({property,addr,status:"indeterminate",message});
      errors.push(property+" ("+nodeId+"): "+message);
      onQuery?.({type:"facet-evidence-evaluation",property,
        label:"Occurrence-scoped population evidence evaluation",query,addr,result:message});
    }
  }
  for(const property of properties)if(!completedProperties.has(property))onStatus?.({
    property,addr:ctx.addr,status:"indeterminate",
    message:"No complete population evidence was supplied for this facet occurrence.",
  });
  const uniqueMatches=[...new Map(matches.map(item=>[
    item.uri+"|"+item.property+"|"+(item.nodeId??"")+"|"+(item.evidenceScope??""),item,
  ] as const)).values()];
  const uris=unique(uniqueMatches.map(item=>item.uri));
  const decisions=uris.length?await readClientPolicyApprovals(uris,signal,
    "client-facet-providers:evidence-approval",{tab:"shared",ribbon:"query"}):[];
  const approved=new Set(decisions.filter(item=>item.status==="Approved").map(item=>item.uri));
  const approvedMatches=uniqueMatches.filter(item=>approved.has(item.uri));
  if(errors.length)onFailure?.(errors.join("\n"));
  if(input.queryXml.includes("<query")&&input.queryXml.length<=200_000&&approvedMatches.length){
    try{
      await writeClientProviderDiscovery(unique(approvedMatches.map(item=>item.uri)),
        {component:UI_COMPONENT.personalPane,queryXml:input.queryXml},signal);
    }catch(error){
      if(signal?.aborted)throw error;
      onFailure?.("Provider provenance: "+(error instanceof Error?error.message:String(error)));
    }
  }
  if(!signal?.aborted)onProviders?.(approvedMatches);
  return {providers:approvedMatches};
}
