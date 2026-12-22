"use client";

import { transformWithMaestroSaxon } from "@/lib/maestro-browser-xslt";
import { snapshotFctQueryXml } from "@/lib/fct-query-api";
import { getPredicateDatatypeEvidence } from "@/lib/maestro-storage";

/** Generic XSLT input envelope. All providers receive mctx:query; Record
 * providers also receive mctx:describe. Derived FCT/SPARQL result XML is
 * provided on demand, not duplicated in ad-hoc JS data models.
 */
export const MAESTRO_CONTEXT_NS = "gttp://ggg.maestro.ui/context";

export type ProviderPopulationEvidence = {
  scope: string;
  nodeId?: string;
  addr?: string;
  queryXml?: string;
  complete: boolean;
  items: Array<{
    predicate: string;
    datatype?: string;
    originalDatatype?: string;
    termKind: "literal" | "iri";
    count: number;
    /** Provider-neutral annotation values carried from the population evidence response. */
    annotations: Record<string, string>;
  }>;
};
const xmlDoc = (text: string, label: string): XMLDocument => {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error(`Invalid ${label} XML.`);
  return doc;
};

export function createProviderXsltContext(options: {
  queryXml: string;
  describeXml?: string;
  resultXml?: string;
  componentUrn?: string;
  metadata?: Record<string, string>;
  facetValues?: Record<string, string[]>;
  datatypeEvidence?: Record<string, { original: string[]; discovered: string[] }>;
  populationEvidence?: ProviderPopulationEvidence;
}): string {
  // Keep the exact live XML only for resolving viewer-plane <a> references.
  // No <a> is ever passed as a data-plane WHERE constraint to a provider.
  const exact = xmlDoc(options.queryXml, "live FCT query");
  const detachedQueryXml = snapshotFctQueryXml(options.queryXml, "data");
  const live = xmlDoc(detachedQueryXml, "FCT query snapshot");
  if (live.documentElement.localName !== "query") throw new Error("The provider requires an FCT query root.");
  const context = xmlDoc(`<mctx:context xmlns:mctx="${MAESTRO_CONTEXT_NS}"><mctx:query/><mctx:describe/><mctx:results/><mctx:component/><mctx:metadata/><mctx:facet-values/><mctx:transported-facets/><mctx:query-text/><mctx:query-specification/><mctx:datatype-evidence/><mctx:population-evidence/></mctx:context>`, "provider context");
  const attach = (name: string, source?: XMLDocument): void => {
    if (source) context.getElementsByTagNameNS(MAESTRO_CONTEXT_NS, name)[0].appendChild(context.importNode(source.documentElement, true));
  };
  attach("query", live);
  // Exact authoring XML is separate from ordinary executable query metadata.
  if (!options.describeXml) attach("query-specification", exact);
  if (options.describeXml) attach("describe", xmlDoc(options.describeXml, "Record DESCRIBE"));
  if (options.resultXml) attach("results", xmlDoc(options.resultXml, "derived query results"));
  if (options.componentUrn) context.getElementsByTagNameNS(MAESTRO_CONTEXT_NS, "component")[0].setAttribute("uri", options.componentUrn);
  context.getElementsByTagNameNS(MAESTRO_CONTEXT_NS, "query-text")[0].textContent = detachedQueryXml;
  const datatypeEvidence = context.getElementsByTagNameNS(MAESTRO_CONTEXT_NS, "datatype-evidence")[0];
  for (const [predicate, evidence] of Object.entries(options.datatypeEvidence ?? {})) {
    const entry = context.createElementNS(MAESTRO_CONTEXT_NS, "mctx:predicate");
    entry.setAttribute("iri", predicate);
    for (const datatype of evidence.original) {
      const value = context.createElementNS(MAESTRO_CONTEXT_NS, "mctx:original");
      value.textContent = datatype; entry.appendChild(value);
    }
    for (const datatype of evidence.discovered) {
      const value = context.createElementNS(MAESTRO_CONTEXT_NS, "mctx:discovered");
      value.textContent = datatype; entry.appendChild(value);
    }
    datatypeEvidence.appendChild(entry);
  }
  const population = context.getElementsByTagNameNS(MAESTRO_CONTEXT_NS, "population-evidence")[0];
  if (options.populationEvidence) {
    population.setAttribute("scope", options.populationEvidence.scope);
    if (options.populationEvidence.nodeId) population.setAttribute("node-id", options.populationEvidence.nodeId);
    population.setAttribute("complete", options.populationEvidence.complete ? "true" : "false");
    for (const item of options.populationEvidence.items) {
      const entry = context.createElementNS(MAESTRO_CONTEXT_NS, "mctx:predicate");
      entry.setAttribute("iri", item.predicate);
      entry.setAttribute("term-kind", item.termKind);
      entry.setAttribute("count", String(item.count));
      if (item.datatype) entry.setAttribute("datatype", item.datatype);
      if (item.originalDatatype) entry.setAttribute("original-datatype", item.originalDatatype);
      for (const [name, value] of Object.entries(item.annotations ?? {})) {
        const annotation = context.createElementNS(MAESTRO_CONTEXT_NS, "mctx:annotation");
        annotation.setAttribute("name", name);
        annotation.setAttribute("value", value);
        entry.appendChild(annotation);
      }
      population.appendChild(entry);
    }
  }
  const metadata = context.getElementsByTagNameNS(MAESTRO_CONTEXT_NS, "metadata")[0];
  for (const [name, value] of Object.entries(options.metadata ?? {})) {
    const entry = context.createElementNS(MAESTRO_CONTEXT_NS, "mctx:entry");
    entry.setAttribute("name", name);
    entry.textContent = value;
    metadata.appendChild(entry);
  }
  // Every View / Analyze provider sees the same scope-qualified transported
  // facet descriptors. This is generic host metadata, not provider-specific
  // RDF logic. The path is resolved by original FCT element identity, and
  // exposes every forward/reverse hop for the existing merge-values engine.
  // Record (DESCRIBE) intentionally has no transported facet dependency.
  if (!options.describeXml) {
    const envelope = context.getElementsByTagNameNS(MAESTRO_CONTEXT_NS, "transported-facets")[0];
    const elements = Array.from(exact.getElementsByTagName("*"));
    const focus = elements.find(item => item.localName === "view")?.parentElement;
    if (focus) {
      const byId = new Map(elements.map(item => [item.getAttribute("id"), item]));
      for (const child of Array.from(focus.children).filter(item => item.localName === "a")) {
        const id = child.getAttribute("id") ?? "";
        const target = byId.get(child.getAttribute("href"));
        if (!id || !target || target === focus) continue;
        const path: Element[] = [];
        let node: Element | null = target;
        while (node && node !== focus) {
          if (node.localName !== "property" && node.localName !== "property-of" || !node.getAttribute("iri")) break;
          path.unshift(node);
          node = node.parentElement;
        }
        if (node !== focus || !path.length || path.length > 16) continue;
        const facet = context.createElementNS(MAESTRO_CONTEXT_NS, "mctx:facet");
        facet.setAttribute("id", id);
        facet.setAttribute("key", `alias:${id}`);
        facet.setAttribute("target-id", target.getAttribute("id") ?? "");
        facet.setAttribute("iri", path[path.length - 1].getAttribute("iri") ?? "");
        facet.setAttribute("direction", path[0].localName === "property-of" ? "reverse" : "forward");
        for (const step of path) {
          const hop = context.createElementNS(MAESTRO_CONTEXT_NS, "mctx:hop");
          hop.setAttribute("id", step.getAttribute("id") ?? "");
          hop.setAttribute("iri", step.getAttribute("iri") ?? "");
          hop.setAttribute("direction", step.localName === "property-of" ? "reverse" : "forward");
          facet.appendChild(hop);
        }
        envelope.appendChild(facet);
      }
    }
  }
  const facets = context.getElementsByTagNameNS(MAESTRO_CONTEXT_NS, "facet-values")[0];
  for (const [key, values] of Object.entries(options.facetValues ?? {})) {
    const facet = context.createElementNS(MAESTRO_CONTEXT_NS, "mctx:facet");
    facet.setAttribute("key", key);
    for (const value of values) {
      const term = context.createElementNS(MAESTRO_CONTEXT_NS, "mctx:term");
      term.textContent = value;
      facet.appendChild(term);
    }
    facets.appendChild(facet);
  }
  return new XMLSerializer().serializeToString(context);
}

export async function transformProviderXslt(
  stylesheet: string,
  options: Parameters<typeof createProviderXsltContext>[0],
  signal?: AbortSignal,
): Promise<string> {
  const document = xmlDoc(options.queryXml, "live FCT query");
  const predicates = [...new Set(Array.from(document.getElementsByTagName("*"))
    .filter(node => (node.localName === "property" || node.localName === "property-of") && node.getAttribute("iri"))
    .map(node => node.getAttribute("iri") as string))];
  const datatypeEvidence = Object.fromEntries(await Promise.all(predicates.map(async predicate =>
    [predicate, await getPredicateDatatypeEvidence(predicate)] as const)));
  return transformWithMaestroSaxon(stylesheet, createProviderXsltContext({ ...options, datatypeEvidence }), { signal, outputLimit: 24_000_000, providerExecutableMarkup: true });
}
