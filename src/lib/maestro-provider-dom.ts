"use client";
import "maplibre-gl/dist/maplibre-gl.css";
import { executeProviderDerivedQuery, executeProviderEvidenceQuery, ProviderFctExecutionError, sparqlBindingsToXml, type ProviderQueryRequest } from "@/lib/maestro-provider-query-executor";
import { transformWithMaestroSaxon } from "@/lib/maestro-browser-xslt";
import { compileProviderXsltQuery } from "@/lib/provider-xslt-query";
import { cachedFetchFct } from "@/lib/client-query-cache";
import { ProviderFurnitureChannel, type ProviderResults, type ProviderResultsPage, type ProviderWorkspaceMemo } from "./provider-workspace-furniture";
import { ProviderFacetPresentation, type ProviderFacetValues } from "./provider-facet-presentation";
import type { MaestroQueryScope } from "@/lib/app-lifecycle/query-view-ownership";
import { fctProjectPage } from "@/lib/fct-client";
import { createCooccurringPropertyWidgetQuery, parseFctAuthoringTree, serializeFctQuery, snapshotFctQueryXml } from "./fct-query-api";
import { parseFctQueryXml } from "@/canvas/utils/query-controller";
import { buildFctTemporalDomainSparql } from "@/lib/fct-count-sparql";
import { readMaestroWidgetTimeouts } from "@/lib/maestro-query-timeouts";
import { mergeValuesQueryClone } from "@/canvas/utils/fct-response";
import { publishXsltFacetDecorations, resetFacetDecorations, type DecorationFacet } from "@/lib/facet-decoration-contract";
import { dispatchMaestroQueryAction } from "@/lib/maestro-query-action";
import { registerProviderInspectorQuery, clearProviderInspectorQueries } from "@/lib/provider-xslt-sparql-registry";

/** The generic provider host resolves URI-addressed furniture; XSLT owns its UI. */
export function resolveMaestroComponent(urn: string): HTMLElement | null {
  return document.getElementById(urn);
}

const providerActionRoots = new WeakSet<HTMLElement>();

/** Detect executable script elements in the transformed provider markup without activating them. */
export function providerMarkupContainsScripts(html: string, outputFormat: "html" | "xhtml" = "html"): boolean {
  const parsed = new DOMParser().parseFromString(html, outputFormat === "xhtml" ? "application/xhtml+xml" : "text/html");
  if (outputFormat === "xhtml") {
    const root = parsed.documentElement;
    if (!root || root.localName === "parsererror") throw new Error("Provider returned invalid XHTML.");
  }
  return parsed.querySelector("script") !== null;
}

/** Mount provider-authored HTML. Inline scripts must be replaced by executable
 * nodes because browser HTML parsing deliberately leaves them inert. */
