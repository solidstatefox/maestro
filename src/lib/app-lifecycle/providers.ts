import { assign, createActor, setup } from "xstate";

/** Phase D: the provider discovery response is already SHACL-validated and
 * approval-filtered by the personal graph server. Never infer applicability
 * from property names, result-page values or a previous unrelated query. */
export type DateProviderMatch = { uri: string; property: string; label: string; icon: string; /** Lexical formats explicitly accepted for this provider/property occurrence. */ dateFormats?: string[] };
export type NumericProviderMatch = {
  uri: string;
  icon: string;
  eligibleProperties: string[];
  /** Distinct occurrence IDs approved by the same datatype-based SHACL shape. */
  eligibleNodes?: string[];
  projections: Array<{
    aggregate: "MIN" | "MAX" | "AVG" | "SUM";
    expression: "xsd:decimal(?facetValue)" | "?facetNumber";
    alias: string;
  }>;
};
export type TagProviderMatch = { uri: string; property: string; icon: string; widget?: string; label?: string };
export type ProviderMatches = {
  temporal: DateProviderMatch[];
  numeric: NumericProviderMatch[];
  tags: TagProviderMatch[];
};
export type ProviderDiscoveryPhase = "inactive" | "discovering" | "ready" | "empty" | "failed";
const noMatches = (): ProviderMatches => ({ temporal: [], numeric: [], tags: [] });
/** Passive observations of the exact catalog SELECTs prepared by discovery.
 * These are not execution authority, nor evidence that a provider is eligible. */
export type FacetDiscoveryQuery = {
  id: "facet-provider" | "tag-cloud" | "calendar-path" | "calendar-datatype" | "numeric";
  label: string;
  query: string;
  addr: string;
};
type DiscoveryContext = {
  discoveryQueries: readonly FacetDiscoveryQuery[];
  requestKey: string;
  applicabilityKey: string;
  matches: ProviderMatches;
  validatedKey: string;
  validatedEvidenceKey: string;
  error: string;
  tagsResolved: boolean;
  positiveProperties: readonly string[];
};
export type ProviderDiscoveryEvent =
  | { type: "DISCOVERY_INACTIVE" }
  | { type: "DISCOVERY_STARTED"; requestKey: string; applicabilityKey: string; evidenceKey: string }
  | { type: "DISCOVERY_RESOLVED"; requestKey: string; matches: ProviderMatches; evidenceKey: string }
  | { type: "DISCOVERY_TAGS_RESOLVED"; requestKey: string; tags: TagProviderMatch[] }
  | { type: "DISCOVERY_FAMILY_RESOLVED"; requestKey:string; family:"temporal"|"numeric"; matches:ProviderMatches; evidenceKey:string }
  | { type: "DISCOVERY_QUERY"; requestKey: string; query: FacetDiscoveryQuery }
  | { type: "DISCOVERY_DIAGNOSTIC"; requestKey:string; error:string }
  | { type: "DISCOVERY_POTENTIAL_RESOLVED"; requestKey:string; matches:ProviderMatches }
  | { type: "DISCOVERY_FAILED"; requestKey: string; error: string };
const empty: DiscoveryContext = {
  discoveryQueries: [], requestKey: "", applicabilityKey: "", matches: noMatches(), validatedKey: "", validatedEvidenceKey: "", error: "", tagsResolved: false, positiveProperties: [],
};
function compatibleEvidence(currentKey: string, validatedKey: string): boolean {
  const current = JSON.parse(currentKey) as Record<string, string[]>;
  const validated = JSON.parse(validatedKey || "{}") as Record<string, string[]>;
  return Object.entries(current).every(([property, datatypes]) => !datatypes.length ||
    JSON.stringify([...datatypes].sort()) === JSON.stringify([...(validated[property] ?? [])].sort()));
}

/** Retain a previously SHACL-validated numeric match only when the *same*
 * scoped property has no new positive datatype evidence. This covers editing
 * a numeric range, which may temporarily suppress its own value evidence.
 * Explicit new evidence always causes fresh validation to replace the match. */
function settleMatches(context: DiscoveryContext, event: Extract<ProviderDiscoveryEvent, { type: "DISCOVERY_RESOLVED" }>): ProviderMatches {
  if (context.validatedKey !== context.applicabilityKey || !compatibleEvidence(event.evidenceKey, context.validatedEvidenceKey)) return event.matches;
  const evidence = JSON.parse(event.evidenceKey) as Record<string, string[]>;
  const numeric = event.matches.numeric.map(provider => ({ ...provider, eligibleProperties: [...provider.eligibleProperties] }));
  for (const previous of context.matches.numeric) {
    const retained = previous.eligibleProperties.filter(property => !(evidence[property]?.length));
    if (!retained.length) continue;
    const current = numeric.find(provider => provider.uri === previous.uri);
    if (current) current.eligibleProperties = [...new Set([...current.eligibleProperties, ...retained])];
    else numeric.push({ ...previous, eligibleProperties: retained });
  }
  return { ...event.matches, numeric };
}

