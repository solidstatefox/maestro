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
const DATE_FORMAT = MUI + "dateFormat";
const NUMERIC_LEXICAL = MUI + "numericalLexical";
const valid = (value: string) => value.length > 0 && value.length < 4096 &&
  /^[a-z][a-z0-9+.-]*:[^\s<>"{}|^\\]+$/i.test(value);
const unique = <T,>(values: T[]) => [...new Set(values)];
type Population = { property: string; nodeId?: string; addr?: string; queryXml?: string; evidence: ProviderPopulationEvidence };
type Row = Record<string, { value?: string } | undefined>;

export type FacetEvidenceDiscoveryStatus = {
  property: string; addr: string;
  status: "passed" | "indeterminate";
  message: string;
};

export function facetProviderDiscoveryProperties(properties: string[], queryXml = ""): string[] {
  const iriContext = fctQueryIriContext(queryXml);
  return unique(properties.map(value => iriContext.expand(value.trim())).filter(valid)).slice(0, 200);
}

/** Preserve the evidence alternatives for each observed term. A provider must
 * accept at least one declared datatype/evidence type for every term in this
 * exact population occurrence. */
function populationAcceptanceGroups(population: Population): string[][] {
  return population.evidence.items.map(item => unique([
    ...(item.termKind === "literal" ? [item.datatype, item.originalDatatype] : []),
    ...(item.annotations?.numericLexical === "true" ? [NUMERIC_LEXICAL] : []),
    ...(item.annotations?.dateFormat ? [DATE_FORMAT] : []),
  ].filter((value): value is string => Boolean(value && valid(value)))));
}

function rowsToMatches(rows: Row[], property: string, evidenceScope?: string, nodeId?: string): FacetProviderMatch[] {
  return [...new Map(rows.map(row => ({
    uri: row.provider?.value ?? "", property: row.property?.value ?? property,
    predicateMatch: row.predicateMatch?.value === "true",
    icon: row.icon?.value ?? "", widget: row.widget?.value ?? "", label: row.label?.value ?? "",
    shapeUri: row.shape?.value ?? "", stylesheet: row.stylesheet?.value ?? "",
    requestsClassTree: row.requestsClassTree?.value === "true",
    ...(evidenceScope ? { evidenceScope } : {}), ...(nodeId ? { nodeId } : {}),
  })).filter(row => valid(row.uri) && row.property === property && row.icon.length > 0 && row.icon.length <= 128 && isProviderIconName(row.icon) &&
    valid(row.widget) && valid(row.shapeUri) && row.stylesheet.length > 0 &&
    row.stylesheet.length <= 250_000)
    .map(row => [row.uri+"|"+row.property+"|"+row.widget+"|"+row.shapeUri+"|"+(row.evidenceScope??"")+"|"+(row.nodeId??""), row] as const)).values()];
}

function values(iris: string[]): string {
  return unique(iris.filter(valid)).map(value => "<" + value + ">").join(" ");
}

/** The provider query has one fixed SHACL evidence core. Only the consumer
 * metadata fields in its whitelist are added around that core. */
function acceptedEvidenceDiscoveryQuery(property: string, acceptedTypes: string[], graph: string): string {
  const acceptedValues = unique(acceptedTypes.filter(valid)).map(value =>
    value.startsWith("http://www.w3.org/2001/XMLSchema#")
      ? "xsd:" + value.slice("http://www.w3.org/2001/XMLSchema#".length)
      : value.startsWith(MUI) ? "mui:" + value.slice(MUI.length)
      : "<" + value + ">"
  ).join("\n    ");
  if (!acceptedValues) return "";
  const datatypeList = [
    "    ?propertyShape sh:or ?orList .",
    "    { ?orList rdf:first ?datatypeNode }",
    "    UNION",
    "    { ?orList rdf:rest+ ?orMember . ?orMember rdf:first ?datatypeNode }",
    "    ?datatypeNode sh:datatype ?datatype .",
  ].join("\n");
  const datatypeMatch = [
    "{",
    "  ?propertyShape sh:or ?orList .",
    "  { ?orList rdf:first ?datatypeNode }",
    "  UNION",
    "  { ?orList rdf:rest+ ?orMember . ?orMember rdf:first ?datatypeNode }",
    "  ?datatypeNode sh:datatype ?datatype .",
    "}",
    "UNION",
    "{ ?propertyShape sh:class ?datatype }",
  ].join("\n");
  return "PREFIX mui: <"+MUI+">\n" +
    "PREFIX sh: <"+SH+">\n" +
    "PREFIX rdf: <"+RDF+">\n" +
    "PREFIX rdfs: <"+RDFS+">\n" +
    "PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>\n\n" +
    "SELECT DISTINCT ?provider ?shape ?datatype ?predicateMatch ?icon ?widget ?label ?stylesheet ?requestsClassTree\n" +
    "FROM <"+graph+">\n" +
    "WHERE {\n" +
    "  ?provider mui:accepts ?shape ;\n" +
    "            mui:icon ?icon ;\n" +
    "            mui:widget ?widget .\n\n" +
    "  ?shape sh:property ?propertyShape .\n" +
    "  {\n" +
    "    ?propertyShape sh:path <"+property+"> .\n" +
    "    BIND(true AS ?predicateMatch)\n" +
    "    OPTIONAL {\n" +
    datatypeList + "\n" +
    "    }\n" +
    "    OPTIONAL { ?propertyShape sh:class ?datatype }\n" +
    "  }\n" +
    "  UNION\n" +
    "  {\n" +
    datatypeMatch + "\n" +
    "    VALUES ?datatype {\n" +
    "      "+acceptedValues+"\n" +
    "    }\n" +
    "    BIND(false AS ?predicateMatch)\n" +
    "  }\n\n" +
    "  ?widget mui:templateContent ?stylesheet .\n" +
    "  OPTIONAL { ?widget rdfs:label ?label }\n" +
    "  OPTIONAL { ?provider mui:requestsClassTree ?requestsClassTree }\n" +
    "}";
}
async function runDiscoveryQuery(query: string, property: string, label: string, addr: string,
  ctx: Awaited<ReturnType<typeof personalContext>>, signal?: AbortSignal,
  onQuery?: (query: FacetDiscoveryQuery) => void): Promise<Row[]> {
  onQuery?.({ type: "facet-provider-discovery", property, label, query, addr });
  return selectPersonal(query, ctx, signal, "client-facet-providers:discoverClientFacetProviders",
    "view", { tab: "shared", ribbon: "query" }) as Promise<Row[]>;
}

/** Match every observed term against the datatype/class alternatives declared
 * by the provider's accepted input shape. Approval remains a separate gate. */
function matchesAcceptedEvidence(rows: Row[], property: string, acceptanceGroups: string[][],
  evidenceScope?: string, nodeId?: string): FacetProviderMatch[] {
  const acceptedByProvider = new Map<string, Set<string>>();
  const predicateMatches = new Set<string>();
  for (const row of rows) {
    const uri = row.provider?.value ?? "";
    const shape = row.shape?.value ?? "";
    const accepted = row.datatype?.value ?? "";
    if (!uri || !shape) continue;
    const key = uri + "|" + shape;
    if (row.predicateMatch?.value === "true") predicateMatches.add(key);
    if (accepted) {
      const types = acceptedByProvider.get(key) ?? new Set<string>();
      types.add(accepted);
      acceptedByProvider.set(key, types);
    }
  }
  const matches = rowsToMatches(rows, property, evidenceScope, nodeId);
  return matches.filter(match => {
    const key = match.uri + "|" + match.shapeUri;
    if (predicateMatches.has(key)) return true;
    const accepted = acceptedByProvider.get(key);
    return Boolean(accepted && acceptanceGroups.length > 0 &&
      acceptanceGroups.every(group => group.length > 0 && group.some(type => accepted.has(type))));
  }).sort((left, right) => Number(right.predicateMatch === true) - Number(left.predicateMatch === true));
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
  const explicitAcceptedTypes = unique((input.acceptedTypes ?? []).filter(valid));
  const requests = explicitAcceptedTypes.length
    ? properties.map(property => ({
        property, acceptanceGroups: [explicitAcceptedTypes], addr: ctx.addr,
        evidenceScope: undefined as string | undefined, nodeId: undefined as string | undefined,
      }))
    : occurrences.map(occurrence => ({
        property: iriContext.expand(occurrence.property),
        acceptanceGroups: populationAcceptanceGroups(occurrence),
        addr: occurrence.addr ?? ctx.addr,
        evidenceScope: occurrence.evidence.scope,
        nodeId: occurrence.nodeId,
      }));
  const completedProperties = new Set(requests.map(item => item.property));

  for (const request of requests) {
    signal?.throwIfAborted();
    const { property, acceptanceGroups, addr, evidenceScope, nodeId } = request;
    const acceptedTypes = unique(acceptanceGroups.flat());
    if (!acceptedTypes.length || acceptanceGroups.some(group => !group.length)) {
      onStatus?.({ property, addr, status: "indeterminate",
        message: "This facet has no usable accepted datatype/class evidence for provider matching." });
      continue;
    }
    const query = acceptedEvidenceDiscoveryQuery(property, acceptedTypes, graph);
    try {
      const rows = await runDiscoveryQuery(query, property, "Facet provider discovery", addr, ctx, signal, onQuery);
      const matches = matchesAcceptedEvidence(rows, property, acceptanceGroups, evidenceScope, nodeId);
      candidates.push(...matches);
      onQuery?.({ type: "facet-provider-discovery", property, label: "Facet evidence match result",
        query: "# Providers whose accepted input shapes cover this facet's datatype/class evidence.",
        addr, result: matches.length + " provider candidate(s); evidence=" + acceptedTypes.join(", ") + "." });
      onStatus?.({ property, addr, status: "passed",
        message: "Accepted datatype/class evidence was matched against provider input shapes through mui:accepts." });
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
