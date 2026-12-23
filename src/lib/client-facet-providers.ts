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
type Evidence = { datatypes: string[]; dateFormats: string[]; numericFinite: boolean; numericLexical: boolean; numericAcceptedTypes: string[] };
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
    .flatMap(item => (item.annotations?.dateFormat ?? "").split(/\s+/)).filter(Boolean));
  const everyLiteral = items.length > 0 && literals.length === items.length &&
    items.every(item => Number.isSafeInteger(item.count) && item.count > 0);
  const numericLexical = everyLiteral && items.some(item => item.annotations?.numericLexical === "true");
  const numericFinite = everyLiteral && items.every(item =>
    (item.annotations?.nativeFinite === "true" && isNativeNumericDatatype(item.originalDatatype)) ||
    item.annotations?.numericLexical === "true");
  const numericAcceptedTypes = unique([
    ...(numericFinite ? literals.filter(item => item.annotations?.nativeFinite === "true" &&
      isNativeNumericDatatype(item.originalDatatype)).map(item => item.originalDatatype ?? item.datatype ?? "").filter(Boolean) : []),
    ...(numericLexical ? [NUMERIC_LEXICAL] : []),
  ]);
  return { datatypes, dateFormats, numericFinite, numericLexical, numericAcceptedTypes };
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
  return "PREFIX mui: <"+MUI+"> PREFIX sh: <"+SH+"> PREFIX rdfs: <"+RDFS+">\\n" +
    "SELECT DISTINCT ?provider ?shape ?property ?icon ?widget ?label ?stylesheet ?requestsClassTree WHERE {\\n" +
    "  VALUES ?property { <"+property+"> }\\n" +
    "  VALUES ?acceptedType { <"+RDFS+"Class> }\\n" +
    "  GRAPH <"+graph+"> {\\n" +
    "    ?provider a mui:Provider, mui:FacetProvider ; mui:accepts ?shape ; mui:icon ?icon ; mui:widget ?widget .\\n" +
    "    ?shape a mui:InputShape, sh:NodeShape ; sh:property ?propertyShape .\\n" +
    "    ?propertyShape sh:path ?property ; sh:class ?acceptedType .\\n" +
    "    ?widget a mui:FacetWidget ; mui:templateContent ?stylesheet .\\n" +
    "    OPTIONAL { ?provider mui:requestsClassTree ?requestsClassTree }\\n" +
    "    OPTIONAL { ?widget rdfs:label ?label }\\n" +
    "  }\\n" +
    "} ORDER BY ?provider";
}

function calendarDiscoveryQuery(property: string, evidence: Evidence, graph: string, ontology: string): string {
  const accepted = [...evidence.datatypes.filter(datatype => DATE_DATATYPES.has(datatype)),
    ...(evidence.dateFormats.length ? [XSD+"string", DATE_FORMAT] : [])];
  const acceptedValues = values(accepted);
  if (!acceptedValues) return "";
  return "PREFIX mui: <"+MUI+"> PREFIX sh: <"+SH+"> PREFIX rdfs: <"+RDFS+">\n" +
    "SELECT DISTINCT ?provider ?shape ?property ?icon ?widget ?label ?stylesheet ?acceptedType ?range WHERE {\n" +
    "  VALUES ?property { <"+property+"> }\n" +
    "  GRAPH <"+graph+"> {\n" +
    "    ?provider a mui:Provider, mui:FacetProvider ; mui:icon ?icon ; mui:widget ?widget ; mui:inputShape ?shape ; mui:accepts ?acceptedType .\n" +
    "    ?widget a mui:DateRangeFacetWidget, mui:FacetWidget ; mui:templateContent ?stylesheet .\n" +
    "    ?shape a mui:InputShape .\n" +
    "    VALUES ?acceptedType { "+acceptedValues+" }\n" +
    "    OPTIONAL { ?provider mui:facetProperty ?declaredProperty }\n" +
    "    FILTER (!BOUND(?declaredProperty) || ?declaredProperty = ?property)\n" +
    "    FILTER NOT EXISTS { ?provider mui:excludedFacetProperty ?property }\n" +
    "    OPTIONAL { ?widget rdfs:label ?label }\n" +
    "  }\n" +
    "  OPTIONAL { GRAPH <"+ontology+"> { ?property rdfs:range ?range } }\n" +
    "} ORDER BY ?provider";
}