export function mountMaestroProviderHtml(componentUrn: string, html: string, outputFormat: "html" | "xhtml" = "html"): HTMLElement {
  const target = resolveMaestroComponent(componentUrn);
  if (!target) throw new Error(`Maestro component ${componentUrn} is not mounted.`);
  if (!providerActionRoots.has(target)) {
    const dispatchAction = (event: Event) => {
      if (!(event.target instanceof Element)) return;
      let actionElement: Element | null = event.target;
      while (actionElement && actionElement !== target && !actionElement.hasAttribute("mui:action")) actionElement = actionElement.parentElement;
      if (!actionElement || !actionElement.hasAttribute("mui:action")) return;
      if (event.type === "click") event.preventDefault();
      event.stopPropagation();
      try {
        dispatchMaestroQueryAction(actionElement.getAttribute("mui:action") ?? "", actionElement);
        target.removeAttribute("data-maestro-action-error");
      } catch (error) {
        const message = error instanceof Error ? error.message : "The provider action failed.";
        target.setAttribute("data-maestro-action-error", message);
        target.dispatchEvent(new CustomEvent("maestro:provider-action-error", {detail:{message}}));
      }
    };
    target.addEventListener("click", dispatchAction);
    target.addEventListener("change", dispatchAction);
    providerActionRoots.add(target);
  }
  // Read each source from the exact parsed script node. Script raw-text is
  // not HTML entity-decoded by the HTML parser, and XML CDATA is exposed via
  // textContent, so this preserves JavaScript without a fragile second regex
  // pass whose script indices can drift from the parsed DOM.
  const parsed = new DOMParser().parseFromString(html, outputFormat === "xhtml" ? "application/xhtml+xml" : "text/html");
  const fragment = document.createDocumentFragment();
  if (outputFormat === "xhtml") {
    const root = parsed.documentElement;
    if (!root || root.localName === "parsererror" || root.namespaceURI !== "http://www.w3.org/1999/xhtml") {
      throw new Error("Calendar provider returned invalid XHTML.");
    }
    fragment.appendChild(document.importNode(root, true));
  } else {
    while (parsed.body.firstChild) fragment.appendChild(parsed.body.firstChild);
  }
  // The provider has already passed the independent provider-approval gate.
  // Activate its stylesheet output directly; do not perform a second script
  // permission lookup or approval round trip.
  const pending = Array.from(fragment.querySelectorAll("script")).map(script => {
    const marker = document.createComment("provider-script");
    const raw = script.textContent ?? "";
    const cdata = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(raw);
    const source = cdata ? cdata[1] : raw;
    script.replaceWith(marker);
    return { script, marker, source };
  });
  target.replaceChildren(fragment);
  for (const { script, marker, source } of pending) {
    {
      const executable = document.createElement("script");
      for (const attr of Array.from(script.attributes)) executable.setAttribute(attr.name, attr.value);
      executable.textContent = source;
      const parent = marker.parentNode;
      if (parent) {
        // Inline-script syntax errors are reported as window ErrorEvents rather
        // than thrown by replaceChild. Capture the synchronous activation error
        // so the provider host can report its real source location.
        const activation = { error: null as ErrorEvent | null };
        const captureActivationError = (event: ErrorEvent) => { activation.error = event; };
        window.addEventListener("error", captureActivationError, true);
        try {
          parent.replaceChild(executable, marker);
        } finally {
          window.removeEventListener("error", captureActivationError, true);
        }
        if (activation.error) {
          const detail = {
            message: activation.error.message || "Provider script could not be parsed.",
            line: activation.error.lineno || 0,
            column: activation.error.colno || 0,
            filename: activation.error.filename || "",
          };
          target.dispatchEvent(new CustomEvent("maestro:provider-script-error", { detail }));
          throw new Error(`Provider script syntax error at ${detail.line}:${detail.column}: ${detail.message}`);
        }
      }
    }
  }
  return target;
}

/** Installed library housekeeping; never Map data or presentation logic. */
export async function loadMaestroUiLibrary(name: "maplibre-gl") {
  switch (name) {
    case "maplibre-gl": {
      const library = await import("maplibre-gl");
      library.setWorkerUrl("/maplibre-worker/maplibre-gl-worker.mjs");
      return library;
    }
  }
}

