"use client";
import { GRAPH, resolveGraph } from "@/constants";
import { personalContext, selectPersonal, type PersonalRows } from "@/lib/client-personal-sparql";
import { readClientShaclShapeTriples, validateClientShaclRows, type ShaclDataTriple } from "@/lib/client-record-shacl";
import { personalShaclCacheScope } from "@/lib/shacl-prepared-cache";
import type { ProviderPopulationEvidence } from "@/lib/maestro-provider-xslt";
import { readClientPolicyApprovals } from "@/lib/client-policy-approvals";
import { writeClientProviderDiscovery } from "@/lib/client-provider-provenance";
import { UI_COMPONENT } from "@/lib/maestro-ui-component-ids";
import { isProviderIconName } from "@/components/ui/provider-icon";
import type { ProviderMatches, FacetProviderMatch, FacetDiscoveryQuery } from "@/lib/app-lifecycle/providers";
import { fctQueryIriContext } from "@/lib/fct-iri";
import { personalShaclCacheScope } from "@/lib/shacl-prepared-cache";
import { getOrLoadPolicyRegistry } from "@/lib/policy-registry";

const MUI = "gttp://ggg.maestro.ecosys/ns/ui#";
const SH = "http://www.w3.org/ns/shacl#";
const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const RDFS = "http://www.w3.org/2000/01/rdf-schema#";
const valid = (value: string) => value.length > 0 && value.length < 4096 &&
  /^[a-z][a-z0-9+.-]*:[^\s<>"{}|^`\\]+$/i;
const unique = <T,>(values: T[]) => [...new Set(values)];

export function facetProviderDiscoveryProperties(properties: string[], queryXml = ""): string[] {
  const iriContext = fctQueryIriContext(queryXml);
  return unique(properties.map(value => iriContext.expand(value.trim())).filter(valid)).slice(0, 200);
}

/** Generic Personal facet provider discovery. Every provider is selected by
 * mui:Provider + mui:FacetWidget + its declared SHACL input paths, then passed
 * through the normal approval gate. Applicability comes only from SHACL paths. */
export async function discoverClientFacetProviders(
  input: { properties: string[]; queryXml: string; namespaceQueryXml?: string; populations?: Array<{property:string;nodeId?:string;evidence:ProviderPopulationEvidence}> },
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
  const identity = JSON.stringify([personalShaclCacheScope(ctx),ctx.base,[...properties].sort(),namespaceQueryXml]);
  const candidates = await getOrLoadPolicyRegistry("query", identity, "facet-provider-rows", async sharedSignal => {
    sharedSignal.throwIfAborted();
    const graph = resolveGraph(GRAPH.SHACL_POLICIES, ctx.base);
    const values = properties.map(value => `<${value}>`).join(" ");
    const query = `PREFIX mui: <${MUI}> PREFIX sh: <${SH}> PREFIX rdf: <${RDF}> PREFIX rdfs: <${RDFS}>
SELECT DISTINCT ?provider ?shape ?declaredPath ?property ?evidenceBased ?icon ?widget ?label ?stylesheet WHERE {
  GRAPH <${graph}> {
    ?provider a mui:Provider ; mui:icon ?icon ; mui:accepts ?shape ; mui:widget ?widget .
    ?widget a mui:FacetWidget ; mui:templateContent ?stylesheet .
    ?shape a mui:InputShape .
    {
      { ?shape sh:path ?declaredPath }
      UNION { ?shape sh:property/sh:path ?declaredPath }
      UNION { ?shape sh:or/rdf:rest*/rdf:first/sh:property/sh:path ?declaredPath }
    }
    OPTIONAL { ?provider rdfs:label ?label }
    FILTER NOT EXISTS { ?shape mui:facetDirection ?facetDirection }
  }
  VALUES ?property { ${values} }
  FILTER (?declaredPath = ?property || ?declaredPath = mui:inferredDatatype)
  BIND (?declaredPath = mui:inferredDatatype || EXISTS { ?shape mui:facetPopulationEvidence true } AS ?evidenceBased)
} ORDER BY ?provider ?property LIMIT 1000`;
    onQuery?.({ id: "facet-provider", label: "Personal facet provider discovery", query, addr: ctx.addr });
    const rows = await selectPersonal(query, ctx, sharedSignal, "client-facet-providers:discoverClientFacetProviders", "view", { tab: "shared", ribbon: "query" });
    sharedSignal.throwIfAborted();
    return [...new Map(rows.map(row => ({
      uri: row.provider?.value ?? "",
      shape: row.shape?.value ?? "",
      property: iriContext.expand(row.property?.value ?? ""),
      evidenceBased: row.evidenceBased?.value === "true",
      icon: row.icon?.value ?? "",
      widget: row.widget?.value ?? "",
      label: row.label?.value ?? "",
      stylesheet: row.stylesheet?.value ?? "",
    })).filter(row => valid(row.uri) && valid(row.shape) && valid(row.widget) && row.stylesheet.length > 0 && row.stylesheet.length <= 250_000 && properties.includes(row.property) &&
      isProviderIconName(row.icon)).map(row => [`${row.uri}|${row.property}|${row.widget}|${row.shape}|${row.evidenceBased}`, row] as const)).values()];
  }, signal, "providers");
  signal?.throwIfAborted();
  const uris = unique(candidates.map(item => item.uri)).sort();
  const decisions = await readClientPolicyApprovals(uris, signal, "client-facet-providers:discovery-approval", { tab: "shared", ribbon: "query" });
  signal?.throwIfAborted();
  const approved = new Set(decisions.filter(item => item.status === "Approved").map(item => item.uri));
  const matches: FacetProviderMatch[] = [];
  const shapeRows = new Map<string, Promise<PersonalRows>>();
  for (const candidate of candidates) {
    if (!approved.has(candidate.uri)) continue;
    if (!candidate.evidenceBased) {
      matches.push({ uri:candidate.uri, property:candidate.property, icon:candidate.icon,
        widget:candidate.widget, label:candidate.label, shapeUri:candidate.shape, stylesheet:candidate.stylesheet });
      continue;
    }
    const populations = (input.populations ?? []).filter(item =>
      iriContext.expand(item.property) === candidate.property && item.evidence.complete &&
      item.evidence.items.length > 0 && item.evidence.scope.length <= 200_000);
    for (const [populationIndex, population] of populations.entries()) {
      signal?.throwIfAborted();
      if (population.evidence.items.length > 5000) {
        onFailure?.(`Provider applicability ${candidate.uri}: population evidence exceeds the SHACL validation limit.`);
        continue;
      }
      const focusUris = population.evidence.items.map((_, itemIndex) =>
        `urn:maestro:facet-evidence:${encodeURIComponent(candidate.uri)}:${populationIndex}:${itemIndex}`);
      const triples: ShaclDataTriple[] = [];
      for (const [itemIndex, item] of population.evidence.items.entries()) {
        const focusUri = focusUris[itemIndex];
        if (item.termKind === "literal" && item.datatype) {
          triples.push({ subject:focusUri, subjectType:"uri", predicate:item.predicate,
            object:"facet-evidence", objectType:"literal", datatype:item.originalDatatype ?? item.datatype });
          triples.push({ subject:focusUri, subjectType:"uri", predicate:`${MUI}inferredDatatype`,
            object:item.originalDatatype ?? item.datatype, objectType:"uri" });
        }
        if (item.dateFormat) {
          triples.push({ subject:focusUri, subjectType:"uri", predicate:`${MUI}inferredDateFormat`,
            object:item.dateFormat, objectType:"uri" });
          triples.push({ subject:focusUri, subjectType:"uri", predicate:`${MUI}inferredDatePredicate`,
            object:item.predicate, objectType:"uri" });
        }
        if (item.nativeFinite !== undefined) triples.push({ subject:focusUri, subjectType:"uri", predicate:`${MUI}nativeFinite`,
          object:String(item.nativeFinite), objectType:"literal", datatype:"http://www.w3.org/2001/XMLSchema#boolean" });
        if (item.numericLexical !== undefined) triples.push({ subject:focusUri, subjectType:"uri", predicate:`${MUI}numericLexical`,
          object:String(item.numericLexical), objectType:"literal", datatype:"http://www.w3.org/2001/XMLSchema#boolean" });
        triples.push({ subject:focusUri, subjectType:"uri", predicate:`${MUI}populationCount`,
          object:String(item.count), objectType:"literal", datatype:"http://www.w3.org/2001/XMLSchema#integer" });
      }
      try {
        let pending = shapeRows.get(candidate.shape);
        if (!pending) {
          pending = readClientShaclShapeTriples(candidate.shape, signal, {tab:"shared",ribbon:"query"}, ctx);
          shapeRows.set(candidate.shape, pending);
        }
        const rows = await pending;
        const validation = await validateClientShaclRows(candidate.shape, focusUris[0], rows, triples, focusUris, personalShaclCacheScope(ctx));
        if (validation.conforms) matches.push({ uri:candidate.uri, property:candidate.property, icon:candidate.icon,
          widget:candidate.widget, label:candidate.label, shapeUri:candidate.shape, stylesheet:candidate.stylesheet,
          evidenceScope:population.evidence.scope, nodeId:population.nodeId });
      } catch (error) {
        if (signal?.aborted) throw error;
        onFailure?.(`Provider applicability ${candidate.uri}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  const uniqueMatches = [...new Map(matches.map(item => [
    `${item.uri}|${item.property}|${item.widget}|${item.evidenceScope ?? ""}|${item.nodeId ?? ""}`, item,
  ])).values()];
  onProviders?.(uniqueMatches);
  if (input.queryXml.includes("<query") && input.queryXml.length <= 200_000) {
    const fresh = unique(matches.map(item => item.uri));
    if (fresh.length) {
      try {
        await writeClientProviderDiscovery(fresh, { component: UI_COMPONENT.personalPane, queryXml: input.queryXml }, signal);
      } catch (error) {
        if (signal?.aborted) throw error;
        onFailure?.(`Provider provenance: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  signal?.throwIfAborted();
  return { providers: uniqueMatches };
}
