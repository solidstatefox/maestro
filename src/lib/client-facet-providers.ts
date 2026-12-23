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
function providerDiscoveryQuery(graph: string, properties: string[], datatypeEvidence: string[]): string {
  const iri = (value: string) => "<" + value.replace(/>/g, "%3E") + ">";
  const predicateValues = properties.map(iri).join(" ");
  const datatypeValues = datatypeEvidence.map(iri).join(" ");
  return "PREFIX mui: <"+MUI+">\\nPREFIX sh: <"+SH+">\\nPREFIX rdfs: <"+RDFS+">\\n\\n" +
    "SELECT DISTINCT ?provider ?shape ?predicate ?datatypeEvidence ?icon ?widget ?label ?stylesheet ?requestsClassTree WHERE {\\n" +
    "  GRAPH <"+graph+"> {\\n" +
    "    ?provider mui:accepts ?shape .\\n" +
    "    FILTER (\\n" +
    "      EXISTS { ?shape mui:datatype ?datatypeEvidence . VALUES ?datatypeEvidence { "+datatypeValues+" } }\\n" +
    "      ||\\n" +
    "      EXISTS { ?shape sh:path ?predicate . VALUES ?predicate { "+predicateValues+" } }\\n" +
    "    )\\n" +
    "    OPTIONAL { ?shape mui:datatype ?datatypeEvidence }\\n" +
    "    OPTIONAL { ?shape sh:path ?predicate }\\n" +
    "    OPTIONAL { ?provider mui:icon ?icon }\\n" +
    "    OPTIONAL { ?provider mui:widget ?widget }\\n" +
    "    OPTIONAL { ?widget mui:templateContent ?stylesheet }\\n" +
    "    OPTIONAL { ?widget rdfs:label ?label }\\n" +
    "    OPTIONAL { ?provider mui:requestsClassTree ?requestsClassTree }\\n" +
    "  }\\n" +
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
function acceptedEvidenceEvaluationQuery(property: string, graph: string,
  candidates: FacetProviderCandidate[], items: ProviderPopulationEvidence["items"]): string {
  const iri = (value: string) => "<" + value.replace(/>/g, "%3E") + ">";
  const literal = (value: string) => '"' + value.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
  const candidateValues = candidates.map(item => "("+iri(item.uri)+" "+iri(item.shapeUri)+")").join("\n    ");
  const populationValues = items.map(item => {
    const datatype = item.datatype ? iri(item.datatype) : "UNDEF";
    const numeric = item.annotations?.numericLexical === "true" ? "true" : "false";
    const date = item.annotations?.dateFormat ? "true" : "false";
    const string = item.termKind === "literal" && [XSD+"string", RDF+"langString"].includes(item.datatype ?? "") ? "true" : "false";
    return "("+literal(item.termKind)+" "+datatype+" "+numeric+" "+date+" "+string+" "+String(item.count)+")";
  }).join("\n    ");
  if (!candidateValues || !populationValues) return "";
  const matched = "((!BOUND(?intensionalDatatype) || (?termKind = \"literal\" && ?datatype = ?intensionalDatatype)) && " +
    "(!BOUND(?extensionalDatatype) || (?extensionalDatatype = mui:numericalLexical && ?numericLexical) || " +
    "(?extensionalDatatype = mui:dateFormat && ?dateFormat) || (?extensionalDatatype = mui:string && ?stringValue)))";
  const matchedCount = "SUM(IF("+matched+", ?populationCount, 0))";
  const totalCount = "SUM(?populationCount)";
  return "PREFIX mui: <"+MUI+">\nPREFIX sh: <"+SH+">\nPREFIX rdf: <"+RDF+">\n\n" +
    "SELECT ?provider ?shape ?propertyShape ("+matchedCount+" AS ?matchingCount) " +
    "(MAX(COALESCE(?minCount, 0)) AS ?requiredCount) WHERE {\n" +
    "  VALUES (?provider ?shape) {\n    "+candidateValues+"\n  }\n" +
    "  VALUES (?termKind ?datatype ?numericLexical ?dateFormat ?stringValue ?populationCount) {\n    "+populationValues+"\n  }\n" +
    "  GRAPH <"+graph+"> {\n" +
    "    ?provider mui:accepts ?shape .\n" +
    "    ?shape (sh:property|sh:or/rdf:rest*/rdf:first)* ?propertyShape .\n" +
    "    ?propertyShape sh:path <"+property+"> .\n" +
    "    OPTIONAL { ?propertyShape sh:minCount ?minCount }\n" +
    "    OPTIONAL { ?propertyShape sh:maxCount ?maxCount }\n" +
    "    OPTIONAL { ?propertyShape sh:datatype ?intensionalDatatype }\n" +
    "    OPTIONAL { ?propertyShape mui:datatype ?extensionalDatatype }\n" +
    "  }\n" +
    "} GROUP BY ?provider ?shape ?propertyShape HAVING ("+matchedCount+" > 0 && " +
    "(MAX(COALESCE(?minCount, 0)) = 0 || "+matchedCount+" >= MAX(COALESCE(?minCount, 0))) && " +
    "(MAX(COALESCE(?maxCount, -1)) < 0 || "+totalCount+" <= MAX(COALESCE(?maxCount, -1))))";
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
  const datatypeEvidence = unique(occurrences.flatMap(occurrence =>
    occurrence.evidence.items.filter(item => item.count > 0 && item.termKind === "literal" &&
      item.datatype && valid(item.datatype)).map(item => item.datatype!)));
  const discoveryQuery = providerDiscoveryQuery(graph, properties, datatypeEvidence);
  let candidates: FacetProviderCandidate[];
  try {
    const rows = await runFacetProviderQuery(discoveryQuery, "facet-provider-discovery",
      properties[0], "Population-filtered provider discovery (datatype OR SHACL path)", ctx.addr, ctx, signal, onQuery);
    candidates = rowsToCandidates(rows);
    for (const property of properties.slice(1)) onQuery?.({
      type: "facet-provider-discovery", property,
      label: "Population-filtered provider discovery (datatype OR SHACL path)", query: discoveryQuery, addr: ctx.addr,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    onFailure?.("Provider discovery: "+message);
    for (const property of properties) onStatus?.({property,addr:ctx.addr,status:"indeterminate",message});
    return empty;
  }
  const requests = occurrences.map(occurrence => ({
    property: iriContext.expand(occurrence.property), population: occurrence,
    addr: occurrence.addr ?? ctx.addr, evidenceScope: occurrence.evidence.scope,
    nodeId: occurrence.nodeId ?? "",
  }));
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
    if (!candidates.length) {
      onStatus?.({property,addr,status:"passed",
        message:"Open-ended mui:accepts discovery completed; no provider candidates were declared."});
      continue;
    }
    const query=acceptedEvidenceEvaluationQuery(property,graph,candidates,items);
    try {
      const rows=await runFacetProviderQuery(query,"facet-evidence-evaluation",property,
        "Occurrence-scoped population evidence evaluation",addr,ctx,signal,onQuery);
      const candidateByKey=new Map(candidates.map(item=>[item.uri+"|"+item.shapeUri,item]));
      for(const row of rows){
        const candidate=candidateByKey.get((row.provider?.value??"")+"|"+(row.shape?.value??""));
        if(candidate)matches.push({...candidate,property,evidenceScope,nodeId});
      }
      onStatus?.({property,addr,status:"passed",
        message:"SPARQL evaluated each discovered provider contract against this complete population occurrence, including declared sh:minCount/sh:maxCount."});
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