function numericDiscoveryQuery(property: string, evidence: Evidence, graph: string): string {
  if (!evidence.numericFinite || !evidence.numericAcceptedTypes.length) return "";
  const acceptedValues = values(evidence.numericAcceptedTypes);
  if (!acceptedValues) return "";
  return "PREFIX mui: <"+MUI+"> PREFIX sh: <"+SH+"> PREFIX rdfs: <"+RDFS+">\n" +
    "SELECT DISTINCT ?provider ?shape ?property ?icon ?widget ?label ?stylesheet ?acceptedType ?coercion ?lexicalPattern WHERE {\n" +
    "  VALUES ?property { <"+property+"> }\n" +
    "  GRAPH <"+graph+"> {\n" +
    "    ?provider a mui:Provider, mui:FacetProvider ; mui:icon ?icon ; mui:widget ?widget ; mui:inputShape ?shape ;\n" +
    "      mui:accepts ?acceptedType ; mui:numericCoercion ?coercion ; mui:numericPattern ?lexicalPattern .\n" +
    "    ?widget a mui:NumericRangeFacetWidget, mui:FacetWidget ; mui:templateContent ?stylesheet .\n" +
    "    ?shape a mui:InputShape ; sh:property ?finiteShape .\n" +
    "    ?finiteShape sh:path mui:finiteNumericPopulation ; sh:hasValue true .\n" +
    "    VALUES ?acceptedType { "+acceptedValues+" }\n" +
    "    OPTIONAL { ?provider mui:facetProperty ?declaredProperty }\n" +
    "    FILTER (!BOUND(?declaredProperty) || ?declaredProperty = ?property)\n" +
    "    OPTIONAL { ?widget rdfs:label ?label }\n" +
    "  }\n" +
    "} ORDER BY ?provider";
}

function tagDiscoveryQuery(property: string, graph: string): string {
  return "PREFIX mui: <"+MUI+"> PREFIX sh: <"+SH+"> PREFIX rdf: <"+RDF+"> PREFIX rdfs: <"+RDFS+">\n" +
    "SELECT DISTINCT ?provider ?shape ?property ?icon ?widget ?label ?stylesheet WHERE {\n" +
    "  VALUES ?property { <"+property+"> }\n" +
    "  GRAPH <"+graph+"> {\n" +
    "    ?provider a mui:Provider, mui:FacetProvider ; mui:icon ?icon ; mui:widget ?widget ; mui:inputShape ?shape .\n" +
    "    ?widget a mui:FacetWidget ; mui:templateContent ?stylesheet .\n" +
    "    ?shape a mui:InputShape .\n" +
    "    { ?widget a mui:TagCloudFacetWidget } UNION { ?shape sh:property ?tagPopulationShape . ?tagPopulationShape sh:path mui:tagPopulation ; sh:hasValue true }\n" +
    "    { ?provider mui:tagProperty ?property } UNION { ?provider mui:facetProperty ?property }\n" +
    "    UNION { ?shape sh:property/sh:path ?property }\n" +
    "    UNION { ?shape sh:or/rdf:rest*/rdf:first/sh:property/sh:path ?property }\n" +
    "    FILTER NOT EXISTS { ?provider mui:excludedFacetProperty ?property }\n" +
    "    OPTIONAL { ?widget rdfs:label ?label }\n" +
    "  }\n" +
    "} ORDER BY ?provider";
}

async function runDiscoveryQuery(query: string, property: string, label: string, addr: string,
  ctx: Awaited<ReturnType<typeof personalContext>>, signal?: AbortSignal,
  onQuery?: (query: FacetDiscoveryQuery) => void): Promise<Row[]> {
  onQuery?.({ type: "facet-provider-discovery", property, label, query, addr });
  return selectPersonal(query, ctx, signal, "client-facet-providers:discoverClientFacetProviders",
    "view", { tab: "shared", ribbon: "query" }) as Promise<Row[]>;
}

function calendarContractMatches(matches: FacetProviderMatch[], rows: Row[]): FacetProviderMatch[] {
  return matches.filter(match => rows.some(row => {
    if (row.provider?.value !== match.uri) return false;
    const accepted = row.acceptedType?.value ?? "";
    const range = row.range?.value ?? "";
    if (!accepted) return false;
    if (!range) return true;
    if (DATE_DATATYPES.has(accepted)) return range === accepted;
    if (accepted === XSD+"string") return range === XSD+"string";
    if (accepted === DATE_FORMAT) return true;
    return false;
  }));
}

