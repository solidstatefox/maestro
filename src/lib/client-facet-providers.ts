"use client";
import { GRAPH, resolveGraph } from "@/constants";
import { personalContext, selectPersonal } from "@/lib/client-personal-sparql";
import { readClientPolicyApprovals } from "@/lib/client-policy-approvals";
import { writeClientProviderDiscovery } from "@/lib/client-provider-provenance";
import { UI_COMPONENT } from "@/lib/maestro-ui-component-ids";
import { isProviderIconName } from "@/components/ui/provider-icon";
import type { ProviderMatches, TagProviderMatch, FacetDiscoveryQuery } from "@/lib/app-lifecycle/providers";
import { fctQueryIriContext } from "@/lib/fct-iri";

const MUI = "gttp://ggg.maestro.ecosys/ns/ui#";
const SH = "http://www.w3.org/ns/shacl#";
const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const RDFS = "http://www.w3.org/2000/01/rdf-schema#";
const valid = (value: string) => value.length > 0 && value.length < 4096 &&
  /^[a-z][a-z0-9+.-]*:[^\\s<>"{}|^`\\\\]+$/i.test(value);
const unique = <T,>(values: T[]) => [...new Set(values)];

export function facetProviderDiscoveryProperties(properties: string[], queryXml = ""): string[] {
  const iriContext = fctQueryIriContext(queryXml);
  return unique(properties.map(value => iriContext.expand(value.trim())).filter(valid)).slice(0, 200);
}

/** Generic Personal facet provider discovery. Every provider is selected by
 * mui:Provider + mui:FacetWidget + its declared SHACL input paths, then passed
 * through the normal approval gate. No datatype-, date-, or numeric-specific
 * discovery is performed here. */
export async function discoverClientFacetProviders(
  input: { properties: string[]; queryXml: string; namespaceQueryXml?: string },
  signal?: AbortSignal,
  onTags?: (approvedProviders: TagProviderMatch[]) => void,
  _session?: unknown,
  _onPotential?: (matches: ProviderMatches) => void,
  _onFamily?: (family: "temporal" | "numeric", matches: ProviderMatches) => void,
  onFailure?: (message: string) => void,
  onQuery?: (query: FacetDiscoveryQuery) => void,
): Promise<ProviderMatches> {
  const namespaceQueryXml = input.namespaceQueryXml ?? input.queryXml;
  const iriContext = fctQueryIriContext(namespaceQueryXml);
  const properties = facetProviderDiscoveryProperties(input.properties, namespaceQueryXml);
  const empty: ProviderMatches = { temporal: [], numeric: [], tags: [] };
  if (!properties.length) return empty;
  const ctx = await personalContext();
  signal?.throwIfAborted();
  const graph = resolveGraph(GRAPH.SHACL_POLICIES, ctx.base);
  const values = properties.map(value => `<${value}>`).join(" ");
  const query = `PREFIX mui: <${MUI}> PREFIX sh: <${SH}> PREFIX rdf: <${RDF}> PREFIX rdfs: <${RDFS}>
SELECT DISTINCT ?provider ?property ?icon ?widget ?label WHERE {
  GRAPH <${graph}> {
    ?provider a mui:Provider ; mui:icon ?icon ; mui:accepts ?shape ; mui:widget ?widget .
    ?widget a mui:FacetWidget .
    ?shape a mui:InputShape .
    { ?shape sh:path ?property }
    UNION { ?shape sh:property/sh:path ?property }
    UNION { ?shape sh:or/rdf:rest*/rdf:first/sh:property/sh:path ?property }
    OPTIONAL { ?widget rdfs:label ?label }
  }
  VALUES ?property { ${values} }
} ORDER BY ?provider ?property LIMIT 500`;
  onQuery?.({ id: "facet-provider", label: "Personal facet provider discovery", query, addr: ctx.addr });
  const rows = await selectPersonal(query, ctx, signal, "client-facet-providers:discoverClientFacetProviders", "view", { tab: "shared", ribbon: "query" });
  signal?.throwIfAborted();
  const candidates: TagProviderMatch[] = [...new Map(rows.map(row => ({
    uri: row.provider?.value ?? "",
    property: iriContext.expand(row.property?.value ?? ""),
    icon: row.icon?.value ?? "",
    widget: row.widget?.value ?? "",
    label: row.label?.value ?? "",
  })).filter(row => valid(row.uri) && valid(row.widget) && properties.includes(row.property) &&
    isProviderIconName(row.icon)).map(row => [`${row.uri}|${row.property}|${row.widget}`, row] as const)).values()];
  const uris = unique(candidates.map(item => item.uri)).sort();
  const decisions = await readClientPolicyApprovals(uris, signal, "client-facet-providers:discovery-approval", { tab: "shared", ribbon: "query" });
  signal?.throwIfAborted();
  const approved = new Set(decisions.filter(item => item.status === "Approved").map(item => item.uri));
  const matches = candidates.filter(item => approved.has(item.uri));
  onTags?.(matches);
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
  return { temporal: [], numeric: [], tags: matches };
}
