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

/** The single provider-discovery query. mui:accepts is the only provider
 * entry point; the accepted SHACL NodeShape declares datatype/class evidence.
 * RDFS subclass traversal includes FacetProvider subclasses of Provider.
 * A declared sh:path must be the actual facet predicate; without sh:path,
 * applicability is matched from datatype evidence. Categories uses rdf:type. */
function acceptedEvidenceDiscoveryQuery(property: string, acceptedTypes: string[], graph: string, ontologyGraph: string): string {
  const acceptedValues = values(acceptedTypes);
  if (!acceptedValues) return "";
  return "PREFIX mui: <"+MUI+"> PREFIX sh: <"+SH+"> PREFIX rdf: <"+RDF+"> PREFIX rdfs: <"+RDFS+">\n" +
    "SELECT DISTINCT ?provider ?shape ?property ?icon ?widget ?label ?stylesheet ?acceptedType ?requestsClassTree WHERE {\n" +
    "  VALUES ?property { <"+property+"> }\n" +
    "  VALUES ?acceptedType { "+acceptedValues+" }\n" +
    "  GRAPH <"+graph+"> {\n" +
    "    ?provider rdf:type ?providerClass ; mui:accepts ?shape ; mui:icon ?icon ; mui:widget ?widget .\n" +
    "    ?shape a ?shapeClass .\n" +
    "    ?shape (sh:property|sh:or/rdf:rest*/rdf:first/sh:property|sh:and/rdf:rest*/rdf:first/sh:property|sh:xone/rdf:rest*/rdf:first/sh:property) ?propertyShape .\n" +
    "    OPTIONAL { ?propertyShape sh:path ?shapePath }\n" +
    "    FILTER (!BOUND(?shapePath) || ?shapePath = ?property)\n" +
    "    { ?propertyShape sh:datatype ?acceptedType }\n" +
    "    UNION { ?propertyShape sh:or/rdf:rest*/rdf:first/sh:datatype ?acceptedType }\n" +
    "    UNION { ?propertyShape sh:and/rdf:rest*/rdf:first/sh:datatype ?acceptedType }\n" +
    "    UNION { ?propertyShape sh:xone/rdf:rest*/rdf:first/sh:datatype ?acceptedType }\n" +
    "    UNION { ?propertyShape sh:class ?acceptedType }\n" +
    "    OPTIONAL { ?provider mui:requestsClassTree ?requestsClassTree }\n" +
    "    OPTIONAL { ?provider mui:facetProperty ?declaredProperty }\n" +
    "    FILTER (!BOUND(?declaredProperty) || ?declaredProperty = ?property)\n" +
    "    FILTER NOT EXISTS { ?provider mui:excludedFacetProperty ?property }\n" +
    "    ?widget a mui:FacetWidget ; mui:templateContent ?stylesheet .\n" +
    "    OPTIONAL { ?widget rdfs:label ?label }\n" +
    "  }\n" +
    "  GRAPH <"+ontologyGraph+"> { ?providerClass rdfs:subClassOf* mui:Provider . ?shapeClass rdfs:subClassOf* sh:NodeShape }\n" +
    "} ORDER BY ?provider ?acceptedType";
}

/** Categories supplies rdfs:Class evidence; it uses the same query and
 * provider lifecycle as a Personal facet datatype. */
function classEvidenceDiscoveryQuery(property: string, graph: string, ontologyGraph: string): string {
  return acceptedEvidenceDiscoveryQuery(property, [RDFS+"Class"], graph, ontologyGraph);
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
  for (const row of rows) {
    const uri = row.provider?.value ?? "";
    const shape = row.shape?.value ?? "";
    const accepted = row.acceptedType?.value ?? "";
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
  input: { properties: string[]; queryXml: string; namespaceQueryXml?: string; populations?: Population[]; direction?: "class" | "forward" | "reverse" },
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
  const ontologyGraph = resolveGraph(GRAPH.ONTOLOGY_CACHE, ctx.base);
  const candidates: FacetProviderMatch[] = [];
  const errors: string[] = [];

  if (input.direction === "class") {
    const property = properties[0];
    const query = classEvidenceDiscoveryQuery(property, graph, ontologyGraph);
    try {
      const rows = await runDiscoveryQuery(query, property, "Categories class-evidence provider discovery",
        ctx.addr, ctx, signal, onQuery);
      candidates.push(...matchesAcceptedEvidence(rows, property, [[RDFS+"Class"]]));
      onStatus?.({ property, addr: ctx.addr, status: "passed",
        message: "Categories datatype evidence: rdfs:Class. Provider input shapes were matched through mui:accepts." });
    } catch (error) {
      if (signal?.aborted) throw error;
      errors.push("Categories " + property + ": " + (error instanceof Error ? error.message : String(error)));
    }
  } else {
    const occurrences = (input.populations ?? []).filter(item => {
      const property = iriContext.expand(item.property);
      return properties.includes(property) && item.evidence.complete &&
        typeof item.nodeId === "string" && /^[a-z][a-z0-9]*$/.test(item.nodeId) &&
        item.evidence.nodeId === item.nodeId && item.evidence.items.length > 0 &&
        item.evidence.scope.length <= 200_000;
    });
    const completedProperties = new Set(occurrences.map(item => iriContext.expand(item.property)));

    for (const occurrence of occurrences) {
      signal?.throwIfAborted();
      const property = iriContext.expand(occurrence.property);
      const acceptanceGroups = populationAcceptanceGroups(occurrence);
      const acceptedTypes = unique(acceptanceGroups.flat());
      const addr = occurrence.addr ?? ctx.addr;
      if (!acceptedTypes.length || acceptanceGroups.some(group => !group.length)) {
        onStatus?.({ property, addr, status: "indeterminate",
          message: "This population has no usable datatype evidence for provider matching." });
        continue;
      }
      const query = acceptedEvidenceDiscoveryQuery(property, acceptedTypes, graph, ontologyGraph);
      try {
        const rows = await runDiscoveryQuery(query, property, "Facet provider discovery", addr, ctx, signal, onQuery);
        const matches = matchesAcceptedEvidence(rows, property, acceptanceGroups,
          occurrence.evidence.scope, occurrence.nodeId);
        candidates.push(...matches);
        onQuery?.({ type: "facet-provider-discovery", property, label: "Facet evidence match result",
          query: "# Providers whose accepted input shapes cover this occurrence's datatype evidence.",
          addr, result: matches.length + " provider candidate(s); evidence=" + acceptedTypes.join(", ") + "." });
        onStatus?.({ property, addr, status: "passed",
          message: "Datatype evidence was matched against provider input shapes through mui:accepts." });
      } catch (error) {
        if (signal?.aborted) throw error;
        const message = error instanceof Error ? error.message : String(error);
        errors.push(property + " (" + occurrence.nodeId + "): " + message);
        onStatus?.({ property, addr, status: "indeterminate", message });
        onQuery?.({ type: "facet-provider-discovery", property, label: "Facet provider discovery", query, addr, result: message });
      }
    }

    for (const property of properties) {
      if (!completedProperties.has(property)) onStatus?.({ property, addr: ctx.addr, status: "indeterminate",
        message: "No complete population evidence was supplied for this facet." });
    }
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
