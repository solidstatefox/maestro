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
import { facetProviderApplicabilityKey, type ProviderMatches, type FacetProviderMatch, type FacetDiscoveryQuery } from "@/lib/app-lifecycle/providers";
import { fctQueryIriContext } from "@/lib/fct-iri";
import { getOrLoadPolicyRegistry } from "@/lib/policy-registry";
import { compileProviderXsltQuery, transformProviderQueryResults } from "@/lib/provider-xslt-query";
import { executeProviderEvidenceQuery } from "@/lib/maestro-provider-query-executor";
import type { SparqlJsonResults } from "@/lib/fct-sparql-translator";

const MUI = "gttp://ggg.maestro.ecosys/ns/ui#";
const MCTX = "gttp://ggg.maestro.ui/context";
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

/** Discover approved Personal facet providers independently for each property.
 * mui:accepts matches the observed intrinsic datatype and extrinsic evidence IRIs;
 * mui:inputShape supplies the separate SHACL validation shape. XSLT applicability
 * remains a distinct provider-owned stage before SHACL validation. */
export async function discoverClientFacetProviders(
  input: { properties: string[]; queryXml: string; namespaceQueryXml?: string; populations?: Array<{property:string;nodeId?:string;addr?:string;queryXml?:string;evidence:ProviderPopulationEvidence}> },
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
  const candidates = (await Promise.all(properties.map(async property => {
    signal?.throwIfAborted();
    const populationsForProperty = (input.populations ?? []).filter(item =>
      iriContext.expand(item.property) === property && item.evidence.complete &&
      item.evidence.items.length > 0 && item.evidence.scope.length <= 200_000);
    const items = populationsForProperty.flatMap(item => item.evidence.items.filter(evidence => iriContext.expand(evidence.predicate) === property));
    const literalItems = items.filter(item => item.termKind === "literal");
    const acceptedEvidence = unique([
      ...literalItems.flatMap(item => [item.originalDatatype, item.datatype]).filter((value): value is string => Boolean(value && valid(value))),
      ...(literalItems.some(item => item.annotations.numericLexical === "true") ? [`${MUI}numericalLexical`] : []),
      ...(literalItems.some(item => Boolean(item.annotations.dateFormat)) ? [`${MUI}dateFormat`] : []),
      ...(literalItems.length > 0 && literalItems.every(item =>
        item.annotations.nativeFinite === "true" || item.annotations.numericLexical === "true")
        ? [`${MUI}finiteNumericPopulation`] : []),
    ]).filter(valid);
    // An empty evidence set is a normal negative discovery input, not a
    // discovery failure. Keep the same discovery query available to the
    // inspector; an empty VALUES block simply produces no candidate rows.
    const identity = JSON.stringify([personalShaclCacheScope(ctx), ctx.base, property, acceptedEvidence, namespaceQueryXml]);
    const values = acceptedEvidence.map(value => `<${value}>`).join(" ");
    const query = `PREFIX mui: <${MUI}> PREFIX sh: <${SH}> PREFIX rdf: <${RDF}> PREFIX rdfs: <${RDFS}>
SELECT DISTINCT ?provider ?shape ?declaredPath ?property ?evidenceBased ?icon ?widget ?label ?stylesheet ?applicabilityStage WHERE {
  VALUES ?property { <${property}> }
  # Keep VALUES outside GRAPH: Virtuoso otherwise fails to join this evidence
  # restriction with mui:accepts inside the named graph.
  VALUES ?acceptedEvidence { ${values} }
  GRAPH <${graph}> {
    ?provider a mui:Provider, mui:FacetProvider ; mui:icon ?icon ; mui:widget ?widget ;
      mui:inputShape ?shape ; mui:accepts ?acceptedEvidence .
    ?widget a mui:FacetWidget ; mui:templateContent ?stylesheet .
    ?shape a mui:InputShape .
    OPTIONAL { ?provider mui:facetProperty ?providerPath }
    FILTER (!BOUND(?providerPath) || ?providerPath = ?property)
    FILTER NOT EXISTS { ?provider mui:excludedFacetProperty ?property }
    BIND (?property AS ?declaredPath)
    BIND (true AS ?evidenceBased)
    OPTIONAL { ?provider rdfs:label ?label }
    OPTIONAL { ?provider mui:applicabilityStage ?applicabilityStage }
    OPTIONAL { ?shape mui:facetDirection ?facetDirection }
    FILTER (!BOUND(?facetDirection))
  }
} ORDER BY ?provider LIMIT 1000`;
    // Report the exact query regardless of whether the result comes from cache.
    onQuery?.({ type: "facet-provider-discovery", property, label: "Provider discovery", query, addr: ctx.addr });
    // No evidence means there can be no applicable provider. Retain the
    // inspectable query, but do not send a guaranteed-empty request upstream.
    if (!acceptedEvidence.length) return [];
    return getOrLoadPolicyRegistry("query", identity, "facet-provider-rows", async sharedSignal => {
      sharedSignal.throwIfAborted();
      const rows = await selectPersonal(query, ctx, sharedSignal, "client-facet-providers:discoverClientFacetProviders", "view", { tab: "shared", ribbon: "query" });
      sharedSignal.throwIfAborted();
      return [...new Map(rows.map(row => ({
        uri: row.provider?.value ?? "",
        shape: row.shape?.value ?? "",
        declaredPath: iriContext.expand(row.declaredPath?.value ?? ""),
        property: iriContext.expand(row.property?.value ?? ""),
        evidenceBased: row.evidenceBased?.value === "true",
        icon: row.icon?.value ?? "",
        widget: row.widget?.value ?? "",
        label: row.label?.value ?? "",
        stylesheet: row.stylesheet?.value ?? "",
        applicabilityStage: row.applicabilityStage?.value ?? "",
      })).filter(row => valid(row.uri) && valid(row.shape) && valid(row.widget) &&
        row.stylesheet.length > 0 && row.stylesheet.length <= 250_000 &&
        row.property === property && isProviderIconName(row.icon))
        .map(row => [`${row.uri}|${row.property}|${row.widget}|${row.shape}|${row.declaredPath}|${row.evidenceBased}`, row] as const)).values()];
    }, signal, "providers");
  }))).flat();
  signal?.throwIfAborted();
  // Candidates are scoped to one facet property and its observed evidence.
  const uris = unique(candidates.map(item => item.uri)).sort();
  const decisions = await readClientPolicyApprovals(uris, signal, "client-facet-providers:discovery-approval", { tab: "shared", ribbon: "query" });
  signal?.throwIfAborted();
  const approved = new Set(decisions.filter(item => item.status === "Approved").map(item => item.uri));
  // Each accepted candidate is validated against its own complete occurrence.
  const matches: FacetProviderMatch[] = [];
  const shapeRows = new Map<string, Promise<PersonalRows>>();
  const currentPopulationScope = facetProviderApplicabilityKey(namespaceQueryXml, properties);
  for (const candidate of candidates) {
    if (!approved.has(candidate.uri)) continue;
    if (!candidate.evidenceBased) {
      matches.push({ uri:candidate.uri, property:candidate.property, icon:candidate.icon,
        widget:candidate.widget, label:candidate.label, shapeUri:candidate.shape, stylesheet:candidate.stylesheet });
      continue;
    }
    // Evidence-based providers must explicitly declare the XSLT applicability
    // stage. Missing/unknown stage metadata must never fall through to the
    // generic SHACL candidate shape and become an unconditional match.
    if (candidate.applicabilityStage !== "xslt") {
      onFailure?.(`Provider applicability ${candidate.uri}: expected mui:applicabilityStage "xslt"; received ${candidate.applicabilityStage || "(missing)"}.`);
      continue;
    }
    const populations = (input.populations ?? []).filter(item =>
      iriContext.expand(item.property) === candidate.property && item.evidence.complete &&
      typeof item.nodeId === "string" && item.nodeId === item.evidence.nodeId &&
      /^[a-z][a-z0-9]*$/.test(item.nodeId) &&
      item.evidence.items.length > 0 && item.evidence.scope.length <= 200_000 &&
      facetProviderApplicabilityKey(item.evidence.scope, properties) === currentPopulationScope);
    for (const [populationIndex, population] of populations.entries()) {
      signal?.throwIfAborted();
      if (population.evidence.items.length > 5000) {
        onFailure?.(`Provider applicability ${candidate.uri}: population evidence exceeds the SHACL validation limit.`);
        continue;
      }
      let providerAnnotations: Array<{ name: string; value: string; kind?: "iri" | "literal" }> = [];
      if (candidate.applicabilityStage === "xslt") {
        try {
          const sourceQuery = population.queryXml ?? input.queryXml;
          if (!sourceQuery || sourceQuery.length > 200_000) throw new Error("The population has no bounded source FCT query.");
          const derived = await compileProviderXsltQuery(sourceQuery, candidate.shape, candidate.stylesheet, signal,
            { nodeId: population.nodeId!, property: candidate.property });
          const evidenceSignal = signal ?? new AbortController().signal;
          const response = await executeProviderEvidenceQuery({
            addr: population.addr ?? ctx.addr,
            sparql: derived.sparql,
            timeoutMs: derived.timeoutMs,
            maxResponseBytes: 8_000_000,
            allowPartial: false,
          }, evidenceSignal, { tab: "shared", ribbon: "query" });
          if (response.status !== 200 || response.partial) throw new Error("The provider XSLT returned incomplete population evidence.");
          const payload = JSON.parse(new TextDecoder().decode(response.bytes)) as SparqlJsonResults;
          const evidenceDocument = await transformProviderQueryResults(payload, candidate.stylesheet, signal);
          const evidenceRoot = evidenceDocument.documentElement;
          if (evidenceRoot.localName !== "provider-evidence" || evidenceRoot.getAttribute("applicable") !== "true") continue;
          providerAnnotations = Array.from(evidenceRoot.getElementsByTagNameNS(MCTX, "annotation"))
            .map(annotation => ({ name: annotation.getAttribute("name") ?? "", value: annotation.getAttribute("value") ?? "",
              kind: annotation.getAttribute("kind") === "iri" ? "iri" as const : "literal" as const }))
            .filter(annotation => /^[A-Za-z][A-Za-z0-9_-]*$/.test(annotation.name) && annotation.value.length <= 4096);
          if (!providerAnnotations.length) throw new Error("The provider XSLT returned no SHACL applicability annotations.");
        } catch (error) {
          if (signal?.aborted) throw error;
          onFailure?.(`Provider XSLT applicability ${candidate.uri}: ${error instanceof Error ? error.message : String(error)}`);
          continue;
        }
      }
      const evidenceItems = population.evidence.items.filter(item => iriContext.expand(item.predicate) === candidate.property);
      if (!evidenceItems.length) continue;
      const focusUris = evidenceItems.map((_, itemIndex) =>
        `urn:maestro:facet-evidence:${encodeURIComponent(candidate.uri)}:${populationIndex}:${itemIndex}`);
      const triples: ShaclDataTriple[] = [];
      for (const [itemIndex, item] of evidenceItems.entries()) {
        const focusUri = focusUris[itemIndex];
        // Datatype IRIs have already participated directly in provider discovery.
        // The SHACL input graph contains only evidence annotations emitted for
        // this occurrence, not synthetic datatype predicates.
        for (const [name, value] of Object.entries(item.annotations ?? {})) {
          const normalizedName = name === "numericLexical" ? "numericalLexical" : name;
          const isIri = normalizedName === "dateFormat";
          const booleanValue = value === "true" || value === "false";
          triples.push({ subject:focusUri, subjectType:"uri", predicate:`${MUI}${normalizedName}`,
            object:value, objectType:isIri ? "uri" : "literal", ...(!isIri ? { datatype:booleanValue
              ? "http://www.w3.org/2001/XMLSchema#boolean"
              : "http://www.w3.org/2001/XMLSchema#string" } : {}) });
        }
        triples.push({ subject:focusUri, subjectType:"uri", predicate:`${MUI}populationCount`,
          object:String(item.count), objectType:"literal", datatype:"http://www.w3.org/2001/XMLSchema#integer" });
      }
      for (const annotation of providerAnnotations) {
        const isIri = annotation.kind === "iri";
        const annotationName = annotation.name;
        const booleanValue = !isIri && (annotation.value === "true" || annotation.value === "false");
        for (const focusUri of focusUris) triples.push({
          subject:focusUri, subjectType:"uri", predicate:`${MUI}${annotationName}`,
          object:annotation.value, objectType:isIri ? "uri" : "literal",
          ...(!isIri ? { datatype:booleanValue
            ? "http://www.w3.org/2001/XMLSchema#boolean"
            : "http://www.w3.org/2001/XMLSchema#string" } : {}),
        });
      }
      try {
        let pending = shapeRows.get(candidate.shape);
        if (!pending) {
          pending = readClientShaclShapeTriples(candidate.shape, signal, {tab:"shared",ribbon:"query"}, ctx);
          shapeRows.set(candidate.shape, pending);
        }
        const rows = await pending;
        const validation = await validateClientShaclRows(candidate.shape, focusUris[0], rows, triples, focusUris, personalShaclCacheScope(ctx));
        if (validation.conforms) {
          const match = { uri:candidate.uri, property:candidate.property, icon:candidate.icon,
            widget:candidate.widget, label:candidate.label, shapeUri:candidate.shape, stylesheet:candidate.stylesheet,
            evidenceScope:population.evidence.scope, nodeId:population.nodeId, annotations:providerAnnotations };
          matches.push(match);
        }
      } catch (error) {
        if (signal?.aborted) throw error;
        onFailure?.(`Provider applicability ${candidate.uri}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  const uniqueMatches = [...new Map(matches.map(item => [
    item.uri + "|" + item.property + "|" + (item.widget ?? "") + "|" +
      (item.evidenceScope ?? "") + "|" + (item.nodeId ?? ""), item,
  ])).values()];
  onProviders?.(uniqueMatches);
  if (input.queryXml.includes("<query") && input.queryXml.length <= 200_000) {
    const fresh = unique(uniqueMatches.map(item => item.uri));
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
