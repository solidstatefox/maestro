"use client";
import { GRAPH, resolveGraph } from "@/constants";
import { personalContext, selectPersonal } from "@/lib/client-personal-sparql";
import { readClientShaclShapeTriples, validateClientShaclRows } from "@/lib/client-record-shacl";
import { assertSupportedNeighborhood, FacetShaclValidationError, readFacetShaclEvidence } from "@/lib/client-facet-shacl";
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
export type FacetPopulationValidation = {
  property: string;
  addr: string;
  status: "passed" | "violation" | "indeterminate";
  message: string;
};
function facetDirectionFromQuery(queryXml: string): "class" | "forward" | "reverse" | undefined {
  if (!queryXml) return undefined;
  const doc = new DOMParser().parseFromString(queryXml, "application/xml");
  if (doc.querySelector("parsererror")) return undefined;
  const view = Array.from(doc.getElementsByTagName("*")).find(node => node.localName === "view");
  let parent = view?.parentElement ?? null;
  while (parent) {
    if (parent.localName === "property") return "forward";
    if (parent.localName === "property-of") return "reverse";
    parent = parent.parentElement;
  }
  return view?.getAttribute("type") === "classes" ? "class" : undefined;
}

export function facetProviderDiscoveryProperties(properties: string[], queryXml = ""): string[] {
  const iriContext = fctQueryIriContext(queryXml);
  return unique(properties.map(value => iriContext.expand(value.trim())).filter(valid)).slice(0, 200);
}

/** Discover approved Personal facet providers from their declared SHACL input shapes.
 * mui:accepts links a provider to its mui:InputShape; SHACL property paths establish
 * which facet property the shape describes. RDF term kinds are not pre-filtered.
 * XSLT applicability remains a separate provider-owned stage before SHACL validation. */
