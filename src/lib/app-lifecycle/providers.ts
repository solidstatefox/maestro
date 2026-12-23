import { assign, createActor, setup } from "xstate";
import { fctQueryIriContext } from "@/lib/fct-iri";

/** An approved family-specific provider match for one Personal facet property and evidence scope. */
export type FacetProviderMatch = {
  uri: string;
  property: string;
  /** True when the provider explicitly declares this exact RDF predicate path. */
  predicateMatch?: boolean;
  icon: string;
  widget?: string;
  label?: string;
  shapeUri: string;
  stylesheet: string;
  requestsClassTree?: boolean;
  /** Present only when datatype or lexical evidence matched one exact facet-population scope. */
  evidenceScope?: string;
  nodeId?: string;
  /** Provider-neutral annotations supplied by the approved provider contract. */
  annotations?: Array<{ name: string; value: string; kind?: "iri" | "literal"; datatype?: string; lang?: string }>;
};
export type ProviderMatches = { providers: FacetProviderMatch[] };
export type ProviderDiscoveryPhase = "inactive" | "discovering" | "ready" | "empty" | "failed";
const noMatches = (): ProviderMatches => ({ providers: [] });
export type FacetDiscoveryQuery = {
  /** Exact provider-discovery SPARQL executed for this facet. */
  type: "facet-validation" | "facet-provider-discovery";
  /** Facet property whose occurrence produced this query. */
  property: string;
  label: string;
  query: string;
  addr: string;
  result?: string;
};
type DiscoveryContext = {
  discoveryQueries: readonly FacetDiscoveryQuery[];
  requestKey: string;
  applicabilityKey: string;
  matches: ProviderMatches;
  resolvedKey: string;
  resolvedEvidenceKey: string;
  error: string;
  providersResolved: boolean;
  positiveProperties: readonly string[];
};
export type ProviderDiscoveryEvent =
  | { type: "DISCOVERY_INACTIVE" }
  | { type: "DISCOVERY_STARTED"; requestKey: string; applicabilityKey: string; evidenceKey: string }
  | { type: "DISCOVERY_RESOLVED"; requestKey: string; matches: ProviderMatches; evidenceKey: string }
  | { type: "DISCOVERY_PROVIDERS_RESOLVED"; requestKey: string; providers: FacetProviderMatch[] }
  | { type: "DISCOVERY_QUERY"; requestKey: string; query: FacetDiscoveryQuery }
  | { type: "DISCOVERY_DIAGNOSTIC"; requestKey: string; error: string }
  | { type: "DISCOVERY_FAILED"; requestKey: string; error: string };