const mountedSignals = new Map<string, AbortSignal>();
const mountScopes = new WeakMap<AbortSignal, MaestroQueryScope>();
const providerQueryContexts = new WeakMap<AbortSignal, string>();
const providerStylesheets = new WeakMap<AbortSignal, string>();
const providerQuerySequences = new WeakMap<AbortSignal, number>();
function publishProviderInspectorQuery(signal: AbortSignal, kind: "fct" | "sparql", source: string, requestedLabel?: string, addr?: string) {
  requireMountScope(signal);
  const componentUrn = [...mountedSignals].find(([, mounted]) => mounted === signal)?.[0];
  if (!componentUrn || !source.trim()) return;
  const sequence = (providerQuerySequences.get(signal) ?? 0) + 1;
  providerQuerySequences.set(signal, sequence);
  const fallback = kind === "fct" ? `Provider FCT ${sequence}` : `Provider SPARQL ${sequence}`;
  const label = (requestedLabel?.trim() || fallback).split(/\\s+/).slice(0, 3).join(" ");
  registerProviderInspectorQuery(componentUrn, {
    id: "provider-" + sequence, kind, label, query: source, addr, sequence,
  });
}
function publishCompiledProviderSparql(signal: AbortSignal, responseXml: string) {
  if (!responseXml.trim()) return;
  const response = new DOMParser().parseFromString(responseXml, "application/xml");
  if (response.querySelector("parsererror")) return;
  const sparql = Array.from(response.getElementsByTagName("*")).find(node => node.localName === "sparql")?.textContent?.trim() ?? "";
  if (sparql) publishProviderInspectorQuery(signal, "sparql", sparql, "Compiled SPARQL");
}
type ProviderShareNavigation = {queryXml:string;openShareUrl:(url:string)=>boolean};
const shareNavigationMounts = new WeakMap<AbortSignal,ProviderShareNavigation>();
export function registerProviderShareNavigation(signal:AbortSignal,navigation:ProviderShareNavigation){
  requireMountScope(signal);
  shareNavigationMounts.set(signal,navigation);
}
export function providerShareNavigation(signal:AbortSignal):ProviderShareNavigation {
  requireMountScope(signal);
  const navigation=shareNavigationMounts.get(signal);
  if(!navigation)throw new Error("Provider share navigation unavailable.");
  return {queryXml:navigation.queryXml,openShareUrl:url=>{requireMountScope(signal);return navigation.openShareUrl(url);}};
}
const facetPresentation = new WeakMap<AbortSignal,ProviderFacetPresentation>();
function requireFacetPresentation(signal:AbortSignal) {
  requireMountScope(signal);
  const channel=facetPresentation.get(signal);
  if(!channel)throw new DOMException("Inactive provider presentation", "AbortError");
  return channel;
}
export function updateProviderFacetValues(signal:AbortSignal,values?:ProviderFacetValues) {
  requireFacetPresentation(signal).publish(values);
}
type FurnitureContext = {channel: ProviderFurnitureChannel; navigate?: (nodeId: string) => void; queryXml?: string; hostUrn?: string; memo?: ProviderWorkspaceMemo; highlightNode?: (id:string)=>void; bindResource?: (id:string,featureId:string,uri:string)=>void; mountedLibrary?: boolean};
const furnitureMounts = new WeakMap<AbortSignal, FurnitureContext>();
export function registerProviderFurniture(signal: AbortSignal, channel: ProviderFurnitureChannel, navigate?: (nodeId: string) => void, context?: Pick<FurnitureContext,"queryXml"|"hostUrn"|"memo"|"highlightNode"|"bindResource">) {
  requireMountScope(signal);
  channel.attach(signal);
  furnitureMounts.set(signal, {channel,navigate,...context});
}
function requireFurniture(signal: AbortSignal) {
  requireMountScope(signal);
  const furniture = furnitureMounts.get(signal);
  if (!furniture) throw new Error("This approved provider has no Results furniture.");
  furniture.channel.assertOwner(signal);
  return furniture;
}
export function registerMaestroProviderMount(urn: string, signal: AbortSignal, scope: MaestroQueryScope, queryXml: string, stylesheet: string): void {
  const previous = mountedSignals.get(urn);
  if (previous && previous !== signal) unregisterMaestroProviderMount(urn, previous);
  mountedSignals.set(urn, signal);
  mountScopes.set(signal, scope);
  providerQueryContexts.set(signal, queryXml);
  providerStylesheets.set(signal, stylesheet);
  facetPresentation.set(signal,new ProviderFacetPresentation(signal));
}
function requireMountScope(signal?: AbortSignal): MaestroQueryScope {
  const scope = signal && mountScopes.get(signal);
  if (!scope || signal?.aborted) throw new DOMException("Inactive provider mount cannot execute queries", "AbortError");
  return scope;
}
export function unregisterMaestroProviderMount(urn: string, signal: AbortSignal): void {
  const current = mountedSignals.get(urn) === signal;
  if (current) { mountedSignals.delete(urn); clearProviderInspectorQueries(urn); }
  mountScopes.delete(signal);
  providerQueryContexts.delete(signal);
  providerStylesheets.delete(signal);
  shareNavigationMounts.delete(signal);
  facetPresentation.delete(signal);
  const furniture=furnitureMounts.get(signal);
  if (current) furniture?.highlightNode?.("");
  furniture?.channel.detach(signal);
  furnitureMounts.delete(signal);
}