export async function discoverClientFacetProviders(
  input: {
    properties: string[];
    queryXml: string;
    namespaceQueryXml?: string;
    direction?: "class" | "forward" | "reverse";
    populations?: Array<{property:string;nodeId?:string;addr?:string;queryXml?:string;evidence:ProviderPopulationEvidence}>;
  },
  signal?: AbortSignal,
  onProviders?: (approvedProviders: FacetProviderMatch[]) => void,
  onFailure?: (message: string) => void,
  onQuery?: (query: FacetDiscoveryQuery) => void,
  onValidation?: (result: FacetPopulationValidation) => void,
): Promise<ProviderMatches> {
  const namespaceQueryXml = input.namespaceQueryXml ?? input.queryXml;
  const iriContext = fctQueryIriContext(namespaceQueryXml);
  const properties = facetProviderDiscoveryProperties(input.properties, namespaceQueryXml);
  const empty: ProviderMatches = { providers: [] };
  if (!properties.length) return empty;
  const ctx = await personalContext();
  signal?.throwIfAborted();

  // The SHACL Core population gate is first. Each ordinary facet must supply
  // its own exact population query; Categories uses its dedicated classes query.
  const populationEvidence = new Map<string, Awaited<ReturnType<typeof readFacetShaclEvidence>>>();
  const facetDirections = new Map<string, "class" | "forward" | "reverse" | undefined>();
  for (const property of properties) {
    signal?.throwIfAborted();
    const population = input.populations?.find(item =>
      iriContext.expand(item.property) === property && typeof item.queryXml === "string" && item.queryXml.length > 0);
    const sourceQuery = population?.queryXml ?? (input.direction === "class" ? input.queryXml : "");
    facetDirections.set(property, input.direction ?? facetDirectionFromQuery(sourceQuery));
    if (!sourceQuery) {
      const message = `Facet ${property}: no exact FCT population query was supplied; provider discovery was stopped before candidate lookup.`;
      onValidation?.({ property, addr: ctx.addr, status: "indeterminate", message });
      continue;
    }
    try {
      const evidence = await readFacetShaclEvidence(property, sourceQuery, ctx, signal ?? new AbortController().signal,
        trace => onQuery?.(trace));
      populationEvidence.set(property, evidence);
      onValidation?.({ property, addr: ctx.addr, status: "passed", message: "The facet population conforms to its applicable SHACL Core shapes." });
    } catch (error) {
      if (signal?.aborted) throw error;
      const message = error instanceof Error ? error.message : `Facet ${property}: SHACL Core validation failed.`;
      onValidation?.({ property, addr: ctx.addr, status: error instanceof FacetShaclValidationError ? "violation" : "indeterminate", message });
      continue;
    }
  }
  signal?.throwIfAborted();
  const validatedProperties = [...populationEvidence.keys()];
  if (!validatedProperties.length) return empty;

  const graph = resolveGraph(GRAPH.SHACL_POLICIES, ctx.base);
  const candidates = (await Promise.all(validatedProperties.map(async property => {
    signal?.throwIfAborted();
    const direction = facetDirections.get(property);
    const identity = JSON.stringify([personalShaclCacheScope(ctx), ctx.base, property, direction ?? "generic", namespaceQueryXml]);
    const directionPattern = direction === "class"
      ? `FILTER (?facetDirection = "class")`
      : direction
        ? `FILTER (!BOUND(?facetDirection) || ?facetDirection = "${direction}")`
        : `FILTER (!BOUND(?facetDirection))`;
    const query = `PREFIX mui: <${MUI}> PREFIX sh: <${SH}> PREFIX rdf: <${RDF}> PREFIX rdfs: <${RDFS}>
SELECT DISTINCT ?provider ?shape ?declaredPath ?property ?icon ?widget ?label ?stylesheet ?applicabilityStage ?requestsClassTree WHERE {
  VALUES ?property { <${property}> }
  GRAPH <${graph}> {
    ?provider a mui:Provider, mui:FacetProvider ; mui:icon ?icon ; mui:widget ?widget ;
      (mui:accepts|mui:inputShape) ?shape .
    ?widget a mui:FacetWidget ; mui:templateContent ?stylesheet .
    ?shape a mui:InputShape, sh:NodeShape .
    OPTIONAL {
      ?shape ((sh:or|sh:and|sh:xone)/rdf:rest*/rdf:first)*/sh:property ?propertyShape .
      ?propertyShape sh:path ?declaredPath .
    }
    OPTIONAL { ?provider mui:facetProperty ?providerPath }
    FILTER (!BOUND(?providerPath) || ?providerPath = ?property)
    FILTER NOT EXISTS { ?provider mui:excludedFacetProperty ?property }
    OPTIONAL { ?shape mui:facetDirection ?facetDirection }
    ${directionPattern}
    OPTIONAL { ?provider rdfs:label ?label }
    OPTIONAL { ?provider mui:applicabilityStage ?applicabilityStage }
    OPTIONAL { ?provider mui:requestsClassTree ?requestsClassTree }
    FILTER ((BOUND(?declaredPath) && ?declaredPath = ?property) || ?applicabilityStage = "xslt")
  }
} ORDER BY ?provider LIMIT 1000`;
    return getOrLoadPolicyRegistry("query", identity, "facet-provider-rows", async sharedSignal => {
      sharedSignal.throwIfAborted();
      onQuery?.({ type: "facet-provider-discovery", property, label: "Provider discovery", query, addr: ctx.addr });
      const rows = await selectPersonal(query, ctx, sharedSignal, "client-facet-providers:discoverClientFacetProviders", "view", { tab: "shared", ribbon: "query" });
      sharedSignal.throwIfAborted();
      return [...new Map(rows.map(row => ({
        uri: row.provider?.value ?? "",
        shape: row.shape?.value ?? "",
        declaredPath: iriContext.expand(row.declaredPath?.value ?? ""),
        property: iriContext.expand(row.property?.value ?? ""),
        icon: row.icon?.value ?? "",
        widget: row.widget?.value ?? "",
        label: row.label?.value ?? "",
        stylesheet: row.stylesheet?.value ?? "",
        applicabilityStage: row.applicabilityStage?.value ?? "",
        requestsClassTree: row.requestsClassTree?.value === "true",
      })).filter(row => valid(row.uri) && valid(row.shape) && valid(row.widget) &&
        row.stylesheet.length > 0 && row.stylesheet.length <= 250_000 &&
        row.property === property && (row.declaredPath === property || row.applicabilityStage === "xslt") && isProviderIconName(row.icon))
        .map(row => [`${row.uri}|${row.property}|${row.widget}|${row.shape}|${row.declaredPath}`, row] as const)).values()];
    }, signal, "providers");
  }))).flat();
  signal?.throwIfAborted();

  const shapeRows = new Map<string, Promise<Awaited<ReturnType<typeof readClientShaclShapeTriples>>>>();
  const currentPopulationScope = facetProviderApplicabilityKey(namespaceQueryXml, properties);
  const validatedCandidates: FacetProviderMatch[] = [];
  for (const candidate of candidates) {
    signal?.throwIfAborted();
    const evidence = populationEvidence.get(candidate.property);
    if (!evidence) continue;
    let providerAnnotations: Array<{ name: string; value: string; kind?: "iri" | "literal"; datatype?: string; lang?: string }> = [];

    if (candidate.applicabilityStage && candidate.applicabilityStage !== "xslt") {
      onFailure?.(`Provider applicability ${candidate.uri}: unsupported mui:applicabilityStage "${candidate.applicabilityStage}".`);
      continue;
    }
    if (candidate.applicabilityStage === "xslt") {
      const populations = (input.populations ?? []).filter(item =>
        iriContext.expand(item.property) === candidate.property && item.evidence.complete &&
        typeof item.nodeId === "string" && item.nodeId === item.evidence.nodeId &&
        /^[a-z][a-z0-9]*$/.test(item.nodeId) && item.evidence.items.length > 0 &&
        item.evidence.scope.length <= 200_000 &&
        facetProviderApplicabilityKey(item.evidence.scope, properties) === currentPopulationScope);
      if (!populations.length) {
        onFailure?.(`Provider applicability ${candidate.uri}: no complete XSLT population occurrence matches the validated facet scope.`);
        continue;
      }
      let applicable = false;
      for (const population of populations) {
        signal?.throwIfAborted();
        let applicabilityQuery = "";
        const applicabilityAddr = population.addr ?? ctx.addr;
        try {
          const sourceQuery = population.queryXml ?? input.queryXml;
          if (!sourceQuery || sourceQuery.length > 200_000) throw new Error("The population has no bounded source FCT query.");
          const derived = await compileProviderXsltQuery(sourceQuery, candidate.shape, candidate.stylesheet, signal,
            { nodeId: population.nodeId!, property: candidate.property });
          applicabilityQuery = derived.sparql;
          onQuery?.({
            type: "facet-provider-discovery", property: candidate.property,
            label: `Provider XSLT applicability ${candidate.uri}`,
            query: applicabilityQuery, addr: applicabilityAddr,
          });
          const evidenceSignal = signal ?? new AbortController().signal;
          const response = await executeProviderEvidenceQuery({
            addr: population.addr ?? ctx.addr, sparql: derived.sparql, timeoutMs: derived.timeoutMs,
            maxResponseBytes: 8_000_000, allowPartial: false,
          }, evidenceSignal, { tab: "shared", ribbon: "query" });
          if (response.status !== 200 || response.partial) throw new Error("The provider XSLT returned incomplete population evidence.");
          const payload = JSON.parse(new TextDecoder().decode(response.bytes)) as SparqlJsonResults;
          const evidenceDocument = await transformProviderQueryResults(payload, candidate.stylesheet, signal);
          const evidenceRoot = evidenceDocument.documentElement;
          if (evidenceRoot.localName !== "provider-evidence" || evidenceRoot.getAttribute("applicable") !== "true") {
            onQuery?.({
              type: "facet-provider-discovery", property: candidate.property,
              label: `Provider XSLT applicability ${candidate.uri}`,
              query: applicabilityQuery || "# XSLT applicability query compilation failed.",
              addr: applicabilityAddr, result: "Not applicable to this complete facet population.",
            });
            continue;
          }
          providerAnnotations = Array.from(evidenceRoot.getElementsByTagNameNS(MCTX, "annotation"))
            .map(annotation => ({
              name: annotation.getAttribute("name") ?? "", value: annotation.getAttribute("value") ?? "",
              kind: annotation.getAttribute("kind") === "iri" ? "iri" as const : "literal" as const,
              ...(annotation.getAttribute("datatype") ? { datatype: annotation.getAttribute("datatype")! } : {}),
              ...(annotation.getAttribute("xml:lang") ? { lang: annotation.getAttribute("xml:lang")! } : {}),
            }))
            .filter(annotation => /^[A-Za-z][A-Za-z0-9_-]*$/.test(annotation.name) && annotation.value.length <= 4096);
          if (!providerAnnotations.length) throw new Error("The provider XSLT returned no applicability annotations.");
          onQuery?.({
            type: "facet-provider-discovery", property: candidate.property,
            label: `Provider XSLT applicability ${candidate.uri}`,
            query: applicabilityQuery, addr: applicabilityAddr,
            result: `Applicable. Derived annotations: ${providerAnnotations.map(item => item.name + "=" + item.value).join(", ")}.`,
          });
          applicable = true;
          break;
        } catch (error) {
          if (signal?.aborted) throw error;
          onQuery?.({
            type: "facet-provider-discovery", property: candidate.property,
            label: `Provider XSLT applicability ${candidate.uri}`,
            query: applicabilityQuery || "# XSLT applicability query compilation failed.",
            addr: applicabilityAddr, result: error instanceof Error ? error.message : String(error),
          });
          onFailure?.(`Provider XSLT applicability ${candidate.uri}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      if (!applicable) continue;
    }

    try {
      let shapeQuery = "";
      let pending = shapeRows.get(candidate.shape);
      if (!pending) {
        pending = readClientShaclShapeTriples(candidate.shape, signal, { tab: "shared", ribbon: "query" }, ctx,
          undefined, "", 60_000, query => {
            shapeQuery = query;
            onQuery?.({
              type: "facet-provider-discovery", property: candidate.property,
              label: "Provider input-shape closure", query, addr: ctx.addr,
            });
          });
        shapeRows.set(candidate.shape, pending);
      }
      const rows = await pending;
      assertSupportedNeighborhood(candidate.shape, rows);
      const providerEvidenceTriples = providerAnnotations.flatMap(annotation => {
        const predicate = `${MUI}${annotation.name}`;
        if (!valid(predicate)) throw new Error(`Provider annotation ${annotation.name} is not a valid RDF predicate.`);
        if (annotation.kind === "iri" && !valid(annotation.value))
          throw new Error(`Provider annotation ${annotation.name} is not a valid RDF IRI value.`);
        const datatype = annotation.datatype ?? (
          annotation.kind !== "iri" && (annotation.value === "true" || annotation.value === "false")
            ? "http://www.w3.org/2001/XMLSchema#boolean" : undefined
        );
        return evidence.focusNodes.map(focus => ({
          subject: focus, subjectType: focus.startsWith("_:") ? "bnode" as const : "uri" as const,
          predicate, object: annotation.value,
          objectType: annotation.kind === "iri" ? "uri" as const : "literal" as const,
          ...(datatype ? { datatype } : {}), ...(annotation.lang ? { lang: annotation.lang } : {}),
        }));
      });
      const providerDataTriples = [...evidence.triples, ...providerEvidenceTriples];
      const validation = await validateClientShaclRows(candidate.shape, evidence.focusNodes[0], rows,
        providerDataTriples, evidence.focusNodes, personalShaclCacheScope(ctx));
      const details = validation.violations.map(item =>
        `${item.severity}: focus=${item.focusNode}; path=${item.path || "(node)"}; value=${item.value ?? "(none)"}; ${item.message}`
      ).join("\n");
      onQuery?.({
        type: "facet-provider-discovery", property: candidate.property,
        label: "Provider input-shape validation", query: shapeQuery || "# Provider shape graph was served from the prepared cache.",
        addr: ctx.addr,
        result: validation.complete && validation.conforms
          ? `Conforms: ${candidate.shape} validated against ${evidence.focusNodes.length} actual focus nodes.`
          : `Nonconforming or incomplete: ${details || "The SHACL processor did not establish conformance."}`,
      });
      if (!validation.complete) {
        onValidation?.({
          property: candidate.property, addr: ctx.addr, status: "indeterminate",
          message: `Provider input shape ${candidate.shape} could not be fully validated against the facet RDF population.`,
        });
        continue;
      }
      if (!validation.conforms) {
        // A provider-specific violation is a normal negative match, not a
        // facet-population failure; its report remains in the Discovery tab.
        continue;
      }
      validatedCandidates.push({
        uri: candidate.uri, property: candidate.property, icon: candidate.icon,
        widget: candidate.widget, label: candidate.label, shapeUri: candidate.shape,
        stylesheet: candidate.stylesheet,
        ...(candidate.requestsClassTree ? { requestsClassTree: true } : {}),
        ...(providerAnnotations.length ? { annotations: providerAnnotations } : {}),
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      const message = error instanceof Error ? error.message : String(error);
      onValidation?.({
        property: candidate.property, addr: ctx.addr, status: "indeterminate",
        message: `Provider input shape ${candidate.shape} validation did not complete: ${message}`,
      });
      onQuery?.({
        type: "facet-provider-discovery", property: candidate.property,
        label: "Provider input-shape validation", query: "# Provider SHACL validation did not complete.",
        addr: ctx.addr, result: message,
      });
    }
  }

  // Effective approval is deliberately evaluated only after the population
  // and every candidate input shape have passed SHACL Core.
  const uris = unique(validatedCandidates.map(item => item.uri)).sort();
  const approvalProperties = unique(validatedCandidates.map(item => item.property));
  const decisions = uris.length
    ? await readClientPolicyApprovals(uris, signal, "client-facet-providers:discovery-approval",
        { tab: "shared", ribbon: "query" }, undefined, query => {
          for (const property of approvalProperties) onQuery?.({
            type: "facet-provider-discovery", property, label: "Effective provider approval lookup", query, addr: ctx.addr,
          });
        })
    : [];
  signal?.throwIfAborted();
  const approved = new Set(decisions.filter(item => item.status === "Approved").map(item => item.uri));
  for (const property of approvalProperties) {
    const propertyCandidates = validatedCandidates.filter(item => item.property === property);
    const result = propertyCandidates.map(item => {
      const decision = decisions.find(value => value.uri === item.uri);
      return `${item.uri}: ${decision?.status ?? "Unknown"}`;
    }).join("\n");
    onQuery?.({
      type: "facet-provider-discovery", property, label: "Effective provider approval result",
      query: "# Effective approval result from the authoritative RDF status and curator-grant graph.",
      addr: ctx.addr, result,
    });
  }
  const matches = validatedCandidates.filter(item => approved.has(item.uri));
  onProviders?.(matches);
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
  return { providers: matches };
}