const empty: DiscoveryContext = {
  discoveryQueries: [], requestKey: "", applicabilityKey: "", matches: noMatches(),
  resolvedKey: "", resolvedEvidenceKey: "", error: "", providersResolved: false, positiveProperties: [],
};
export const maestroProviderDiscoveryMachine = setup({
  types: { context: {} as DiscoveryContext, events: {} as ProviderDiscoveryEvent },
}).createMachine({
  id: "maestro-facet-provider-discovery",
  initial: "inactive",
  context: empty,
  on: {
    DISCOVERY_INACTIVE: { target: ".inactive", actions: assign(() => ({ ...empty, matches: noMatches() })) },
    DISCOVERY_STARTED: { target: ".discovering", actions: assign(({ context, event }) => ({
      requestKey: event.requestKey,
      applicabilityKey: event.applicabilityKey,
      matches: context.resolvedKey === event.applicabilityKey ? context.matches : noMatches(),
      resolvedKey: context.resolvedKey === event.applicabilityKey ? context.resolvedKey : "",
      resolvedEvidenceKey: context.resolvedKey === event.applicabilityKey ? context.resolvedEvidenceKey : "",
      error: "", providersResolved: false, positiveProperties: [], discoveryQueries: [],
    })) },
    DISCOVERY_PROVIDERS_RESOLVED: {
      guard: ({ context, event }) => context.requestKey === event.requestKey,
      actions: assign(({ context, event }) => ({
        matches: { providers: event.providers },
        resolvedKey: context.applicabilityKey,
        providersResolved: true,
        positiveProperties: [...new Set(event.providers.map(item => item.property))],
      })),
    },
    DISCOVERY_QUERY: {
      guard: ({ context, event }) => context.requestKey === event.requestKey && Boolean(context.requestKey),
      actions: assign(({ context, event }) => ({ discoveryQueries: [
        ...context.discoveryQueries.filter(item => !(item.type === event.query.type && item.property === event.query.property && item.label === event.query.label)), event.query,
      ] })),
    },
    DISCOVERY_DIAGNOSTIC: {
      guard: ({ context, event }) => context.requestKey === event.requestKey,
      actions: assign(({ context, event }) => ({ error: [context.error, event.error].filter(Boolean).join("; ") })),
    },
    DISCOVERY_RESOLVED: [
      { guard: ({ context, event }) => context.requestKey === event.requestKey && event.matches.providers.length > 0,
        target: ".ready", actions: assign(({ context, event }) => ({
          matches: event.matches, resolvedKey: context.applicabilityKey,
          resolvedEvidenceKey: event.evidenceKey, providersResolved: true,
          positiveProperties: [...new Set(event.matches.providers.map(item => item.property))],
        })) },
      { guard: ({ context, event }) => context.requestKey === event.requestKey,
        target: ".empty", actions: assign(({ context, event }) => ({
          matches: noMatches(), resolvedKey: context.applicabilityKey,
          resolvedEvidenceKey: event.evidenceKey, providersResolved: true, positiveProperties: [],
        })) },
    ],
    DISCOVERY_FAILED: { guard: ({ context, event }) => context.requestKey === event.requestKey,
      target: ".failed", actions: assign(({ event }) => ({ error: event.error, positiveProperties: [] })) },
  },
  states: { inactive: {}, discovering: {}, ready: {}, empty: {}, failed: {} },
});
function newDiscoveryActor() { return createActor(maestroProviderDiscoveryMachine); }
export function createMaestroProviderDiscoveryController() {
  let actor: ReturnType<typeof newDiscoveryActor> | null = null;
  let subscription: { unsubscribe(): void } | null = null;
  let snapshot = newDiscoveryActor().getSnapshot();
  const listeners = new Set<() => void>();
  const publish = () => { for (const listener of listeners) listener(); };
  return {
    start() {
      if (actor) return;
      actor = newDiscoveryActor();
      subscription = actor.subscribe(next => { snapshot = next; publish(); });
      actor.start();
    },
    stop() {
      subscription?.unsubscribe(); subscription = null;
      actor?.stop(); actor = null;
      snapshot = newDiscoveryActor().getSnapshot(); publish();
    },
    send(event: ProviderDiscoveryEvent) { actor?.send(event); },
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}
export type MaestroProviderDiscoveryController = ReturnType<typeof createMaestroProviderDiscoveryController>;
export function selectProviderMatches(
  snapshot: ReturnType<MaestroProviderDiscoveryController["getSnapshot"]>,
  requestKey: string, applicabilityKey: string, _evidenceKey = "{}",
): ProviderMatches & { phase: ProviderDiscoveryPhase; error: string } {
  const phase: ProviderDiscoveryPhase = !requestKey ? "inactive" :
    snapshot.context.requestKey === requestKey ? snapshot.value as ProviderDiscoveryPhase : "discovering";
  const verified = Boolean(applicabilityKey) && snapshot.context.applicabilityKey === applicabilityKey &&
    snapshot.context.resolvedKey === applicabilityKey &&
    (!_evidenceKey || snapshot.context.resolvedEvidenceKey === _evidenceKey) &&
    (phase === "discovering" || phase === "failed" || phase === "ready");
  // Tag Cloud is property/shape structural discovery, not population evidence
  // discovery. Publish those approved matches while Calendar/Numeric evidence
  // queries are still running; occurrence-scoped matches wait for final resolve.
  const independentMatches = (phase === "discovering" || phase === "failed") && snapshot.context.requestKey === requestKey &&
    snapshot.context.applicabilityKey === applicabilityKey && snapshot.context.providersResolved
    ? snapshot.context.matches.providers.filter(item => !item.evidenceScope)
    : [];
  return { providers: verified ? snapshot.context.matches.providers : independentMatches, phase,
    error: snapshot.context.requestKey === requestKey ? snapshot.context.error : "" };
}

/** FCT scope identity for provider metadata. Selected literal/range values
 * on the configured facet properties are deliberately not facet evidence applicability
 * inputs; other FCT filters, focus, graph, and classes remain in the key. */
export function facetProviderApplicabilityKey(queryXml: string, propertyIris: string[]): string {
  if (!queryXml || !propertyIris.length) return "";
  if (typeof DOMParser === "undefined" || typeof XMLSerializer === "undefined") return queryXml;
  const doc = new DOMParser().parseFromString(queryXml, "application/xml");
  if (doc.querySelector("parsererror")) return queryXml;
  const iriContext = fctQueryIriContext(queryXml);
  const properties = new Set(propertyIris.map(value => iriContext.expand(value.trim())));
  const nodes = Array.from(doc.getElementsByTagName("*"));
  for (const node of nodes) {
    // XML node and query ids are internal mutation counters, never scope.
    // Allocation counters, provenance IDs, and viewer-only grouping are not
    // provider applicability constraints. A revisit can allocate new IDs while
    // preserving the identical facet population and approved facet presentation.
    for (const attribute of ["id", "uid", "ctr", "uctr", "rid", "rctr", "pid", "group"]) node.removeAttribute(attribute);
    if (node.localName === "value") {
      node.removeAttribute("uiResolution"); node.removeAttribute("uiCell");
    }
    if (node.localName === "view") {
      node.removeAttribute("offset"); node.removeAttribute("limit");
    }
    if (node.localName === "property" && properties.has(iriContext.expand((node.getAttribute("iri") ?? "").trim()))) {
      for (const child of Array.from(node.children)) if (child.localName === "value") child.remove();
    }
  }
  return new XMLSerializer().serializeToString(doc);
}

/** Widget instance lifecycle is distinct from provider eligibility. The widget
 * reports its actual domain request and renderer readiness; status is local
 * and never persisted into RDF. */
export type ProviderInstancePhase = "inactive" | "applicable" | "loading" | "ready" | "failed";
type InstanceContext = { identity: string; error: string };
export type ProviderInstanceEvent =
  | { type: "INSTANCE_APPLICABLE"; identity: string }
  | { type: "INSTANCE_LOADING" | "INSTANCE_READY"; identity: string }
  | { type: "INSTANCE_FAILED"; identity: string; error: string }
  | { type: "INSTANCE_INACTIVE" };
const providerInstanceMachine = setup({
  types: { context: {} as InstanceContext, events: {} as ProviderInstanceEvent },
}).createMachine({
  id: "maestro-provider-widget-instance", initial: "inactive", context: { identity: "", error: "" },
  on: {
    INSTANCE_INACTIVE: { target: ".inactive", actions: assign({ identity: "", error: "" }) },
    INSTANCE_APPLICABLE: { target: ".applicable", actions: assign(({ event }) => ({ identity: event.identity, error: "" })) },
    INSTANCE_LOADING: { guard: ({ context, event }) => context.identity === event.identity,
      target: ".loading", actions: assign({ error: "" }) },
    INSTANCE_READY: { guard: ({ context, event }) => context.identity === event.identity,
      target: ".ready", actions: assign({ error: "" }) },
    INSTANCE_FAILED: { guard: ({ context, event }) => context.identity === event.identity,
      target: ".failed", actions: assign(({ event }) => ({ error: event.error })) },
  },
  states: { inactive: {}, applicable: {}, loading: {}, ready: {}, failed: {} },
});
function newInstanceActor() { return createActor(providerInstanceMachine); }
export function createMaestroProviderInstanceController() {
  let actor: ReturnType<typeof newInstanceActor> | null = null;
  let subscription: { unsubscribe(): void } | null = null;
  let snapshot = newInstanceActor().getSnapshot();
  const listeners = new Set<() => void>();
  const publish = () => { for (const listener of listeners) listener(); };
  return {
    start() {
      if (actor) return;
      actor = newInstanceActor();
      subscription = actor.subscribe(next => { snapshot = next; publish(); });
      actor.start();
    },
    stop() {
      subscription?.unsubscribe(); subscription = null;
      actor?.stop(); actor = null;
      snapshot = newInstanceActor().getSnapshot(); publish();
    },
    send(event: ProviderInstanceEvent) { actor?.send(event); },
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}

/** Only evidence-matched, approved family-specific provider matches are projected as eligible. */
export function approvedFacetProperties(matches: ProviderMatches): ReadonlySet<string> {
  return new Set(matches.providers.map(item => item.property));
}