/** Calendar domain construction follows the original TypeScript facet path:
 * clone the live data-plane query, remove only this Calendar node's range,
 * move the view onto that property, then use Maestro's FCT temporal compiler.
 * Rendering remains a separate provider-XSLT operation.
 */
function compileTemporalDomainQuery(queryXml: string, nodeId: string, signal: AbortSignal): {
  addr: string; sparql: string; timeoutMs: number;
} {
  signal.throwIfAborted();
  if (!nodeId.trim()) throw new Error("Calendar requires its FCT property node ID.");
  const snapshot = snapshotFctQueryXml(queryXml, "data");
  const doc = new DOMParser().parseFromString(snapshot, "application/xml");
  if (doc.querySelector("parsererror") || doc.documentElement.localName !== "query")
    throw new Error("Calendar could not parse the current FCT query.");
  const view = Array.from(doc.getElementsByTagName("*")).find(element => element.localName === "view");
  const scope = view?.parentElement;
  if (!view || !scope) throw new Error("Calendar requires the current FCT view.");
  const facet = Array.from(scope.children).find(element =>
    (element.localName === "property" || element.localName === "property-of") &&
    element.getAttribute("id") === nodeId);
  if (!facet) throw new Error("Calendar property is no longer present in the current FCT query.");
  Array.from(facet.children).filter(element =>
    element.localName === "value" &&
    (element.hasAttribute("rangeStart") || element.hasAttribute("rangeEnd")))
    .forEach(element => element.remove());
  view.remove();
  facet.appendChild(view);
  signal.throwIfAborted();
  const tree = parseFctQueryXml(new XMLSerializer().serializeToString(doc));
  if (!tree) throw new Error("Calendar could not parse its derived FCT query.");
  const findNode = (nodes: typeof tree.children): (typeof tree.children)[number] | undefined => {
    for (const node of nodes) {
      if (node.id === nodeId) return node;
      const nested = findNode(node.children);
      if (nested) return nested;
    }
    return undefined;
  };
  const property = findNode(tree.children)?.attributes.iri ?? "";
  if (!property) throw new Error("Calendar FCT property has no predicate IRI.");
  const sparql = buildFctTemporalDomainSparql(tree, property);
  const addr = tree.attributes.addr?.trim() ?? "";
  if (!sparql || !addr) throw new Error("Calendar temporal domain query could not be compiled.");
  signal.throwIfAborted();
  return { addr, sparql, timeoutMs: readMaestroWidgetTimeouts().personal * 1000 };
}

/** A thin bridge to the EXISTING proxy, XSLT and FCT value-projection systems.
 * The provider's XSLT/embedded code decides what to query and what to render. */
