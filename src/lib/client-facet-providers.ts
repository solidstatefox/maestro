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
const valid = (value: string) => value.length > 0 && value.length < 4096 &&
  /^[a-z][a-z0-9+.-]*:[^\s<>"{}|^\\]+$/i.test(value);
const unique = <T,>(values: T[]) => [...new Set(values)];
const DATE_DATATYPES = new Set([XSD+"date", XSD+"dateTime", XSD+"dateTimeStamp", XSD+"gYear", XSD+"gYearMonth"]);
/** Match only XSD numeric datatypes; lexical strings use mui:numericalLexical evidence. */
function isNativeNumericDatatype(datatype: string | undefined): boolean {
  return Boolean(datatype && /^(?:http:\/\/www\.w3\.org\/2001\/XMLSchema#)?(?:integer|decimal|double|float|long|int|short|byte|nonNegativeInteger|positiveInteger|nonPositiveInteger|negativeInteger|unsignedLong|unsignedInt|unsignedShort|unsignedByte)$/.test(datatype));
}
type Population = { property: string; nodeId?: string; addr?: string; queryXml?: string; evidence: ProviderPopulationEvidence };
type Evidence = { datatypes: string[]; dateFormats: string[]; numericFinite: boolean; numericLexical: boolean; acceptanceGroups: string[][] };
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

function populationEvidence(population: Population): Evidence {
  const items = population.evidence.items;
  const literals = items.filter(item => item.termKind === "literal");
  const datatypes = unique(literals.flatMap(item => [item.datatype, item.originalDatatype])
    .filter((value): value is string => Boolean(value && valid(value))));
  const dateFormats = unique(literals.filter(item => Number.isSafeInteger(item.count) && item.count > 0)
    .flatMap(item => (item.annotations?.dateFormat ?? "").split(/\\s+/)).filter(Boolean));
  const everyLiteral = items.length > 0 && literals.length === items.length &&
    items.every(item => Number.isSafeInteger(item.count) && item.count > 0);
  const numericLexical = everyLiteral && items.some(item => item.annotations?.numericLexical === "true");
  const numericFinite = everyLiteral && items.every(item =>
    (item.annotations?.nativeFinite === "true" && isNativeNumericDatatype(item.originalDatatype)) ||
    item.annotations?.numericLexical === "true");

  // Each observed term contributes alternatives: its RDF datatype, plus any
  // extrinsic evidence that characterizes that same term (date/numeric lexical).
  // A provider must accept at least one alternative for every term in scope.
  const acceptanceGroups = items.map(item => unique([
    ...(item.termKind === "literal" ? [item.datatype, item.originalDatatype] : []),
    ...(item.annotations?.numericLexical === "true" ? [NUMERIC_LEXICAL] : []),
    ...(item.annotations?.dateFormat ? [DATE_FORMAT] : []),
    ...(numericFinite ? [MUI+"finiteNumericPopulation"] : []),
  ].filter((value): value is string => Boolean(value && valid(value)))));
  return { datatypes, dateFormats, numericFinite, numericLexical, acceptanceGroups };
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

/** Categories supplies class evidence explicitly: rdf:type values are RDF
 * classes, so an accepted SHACL property shape must declare sh:class rdfs:Class.
 * The provider is discovered through mui:accepts, exactly like other facets. */
function classEvidenceDiscoveryQuery(property: string, graph: string): string {
  return "PREFIX mui: <"+MUI+"> PREFIX sh: <"+SH+"> PREFIX rdfs: <"+RDFS+">\n" +
    "SELECT DISTINCT ?provider ?shape ?property ?icon ?widget ?label ?stylesheet ?requestsClassTree WHERE {\n" +
    "  VALUES ?property { <"+property+"> }\n" +
    "  VALUES ?acceptedType { <"+RDFS+"Class> }\n" +
    "  GRAPH <"+graph+"> {\n" +
    "    ?provider a mui:Provider, mui:FacetProvider ; mui:accepts ?shape ; mui:icon ?icon ; mui:widget ?widget .\n" +
    "    ?shape a mui:InputShape, sh:NodeShape ; sh:property ?propertyShape .\n" +
    "    ?propertyShape sh:path ?property ; sh:class ?acceptedType .\n" +
    "    ?widget a mui:FacetWidget ; mui:templateContent ?stylesheet .\n" +
    "    OPTIONAL { ?provider mui:requestsClassTree ?requestsClassTree }\n" +
    "    OPTIONAL { ?widget rdfs:label ?label }\n" +
    "  }\n" +
    "} ORDER BY ?provider";
}

/** One discovery query for every facet. mui:accepts is the provider
 * entry point. It may reference an input shape (Categories) or accepted
 * datatype evidence (Personal facets); both resolve to the same provider
 * match contract and approval lifecycle. */
function acceptedEvidenceDiscoveryQuery(property: string, acceptedTypes: string[], graph: string): string {
  const acceptedValues = values(acceptedTypes);
  if (!acceptedValues) return "";
  return "PREFIX mui: <"+MUI+"> PREFIX sh: <"+SH+"> PREFIX rdf: <"+RDF+"> PREFIX rdfs: <"+RDFS+">\n" +
    "SELECT DISTINCT ?provider ?shape ?property ?icon ?widget ?label ?stylesheet ?acceptedType ?requestsClassTree WHERE {\n" +
    "  VALUES ?property { <"+property+"> }\n" +
    "  VALUES ?acceptedType { "+acceptedValues+" }\n" +
    "  GRAPH <"+graph+"> {\n" +
    "    ?provider a mui:Provider, mui:FacetProvider ; mui:accepts ?accepted ; mui:icon ?icon ; mui:widget ?widget .\n" +
    "    ?widget a mui:FacetWidget ; mui:templateContent ?stylesheet .\n" +
    "    {\n" +
    "      ?accepted a mui:InputShape, sh:NodeShape ; sh:property ?propertyShape .\n" +
    "      ?propertyShape sh:path ?property .\n" +
    "      { ?propertyShape sh:datatype ?acceptedType } UNION { ?propertyShape sh:class ?acceptedType }\n" +
    "      BIND(?accepted AS ?shape)\n" +
    "    } UNION {\n" +
    "      ?provider mui:inputShape ?shape .\n" +
    "      ?shape a mui:InputShape .\n" +
    "      ?provider mui:accepts ?acceptedType .\n" +
    "    }\n" +
    "    OPTIONAL { ?provider mui:requestsClassTree ?requestsClassTree }\n" +
    "    OPTIONAL { ?provider mui:facetProperty ?declaredProperty }\n" +
    "    FILTER (!BOUND(?declaredProperty) || ?declaredProperty = ?property)\n" +
    "    FILTER NOT EXISTS { ?provider mui:excludedFacetProperty ?property }\n" +
    "    OPTIONAL { ?widget rdfs:label ?label }\n" +
    "  }\n" +
    "} ORDER BY ?provider ?acceptedType";
}

/** Categories contributes the same evidence contract as any other facet:
 * its accepted evidence is rdfs:Class and the shape constrains rdf:type. */
function classEvidenceDiscoveryQuery(property: string, graph: string): string {
  return acceptedEvidenceDiscoveryQuery(property, [RDFS+"Class"], graph);
}

async function runDiscoveryQuery(query: string, property: string, label: string, addr: string,
  ctx: Awaited<ReturnType<typeof personalContext>>, signal?: AbortSignal,
  onQuery?: (query: FacetDiscoveryQuery) => void): Promise<Row[]> {
  onQuery?.({ type: "facet-provider-discovery", property, label, query, addr });
  return selectPersonal(query, ctx, signal, "client-facet-providers:discoverClientFacetProviders",
    "view", { tab: "shared", ribbon: "query" }) as Promise<Row[]>;
}

/** Keep only providers whose mui:accepts contract covers the complete evidence
 * set for this exact population occurrence. */
function matchesAcceptedEvidence(rows: Row[], property: string, acceptanceGroups: string[][],
  evidenceScope?: string, nodeId?: string): FacetProviderMatch[] {
  const acceptedByProvider = new Map<string, Set<string>>();
  for (const row of rows) {
    const uri = row.provider?.value ?? "";
    const accepted = row.acceptedType?.value ?? "";
    if (!uri || !accepted) continue;
    const types = acceptedByProvider.get(uri) ?? new Set<string>();
    types.add(accepted);
    acceptedByProvider.set(uri, types);
  }
  const matches = rowsToMatches(rows, property, evidenceScope, nodeId);
  return matches.filter(match => {
    const accepted = acceptedByProvider.get(match.uri);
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
  const candidates: FacetProviderMatch[] = [];
  const errors: string[] = [];

  // Categories uses the same accepted-shape algorithm with rdfs:Class as its
  // evidence. Personal facets supply the datatypes found in each occurrence.
  if (input.direction === "class") {
    const property = properties[0];
    const query = classEvidenceDiscoveryQuery(property, graph);
    try {
      const rows = await runDiscoveryQuery(query, property, "Categories class-evidence provider discovery",
        ctx.addr, ctx, signal, onQuery);
      candidates.push(...matchesAcceptedEvidence(rows, property, [[RDFS+"Class"]]));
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

    for (const occurrence of occurrences) {
      signal?.throwIfAborted();
      const property = iriContext.expand(occurrence.property);
      const evidence = populationEvidence(occurrence);
      const acceptanceGroups = evidence.acceptanceGroups;
      const acceptedTypes = unique(acceptanceGroups.flat());
      const addr = occurrence.addr ?? ctx.addr;
      if (!acceptedTypes.length || acceptanceGroups.some(group => !group.length)) {
        onStatus?.({ property, addr, status: "indeterminate",
          message: "This population has no usable datatype evidence for provider matching." });
        continue;
      }
      const query = acceptedEvidenceDiscoveryQuery(property, acceptedTypes, graph);
      try {
        const rows = await runDiscoveryQuery(query, property, "Facet provider discovery", addr, ctx, signal, onQuery);
        const matches = matchesAcceptedEvidence(rows, property, acceptanceGroups,
          occurrence.evidence.scope, occurrence.nodeId);
        candidates.push(...matches);
        onQuery?.({ type: "facet-provider-discovery", property, label: "Facet evidence match result",
          query: "# Providers whose mui:accepts contract covers this occurrence's datatype evidence.",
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
  }

  const uniqueCandidates = [...new Map(candidates.map(item =>
    [item.uri+"|"+item.property+"|"+(item.nodeId??"")+"|"+(item.evidenceScope??""), item] as const)).values()];
  const uris = unique(uniqueCandidates.map(item => item.uri));
  const decisions = uris.length ? await readClientPolicyApprovals(uris, signal,
    "client-facet-providers:evidence-approval", { tab: "shared", ribbon: "query" }) : [];
  const approved = new Set(decisions.filter(item => item.status === "Approved").map(item => item.uri));
  const matches = uniqueCandidates.filter(item => approved.has(item.uri));

  if (input.direction !== "class") {
    const completed = new Set((input.populations ?? []).filter(item =>
      item.evidence.complete && item.evidence.items.length > 0 &&
      typeof item.nodeId === "string" && item.evidence.nodeId === item.nodeId)
      .map(item => iriContext.expand(item.property)));
    for (const property of properties) {
      if (!completed.has(property)) onStatus?.({ property, addr: ctx.addr, status: "indeterminate",
        message: "No complete population evidence was supplied for this facet." });
    }
  }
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