function numericContractMatches(matches: FacetProviderMatch[], evidence: Evidence, rows: Row[]): FacetProviderMatch[] {
  const acceptedByProvider = new Map<string, Set<string>>();
  for (const row of rows) {
    const uri = row.provider?.value ?? "", type = row.acceptedType?.value ?? "";
    if (!uri || !type) continue;
    const set = acceptedByProvider.get(uri) ?? new Set<string>();
    set.add(type); acceptedByProvider.set(uri, set);
  }
  return matches.filter(match => {
    const row = rows.find(item => item.provider?.value === match.uri);
    if (!row || row.coercion?.value !== "finite-lexical-v1" ||
      row.lexicalPattern?.value !== "^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$") return false;
    const accepted = acceptedByProvider.get(match.uri) ?? new Set<string>();
    return evidence.numericAcceptedTypes.every(type => accepted.has(type));
  });
}

/** Family-specific evidence-first discovery. Facet eligibility uses the
 * normal FCT extrinsic datatype/date-format/finite-numeric evidence. This path
 * does not fetch provider shape closures or run client-side SHACL Core. */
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
  const ontology = resolveGraph(GRAPH.ONTOLOGY_CACHE, ctx.base);

  // Categories is an RDF class population, not a literal datatype population.
  // Its evidence is rdfs:Class and is matched against the accepted SHACL shape.
  if (input.direction === "class") {
    const property = properties[0];
    const query = classEvidenceDiscoveryQuery(property, graph);
    const rows = await runDiscoveryQuery(query, property, "Categories class-evidence provider discovery",
      ctx.addr, ctx, signal, onQuery);
    const candidates = rowsToMatches(rows, property);
    const uris = unique(candidates.map(item => item.uri));
    const decisions = uris.length ? await readClientPolicyApprovals(uris, signal,
      "client-facet-providers:categories-class-evidence-approval", { tab: "shared", ribbon: "query" }) : [];
    const approved = new Set(decisions.filter(item => item.status === "Approved").map(item => item.uri));
    const matches = candidates.filter(item => approved.has(item.uri));
    onStatus?.({ property, addr: ctx.addr, status: "passed",
      message: "Categories datatype evidence: rdfs:Class. Provider input shapes were matched through mui:accepts." });
    if (!signal?.aborted) onProviders?.(matches);
    return { providers: matches };
  }
  const occurrences = (input.populations ?? []).filter(item => {
    const property = iriContext.expand(item.property);
    return properties.includes(property) && item.evidence.complete &&
      typeof item.nodeId === "string" && /^[a-z][a-z0-9]*$/.test(item.nodeId) &&
      item.evidence.nodeId === item.nodeId && item.evidence.items.length > 0 &&
      item.evidence.scope.length <= 200_000;
  });
  const errors: string[] = [];
  const statusByProperty = new Map(properties.map(property =>
    [property, { ok: true, message: "Facet evidence discovery completed." }]));

  // Tag Cloud remains an independent structural lookup; it does not wait for
  // datatype or numeric evidence and publishes as soon as its approval resolves.
  const tagWork = (async () => {
    const candidates: FacetProviderMatch[] = [];
    for (const property of properties) {
      signal?.throwIfAborted();
      const query = tagDiscoveryQuery(property, graph);
      try {
        const rows = await runDiscoveryQuery(query, property, "Tag Cloud provider discovery", ctx.addr, ctx, signal, onQuery);
        const matches = rowsToMatches(rows, property);
        candidates.push(...matches);
        onQuery?.({ type: "facet-provider-discovery", property, label: "Tag Cloud discovery result",
          query: "# Tag Cloud structural matches from the provider registry.", addr: ctx.addr,
          result: matches.length + " structural candidate(s)." });
      } catch (error) {
        if (signal?.aborted) throw error;
        const message = error instanceof Error ? error.message : String(error);
        errors.push("Tag Cloud " + property + ": " + message);
        statusByProperty.set(property, { ok: false, message });
        onQuery?.({ type: "facet-provider-discovery", property, label: "Tag Cloud provider discovery", query, addr: ctx.addr, result: message });
      }
    }
    const uris = unique(candidates.map(item => item.uri));
    const decisions = uris.length ? await readClientPolicyApprovals(uris, signal,
      "client-facet-providers:tag-cloud-approval", { tab: "shared", ribbon: "query" }) : [];
    const approved = new Set(decisions.filter(item => item.status === "Approved").map(item => item.uri));
    const matches = candidates.filter(item => approved.has(item.uri));
    if (!signal?.aborted) onProviders?.(matches);
    return matches;
  })();

  const familyWork = (async () => {
    const candidates: FacetProviderMatch[] = [];
    for (const occurrence of occurrences) {
      signal?.throwIfAborted();
      const property = iriContext.expand(occurrence.property);
      const evidence = populationEvidence(occurrence);
      const scope = occurrence.evidence.scope;
      const nodeId = occurrence.nodeId;
      const addr = occurrence.addr ?? ctx.addr;
      const dateQuery = calendarDiscoveryQuery(property, evidence, graph, ontology);
      if (dateQuery) {
        try {
          const rows = await runDiscoveryQuery(dateQuery, property, "Calendar provider discovery", addr, ctx, signal, onQuery);
          const matches = calendarContractMatches(rowsToMatches(rows, property, scope, nodeId), rows);
          candidates.push(...matches);
          onQuery?.({ type: "facet-provider-discovery", property, label: "Calendar discovery result",
            query: "# Calendar candidates matched current-occurrence temporal datatype or date-format evidence.",
            addr, result: matches.length + " candidate(s); datatypes=" + (evidence.datatypes.join(", ") || "none") +
              "; date formats=" + (evidence.dateFormats.join(", ") || "none") + "." });
        } catch (error) {
          if (signal?.aborted) throw error;
          const message = error instanceof Error ? error.message : String(error);
          errors.push("Calendar " + property + " (" + nodeId + "): " + message);
          statusByProperty.set(property, { ok: false, message });
          onQuery?.({ type: "facet-provider-discovery", property, label: "Calendar provider discovery", query: dateQuery, addr, result: message });
        }
      }
      const numericQuery = numericDiscoveryQuery(property, evidence, graph);
      if (numericQuery) {
        try {
          const rows = await runDiscoveryQuery(numericQuery, property, "Numeric provider discovery", addr, ctx, signal, onQuery);
          const matches = numericContractMatches(rowsToMatches(rows, property, scope, nodeId), evidence, rows);
          candidates.push(...matches);
          onQuery?.({ type: "facet-provider-discovery", property, label: "Numeric discovery result",
            query: "# Numeric candidates matched complete finite numeric evidence and the provider coercion contract.",
            addr, result: matches.length + " candidate(s); finite=" + evidence.numericFinite + "; lexical=" + evidence.numericLexical + "." });
        } catch (error) {
          if (signal?.aborted) throw error;
          const message = error instanceof Error ? error.message : String(error);
          errors.push("Numeric " + property + " (" + nodeId + "): " + message);
          statusByProperty.set(property, { ok: false, message });
          onQuery?.({ type: "facet-provider-discovery", property, label: "Numeric provider discovery", query: numericQuery, addr, result: message });
        }
      }
    }
    const uniqueCandidates = [...new Map(candidates.map(item =>
      [item.uri+"|"+item.property+"|"+(item.nodeId??"")+"|"+(item.evidenceScope??""), item] as const)).values()];
    const uris = unique(uniqueCandidates.map(item => item.uri));
    const decisions = uris.length ? await readClientPolicyApprovals(uris, signal,
      "client-facet-providers:calendar-numeric-approval", { tab: "shared", ribbon: "query" }) : [];
    const approved = new Set(decisions.filter(item => item.status === "Approved").map(item => item.uri));
    return uniqueCandidates.filter(item => approved.has(item.uri));
  })();

  const [tagMatches, familyMatches] = await Promise.all([tagWork, familyWork]);
  signal?.throwIfAborted();
  const matches = [...new Map([...tagMatches, ...familyMatches].map(item =>
    [item.uri+"|"+item.property+"|"+(item.nodeId??"")+"|"+(item.evidenceScope??""), item] as const)).values()];
  for (const property of properties) {
    const status = statusByProperty.get(property);
    onStatus?.({ property, addr: ctx.addr, status: status?.ok === false ? "indeterminate" : "passed",
      message: status?.message ?? "Evidence matching completed for this facet population." });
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
  onProviders?.(matches);
  return { providers: matches };
}