export type MaestroProviderBrowserApi = {
  getComponent: typeof resolveMaestroComponent;
  getMountSignal: (urn: string) => AbortSignal | undefined;
  /** Current FCT input supplied to this provider mount, equivalent to a component prop. */
  getQueryXml: (signal: AbortSignal) => string;
  /** Approved stylesheet supplied directly by the active provider mount. */
  getStylesheet: (signal: AbortSignal) => string;
  getFacetValues: (signal:AbortSignal)=>ProviderFacetValues;
  subscribeFacetValues: (listener:(values:ProviderFacetValues)=>void,signal:AbortSignal)=>()=>void;
  executeQuery: (query: ProviderQueryRequest, mountSignal?: AbortSignal, requestSignal?: AbortSignal) => Promise<string>;
  /** Detached, validated FCT clone for provider-owned derived-query construction. */
  cloneQuery: (queryXml: string, signal: AbortSignal, plane?: "exact" | "data") => string;
  /** Build an isolated Tag Cloud co-occurrence query through the shared FCT query API. */
  createCooccurringQuery: (queryXml: string, propertyUri: string, selectedNodeId: string, signal: AbortSignal) => string;
  compileQuery: typeof compileProviderXsltQuery;
  /** Build Calendar MIN/MAX SPARQL in TypeScript from the live FCT population. */
  compileTemporalDomainQuery: (queryXml: string, nodeId: string, signal: AbortSignal) => { addr: string; sparql: string; timeoutMs: number };
  transformXml: (stylesheet: string, xml: string, signal?: AbortSignal) => Promise<string>;
  projectPage: typeof fctProjectPage;
  projectValues: (queryXml: string, resources: { type: string; value: string }[], projections: { property: string; direction: string; hops?: Array<{ iri: string; direction: "forward" | "reverse" }> }[], mountSignal: AbortSignal, requestSignal?: AbortSignal) => Promise<string>;
  decorateFacets: (providerUri: string, stylesheet: string, facets: DecorationFacet[], selected: string, action: (name: string, facetKey: string) => void) => Promise<void>;
  clearFacetDecorations: (providerUri: string) => void;
  loadLibrary: typeof loadMaestroUiLibrary;
  publishPopulationQuery: (query:import("./provider-workspace-furniture").ProviderPopulationQuery,signal:AbortSignal)=>void;
  publishResults: (results: ProviderResults, signal: AbortSignal) => void;
  publishPageResults: (results: ProviderResults, signal: AbortSignal) => void;
  publishResultsError: (message: string, signal: AbortSignal) => void;
  getResultsPage: (signal: AbortSignal) => ProviderResultsPage;
  subscribeResultsPage: (listener: (page: ProviderResultsPage) => void, signal: AbortSignal) => () => void;
  selectResult: (uri: string, signal: AbortSignal) => void;
  highlightResult: (uri: string, signal: AbortSignal) => void;
  navigateQueryNode: (nodeId: string, signal: AbortSignal) => void;
  highlightQueryNode: (nodeId:string,signal:AbortSignal)=>void;
  bindQueryNodeResource: (nodeId:string,featureId:string,uri:string,signal:AbortSignal)=>void;
  setResultsPage: (page:number,signal:AbortSignal) => void;
  getWorkspaceContext: (signal:AbortSignal) => {queryXml:string; scope:MaestroQueryScope};
  executeEvidenceQuery: (query:Parameters<typeof executeProviderEvidenceQuery>[0], signal:AbortSignal) => ReturnType<typeof executeProviderEvidenceQuery>;
  bindingsToXml: typeof sparqlBindingsToXml;
  mountWorkspaceLibrary: (name:"resemblance"|"graph-manager",signal:AbortSignal) => Promise<void>;
};
declare global { interface Window { MaestroProvider?: MaestroProviderBrowserApi } }