export const maestroProviderDiscoveryMachine = setup({
  types: { context: {} as DiscoveryContext, events: {} as ProviderDiscoveryEvent },
}).createMachine({
  id: "maestro-facet-provider-discovery", initial: "inactive", context: empty,
  on: {
    DISCOVERY_INACTIVE: { target: ".inactive", actions: assign(() => ({ ...empty, matches: noMatches() })) },
    DISCOVERY_STARTED: { target: ".discovering", actions: assign(({ context, event }) => ({
      requestKey: event.requestKey,
      applicabilityKey: event.applicabilityKey,
      // Retain the last confirmed provider for the same structural facet scope
      // during evidence refresh; DISCOVERY_RESOLVED replaces it authoritatively.
      // Discovery is an observation, never a temporary renderer-removal event.
      matches: context.validatedKey === event.applicabilityKey ? (compatibleEvidence(event.evidenceKey,context.validatedEvidenceKey)?context.matches:{...noMatches(),tags:context.matches.tags}) : noMatches(),
      validatedKey: context.validatedKey === event.applicabilityKey ? context.validatedKey : "",
      validatedEvidenceKey: context.validatedKey === event.applicabilityKey ? context.validatedEvidenceKey : "",
      error: "", tagsResolved: false, positiveProperties: [], discoveryQueries: [],
    })) },
    // Tag clouds depend on the selected predicate and provider approval, not
    // numeric/date datatype probing. Publish them independently while optional
    // Calendar/Numeric discovery continues in its own async work.
    DISCOVERY_TAGS_RESOLVED: {
      guard: ({ context, event }) => context.requestKey === event.requestKey,
      actions: assign(({ context, event }) => ({
        matches: { ...context.matches, tags: event.tags },
        validatedKey: context.applicabilityKey, tagsResolved: true,
        positiveProperties: [...new Set([...context.positiveProperties,...event.tags.map(tag=>tag.property)])],
      })),
    },
    DISCOVERY_FAMILY_RESOLVED: {
      guard:({context,event})=>context.requestKey===event.requestKey,
      actions:assign(({context,event})=>{
        const prior=compatibleEvidence(event.evidenceKey,context.validatedEvidenceKey)?context.matches:{...noMatches(),tags:context.matches.tags};
        const matches:ProviderMatches=event.family==="temporal"?{...prior,temporal:event.matches.temporal}:settleMatches({...context,matches:prior},{type:"DISCOVERY_RESOLVED",requestKey:event.requestKey,matches:{...prior,numeric:event.matches.numeric},evidenceKey:event.evidenceKey});
        return {matches,validatedKey:context.applicabilityKey,validatedEvidenceKey:event.evidenceKey,positiveProperties:[...approvedFacetProperties(matches)]};
      }),
    },
    DISCOVERY_QUERY: {
      guard: ({context,event}) => context.requestKey === event.requestKey && Boolean(context.requestKey),
      actions: assign(({context,event}) => ({ discoveryQueries: [
        ...context.discoveryQueries.filter(item => item.id !== event.query.id), event.query,
      ] })),
    },
    DISCOVERY_DIAGNOSTIC: {
      guard:({context,event})=>context.requestKey===event.requestKey,
      actions:assign(({context,event})=>({error:[context.error,event.error].filter(Boolean).join("; ")})),
    },
    DISCOVERY_POTENTIAL_RESOLVED: {
      guard:({context,event})=>context.requestKey===event.requestKey,
      actions:assign(({event})=>({positiveProperties:[...approvedFacetProperties(event.matches)]})),
    },
    DISCOVERY_RESOLVED: [
      { guard: ({ context, event }) => context.requestKey === event.requestKey &&
          (() => { const matches = settleMatches(context, event); return matches.temporal.length + matches.numeric.length + matches.tags.length > 0; })(),
        target: ".ready", actions: assign(({ context, event }) => ({
          matches: settleMatches(context, event), validatedKey: context.applicabilityKey,
          validatedEvidenceKey: event.evidenceKey, tagsResolved:true, positiveProperties:[...approvedFacetProperties(event.matches)],
        })) },
      { guard: ({ context, event }) => context.requestKey === event.requestKey,
        target: ".empty", actions: assign(({ context, event }) => ({ matches: noMatches(), validatedKey: context.applicabilityKey, validatedEvidenceKey: event.evidenceKey,tagsResolved:true,positiveProperties:[] })) },
    ],
    DISCOVERY_FAILED: { guard: ({ context, event }) => context.requestKey === event.requestKey,
      target: ".failed", actions: assign(({ event }) => ({
        // A failed refresh is not a SHACL nonconformance report. Retain the
        // last validated presentation for the same facet structural scope.
        error: event.error,positiveProperties:[],
      })) },
  },
  states: { inactive: {}, discovering: {}, ready: {}, empty: {}, failed: {} },
});
function newDiscoveryActor() { return createActor(maestroProviderDiscoveryMachine); }
export function createMaestroProviderDiscoveryController() {
  let actor: ReturnType<typeof newDiscoveryActor> | null = null;
  let subscription: { unsubscribe(): void } | null = null;
  let snapshot = newDiscoveryActor().getSnapshot();
  const listeners = new Set<() => void>();
  let readScope:{key:string;controller:AbortController;close:()=>void;value:unknown}|undefined;
  const releaseReadScope=()=>{const prior=readScope;readScope=undefined;prior?.controller.abort();prior?.close();};
  const publish = () => { for (const listener of listeners) listener(); };
  return {
    start() {
      if (actor) return;
      actor = newDiscoveryActor();
      subscription = actor.subscribe(next => { snapshot = next; publish(); });
      actor.start();
    },
    stop() {
      releaseReadScope();
      subscription?.unsubscribe(); subscription = null;
      actor?.stop(); actor = null;
      snapshot = newDiscoveryActor().getSnapshot(); publish();
    },
    send(event: ProviderDiscoveryEvent) { if(event.type==="DISCOVERY_INACTIVE")releaseReadScope();actor?.send(event); },
    acquireReadScope<T>(key:string,create:(signal:AbortSignal)=>T,observe:(signal:AbortSignal)=>()=>void):T {
      if(!actor||!key)throw new Error("Facet discovery scope is inactive.");
      if(readScope?.key===key)return readScope.value as T;
      releaseReadScope();const controller=new AbortController();const close=observe(controller.signal);
      try{const value=create(controller.signal);readScope={key,controller,close,value};return value;}
      catch(error){controller.abort();close();throw error;}
    },
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}
export type MaestroProviderDiscoveryController = ReturnType<typeof createMaestroProviderDiscoveryController>;

/** Pure selector checks the desired scope before React's effect runs. This
 * closes stale-provider gates immediately on a graph, class or focus change. */
export function selectProviderMatches(
  snapshot: ReturnType<MaestroProviderDiscoveryController["getSnapshot"]>,
  requestKey: string, applicabilityKey: string, evidenceKey = "{}",
): ProviderMatches & { phase: ProviderDiscoveryPhase; error: string } {
  const phase: ProviderDiscoveryPhase = !requestKey ? "inactive" :
    snapshot.context.requestKey === requestKey ? snapshot.value as ProviderDiscoveryPhase : "discovering";
  const verified = Boolean(applicabilityKey) && snapshot.context.applicabilityKey === applicabilityKey &&
    snapshot.context.validatedKey === applicabilityKey &&
    (phase === "discovering" || phase === "failed" || phase === "ready") &&
    compatibleEvidence(evidenceKey, snapshot.context.validatedEvidenceKey);
  const matches = verified ? snapshot.context.matches : noMatches();
  // Independent tag discovery has no datatype-evidence prerequisite. The
  // numeric/temporal compatibility check may invalidate their projections,
  // but must not make an already approved Tag Cloud disappear in that gap.
  const tags = snapshot.context.applicabilityKey === applicabilityKey &&
    snapshot.context.validatedKey === applicabilityKey && phase !== "inactive" && phase !== "empty"
    ? snapshot.context.matches.tags : [];
  return { ...matches, tags, phase, error: snapshot.context.requestKey===requestKey ? snapshot.context.error : "" };
}

import { fctQueryIriContext } from "@/lib/fct-iri";

/** FCT scope identity for provider metadata. Selected literal/range values
 * on the configured facet properties are deliberately not SHACL applicability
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
    // SHACL applicability constraints. A revisit can allocate new IDs while
    // preserving the identical facet population and approved Tag Cloud.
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

/** Widget instance lifecycle is distinct from SHACL eligibility. The widget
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

/** No speculative match: use the same current-scope SHACL/approval projection
 * as renderer selection. Unknown datatype is not a generic positive. */
export function approvedFacetProperties(matches:ProviderMatches):ReadonlySet<string> {
  return new Set([...matches.tags.map(item=>item.property),...matches.temporal.map(item=>item.property),...matches.numeric.flatMap(item=>item.eligibleProperties)]);
}