export function installMaestroProviderBridge(): MaestroProviderBrowserApi {
  if (!window.MaestroProvider) window.MaestroProvider = {
    getComponent: resolveMaestroComponent,
    getMountSignal: urn => mountedSignals.get(urn),
    getQueryXml: signal => {
      requireMountScope(signal);
      const queryXml = providerQueryContexts.get(signal);
      if (!queryXml) throw new Error("The current FCT query is unavailable to this provider mount.");
      return queryXml;
    },
    getStylesheet: signal => {
      requireMountScope(signal);
      const stylesheet = providerStylesheets.get(signal);
      if (!stylesheet) throw new Error("The current provider stylesheet is unavailable to this mount.");
      return stylesheet;
    },
    getFacetValues: signal => requireFacetPresentation(signal).read(),
    subscribeFacetValues: (listener,signal) => requireFacetPresentation(signal).subscribe(listener),
    executeQuery: async (query, mountSignal, requestSignal) => {
      // Mount identity authorizes the provider; a derived request signal only
      // controls cancellation and must never be used as the mount identity.
      const scope = requireMountScope(mountSignal);
      const signal = requestSignal ? AbortSignal.any([mountSignal!, requestSignal]) : mountSignal;
      if (query.kind === "sparql") {
        publishProviderInspectorQuery(mountSignal!, "sparql", query.sparql, query.label, query.addr);
        return executeProviderDerivedQuery(query, signal, scope);
      }
      publishProviderInspectorQuery(mountSignal!, "fct", query.queryXml);
      try {
        const responseXml = await executeProviderDerivedQuery(query, signal, scope);
        publishCompiledProviderSparql(mountSignal!, responseXml);
        return responseXml;
      } catch (error) {
        if (error instanceof ProviderFctExecutionError) publishCompiledProviderSparql(mountSignal!, error.responseXml);
        throw error;
      }
    },
    cloneQuery: (queryXml, signal, plane = "data") => { requireMountScope(signal); return snapshotFctQueryXml(queryXml, plane); },
    createCooccurringQuery: (queryXml, propertyUri, selectedNodeId, signal) => {
      requireMountScope(signal);
      signal.throwIfAborted();
      if (!propertyUri.trim() || !selectedNodeId.trim()) throw new Error("Tag Cloud requires a predicate IRI and selected FCT node ID.");
      const sourceTree = parseFctAuthoringTree(queryXml);
      const derivedTree = createCooccurringPropertyWidgetQuery(sourceTree, propertyUri, selectedNodeId);
      signal.throwIfAborted();
      return serializeFctQuery(derivedTree);
    },
    compileTemporalDomainQuery: (queryXml, nodeId, signal) => {
      requireMountScope(signal);
      return compileTemporalDomainQuery(queryXml, nodeId, signal);
    },
    compileQuery: async (queryXml, shapeUri, stylesheet, signal, expectedEvidence) => {
      const compiled = await compileProviderXsltQuery(queryXml, shapeUri, stylesheet, signal, expectedEvidence);
      if (signal) {
        const doc = new DOMParser().parseFromString(queryXml, "application/xml");
        if (!doc.querySelector("parsererror")) {
          const label = doc.documentElement.getAttributeNS("gttp://ggg.maestro.ecosys/ns/ui#", "provider-query-label") || undefined;
          publishProviderInspectorQuery(signal, "fct", queryXml, label);
        }
      }
      return compiled;
    },
    transformXml: (stylesheet, xml, signal) => transformWithMaestroSaxon(stylesheet, xml, { signal, providerExecutableMarkup: true }),
    projectPage: (xml, resources, columns, signal, bookmarked, fresh) =>
      fctProjectPage(xml, resources, columns, signal, bookmarked, fresh, requireMountScope(signal), undefined, undefined, {
        onRequest: queryXml => publishProviderInspectorQuery(signal!, "fct", queryXml),
        onResponse: (_queryXml, responseXml) => publishCompiledProviderSparql(signal!, responseXml),
      }),
    projectValues: async (queryXml, resources, projections, mountSignal, requestSignal) => {
      const scope = requireMountScope(mountSignal);
      const signal = requestSignal ? AbortSignal.any([mountSignal, requestSignal]) : mountSignal;
      const xml = mergeValuesQueryClone(queryXml,
        projections.map(({property,direction,hops}) => ({property, direction: direction === "reverse" ? "reverse" as const : "forward" as const, ...(hops?.length ? { hops } : {})})),
        resources.map(({type,value}) => ({type: type === "literal" ? "literal" as const : "uri" as const, value})));
      publishProviderInspectorQuery(mountSignal, "fct", xml);
      const response = await cachedFetchFct("/proxy/api/fct", {
        method: "POST", cache: "no-store", signal,
        headers: {"x-maestro-view-tab": scope.tab, "x-maestro-view-ribbon": scope.ribbon, "Content-Type": "text/xml; charset=utf-8" },
        body: xml,
      });
      const result = await response.text();
      publishCompiledProviderSparql(mountSignal, result);
      if (!response.ok) throw new Error(`Provider FCT projection failed (HTTP ${response.status}): ${result.slice(0, 250)}`);
      return result;
    },
    decorateFacets: (source, stylesheet, facets, selected, onAction) => publishXsltFacetDecorations(source, stylesheet, facets, selected, onAction),
    clearFacetDecorations: resetFacetDecorations,
    loadLibrary: loadMaestroUiLibrary,
    publishPopulationQuery:(query,signal)=>requireFurniture(signal).channel.publishPopulationQuery(signal,query),
    publishResults: (results, signal) => requireFurniture(signal).channel.publish(signal, results),
    publishPageResults: (results,signal) => requireFurniture(signal).channel.enrichPage(signal,results),
    publishResultsError: (message, signal) => requireFurniture(signal).channel.fail(signal, message),
    getResultsPage: signal => requireFurniture(signal).channel.read(signal),
    subscribeResultsPage: (listener, signal) => requireFurniture(signal).channel.watch(signal, listener),
    selectResult: (uri, signal) => requireFurniture(signal).channel.select(uri),
    highlightResult: (uri, signal) => requireFurniture(signal).channel.highlight(uri),
    highlightQueryNode: (id,signal) => requireFurniture(signal).highlightNode?.(id),
    bindQueryNodeResource: (id,featureId,uri,signal) => {const {bindResource}=requireFurniture(signal);if(!bindResource)throw new Error("Query Tree resource binding unavailable.");bindResource(id,featureId,uri);},
    setResultsPage: (page,signal) => requireFurniture(signal).channel.setPage(page),
    getWorkspaceContext: signal => {
      const scope = requireMountScope(signal), furniture = requireFurniture(signal);
      if (!furniture.queryXml) throw new Error("No workspace authoring snapshot.");
      return {queryXml:furniture.queryXml,scope};
    },
    executeEvidenceQuery: (query,signal) => {
      publishProviderInspectorQuery(signal, "sparql", query.sparql, query.label, query.addr);
      return executeProviderEvidenceQuery(query,signal,requireMountScope(signal));
    },
    bindingsToXml: sparqlBindingsToXml,
    mountWorkspaceLibrary: async (name,signal) => {
      if(name==="graph-manager"){
        const scope=requireMountScope(signal),urn="urn:maestro:component:view:provider";
        if(scope.tab!=="view"||scope.ribbon!=="perspectives:gttp://ggg.maestro.ui/provider/graph-manager"||mountedSignals.get(urn)!==signal)throw new Error("Graph Manager requires its approved foreground mount.");
        const target=resolveMaestroComponent(urn)?.querySelector<HTMLElement>("[data-workspace-library='graph-manager']");
        if(!target||target.dataset.libraryMounted)throw new Error("Graph Manager target unavailable or already mounted.");
        target.dataset.libraryMounted="true";
        const library=await import("@/canvas/tab/view/personal-graph-manager");requireMountScope(signal);
        library.mountPersonalGraphManager(target,signal,scope,providerShareNavigation(signal));return;
      }
      const furniture = requireFurniture(signal);
      if (name !== "resemblance" || furniture.mountedLibrary || !furniture.hostUrn) throw new Error("Unsupported or duplicate workspace library mount.");
      furniture.mountedLibrary = true;
      const library = await import("@/canvas/tab/view/resemblance-provider");
      requireFurniture(signal);
      const target = resolveMaestroComponent(furniture.hostUrn)?.querySelector<HTMLElement>("[data-workspace-library='resemblance']");
      if (!target) throw new Error("Workspace library target unavailable.");
      await library.mountResemblanceProvider(target, window.MaestroProvider!, signal, furniture.memo);
    },
    navigateQueryNode: (nodeId, signal) => {
      const furniture = requireFurniture(signal);
      if (!furniture.navigate) throw new Error("Query Tree navigation unavailable.");
      furniture.navigate(nodeId);
    },
  };
  return window.MaestroProvider;
}
